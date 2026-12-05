<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Payment extends Model
{
    use LogsActivity;
    use HasFactory;

    protected $fillable = [
        'pre_enrolled_student_id',
        'enrollment_code_id',
        'previous_account',
        'registration_fee',
        'tuition_fee',
        'laboratory_fee',
        'miscellaneous_fee',
        'other_fees',
        'bundled_program_fee',
        'total_amount',
        'payment_amount',
        'discount',
        'discount_deduction',
        'remaining_amount',
        'term_payment',
        'payment_date',
        'advance_payment',
        // Last term's overpayment, already deducted from total_amount
        'credit_applied',
    ];

    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'assessment';
    }

    public function activityNoun(): string
    {
        return 'assessment';
    }

    public function activityLabel(): string
    {
        $name = trim((string) $this->preEnrolledStudent?->full_name, ' ,');
        $total = number_format((float) $this->total_amount, 2);

        return trim(($name ?: '#' . $this->getKey()) . " — PHP {$total}");
    }

    /**
     * The assessment is what the student is told they owe, so a change to a
     * fee or a discount after the fact is worth naming: it is the difference
     * between a correction and a quiet write-off.
     */
    public function activityAction(string $event, array $changes): ?string
    {
        if ($event !== 'updated') {
            return null;
        }

        if (isset($changes['discount']) || isset($changes['discount_deduction'])) {
            return 'assessment.discount_changed';
        }

        return isset($changes['total_amount']) ? 'assessment.total_changed' : null;
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event === 'created') {
            return "Assessed {$this->activityLabel()}";
        }

        if ($event !== 'updated') {
            return null;
        }

        // A cleared figure is not a figure of zero, and reading "discount
        // 0.00 to 0.00" would make a removed discount look like nothing
        // happened at all.
        $money = fn ($v) => $v === null || $v === '' ? 'none' : number_format((float) $v, 2);

        foreach (['discount' => 'discount', 'total_amount' => 'total'] as $field => $word) {
            if (isset($changes[$field])) {
                [$from, $to] = $changes[$field];

                return "{$this->activityLabel()} — {$word} {$money($from)} to {$money($to)}";
            }
        }

        return null;
    }

    public function preEnrolledStudent()
    {
        return $this->belongsTo(PreEnrolledStudent::class);
    }

    public function enrollmentCode()
    {
        return $this->belongsTo(EnrollmentCode::class);
    }

    public function termPayments(): HasMany
    {
        return $this->hasMany(TermPayment::class);
    }
}
