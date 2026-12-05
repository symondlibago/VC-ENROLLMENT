<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;

/** A school year the registrar can enrol into, e.g. "2026-2027". */
class SchoolYear extends Model
{
    use LogsActivity;
    protected $fillable = ['name', 'is_active'];

    protected $casts = ['is_active' => 'boolean'];

    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'school_year';
    }

    public function activityNoun(): string
    {
        return 'school year';
    }

    /**
     * Opening a term changes what every other page in the system considers
     * "current", so it is named rather than filed as an ordinary edit.
     */
    public function activityAction(string $event, array $changes): ?string
    {
        return $event === 'updated' && isset($changes['is_active'])
            ? 'school_year.switched'
            : null;
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event === 'updated' && isset($changes['is_active'])) {
            return $this->is_active
                ? "Opened school year {$this->name} as the active term"
                : "Closed school year {$this->name}";
        }

        return null;
    }

    public function scopeActive($query)
    {
        return $query->where('is_active', true);
    }

    /** Newest first — "2027-2028" sorts above "2026-2027" as a string. */
    public function scopeNewestFirst($query)
    {
        return $query->orderByDesc('name');
    }
}
