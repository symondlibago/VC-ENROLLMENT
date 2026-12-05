<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * The audit trail, and the one door everything is written through.
 *
 * Every entry in the system comes through `record()`, whether it was raised
 * automatically by a model observer or named explicitly by a controller. That
 * is deliberate: the sanitising, the truncation and the actor lookup live in
 * one place, so a new call site cannot accidentally write a secret into the
 * log or a two-kilobyte string into a 255-character column.
 *
 * `record()` never throws. A failed audit write must not stop a student from
 * enrolling or a cashier from issuing a receipt — the business action is the
 * thing that matters, and losing one log entry is a smaller harm than
 * refusing the work. Failures go to the application log instead, so they are
 * quiet but not silent.
 */
class ActivityLog extends Model
{
    use MassPrunable;

    /** A log entry is never edited, so there is nothing to timestamp. */
    public const UPDATED_AT = null;

    protected $fillable = [
        'actor_id', 'actor_name', 'actor_role',
        'action', 'subject_type', 'subject_id', 'subject_label',
        'summary', 'changes', 'ip',
    ];

    protected $casts = [
        'changes' => 'array',
        'created_at' => 'datetime',
    ];

    /**
     * Never written to the log, wherever they are passed from.
     *
     * Credentials for obvious reasons. The timestamp columns because "changed
     * updated_at" is not information, and a diff full of them buries the one
     * field the reader is looking for.
     */
    private const NEVER_LOG = [
        'password', 'password_confirmation', 'secondary_pin', 'remember_token',
        'api_token', 'two_factor_secret', 'two_factor_recovery_codes',
        'created_at', 'updated_at', 'deleted_at',
    ];

    /** Long free text is cut here; a diff is for seeing what moved, not for storage. */
    private const MAX_VALUE = 300;

    /**
     * Append-only, enforced in code and not merely by convention.
     *
     * An audit trail that can be quietly edited is worth less than no audit
     * trail at all, because it still looks authoritative. Nothing in the
     * system can alter or remove an entry once written — there is no endpoint
     * for it, and these two guards mean a stray `->save()` or `->delete()`
     * anywhere in the codebase is refused rather than obeyed.
     *
     * Pruning still works: it deletes through the query builder, which does
     * not raise model events, and it is the only writer allowed to remove a
     * row.
     */
    protected static function booted(): void
    {
        static::updating(fn () => false);
        static::deleting(fn () => false);
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    /**
     * Write one entry.
     *
     * @param  string       $action   Dotted name, e.g. 'payment.cancelled'.
     * @param  Model|null   $subject  What it happened to, if anything.
     * @param  string|null  $summary  One sentence; falls back to the action.
     * @param  array        $changes  {field: [before, after]} — changed only.
     * @param  User|null    $actor    Only where the acting user is known but
     *                                not yet signed in — the moment a PIN is
     *                                accepted, for instance. Everywhere else
     *                                this is left alone and resolved from the
     *                                session, so no call site can attribute
     *                                an action to somebody who did not do it.
     */
    public static function record(
        string $action,
        ?Model $subject = null,
        ?string $summary = null,
        array $changes = [],
        ?string $label = null,
        ?User $actor = null,
    ): void {
        try {
            $actor ??= Auth::user();
            $clean = self::sanitise($changes);

            self::create([
                'actor_id' => $actor?->getKey(),
                'actor_name' => $actor?->name ?? 'System',
                'actor_role' => $actor?->role,
                'action' => Str::limit($action, 60, ''),
                'subject_type' => $subject ? self::typeOf($subject) : null,
                'subject_id' => $subject?->getKey(),
                'subject_label' => Str::limit($label ?? self::labelOf($subject), 180, ''),
                'summary' => Str::limit($summary ?: $action, 255, ''),
                'changes' => $clean === [] ? null : $clean,
                'ip' => app()->runningInConsole() ? null : request()->ip(),
            ]);
        } catch (\Throwable $e) {
            // The work already happened. Losing the note about it is the
            // lesser failure, so it is reported and swallowed.
            Log::warning('Activity log write failed', [
                'action' => $action,
                'error' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Drop what must never be stored, and cut what is too long to be useful.
     *
     * Values are stringified on the way in. A diff is read by a person, and
     * "1" against "true" is a distinction that only matters to the database.
     */
    private static function sanitise(array $changes): array
    {
        $out = [];

        foreach ($changes as $field => $pair) {
            if (in_array($field, self::NEVER_LOG, true)) {
                continue;
            }

            [$before, $after] = is_array($pair) && array_key_exists(1, $pair)
                ? [$pair[0] ?? null, $pair[1] ?? null]
                : [null, $pair];

            $out[$field] = [self::scalar($before), self::scalar($after)];
        }

        return $out;
    }

    private static function scalar($value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }

        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d H:i');
        }

        if (is_bool($value)) {
            return $value ? 'yes' : 'no';
        }

        if (is_array($value) || is_object($value)) {
            $value = json_encode($value);
        }

        return Str::limit((string) $value, self::MAX_VALUE, '…');
    }

    /** A model's short alias, so a PHP class rename cannot orphan history. */
    private static function typeOf(Model $subject): string
    {
        return method_exists($subject, 'activityType')
            ? $subject->activityType()
            : Str::snake(class_basename($subject));
    }

    private static function labelOf(?Model $subject): ?string
    {
        if (!$subject) {
            return null;
        }

        return method_exists($subject, 'activityLabel')
            ? $subject->activityLabel()
            : class_basename($subject) . ' #' . $subject->getKey();
    }

    /* ---------------------------------------------------------------- reading */

    /**
     * Newest first, off the primary key rather than an offset.
     *
     * Keyset paging stays the same speed on the millionth row as on the
     * fiftieth, where `OFFSET 20000` has to count twenty thousand rows it
     * then throws away. It also cannot skip or repeat an entry when something
     * is written while the reader is partway down the list.
     */
    public function scopeBefore(Builder $query, $cursor): Builder
    {
        return $cursor ? $query->where('id', '<', (int) $cursor) : $query;
    }

    public function scopeSubject(Builder $query, ?string $type, $id = null): Builder
    {
        return $query
            ->when($type, fn ($q) => $q->where('subject_type', $type))
            ->when($id, fn ($q) => $q->where('subject_id', $id));
    }

    /** 'payment' matches every payment.* action; 'payment.cancelled' matches one. */
    public function scopeCategory(Builder $query, ?string $action): Builder
    {
        if (!$action) {
            return $query;
        }

        return str_contains($action, '.')
            ? $query->where('action', $action)
            : $query->where('action', 'like', $action . '.%');
    }

    public function scopeBetweenDates(Builder $query, ?string $from, ?string $to): Builder
    {
        return $query
            ->when($from, fn ($q) => $q->where('created_at', '>=', Carbon::parse($from)->startOfDay()))
            ->when($to, fn ($q) => $q->where('created_at', '<=', Carbon::parse($to)->endOfDay()));
    }

    /**
     * Searches only the two snapshot columns, which is why they are snapshots.
     * Looking for a student by name costs no join and finds entries whose
     * student record has since been renamed or removed.
     */
    public function scopeSearch(Builder $query, ?string $term): Builder
    {
        $term = trim((string) $term);

        if ($term === '') {
            return $query;
        }

        return $query->where(function ($q) use ($term) {
            $q->where('subject_label', 'like', "%{$term}%")
                ->orWhere('summary', 'like', "%{$term}%")
                ->orWhere('actor_name', 'like', "%{$term}%");
        });
    }

    /* ---------------------------------------------------------------- pruning */

    /**
     * Only sign-ins are ever thrown away, after a year.
     *
     * Everything else is the audit trail and is kept: at a few megabytes a
     * year, deleting it would save nothing worth the loss. Sign-ins are the
     * one action that is high-volume and low-value once it is a year stale —
     * and because the table is append-only, pruning is the only writer that
     * ever deletes from it.
     *
     * Run by `php artisan model:prune`; nothing breaks if it never runs.
     */
    public function prunable(): Builder
    {
        return static::query()
            ->where('action', 'like', 'auth.%')
            ->where('created_at', '<', now()->subYear());
    }
}
