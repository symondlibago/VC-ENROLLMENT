<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Somebody met at a career-guidance talk. See the migration for why these
 * people are not in the enrolment tables.
 */
class CareerGuidanceStudent extends Model
{
    use LogsActivity;

    /**
     * `contacted_at` is deliberately absent: it is set by the one endpoint
     * that marks somebody as reached, never carried along by an edit of their
     * details. Leaving it out means a request cannot smuggle it in through
     * the ordinary form.
     */
    protected $fillable = [
        'career_guidance_school_id',
        'full_name',
        'grade_level',
        'contact_number',
        'facebook_name',
        'school',
        'interested_program',
    ];

    protected $casts = [
        'contacted_at' => 'datetime',
    ];

    public function school(): BelongsTo
    {
        return $this->belongsTo(CareerGuidanceSchool::class, 'career_guidance_school_id');
    }

    /**
     * The person's name, which the trait's default would otherwise miss: it
     * looks for `name`, and this column is `full_name`.
     */
    public function activityLabel(): string
    {
        return (string) ($this->full_name ?: "#{$this->id}");
    }

    /** "Career guidance contact": they are not a student of this school. */
    public function activityNoun(): string
    {
        return 'career guidance contact';
    }
}
