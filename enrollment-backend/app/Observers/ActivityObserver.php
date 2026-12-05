<?php

namespace App\Observers;

use App\Models\ActivityLog;
use Illuminate\Database\Eloquent\Model;

/**
 * The one observer behind every model that uses `LogsActivity`.
 *
 * Shared rather than written per model so that the rules about what counts as
 * an event — and what is too trivial to record — are decided once. In
 * particular an update that moved nothing the model cares about writes no row
 * at all, which is what stops a save-on-every-page-view pattern from filling
 * the table with entries that say nothing.
 */
class ActivityObserver
{
    public function created(Model $model): void
    {
        $this->write($model, 'created');
    }

    public function updated(Model $model): void
    {
        $this->write($model, 'updated');
    }

    public function deleted(Model $model): void
    {
        $this->write($model, 'deleted');
    }

    private function write(Model $model, string $event): void
    {
        if (!in_array($event, $model->activityEvents(), true)) {
            return;
        }

        $changes = $this->diff($model, $event);

        // Something was saved but nothing watched actually moved — a touch, a
        // re-save of identical values, a timestamp bump. Not an event.
        if ($event === 'updated' && $changes === []) {
            return;
        }

        if (!$model->shouldLogActivity($event, $changes)) {
            return;
        }

        ActivityLog::record(
            action: $model->activityAction($event, $changes) ?? $model->activityType() . '.' . $event,
            subject: $model,
            summary: $model->activitySummary($event, $changes) ?? $this->summarise($model, $event),
            changes: $changes,
        );
    }

    /**
     * What moved, as {field: [before, after]}.
     *
     * A creation reads as "nothing became this", a deletion as "this became
     * nothing", and both are limited to the fields the model nominated. The
     * deletion case is the one that has to carry values: once the row is
     * gone, the entry is the only remaining record of what was removed.
     */
    private function diff(Model $model, string $event): array
    {
        $fields = $model->activityFields();
        $out = [];

        if ($event === 'created') {
            foreach ($fields as $field) {
                $value = $model->getAttribute($field);
                if ($value !== null && $value !== '') {
                    $out[$field] = [null, $value];
                }
            }

            return $out;
        }

        if ($event === 'deleted') {
            foreach ($fields as $field) {
                $value = $model->getAttribute($field);
                if ($value !== null && $value !== '') {
                    $out[$field] = [$value, null];
                }
            }

            return $out;
        }

        // `updated` fires after the changes are synced but before the
        // originals are, so both sides of the comparison are still readable.
        foreach ($model->getChanges() as $field => $after) {
            if (!in_array($field, $fields, true)) {
                continue;
            }

            $before = $model->getOriginal($field);

            if (!self::moved($before, $after)) {
                continue;
            }

            $out[$field] = [$before, $after];
        }

        return $out;
    }

    /**
     * Did the value actually change, as opposed to merely being rewritten?
     *
     * A decimal column holds 20366.00 and the browser posts back 20366. Those
     * are the same amount, but Eloquent compares them as strings, decides the
     * model is dirty, and reports a change. Left alone that fills the history
     * with entries reading "total 20,366.00 to 20,366.00" — noise that is
     * worse than useless, because it makes a page of real events look like
     * somebody has been fiddling with the money.
     *
     * So amounts are compared as numbers. Everything else is compared as it
     * is, where a difference in text is a difference worth recording.
     */
    private static function moved($before, $after): bool
    {
        if ($before === $after) {
            return false;
        }

        if ($before === null || $after === null) {
            return true;
        }

        if (is_numeric($before) && is_numeric($after)) {
            return abs((float) $before - (float) $after) > 0.0000001;
        }

        return true;
    }

    private function summarise(Model $model, string $event): string
    {
        $verb = match ($event) {
            'created' => 'Added',
            'deleted' => 'Removed',
            default => 'Updated',
        };

        return trim("{$verb} {$model->activityNoun()} {$model->activityLabel()}");
    }
}
