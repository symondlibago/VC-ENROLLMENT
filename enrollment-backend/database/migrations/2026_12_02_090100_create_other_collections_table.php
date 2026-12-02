<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Money taken at the counter that belongs to no other table.
 *
 * A COR reprint, a COE, a few photocopies, and whatever else somebody pays for
 * at the window. Term payments, INC clearances, credentials, fabric and ID
 * cards each have their own table because each is a piece of work the system
 * tracks; these are just charges, and until now there was nowhere to put them
 * — so the day's drawer never matched the day's records.
 *
 * One row per charge, not per receipt. A student paying for a COR and four
 * long pages is two rows sharing an O.R. number, which is how the cashier
 * writes it and how INC receipts already work. Daily Collections folds the
 * rows of a receipt back together for display.
 *
 * The student may not be in the system at all — an alumnus wanting a COE from
 * 2014 — so `pre_enrolled_student_id` is nullable and the name is always
 * stored. A linked row keeps its own copy too: the receipt said what it said.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('other_collections', function (Blueprint $table) {
            $table->id();

            $table->foreignId('pre_enrolled_student_id')->nullable()
                ->constrained('pre_enrolled_students')->nullOnDelete();
            $table->string('student_name');
            $table->string('student_id_number')->nullable();
            $table->string('course')->nullable();

            $table->string('or_number');
            $table->date('collection_date');

            // Null for an "Others" charge typed in free text. The label is
            // stored either way, so the receipt reads the same in five years.
            $table->foreignId('collection_fee_type_id')->nullable()
                ->constrained('collection_fee_types')->nullOnDelete();
            $table->string('particulars');

            $table->unsignedInteger('quantity')->default(1);
            $table->decimal('unit_price', 12, 2)->default(0);
            // quantity × unit_price, written by the server. Stored rather than
            // derived on read so a later price edit cannot restate a receipt.
            $table->decimal('amount', 12, 2)->default(0);

            $table->string('remarks')->nullable();
            $table->foreignId('recorded_by')->nullable()->constrained('users')->nullOnDelete();

            $table->timestamps();

            // The three ways this is read: a day at a time, by receipt, by name
            $table->index('collection_date', 'oc_date_index');
            $table->index('or_number', 'oc_or_index');
            $table->index('student_name', 'oc_name_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('other_collections');
    }
};
