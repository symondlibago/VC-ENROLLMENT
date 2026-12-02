<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One charge taken at the counter. See the migration for the shape.
 */
class OtherCollection extends Model
{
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
