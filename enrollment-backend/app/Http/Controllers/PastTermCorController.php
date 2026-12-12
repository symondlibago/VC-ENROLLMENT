<?php

namespace App\Http\Controllers;

use App\Models\Grade;
use App\Models\PreEnrolledStudent;
use App\Models\Subject;
use App\Models\TermPayment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

/**
 * A student's record of a term they have already finished.
 *
 * Students come back asking for the registration of an earlier term — a
 * second-year asking for both of first year, usually for a transfer or a
 * scholarship. The original cannot be reprinted: the assessment lives in one
 * row per student in `payments` and is rewritten at every re-enrolment, so the
 * fee table of an old term no longer exists anywhere. Printing today's figures
 * under last year's heading would be a wrong document with the school's name
 * on it, so this does not print fees at all.
 *
 * What does survive the term it belongs to, and is printed here:
 *
 *   - the subjects, from `grades` — each row carries its own school year,
 *     semester, year level and section, exactly so re-enrolment cannot orphan
 *     it. The section is what still knows the schedule.
 *   - the payments, from `term_payments`, which carry the term as well.
 *
 * Terms before the grade rows began carrying a term are invisible to this and
 * always will be: there is nothing recorded to tell them apart.
 */
class PastTermCorController extends Controller
{
    private const DESK_ROLES = ['Admin', 'Registrar', 'Program Head', 'Cashier'];

    /** Earlier terms first; a summer term closes out its school year. */
    private const SEMESTER_ORDER = ['1st Semester' => 1, '2nd Semester' => 2, 'Summer' => 3];

    /**
     * Every term this student has a recorded enrolment for, newest first.
     *
     * Built from the grade rows rather than the payments, because a term with
     * no subjects on record has nothing to certify — a receipt alone does not
     * say what somebody was enrolled in.
     */
    public function terms(Request $request, $studentId): JsonResponse
    {
        if (!$this->allowed()) {
            return response()->json(['success' => false, 'message' => 'Unauthorized'], 403);
        }

        $student = PreEnrolledStudent::find($studentId);

        if (!$student) {
            return response()->json(['success' => false, 'message' => 'Student not found'], 404);
        }

        $terms = Grade::where('pre_enrolled_student_id', $student->id)
            ->whereNotNull('school_year')->where('school_year', '<>', '')
            ->whereNotNull('semester')->where('semester', '<>', '')
            // Credited subjects are counted out here for the same reason show()
            // leaves them off the page, so the count the cashier reads in the
            // menu is the count of rows the document will actually carry.
            ->where(fn ($q) => $q->whereNull('status')->orWhere('status', '<>', 'Credited'))
            ->get(['school_year', 'semester', 'year'])
            ->groupBy(fn (Grade $g) => $g->school_year . '|' . $g->semester)
            ->map(fn ($group) => [
                'school_year' => $group->first()->school_year,
                'semester' => $group->first()->semester,
                // The year level the student was in then, not the one they are
                // in now — which is the whole point of the document.
                'year' => $group->first()->year,
                'subjects' => $group->count(),
                'current' => $group->first()->school_year === $student->school_year
                    && $group->first()->semester === $student->semester,
            ])
            ->values()
            ->sortByDesc(fn ($t) => [$t['school_year'], self::SEMESTER_ORDER[$t['semester']] ?? 0])
            ->values();

        return response()->json(['success' => true, 'data' => $terms]);
    }

    /** The subjects and the payments of one finished term. */
    public function show(Request $request, $studentId): JsonResponse
    {
        if (!$this->allowed()) {
            return response()->json(['success' => false, 'message' => 'Unauthorized'], 403);
        }

        $validated = $request->validate([
            'school_year' => ['required', 'string', 'max:50'],
            'semester' => ['required', 'string', 'max:50'],
        ]);

        $student = PreEnrolledStudent::with('course')->find($studentId);

        if (!$student) {
            return response()->json(['success' => false, 'message' => 'Student not found'], 404);
        }

        $grades = Grade::with('subject')
            ->where('pre_enrolled_student_id', $student->id)
            ->where('school_year', $validated['school_year'])
            ->where('semester', $validated['semester'])
            ->get();

        if ($grades->isEmpty()) {
            return response()->json([
                'success' => false,
                'message' => 'No subjects are on record for that term.',
            ], 404);
        }

        // One query for every schedule involved, rather than one per subject.
        $schedules = Subject::with('schedules')
            ->whereIn('id', $grades->pluck('subject_id')->filter()->unique())
            ->get()
            ->keyBy('id');

        $subjects = $grades
            // A credited subject was never sat in that term; it is carried from
            // somewhere else, and the original registration did not list it.
            ->reject(fn (Grade $g) => $g->status === 'Credited')
            ->map(function (Grade $grade) use ($schedules) {
                $subject = $schedules->get($grade->subject_id);

                if (!$subject) {
                    return null;
                }

                // The section this student sat the subject in is on the grade
                // row, so the schedule printed is theirs and not another
                // section's. Where no section was recorded, the schedule is
                // genuinely unknown and says so rather than guessing.
                $sections = $subject->schedules
                    ->filter(fn ($s) => $grade->section_id && $s->section_id === $grade->section_id);

                return [
                    'subject_code' => (string) $subject->subject_code,
                    'descriptive_title' => (string) $subject->descriptive_title,
                    'lec_hrs' => (float) ($subject->lec_hrs ?? 0),
                    'lab_hrs' => (float) ($subject->lab_hrs ?? 0),
                    'total_units' => (float) ($subject->total_units ?? 0),
                    'days' => $sections->pluck('day')->filter()->implode("\n") ?: 'TBA',
                    'times' => $sections->pluck('time')->filter()->implode("\n") ?: 'TBA',
                    'rooms' => $sections->pluck('room_no')->filter()->implode("\n") ?: 'TBA',
                ];
            })
            ->filter()
            ->sortBy('subject_code')
            ->values();

        $payments = TermPayment::where('pre_enrolled_student_id', $student->id)
            ->where('school_year', $validated['school_year'])
            ->where('semester', $validated['semester'])
            ->orderBy('payment_date')->orderBy('id')
            ->get(['or_number', 'amount', 'payment_date'])
            ->map(fn (TermPayment $p) => [
                'or_number' => (string) $p->or_number,
                'amount' => (float) $p->amount,
                'payment_date' => $p->payment_date?->format('Y-m-d'),
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'student' => [
                    'student_id_number' => (string) $student->student_id_number,
                    'last_name' => (string) $student->last_name,
                    'first_name' => (string) $student->first_name,
                    'middle_name' => (string) $student->middle_name,
                    'course_code' => $student->course->course_code ?? 'N/A',
                    'course_name' => $student->course->course_name ?? 'N/A',
                    'scholarship' => (string) ($student->scholarship ?: 'N/A'),
                ],
                'term' => [
                    'school_year' => $validated['school_year'],
                    'semester' => $validated['semester'],
                    // Taken from the grade rows: the year level then.
                    'year' => (string) ($grades->first()->year ?: $student->year),
                ],
                'subjects' => $subjects,
                'payments' => $payments,
                'total_paid' => round($payments->sum('amount'), 2),
            ],
        ]);
    }

    private function allowed(): bool
    {
        $user = Auth::user();

        return $user && in_array($user->role, self::DESK_ROLES, true);
    }
}
