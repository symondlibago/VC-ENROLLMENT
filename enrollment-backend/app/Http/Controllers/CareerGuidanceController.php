<?php

namespace App\Http\Controllers;

use App\Models\CareerGuidanceSchool;
use App\Models\CareerGuidanceStudent;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The career-guidance contact book: the schools the team visits, and the
 * people they met at each.
 *
 * Who may reach this is declared on the routes, not here, so there is one
 * place to read the answer. Everything below assumes the caller got past it.
 *
 * Nothing in here is an enrolment record — see the migrations for why these
 * people are kept well away from the enrolment tables.
 */
class CareerGuidanceController extends Controller
{
    /** Fields of a contact, in the order the sign-up sheet asks for them. */
    private const CONTACT_FIELDS = [
        'full_name', 'grade_level', 'contact_number', 'facebook_name', 'school', 'interested_program',
    ];

    /* ----------------------------------------------------------- schools */

    /**
     * Every school on the list, each with how many names it holds.
     *
     * Counted in the query rather than by loading the contacts, because the
     * cards only show the number — the list itself is fetched when one is
     * opened.
     */
    public function index(): JsonResponse
    {
        $schools = CareerGuidanceSchool::withCount([
            'students',
            // How far through the list the team has got, counted in the same
            // query rather than by loading every name to tally them.
            'students as contacted_count' => fn ($q) => $q->whereNotNull('contacted_at'),
        ])
            ->orderBy('name')
            ->get()
            ->map(fn (CareerGuidanceSchool $s) => $this->schoolPayload($s, $s->students_count, $s->contacted_count));

        return response()->json(['success' => true, 'data' => $schools]);
    }

    /**
     * Every school with its full list, for the workbook and the report.
     *
     * One call rather than one per school: an export of twenty schools made
     * of twenty requests is twenty chances for one of them to fail halfway
     * and produce a file that is quietly missing a page.
     *
     * Ordered by name, and the names inside each school by name too — a
     * printed list is read down the page looking for somebody, which is not
     * the order the screen uses (newest first, for typing up a fresh sheet).
     */
    public function export(): JsonResponse
    {
        $schools = CareerGuidanceSchool::with([
            'students' => fn ($q) => $q->orderBy('full_name'),
        ])
            ->orderBy('name')
            ->get()
            ->map(fn (CareerGuidanceSchool $s) => $this->schoolPayload(
                $s,
                $s->students->count(),
                $s->students->whereNotNull('contacted_at')->count(),
            ) + [
                'students' => $s->students->map(fn ($c) => $this->contactPayload($c))->values(),
            ]);

        return response()->json([
            'success' => true,
            'data' => [
                'generated_at' => now()->toIso8601String(),
                'schools' => $schools,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $this->validateSchool($request);

        $school = CareerGuidanceSchool::create($validated);

        return response()->json([
            'success' => true,
            'message' => "{$school->name} added.",
            'data' => $this->schoolPayload($school, 0),
        ], 201);
    }

    public function update(Request $request, CareerGuidanceSchool $school): JsonResponse
    {
        $validated = $this->validateSchool($request, $school);

        $school->update($validated);

        return response()->json([
            'success' => true,
            'message' => "{$school->name} updated.",
            'data' => $this->schoolPayload(
                $school,
                $school->students()->count(),
                $school->students()->whereNotNull('contacted_at')->count(),
            ),
        ]);
    }

    /**
     * Remove a school and the names collected there.
     *
     * The contacts go with it by the foreign key's cascade, which is the
     * intent: they exist as that visit's list. Deleted one at a time through
     * the model so the audit trail records each name that went, rather than
     * only the school — otherwise a mistaken delete leaves no record of what
     * was lost.
     */
    public function destroy(CareerGuidanceSchool $school): JsonResponse
    {
        $name = $school->name;

        foreach ($school->students as $student) {
            $student->delete();
        }

        $school->delete();

        return response()->json(['success' => true, 'message' => "{$name} removed."]);
    }

    /* ---------------------------------------------------------- contacts */

    /** The names collected at one school, most recently added first. */
    public function students(CareerGuidanceSchool $school): JsonResponse
    {
        $students = $school->students()
            ->orderByDesc('id')
            ->get(array_merge(['id'], self::CONTACT_FIELDS, ['contacted_at', 'created_at']))
            ->map(fn (CareerGuidanceStudent $s) => $this->contactPayload($s));

        return response()->json([
            'success' => true,
            'data' => [
                'school' => [
                    'id' => $school->id,
                    'name' => $school->name,
                    'address' => $school->address,
                ],
                'students' => $students,
            ],
        ]);
    }

    public function storeStudent(Request $request, CareerGuidanceSchool $school): JsonResponse
    {
        $validated = $this->validateContact($request);

        $student = $school->students()->create($validated);

        return response()->json([
            'success' => true,
            'message' => "{$student->full_name} added to {$school->name}.",
            'data' => $this->contactPayload($student),
        ], 201);
    }

    public function updateStudent(Request $request, CareerGuidanceStudent $student): JsonResponse
    {
        $student->update($this->validateContact($request));

        return response()->json([
            'success' => true,
            'message' => "{$student->full_name} updated.",
            'data' => $this->contactPayload($student),
        ]);
    }

    /**
     * Mark somebody as reached, or put them back on the to-call list.
     *
     * Takes the state wanted rather than flipping what is there, so two
     * people working the same list — or one person double-tapping — cannot
     * leave it the opposite of what either of them meant.
     *
     * Re-marking an already-contacted person refreshes the time, which is the
     * useful reading of a second call rather than a no-op.
     */
    public function markContacted(Request $request, CareerGuidanceStudent $student): JsonResponse
    {
        $validated = $request->validate([
            'contacted' => ['required', 'boolean'],
        ]);

        $student->contacted_at = $validated['contacted'] ? now() : null;
        // save(), not a query-builder update: the observer behind it is what
        // puts this in the activity log.
        $student->save();

        return response()->json([
            'success' => true,
            'message' => $validated['contacted']
                ? "{$student->full_name} marked as contacted."
                : "{$student->full_name} moved back to the to-call list.",
            'data' => $this->contactPayload($student),
        ]);
    }

    public function destroyStudent(CareerGuidanceStudent $student): JsonResponse
    {
        $name = $student->full_name;
        $student->delete();

        return response()->json(['success' => true, 'message' => "{$name} removed."]);
    }

    /* ----------------------------------------------------------- helpers */

    /**
     * A school's details, refusing one that is already on the list.
     *
     * The pair is what makes a school unique, so the check is on the name
     * within its address rather than on the name alone: two schools in
     * different towns may share a name and both belong here.
     */
    private function validateSchool(Request $request, ?CareerGuidanceSchool $existing = null): array
    {
        // Trimmed before anything is checked, so a name of spaces is caught as
        // empty and a trailing space cannot slip a second copy of the same
        // school past the duplicate rule below.
        $request->merge([
            'name' => trim((string) $request->input('name')),
            'address' => trim((string) $request->input('address')),
        ]);

        return $request->validate([
            'name' => [
                'required', 'string', 'max:150',
                Rule::unique('career_guidance_schools', 'name')
                    ->where('address', $request->input('address'))
                    ->ignore($existing?->id),
            ],
            'address' => ['nullable', 'string', 'max:255'],
        ], [
            'name.unique' => 'That school is already on the list.',
        ]);
    }

    /**
     * A contact's details.
     *
     * Only the name is required. The rest is whatever they actually wrote on
     * the sheet, and a half-filled row that can be saved beats a complete one
     * that cannot — the alternative is the team inventing a phone number to
     * get past the form.
     */
    private function validateContact(Request $request): array
    {
        // Trimmed before validating, so a field holding only spaces is caught
        // as the empty field it is instead of being stored as one.
        foreach (self::CONTACT_FIELDS as $field) {
            if (is_string($request->input($field))) {
                $request->merge([$field => trim($request->input($field))]);
            }
        }

        $validated = $request->validate([
            'full_name' => ['required', 'string', 'max:255'],
            'grade_level' => ['nullable', 'string', 'max:60'],
            'contact_number' => ['nullable', 'string', 'max:60'],
            'facebook_name' => ['nullable', 'string', 'max:255'],
            'school' => ['nullable', 'string', 'max:255'],
            'interested_program' => ['nullable', 'string', 'max:255'],
        ]);

        // An unanswered field is stored as null rather than '', so "blank"
        // reads the same way whether the form omitted it or sent it empty.
        foreach (self::CONTACT_FIELDS as $field) {
            if ($field !== 'full_name' && ($validated[$field] ?? '') === '') {
                $validated[$field] = null;
            }
        }

        return $validated;
    }

    private function schoolPayload(CareerGuidanceSchool $school, int $count, int $contacted = 0): array
    {
        return [
            'id' => $school->id,
            'name' => $school->name,
            'address' => $school->address,
            'students_count' => $count,
            'contacted_count' => $contacted,
            'created_at' => $school->created_at?->toIso8601String(),
        ];
    }

    private function contactPayload(CareerGuidanceStudent $student): array
    {
        return [
            'id' => $student->id,
            'full_name' => $student->full_name,
            'grade_level' => $student->grade_level,
            'contact_number' => $student->contact_number,
            'facebook_name' => $student->facebook_name,
            'school' => $student->school,
            'interested_program' => $student->interested_program,
            // Null until somebody gets hold of them.
            'contacted_at' => $student->contacted_at?->toIso8601String(),
            'created_at' => $student->created_at?->toIso8601String(),
        ];
    }
}
