<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When somebody from the team actually got hold of this person.
 *
 * A time and not a yes/no flag. The list exists to be worked through, and the
 * question after "did we ring them" is always "when" — a name last called in
 * March is not in the same state as one called yesterday, and a flag cannot
 * tell the two apart. Null means nobody has reached them yet.
 *
 * Who made the call is not stored here: the activity log already records the
 * account behind every change, so a second copy would only be one more thing
 * able to disagree with it.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('career_guidance_students', function (Blueprint $table) {
            $table->timestamp('contacted_at')->nullable()->after('interested_program');
            // The list is filtered on this the moment there is more than a
            // page of it.
            //
            // Named explicitly: the name Laravel would generate from these
            // two long columns comes to 69 characters, and MySQL refuses any
            // identifier over 64.
            $table->index(['career_guidance_school_id', 'contacted_at'], 'cg_students_school_contacted_index');
        });
    }

    public function down(): void
    {
        Schema::table('career_guidance_students', function (Blueprint $table) {
            $table->dropIndex('cg_students_school_contacted_index');
            $table->dropColumn('contacted_at');
        });
    }
};
