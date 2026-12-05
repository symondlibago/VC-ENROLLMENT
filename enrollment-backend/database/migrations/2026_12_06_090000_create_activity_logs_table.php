<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The system's audit trail: one row per thing that happened.
 *
 * Three decisions in here are what keep it from growing into a problem.
 *
 * The row is narrow and flat. The actor's name and role and the subject's
 * label are copied in at write time rather than joined at read time, so a
 * page of the log is one query against one table with no joins, and an entry
 * still reads years later after the account was closed, the student's name
 * changed, or the receipt it refers to was voided and deleted. An audit trail
 * whose entries stop making sense once the underlying record moves is not an
 * audit trail.
 *
 * `changes` holds only the fields that actually changed, never a copy of the
 * record. A corrected contact number is forty bytes, not a four-kilobyte
 * snapshot of a student. This is the whole difference between a log that
 * costs megabytes a year and one that costs gigabytes.
 *
 * There is no `updated_at`, because a log entry is never edited. The absence
 * of the column is the guarantee.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('activity_logs', function (Blueprint $table) {
            $table->id();

            // Who. Nulled rather than deleted when the account goes, so the
            // entry survives; the name and role beside it are the record.
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_name', 120)->nullable();
            $table->string('actor_role', 40)->nullable();

            // What, as a dotted name: student.enrolled, payment.cancelled.
            // The part before the dot is the filter the reader thinks in.
            $table->string('action', 60);

            // What it happened to. A short alias ('student'), not a class
            // name, so renaming a PHP class cannot orphan the history.
            $table->string('subject_type', 40)->nullable();
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->string('subject_label', 180)->nullable();

            // One sentence a non-technical reader understands on its own.
            $table->string('summary', 255);

            // {field: [before, after]} — changed fields only, never a copy.
            $table->json('changes')->nullable();

            $table->string('ip', 45)->nullable();
            $table->timestamp('created_at')->nullable();
        });

        // The feed reads newest-first off the primary key, so these cover the
        // three questions asked of it: what happened to this student, what did
        // this person do, and show me only payments.
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->index('created_at', 'activity_logs_created_at_idx');
            $table->index(['subject_type', 'subject_id', 'id'], 'activity_logs_subject_idx');
            $table->index(['actor_id', 'id'], 'activity_logs_actor_idx');
            $table->index(['action', 'id'], 'activity_logs_action_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activity_logs');
    }
};
