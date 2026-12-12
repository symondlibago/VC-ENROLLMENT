<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A school the career-guidance team visits.
 *
 * Marketing runs guidance talks at senior high schools and comes back with a
 * sheet of names. The school is the folder those names go in, so the team can
 * ask "who did we meet at Bugo National High School" a year later, which is
 * the question a paper sheet in a drawer cannot answer.
 *
 * Name and address together identify one, because two schools in different
 * towns genuinely share a name — and because that pair, not the name alone,
 * is what stops a double-tap on Save creating the same school twice.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('career_guidance_schools', function (Blueprint $table) {
            $table->id();

            // Lengths are capped rather than the default 255 so the composite
            // unique index below stays inside MySQL's key-length limit.
            $table->string('name', 150);
            // Not nullable: MySQL lets a unique index hold any number of
            // NULLs, which would quietly reopen the duplicate it is there to
            // prevent. An unknown address is the empty string.
            $table->string('address', 255)->default('');

            $table->timestamps();

            $table->unique(['name', 'address']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('career_guidance_schools');
    }
};
