<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/** One signature line on one student's clearance. */
class ClearanceItem extends Model
{
    use LogsActivity;

    protected $fillable = [
        'clearance_id',
        'clearance_role_id',
        'status',
        'approved_by',
        'approved_at',
        'on_behalf',
        'remarks',
    ];

    protected $casts = [
        'approved_at' => 'datetime',
        'on_behalf' => 'boolean',
    ];

    /* ------------------------------------------------------- activity history */

    /**
     * Signatures only.
     *
     * These rows are the single biggest table in the system (twelve thousand
     * and counting) because every enrolling student is provisioned a blank
     * line for every signatory. Logging that provisioning would be the one
     * change most likely to turn this feature into a storage problem, and it
     * would record nothing: the event worth keeping is somebody *signing*,
     * which is always an update to a line that already exists.
     */
    public function activityEvents(): array
    {
        return ['updated'];
    }

    public function activityFields(): array
    {
        return ['status', 'approved_by', 'on_behalf', 'remarks'];
    }

    public function activityType(): string
    {
        return 'clearance';
    }

    public function activityLabel(): string
    {
        $name = trim((string) $this->clearance?->student?->full_name, ' ,');
        $desk = $this->role?->name;

        return trim(($name ?: '#' . $this->getKey()) . ($desk ? " — {$desk}" : ''));
    }

    public function activityAction(string $event, array $changes): ?string
    {
        if (!isset($changes['status'])) {
            return null;
        }

        $status = Str::slug((string) ($changes['status'][1] ?? ''), '_');

        return $status ? "clearance.{$status}" : null;
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if (!isset($changes['status'])) {
            return null;
        }

        [$from, $to] = $changes['status'];
        $desk = $this->role?->name ?: 'clearance';
        $name = trim((string) $this->clearance?->student?->full_name, ' ,');

        $line = $to === 'approved'
            ? "{$desk} cleared {$name}"
            : "{$desk} set {$name}'s clearance from {$from} to {$to}";

        return $this->on_behalf ? "{$line} (signed on behalf)" : $line;
    }

    public function clearance(): BelongsTo
    {
        return $this->belongsTo(Clearance::class);
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(ClearanceRole::class, 'clearance_role_id');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function scopePending($query)
    {
        return $query->where('status', 'pending');
    }

    public function isApproved(): bool
    {
        return $this->status === 'approved';
    }
}
