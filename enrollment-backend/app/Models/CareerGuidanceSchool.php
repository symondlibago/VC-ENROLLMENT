<?php

namespace App\Models;

use App\Models\Concerns\LogsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A school the career-guidance team visits. See the migration for why the
 * name and the address together identify one.
 */
class CareerGuidanceSchool extends Model
{
    use LogsActivity;

    protected $fillable = ['name', 'address'];

    public function students(): HasMany
    {
        return $this->hasMany(CareerGuidanceStudent::class, 'career_guidance_school_id');
    }
}
