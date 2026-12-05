<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One charge taken at the counter. See the migration for the shape.
 */
class OtherCollection extends Model
{
    use LogsActivity;
    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'other_collection';
    }

    public function activityNoun(): string
    {
        return 'counter collection';
    }

    public function activityLabel(): string
    {
        $or = $this->or_number ? "O.R. {$this->or_number}" : 'no O.R.';
        $amount = number_format((float) $this->amount, 2);

        return trim("{$or} — PHP {$amount}" . ($this->student_name ? " — {$this->student_name}" : ''));
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        $what = $this->particulars ? " for {$this->particulars}" : '';

        return match ($event) {
            'created' => "Collected {$this->activityLabel()}{$what}",
            'deleted' => "Reversed {$this->activityLabel()}{$what}",
            default => null,
        };
    }

    protected $fillable = [
        'pre_enrolled_student_id',
        'student_name',
        'student_id_number',
        'course',
        'or_number',
        'collection_date',
        'collection_fee_type_id',
        'particulars',
        'quantity',
        'unit_price',
        'amount',
        'remarks',
        'recorded_by',
    ];

    protected $casts = [
        // Y-m-d, not a full timestamp: this is a calendar day, and serialising
        // it as "2026-12-02T00:00:00.000000Z" invites every consumer to parse
        // a time that does not exist and shift the day in its own timezone.
        'collection_date' => 'date:Y-m-d',
        'quantity' => 'integer',
        'unit_price' => 'decimal:2',
        'amount' => 'decimal:2',
    ];

    public function student(): BelongsTo
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }

    public function feeType(): BelongsTo
    {
        return $this->belongsTo(CollectionFeeType::class, 'collection_fee_type_id');
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }

    public function scopeOnDate($query, ?string $date)
    {
        return $query->when($date, fn ($q) => $q->whereDate('collection_date', $date));
    }

    /** Between two days inclusive; either end may be left open. */
    public function scopeBetween($query, ?string $from, ?string $to)
    {
        return $query
            ->when($from, fn ($q) => $q->whereDate('collection_date', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('collection_date', '<=', $to));
    }

    public function scopeSearch($query, ?string $term)
    {
        $term = trim((string) $term);
        if ($term === '') {
            return $query;
        }

        return $query->where(function ($q) use ($term) {
            $q->where('student_name', 'like', "%{$term}%")
                ->orWhere('student_id_number', 'like', "%{$term}%")
                ->orWhere('or_number', 'like', "%{$term}%")
                ->orWhere('particulars', 'like', "%{$term}%");
        });
    }
}
