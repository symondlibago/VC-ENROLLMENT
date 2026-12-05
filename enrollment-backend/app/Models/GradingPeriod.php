<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class GradingPeriod extends Model
{
    use LogsActivity;
    use HasFactory;

    /**
     * The attributes that are mass assignable.
     *
     * @var array<int, string>
     */
    protected $fillable = [
        'name',
        'start_date',
        'end_date',
    ];

    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'grading_period';
    }

    public function activityNoun(): string
    {
        return 'submission window';
    }

    public function activityLabel(): string
    {
        return ucwords(str_replace('_', ' ', (string) $this->name)) ?: '#' . $this->getKey();
    }

    /**
     * Spelled out as a window rather than as two separate field changes.
     *
     * These dates decide when marks may be entered and when enrolment is
     * open, so the useful question afterwards is "what was the window set
     * to", not "which of the two ends was dragged".
     */
    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event !== 'updated') {
            return null;
        }

        $day = fn ($value) => $value
            ? date('j M Y', strtotime((string) $value))
            : 'open-ended';

        $from = $day($changes['start_date'][0] ?? $this->start_date);
        $to = $day($changes['end_date'][0] ?? $this->end_date);

        return "{$this->activityLabel()} window moved from {$from} – {$to}"
            . " to {$day($this->start_date)} – {$day($this->end_date)}";
    }
}
