<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Somebody met at a career-guidance talk — a prospect, not a student here.
 *
 * Deliberately its own table and not `pre_enrolled_students`. These people
 * have not applied to anything: they wrote their name on a sheet because a
 * programme sounded interesting. Putting them in the enrolment tables would
 * put them in enrolment counts, section lists and clearance checks, all of
 * which would be wrong about them. If one of them does enrol later they are
 * entered properly at the desk, and this row stays as the record of where the
 * school first met them.
 *
 * Every field is a free-text answer off a sign-up sheet, so nothing here is
 * validated into a code or a foreign key. `school` is their own school, kept
 * separately from the school this list belongs to: guidance talks draw people
 * from the neighbouring schools too, and whoever rings them later needs to
 * know which one is actually theirs.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('career_guidance_students', function (Blueprint $table) {
            $table->id();

            // The visit this name was collected on. Deleting the school takes
            // its list with it: the names only mean anything as that visit's
            // list, and leaving them orphaned would strand them in a page
            // nobody can reach.
            $table->foreignId('career_guidance_school_id')
                ->constrained('career_guidance_schools')
                ->cascadeOnDelete();

            $table->string('full_name');
            $table->string('grade_level', 60)->nullable();
            $table->string('contact_number', 60)->nullable();
            $table->string('facebook_name')->nullable();
            $table->string('school')->nullable();
            $table->string('interested_program')->nullable();

            $table->timestamps();

            // The list is always read by school, newest first.
            $table->index(['career_guidance_school_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('career_guidance_students');
    }
};
