<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class IncRecord extends Model
{
    use LogsActivity;
    use HasFactory;

    protected $fillable = [
        'pre_enrolled_student_id', 'subject_id', 'grade_id', 'instructor_id', 'section_id',
        'school_year', 'semester', 'year', 'status', 'grade_remark',
        'amount', 'or_number', 'payment_date',
        'cashier_approved_at', 'cashier_approved_by', 'cashier_remarks',
        'instructor_approved_at', 'instructor_approved_by', 'instructor_remarks',
        'program_head_approved_at', 'program_head_approved_by', 'program_head_remarks',
        'registrar_approved_at', 'registrar_approved_by', 'registrar_remarks',
        'remarks',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'payment_date' => 'date',
        'cashier_approved_at' => 'datetime',
        'instructor_approved_at' => 'datetime',
        'program_head_approved_at' => 'datetime',
        'registrar_approved_at' => 'datetime',
    ];

    /** The four approvals, in the order they are collected. */
    public const APPROVAL_STEPS = ['cashier', 'instructor', 'program_head', 'registrar'];

    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'inc';
    }

    public function activityNoun(): string
    {
        return 'INC record';
    }

    public function activityLabel(): string
    {
        $name = trim((string) $this->student?->full_name, ' ,');
        $subject = $this->subject?->subject_code;

        return trim(($name ?: '#' . $this->getKey()) . ($subject ? " — {$subject}" : ''));
    }

    /**
     * An INC passes four desks, and the thing a reader wants is which desk
     * moved it and whether money changed hands. Both are state changes, so
     * they are named rather than left as a generic update.
     */
    public function activityAction(string $event, array $changes): ?string
    {
        if ($event !== 'updated') {
            return null;
        }

        if (isset($changes['or_number']) || isset($changes['amount'])) {
            return 'inc.paid';
        }

        foreach (['cashier', 'instructor', 'program_head', 'registrar'] as $desk) {
            if (isset($changes["{$desk}_approved_at"])) {
                return "inc.{$desk}_approved";
            }
        }

        return isset($changes['status']) ? 'inc.status_changed' : null;
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event !== 'updated') {
            return null;
        }

        if (isset($changes['or_number']) || isset($changes['amount'])) {
            $or = $this->or_number ? "O.R. {$this->or_number}" : 'no O.R.';
            $amount = number_format((float) $this->amount, 2);

            return "INC paid — {$or} — PHP {$amount} — {$this->activityLabel()}";
        }

        foreach (['cashier' => 'Cashier', 'instructor' => 'Instructor', 'program_head' => 'Program Head', 'registrar' => 'Registrar'] as $key => $desk) {
            if (isset($changes["{$key}_approved_at"])) {
                $cleared = $changes["{$key}_approved_at"][1] !== null;

                return ($cleared ? "{$desk} approved" : "{$desk} approval withdrawn on")
                    . " INC — {$this->activityLabel()}";
            }
        }

        if (isset($changes['status'])) {
            [$from, $to] = $changes['status'];

            return "INC {$from} to {$to} — {$this->activityLabel()}";
        }

        return null;
    }

    public function student()
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }

    public function subject()
    {
        return $this->belongsTo(Subject::class);
    }

    public function grade()
    {
        return $this->belongsTo(Grade::class);
    }

    public function instructor()
    {
        return $this->belongsTo(Instructor::class);
    }

    public function section()
    {
        return $this->belongsTo(Section::class);
    }

    public function isFullyApproved(): bool
    {
        return $this->cashier_approved_at
            && $this->instructor_approved_at
            && $this->program_head_approved_at
            && $this->registrar_approved_at;
    }

    /**
     * Keeps `status` in step with the approvals:
     * awaiting_payment → processing (paid) → completed (all four approvals in).
     */
    public function refreshStatus(): void
    {
        if ($this->status === 'cancelled') {
            return;
        }

        if ($this->isFullyApproved()) {
            $this->status = 'completed';
        } elseif ($this->cashier_approved_at) {
            $this->status = 'processing';
        } else {
            $this->status = 'awaiting_payment';
        }
    }
}
