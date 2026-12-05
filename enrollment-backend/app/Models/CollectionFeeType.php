<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A line on the counter price list. See the migration for why it is a table.
 */
class CollectionFeeType extends Model
{
    use LogsActivity;
    protected $fillable = ['code', 'label', 'unit_price', 'unit', 'sort_order', 'is_active'];

    protected $casts = [
        'unit_price' => 'decimal:2',
        'is_active' => 'boolean',
    ];

    public function collections(): HasMany
    {
        return $this->hasMany(OtherCollection::class);
    }

    /** What the counter currently offers, in the order it is read out. */
    public function scopeOffered($query)
    {
        return $query->where('is_active', true)->orderBy('sort_order')->orderBy('label');
    }
}
