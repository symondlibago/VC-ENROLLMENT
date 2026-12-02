<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The counter price list — what a COR, a COE or a photocopy costs.
 *
 * A table rather than a list in the page's code, because these prices change
 * and a price change should not be a deployment. The cashier picks a line and
 * the price fills itself in, but stays editable on the receipt: the price list
 * is what things normally cost, not a rule about what was actually charged.
 *
 * The charged label is copied onto every collection row, so renaming or
 * retiring a line here never rewrites what a receipt from last year said.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('collection_fee_types', function (Blueprint $table) {
            $table->id();

            $table->string('code', 40)->unique();
            $table->string('label');
            $table->decimal('unit_price', 12, 2)->default(0);
            // "page", "copy", "piece" — shown beside the quantity so the
            // cashier is counting the right thing. Null means a flat charge.
            $table->string('unit', 20)->nullable();

            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->boolean('is_active')->default(true);

            $table->timestamps();
        });

        $now = now();
        $defaults = [
            ['code' => 'COR', 'label' => 'Certificate of Registration (COR)', 'unit_price' => 50, 'unit' => null],
            ['code' => 'COE', 'label' => 'Certificate of Enrollment (COE)', 'unit_price' => 100, 'unit' => null],
            ['code' => 'PRINT_SHORT', 'label' => 'Print / Photocopy — Short (A4)', 'unit_price' => 3, 'unit' => 'page'],
            ['code' => 'PRINT_LONG', 'label' => 'Print / Photocopy — Long', 'unit_price' => 4, 'unit' => 'page'],
            ['code' => 'PRINT_COLORED', 'label' => 'Print / Photocopy — Colored', 'unit_price' => 6, 'unit' => 'page'],
        ];

        $rows = [];
        foreach ($defaults as $i => $row) {
            $rows[] = $row + [
                'sort_order' => ($i + 1) * 10,
                'is_active' => true,
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        DB::table('collection_fee_types')->insert($rows);
    }

    public function down(): void
    {
        Schema::dropIfExists('collection_fee_types');
    }
};
