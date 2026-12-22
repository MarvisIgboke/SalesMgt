<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('stock_adjustments')) {
            return;
        }

        Schema::table('stock_adjustments', function (Blueprint $table) {
            if (! Schema::hasColumn('stock_adjustments', 'vault')) {
                $table->string('vault')->nullable()->after('branch_id');
            }
            if (! Schema::hasColumn('stock_adjustments', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->constrained('stock_batches')->nullOnDelete()->after('variant_id');
            }
        });

        DB::table('stock_adjustments')->whereNull('vault')->update(['vault' => 'pos_sale']);
    }

    public function down(): void
    {
        if (Schema::hasTable('stock_adjustments')) {
            Schema::table('stock_adjustments', function (Blueprint $table) {
                $table->dropColumn(['vault', 'batch_id']);
            });
        }
    }
};
