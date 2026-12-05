<?php

namespace App\Models\Concerns;

use App\Observers\ActivityObserver;
use Illuminate\Support\Str;

/**
 * Put `use LogsActivity;` on a model and it starts keeping a history.
 *
 * The point of doing it this way rather than calling a logger from each
 * controller is that there is usually more than one way into a record — a
 * student's course can be set at enrolment, changed by a shiftee request, or
 * corrected by hand on the student page — and a log fitted at the controller
 * only ever catches the path somebody remembered. Fitted at the model, every
 * path through the system is caught by construction, including paths written
 * later by somebody who has never heard of this file.
 *
 * Everything below has a working default, so adding history to a model is one
 * line. Override only what reads badly: `activityLabel()` is almost always
 * worth writing, because it is what the reader sees.
 */
trait LogsActivity
{
    /** Called once per model class by Eloquent's trait booting. */
    public static function bootLogsActivity(): void
    {
        static::observe(ActivityObserver::class);
    }

    /**
     * Short stable alias used in `subject_type` and in action names.
     *
     * Deliberately not the class name: history already written must not stop
     * matching because a class was renamed or moved to another namespace.
     */
    public function activityType(): string
    {
        return Str::snake(class_basename(static::class));
    }

    /** The word for this thing in a sentence: "Added student …". */
    public function activityNoun(): string
    {
        return str_replace('_', ' ', $this->activityType());
    }

    /**
     * How this record is named to a reader.
     *
     * Snapshotted into the entry at write time, so it stays meaningful after
     * the record is renamed or deleted.
     */
    public function activityLabel(): string
    {
        foreach (['name', 'title', 'code', 'request_number', 'or_number'] as $field) {
            if (!empty($this->{$field})) {
                return (string) $this->{$field};
            }
        }

        return '#' . $this->getKey();
    }

    /** Which fields are worth a line in the history. */
    public function activityFields(): array
    {
        return $this->getFillable();
    }

    /** Which lifecycle events to keep. Narrow this on high-volume models. */
    public function activityEvents(): array
    {
        return ['created', 'updated', 'deleted'];
    }

    /**
     * Refine the action name for a state change worth its own filter, e.g.
     * naming an enrolment `student.enrolled` rather than `student.updated`.
     * Return null to accept the default.
     */
    public function activityAction(string $event, array $changes): ?string
    {
        return null;
    }

    /** Refine the one-line summary. Return null to accept the default. */
    public function activitySummary(string $event, array $changes): ?string
    {
        return null;
    }

    /**
     * A last veto, for a record whose own contents decide whether anything
     * actually happened — a row created with nothing in it, say. The observer
     * already drops updates that moved nothing; this is for the cases only
     * the model can judge.
     */
    public function shouldLogActivity(string $event, array $changes): bool
    {
        return true;
    }
}
