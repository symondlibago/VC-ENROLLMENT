<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A student's clearance for one term.
 *
 * College takes one per semester; Senior High one per school year, which is
 * why the term is stored as a string that may read 'Whole Year'.
 */
class Clearance extends Model
{
    use LogsActivity;
    protected $fillable = [
        'pre_enrolled_student_id',
        // Exactly one of these two is ever set. A clearance belongs to a
        // student or to an instructor, never to both and never to neither.
        'instructor_id',
        'school_year',
        'semester',
        'year_level',
        'status',
        'cleared_at',
        // When the student was emailed about it. The guard that keeps the
        // notice to one per clearance however often the status is recomputed.
        'cleared_notified_at',
    ];

    protected $casts = [
        'cleared_at' => 'datetime',
        'cleared_notified_at' => 'datetime',
    ];

    /** The term a Senior High clearance covers, in place of a semester. */
    public const WHOLE_YEAR = 'Whole Year';

    /* ------------------------------------------------------- activity history */

    /**
     * Distinct from a ClearanceItem's alias on purpose.
     *
     * The signature lines are what a reader means by "clearance", so they own
     * that name; this is the sheet they sit on. Were both to share an alias,
     * asking for the history of clearance #5 would return a sheet and an
     * unrelated line with the same id, mixed together and indistinguishable.
     */
    public function activityType(): string
    {
        return 'clearance_sheet';
    }

    public function activityNoun(): string
    {
        return 'clearance';
    }

    public function activityLabel(): string
    {
        $who = trim((string) $this->student?->full_name, ' ,')
            ?: (string) $this->instructor?->name;
        $term = trim("{$this->semester} {$this->school_year}");

        return trim(($who ?: '#' . $this->getKey()) . ($term ? " — {$term}" : ''));
    }

    /** Only the outcome: the rest is housekeeping done on every recompute. */
    public function activityFields(): array
    {
        return ['status', 'cleared_at'];
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event !== 'updated' || !isset($changes['status'])) {
            return null;
        }

        [$from, $to] = $changes['status'];

        return "Clearance {$from} to {$to} — {$this->activityLabel()}";
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }

    public function instructor(): BelongsTo
    {
        return $this->belongsTo(Instructor::class);
    }

    /** Whether this is a faculty clearance rather than a student's. */
    public function isFaculty(): bool
    {
        return $this->instructor_id !== null;
    }

    /** Which set of signature lines this clearance is made of. */
    public function scope(): string
    {
        return $this->isFaculty() ? ClearanceRole::SCOPE_FACULTY : ClearanceRole::SCOPE_STUDENT;
    }

    public function scopeForFaculty($query)
    {
        return $query->whereNotNull('instructor_id');
    }

    public function scopeForStudents($query)
    {
        return $query->whereNotNull('pre_enrolled_student_id');
    }

    public function items(): HasMany
    {
        return $this->hasMany(ClearanceItem::class);
    }

    public function scopeForTerm($query, string $schoolYear, ?string $semester = null)
    {
        return $query->where('school_year', $schoolYear)
            ->when($semester, fn ($q) => $q->where('semester', $semester));
    }

    public function isCleared(): bool
    {
        return $this->status === 'cleared';
    }

    /** How the term reads to a person: "1st Semester" or just the year. */
    public function getTermLabelAttribute(): string
    {
        return $this->semester === self::WHOLE_YEAR
            ? $this->school_year
            : "{$this->semester}, {$this->school_year}";
    }
}
