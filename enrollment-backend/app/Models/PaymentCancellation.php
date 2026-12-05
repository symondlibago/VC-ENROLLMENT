<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A voided receipt. See the migration for why it is its own table.
 */
class PaymentCancellation extends Model
{
    use LogsActivity;
    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'void';
    }

    public function activityNoun(): string
    {
        return 'voided receipt';
    }

    public function activityLabel(): string
    {
        $or = $this->or_number ? "O.R. {$this->or_number}" : 'no O.R.';
        $amount = number_format((float) $this->amount, 2);

        return trim("{$or} — PHP {$amount}" . ($this->student_name ? " — {$this->student_name}" : ''));
    }

    /**
     * A void is only ever created, never amended — so the one entry carries
     * the reason, which is the question asked of a missing receipt number.
     */
    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event !== 'created') {
            return null;
        }

        $line = "Cancelled {$this->activityLabel()}";

        if ($this->particulars) {
            $line .= " for {$this->particulars}";
        }

        return $this->reason ? "{$line} — reason: {$this->reason}" : $line;
    }

    protected $fillable = [
        'source',
        'reference',
        'collection_date',
        'or_number',
        'student_name',
        'student_id_number',
        'course_code',
        'particulars',
        'amount',
        'reason',
        'cancelled_by',
    ];

    protected $casts = [
        'collection_date' => 'date:Y-m-d',
        'amount' => 'decimal:2',
    ];

    public function canceller(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by');
    }

    public function scopeOnDate($query, string $date)
    {
        return $query->whereDate('collection_date', $date);
    }
}
