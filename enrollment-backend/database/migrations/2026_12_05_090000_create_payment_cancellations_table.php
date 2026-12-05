<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Receipts that were written and then voided.
 *
 * A cancelled payment cannot simply be deleted. The O.R. numbers run in a
 * sequence that the school president reads down, and a number that is in the
 * book but not in the system is the one thing nobody can explain a year later.
 * So the receipt keeps its place in the day's list, marked CANCELLED, counting
 * nothing.
 *
 * One table for every kind of collection rather than a `cancelled_at` column
 * on each of the seven tables that take money. Two reasons. The money stops
 * counting everywhere at once, because the live row is reverted or removed and
 * nothing downstream has to learn a new rule — a cancelled term payment stops
 * reducing a balance because the installment is gone, not because every
 * balance calculation in the system remembered to check a flag. And the
 * receipt survives that removal: everything the day's report needs is copied
 * here, so the line still reads correctly when the row it came from is gone.
 *
 * Adding an eighth kind of collection later means one entry in a map, not
 * another migration.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_cancellations', function (Blueprint $table) {
            $table->id();

            // Which table it came from, and the day's row it was: "inc-204",
            // "other-17" — the same reference the collections report uses.
            $table->string('source', 20);
            $table->string('reference', 60);

            // The receipt as it stood, copied so the line survives the revert.
            $table->date('collection_date');
            $table->string('or_number')->nullable();
            $table->string('student_name');
            $table->string('student_id_number')->nullable();
            $table->string('course_code')->nullable();
            $table->string('particulars');
            $table->decimal('amount', 12, 2)->default(0);

            // Required: "cancelled" with no reason is the question the
            // president would ask next anyway.
            $table->string('reason');
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();

            // A double-click cannot void the same receipt twice.
            $table->unique(['source', 'reference'], 'pc_source_ref');
            $table->index('collection_date', 'pc_date_index');
            $table->index('or_number', 'pc_or_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_cancellations');
    }
};
