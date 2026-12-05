<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Grade extends Model
{
    use LogsActivity;
    use HasFactory;

    protected $fillable = [
        'pre_enrolled_student_id',
        'subject_id',
        'instructor_id',
        // The term and section this grade was earned in. Kept on the grade row
        // itself so re-enrollment (which re-syncs the student's subjects and
        // sections) can never orphan it.
        'section_id',
        'school_year',
        'semester',
        'year',
        'prelim_grade',
        'midterm_grade',
        'semifinal_grade',
        'final_grade',
        'status',
        // Held at INC because the student has not been cleared. `held_status`
        // is the result the grade actually earned, and `held_at` is when the
        // hold went on — the moment the INC was incurred, and the cutoff that
        // tells a hold under the current rule from one that predates it.
        'clearance_hold',
        'held_status',
        'held_at',
    ];

    protected $casts = [
        'prelim_grade' => 'float',
        'midterm_grade' => 'float',
        'semifinal_grade' => 'float',
        'final_grade' => 'float',
        'clearance_hold' => 'boolean',
        'held_at' => 'datetime',
    ];

    /**
     * Statuses a person sets deliberately, which are kept rather than
     * recomputed from the marks.
     *
     * One list, because four copies of it drifted apart the moment a fifth
     * meaning was added.
     */
    public const MANUAL_REMARKS = ['INC', 'NFE', 'NFR', 'DA', 'Credited'];

    /**
     * Every status a grade may hold, matching the enum on the column.
     *
     * One list, so a validator cannot reject a status the database accepts or
     * wave through one it does not. Two controllers kept their own copies and
     * had already drifted apart by `Credited` before `Dropped` was added.
     */
    public const STATUSES = [
        'Passed', 'Failed', 'INC', 'In Progress', 'NFE', 'NFR', 'DA', 'Credited', self::DROPPED,
    ];

    /**
     * Whether the status was chosen by a person rather than derived.
     *
     * A grade held for clearance also reads INC, but nobody chose it, so it
     * must keep following the marks — otherwise editing it later would leave
     * `held_status` describing a result the grade no longer has.
     */
    public function hasManualRemark(): bool
    {
        return in_array($this->status, self::MANUAL_REMARKS, true) && !$this->clearance_hold;
    }

    /**
     * Remarks the student has to pay for and complete before the subject is
     * settled.
     *
     * All three mean the same thing to the registry — something the student
     * owes is outstanding — and all three are cleared the same way: pay, have
     * the instructor, program head and registrar sign, and the mark resolves
     * to what was actually earned. NFE is a final exam not sat and NFR a
     * requirement not handed in; neither is a result, and neither should sit
     * on a record with nothing to settle it.
     *
     * Not every manual remark belongs here. DA and Credited are decisions
     * already made, with nothing left to pay.
     */
    public const PAYABLE_REMARKS = ['INC', 'NFE', 'NFR'];

    /**
     * Whether this mark is the kind that needs a completion form — paid for,
     * approved, issued. A clearance hold is not: it resolves itself.
     */
    public function needsCompletionForm(): bool
    {
        return in_array($this->status, self::PAYABLE_REMARKS, true) && !$this->clearance_hold;
    }

    /** The same question as a query, so a filter cannot forget the difference. */
    public function scopeNeedingCompletion($query)
    {
        return $query->whereIn('status', self::PAYABLE_REMARKS)->where('clearance_hold', false);
    }

    /** Grades reading INC only because the student is not yet cleared. */
    public function scopeHeldForClearance($query)
    {
        return $query->where('clearance_hold', true);
    }

    /**
     * The grade as the grading screens and the sheet exports read it.
     *
     * One shape in one place. Three controllers were each building this array
     * by hand, which is how `clearance_hold` came to be missing from all of
     * them — and why an exported grading sheet printed PASSED over a result
     * the record was holding at INC.
     *
     * Takes a null grade so a student with no record yet still answers with
     * the full shape rather than a missing key.
     */
    public static function payloadFor(?self $grade): array
    {
        return [
            'prelim_grade' => $grade->prelim_grade ?? null,
            'midterm_grade' => $grade->midterm_grade ?? null,
            'semifinal_grade' => $grade->semifinal_grade ?? null,
            'final_grade' => $grade->final_grade ?? null,
            'status' => $grade->status ?? 'In Progress',
            // Reading INC only because the clearance is unsigned, and the
            // result it actually earned. Together these tell a held INC apart
            // from one an instructor chose, which look identical otherwise.
            'clearance_hold' => (bool) ($grade->clearance_hold ?? false),
            'held_status' => $grade->held_status ?? null,
        ];
    }

    /* ------------------------------------------------------- activity history */

    /**
     * All three. A grade row is only ever born carrying a mark.
     *
     * There are exactly two places one is created: an instructor entering a
     * mark for a student who had no row yet, and the registrar crediting a
     * subject. Both are somebody deciding a result, so both belong in the
     * history — skipping creations would have lost the very first mark a
     * student is given in each subject, which is the one most worth having.
     */
    public function activityEvents(): array
    {
        return ['created', 'updated', 'deleted'];
    }

    /** The four marks, named once so the rules below cannot drift from them. */
    private const MARK_FIELDS = [
        'prelim_grade', 'midterm_grade', 'semifinal_grade', 'final_grade',
    ];

    /**
     * Only the result itself.
     *
     * Everything else on a grade row is re-stamped on every save by the
     * instructor's own sheet: `instructor_id` is rewritten to whoever is
     * saving, and `section_id`/`school_year` are filled in from the student.
     * Re-enrolment rewrites them again. None of that is anybody deciding
     * anything, so none of it is history — and watching them would mean a
     * class of forty wrote forty entries every time one mark was corrected.
     */
    public function activityFields(): array
    {
        return array_merge(self::MARK_FIELDS, ['status', 'clearance_hold', 'held_status']);
    }

    public function activityType(): string
    {
        return 'grade';
    }

    /**
     * Was this a result, or just the sheet being saved?
     *
     * The instructor's page posts every student on the roster, not only the
     * ones typed into — so saving three marks in a class of forty sends forty
     * rows, and each of the other thirty-seven has its status re-derived to
     * "In Progress" and its row written. Without this rule those thirty-seven
     * would each leave an entry claiming something happened to a student
     * nobody touched, and the three real marks would be lost among them.
     *
     * So: a mark that moved is always an event. A status is an event only
     * when a real outcome is involved — "In Progress" is simply what a row
     * with no marks derives to, and is the sheet initialising itself.
     */
    public function shouldLogActivity(string $event, array $changes): bool
    {
        if ($event === 'deleted') {
            return true;
        }

        foreach (self::MARK_FIELDS as $field) {
            $moved = $event === 'created' ? filled($this->{$field}) : isset($changes[$field]);

            if ($moved) {
                return true;
            }
        }

        $isOutcome = fn ($value) => filled($value) && $value !== 'In Progress';

        if ($event === 'created') {
            return $isOutcome($this->status);
        }

        if (isset($changes['status'])) {
            [$before, $after] = $changes['status'];

            return $isOutcome($before) || $isOutcome($after);
        }

        return false;
    }

    public function activityLabel(): string
    {
        $student = $this->student?->full_name;
        $subject = $this->subject?->subject_code;

        return trim(trim((string) $student, ' ,') . ($subject ? " — {$subject}" : '')) ?: '#' . $this->getKey();
    }

    /**
     * Spells out the mark that moved, because this is the entry a registrar
     * or president is most likely to come looking for.
     */
    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event === 'deleted') {
            return null;
        }

        $names = [
            'prelim_grade' => 'prelim', 'midterm_grade' => 'midterm',
            'semifinal_grade' => 'semifinal', 'final_grade' => 'final',
        ];

        $term = trim("{$this->semester} {$this->school_year}");
        $marks = [];

        // A first mark reads as what was entered; a later one as what moved.
        if ($event === 'created') {
            foreach ($names as $field => $word) {
                if (filled($this->{$field})) {
                    $marks[] = "{$word} {$this->{$field}}";
                }
            }

            $line = $marks === []
                ? "Marked {$this->activityLabel()} as {$this->status}"
                : "Entered " . implode(', ', $marks) . " for {$this->activityLabel()}";

            return trim($line . ($term ? " ({$term})" : ''));
        }

        foreach ($names as $field => $word) {
            if (isset($changes[$field])) {
                [$from, $to] = $changes[$field];
                $marks[] = "{$word} " . ($from ?? '—') . ' to ' . ($to ?? '—');
            }
        }

        if ($marks === [] && isset($changes['status'])) {
            [$from, $to] = $changes['status'];
            $marks[] = "status {$from} to {$to}";
        }

        return $marks === []
            ? null
            : trim("{$this->activityLabel()} — " . implode(', ', $marks) . ($term ? " ({$term})" : ''));
    }

    public function student()
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }

    public function subject()
    {
        return $this->belongsTo(Subject::class);
    }

    public function instructor()
    {
        return $this->belongsTo(Instructor::class);
    }

    public function section()
    {
        return $this->belongsTo(Section::class);
    }

    /**
     * Senior High (Grade 11 and Grade 12) is marked on three terms rather than
     * the four college periods. The three sit on the first three grade columns
     * — Term 1 is prelim, Term 2 midterm, Term 3 semi-final — so a mark keeps
     * its position and the fourth column simply goes unused.
     */
    public function isShs(): bool
    {
        $year = (string) ($this->year ?? $this->student->year ?? '');

        return str_contains($year, 'Grade 11') || str_contains($year, 'Grade 12');
    }

    /** The periods this grade is actually marked on. */
    public function periodGrades(): array
    {
        $periods = [$this->prelim_grade, $this->midterm_grade, $this->semifinal_grade];

        if (!$this->isShs()) {
            $periods[] = $this->final_grade;
        }

        return $periods;
    }

    /**
     * The overall final grade: the mean of the periods that class uses, to the
     * nearest whole number. Null until every one of them has been marked.
     */
    public function computedFinalGrade(): ?float
    {
        $periods = $this->periodGrades();

        foreach ($periods as $grade) {
            if ($grade === null) {
                return null;
            }
        }

        return round(array_sum($periods) / count($periods));
    }

    /**
     * The mark a pass or fail is judged on: the average of the periods the
     * class is marked on, which is the same figure every screen and sheet
     * prints as the Final Grade.
     *
     * College used to be judged on its final period alone while the pages
     * showed the four-period average, so a student could read 80 and a 2.7
     * beside the word Failed — 227 subjects were in that state, 155 of them
     * recorded as failures the student had in fact passed. One figure decides
     * it now, and it is the one on the paper.
     */
    public function passingMark(): ?float
    {
        return $this->computedFinalGrade();
    }

    /** The status a subject nobody sat any part of carries. */
    public const DROPPED = 'Dropped';

    /**
     * Whether every period this class is marked on came in at zero — all four
     * college periods, or all three Senior High terms.
     *
     * An unmarked period does not count: a blank is a mark nobody has entered
     * yet, and reading it as a zero would drop students mid-semester.
     */
    public function isAllZero(): bool
    {
        foreach ($this->periodGrades() as $grade) {
            if ($grade === null || (float) $grade !== 0.0) {
                return false;
            }
        }

        return true;
    }

    /**
     * The status the marks imply, for a grade nobody has set a remark on.
     *
     * The one rule both the saved record and every screen follow — mirrors
     * `remarksFor` in the frontend's gradingPeriods, which has to agree or a
     * printed sheet says something the record does not.
     */
    public function derivedStatus(): string
    {
        if ($this->isAllZero()) {
            return self::DROPPED;
        }

        $mark = $this->passingMark();

        if ($mark === null) {
            return 'In Progress';
        }

        return $mark >= 75 ? 'Passed' : 'Failed';
    }
}