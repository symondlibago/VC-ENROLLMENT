<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class EnrollmentApproval extends Model
{
    use LogsActivity;
    use HasFactory;

    protected $fillable = [
        'pre_enrolled_student_id',
        'user_id',
        'role',
        'status',
        'remarks',
    ];

    /**
     * The attributes that should be cast.
     *
     * @var array
     */
    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    /**
     * Get the student associated with the approval.
     */
    /* ------------------------------------------------------- activity history */

    public function activityType(): string
    {
        return 'approval';
    }

    /** The approval is about the student, so the student is what it is named for. */
    public function activityLabel(): string
    {
        return trim((string) $this->student?->full_name, ' ,') ?: '#' . $this->getKey();
    }

    /**
     * Named by outcome — approval.approved, approval.rejected — so a reader
     * can pull up every rejection without reading every approval.
     */
    public function activityAction(string $event, array $changes): ?string
    {
        $status = Str::slug((string) $this->status, '_');

        if ($event === 'deleted' || !$status) {
            return null;
        }

        return "approval.{$status}";
    }

    public function activitySummary(string $event, array $changes): ?string
    {
        if ($event === 'deleted') {
            return null;
        }

        $verb = match (strtolower((string) $this->status)) {
            'approved' => 'approved',
            'rejected' => 'rejected',
            'pending' => 'has pending approval for',
            default => 'set ' . $this->status . ' on',
        };

        $line = trim("{$this->role} {$verb} the enrolment of {$this->activityLabel()}");

        return $this->remarks ? "{$line} — {$this->remarks}" : $line;
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(PreEnrolledStudent::class, 'pre_enrolled_student_id');
    }

    /**
     * Get the user who made the approval.
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
