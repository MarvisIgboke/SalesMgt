<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('fixed_assets')) {
            Schema::create('fixed_assets', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->string('asset_code');
                $table->string('name');
                $table->string('category')->nullable();
                $table->foreignId('chart_account_id')->constrained('accounts')->cascadeOnDelete();
                $table->foreignId('accumulated_account_id')->constrained('accounts')->cascadeOnDelete();
                $table->foreignId('expense_account_id')->constrained('accounts')->cascadeOnDelete();
                $table->date('acquisition_date');
                $table->decimal('cost', 16, 2);
                $table->decimal('residual_value', 16, 2)->default(0);
                $table->unsignedInteger('useful_life_months');
                $table->decimal('accumulated_depreciation', 16, 2)->default(0);
                $table->string('status')->default('active');
                $table->date('disposal_date')->nullable();
                $table->decimal('disposal_proceeds', 16, 2)->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['business_id', 'asset_code'], 'fixed_asset_business_code_unique');
                $table->index(['business_id', 'status'], 'fixed_asset_business_status_idx');
            });
        }

        if (! Schema::hasTable('depreciation_runs')) {
            Schema::create('depreciation_runs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('period');
                $table->decimal('total_amount', 16, 2);
                $table->unsignedInteger('asset_count')->default(0);
                $table->string('status')->default('posted');
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['business_id', 'period'], 'depreciation_run_business_period_unique');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('depreciation_runs');
        Schema::dropIfExists('fixed_assets');
    }
};
