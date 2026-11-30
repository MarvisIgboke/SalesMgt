<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sale_session_stock_counts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sale_session_id')->constrained()->cascadeOnDelete();
            $table->string('reference');
            $table->string('phase', 8); // open | close
            $table->foreignId('department_id')->nullable()->constrained()->nullOnDelete();
            $table->string('department_name')->nullable();
            $table->decimal('system_qty_total', 16, 3)->default(0);
            $table->decimal('counted_qty_total', 16, 3)->default(0);
            $table->decimal('variance_qty_total', 16, 3)->default(0);
            $table->decimal('system_value_total', 16, 2)->default(0);
            $table->decimal('counted_value_total', 16, 2)->default(0);
            $table->decimal('variance_value_total', 16, 2)->default(0);
            $table->unsignedInteger('line_count')->default(0);
            $table->unsignedInteger('discrepancy_count')->default(0);
            $table->decimal('expected_closing_qty', 16, 3)->nullable();
            $table->decimal('variance_vs_expected_qty', 16, 3)->nullable();
            $table->decimal('system_drift_qty', 16, 3)->nullable();
            $table->foreignId('confirmed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('confirmed_at')->nullable();
            $table->timestamp('snapshot_at')->nullable();
            $table->string('notes')->nullable();
            $table->timestamps();

            $table->unique(['business_id', 'reference']);
            $table->unique(['sale_session_id', 'phase']);
            $table->index(['business_id', 'branch_id', 'phase']);
        });

        Schema::create('sale_session_stock_count_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('stock_count_id')->constrained('sale_session_stock_counts')->cascadeOnDelete();
            $table->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
            $table->string('product_name');
            $table->string('sku')->nullable();
            $table->string('unit')->nullable();
            $table->foreignId('department_id')->nullable()->constrained()->nullOnDelete();
            $table->decimal('system_qty', 16, 3)->default(0);
            $table->decimal('counted_qty', 16, 3)->default(0);
            $table->decimal('variance_qty', 16, 3)->default(0);
            $table->decimal('unit_cost', 16, 2)->default(0);
            $table->decimal('system_value', 16, 2)->default(0);
            $table->decimal('counted_value', 16, 2)->default(0);
            $table->decimal('variance_value', 16, 2)->default(0);
            $table->boolean('auto_accepted')->default(false);
            $table->string('note')->nullable();
            $table->timestamps();

            $table->index(['stock_count_id']);
        });

        Schema::table('sale_sessions', function (Blueprint $table) {
            $table->decimal('opening_counted_qty', 16, 3)->nullable();
            $table->decimal('opening_counted_value', 16, 2)->nullable();
            $table->decimal('opening_variance_qty', 16, 3)->nullable();
            $table->decimal('opening_variance_value', 16, 2)->nullable();
            $table->decimal('closing_counted_qty', 16, 3)->nullable();
            $table->decimal('closing_counted_value', 16, 2)->nullable();
            $table->decimal('closing_variance_qty', 16, 3)->nullable();
            $table->decimal('closing_variance_value', 16, 2)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('sale_sessions', function (Blueprint $table) {
            $table->dropColumn([
                'opening_counted_qty', 'opening_counted_value',
                'opening_variance_qty', 'opening_variance_value',
                'closing_counted_qty', 'closing_counted_value',
                'closing_variance_qty', 'closing_variance_value',
            ]);
        });

        Schema::dropIfExists('sale_session_stock_count_lines');
        Schema::dropIfExists('sale_session_stock_counts');
    }
};
