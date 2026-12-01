<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * What the term actually cost, alongside what was paid against it.
 *
 * The balance stops being something the clerk types and becomes something the
 * row states: tuition − paid. One number keyed instead of two, and the three
 * can never disagree with each other.
 *
 * The rows already typed up are not guesses — tuition is exactly what was paid
 * plus what was still owed, so the backfill recovers it precisely and the new
 * invariant holds for every row in the table from the moment it lands.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('historical_term_payments', function (Blueprint $table) {
            $table->decimal('tuition_fee', 12, 2)->default(0)->after('semester');
        });

        DB::table('historical_term_payments')->update([
            'tuition_fee' => DB::raw('paid_amount + balance'),
        ]);
    }

    public function down(): void
    {
        Schema::table('historical_term_payments', function (Blueprint $table) {
            $table->dropColumn('tuition_fee');
        });
    }
};
