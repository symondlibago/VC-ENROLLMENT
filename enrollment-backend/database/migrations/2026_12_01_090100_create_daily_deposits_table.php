<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * What was banked for a day's collections, and when.
 *
 * The day's takings are already in the system — these two figures are not, and
 * they are what the deposit slip is reconciled against. Kept as a row per day
 * rather than as something typed into the export each time, so the number
 * survives the export, the same report twice gives the same answer, and a
 * short deposit is still visible a month later.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('daily_deposits', function (Blueprint $table) {
            $table->id();

            // One deposit record per collection day — the natural key.
            $table->date('collection_date')->unique();

            $table->decimal('amount_deposited', 12, 2)->default(0);
            // Money collected on a Saturday is banked on the Monday: the day it
            // reached the bank is its own fact, not the collection date.
            $table->date('deposited_date')->nullable();

            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('daily_deposits');
    }
};
