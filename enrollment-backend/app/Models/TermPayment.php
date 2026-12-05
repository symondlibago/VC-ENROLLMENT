<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class TermPayment extends Model
{
    use LogsActivity;
    use HasFactory;

    protected $fillable = [
        'payment_id',
        'pre_enrolled_student_id',
        'year',
        'semester',
        'school_year',
        'or_number',
        'amount',
        'payment_date',
    ];

    /**
     * Get the main payment record this term payment belongs to.
     */
    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'term_payment';
    }

    public function activityNoun(): string
    {
        return 'term payment';
    }

    /**
     * Receipt number, amount and student — the three things that identify a
     * payment on paper. Written into the entry so a voided receipt can still
     * be accounted for after its row is gone, which is the whole reason the
     * O.R. sequence is audited in the first place.
     */
    public function activityLabel(): string
    {
        $name = trim((string) $this->preEnrolledStudent?->full_name, ' ,');
        $or = $this->or_number ? "O.R. {$this->or_number}" : 'no O.R.';
        $amount = number_format((float) $this->amount, 2);

        return trim("{$or} — PHP {$amount}" . ($name ? " — {$name}" : ''));
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        return match ($event) {
            'created' => "Recorded {$this->activityLabel()}",
            'deleted' => "Reversed {$this->activityLabel()}",
            default => null,
        };
    }

    public function payment()
    {
        return $this->belongsTo(Payment::class);
    }

    /**
     * Get the student this term payment belongs to (for easy lookup).
     */
    public function preEnrolledStudent()
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }
}