<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('accounting_budgets')) {
            Schema::create('accounting_budgets', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('period');
                $table->foreignId('account_id')->constrained('accounts')->cascadeOnDelete();
                $table->decimal('amount', 16, 2);
                $table->string('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->unique(['business_id', 'period', 'account_id'], 'budget_business_period_account_unique');
                $table->index(['business_id', 'period'], 'budget_business_period_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('accounting_budgets');
    }
};
