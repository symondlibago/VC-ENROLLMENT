<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The deposit slip for one day's collections.
 *
 * See the migration for why this is a row rather than a field on the export.
 */
class DailyDeposit extends Model
{
    use LogsActivity;
    protected $fillable = [
        'collection_date',
        'amount_deposited',
        'deposited_date',
        'recorded_by',
    ];

    protected $casts = [
        'collection_date' => 'date',
        'deposited_date' => 'date',
        'amount_deposited' => 'decimal:2',
    ];

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }
}
