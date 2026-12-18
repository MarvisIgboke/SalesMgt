<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('petty_cash_accounts')) {
            Schema::create('petty_cash_accounts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->string('code');
                $table->string('name');
                $table->foreignId('custodian_id')->nullable()->constrained('users')->nullOnDelete();
                $table->decimal('opening_balance', 16, 2)->default(0);
                $table->decimal('float_limit', 16, 2)->nullable();
                $table->string('status')->default('active');
                $table->timestamps();

                $table->unique(['business_id', 'code']);
                $table->index(['business_id', 'status']);
            });
        }

        if (! Schema::hasTable('petty_cash_transactions')) {
            Schema::create('petty_cash_transactions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('petty_cash_account_id')->constrained()->cascadeOnDelete();
                $table->string('reference')->unique();
                $table->string('type');
                $table->date('transaction_date');
                $table->decimal('amount', 16, 2);
                $table->string('category')->nullable();
                $table->string('payee')->nullable();
                $table->string('description')->nullable();
                $table->string('receipt_path')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['petty_cash_account_id', 'transaction_date'], 'pc_txn_account_date_idx');
                $table->index(['business_id', 'type'], 'pc_txn_business_type_idx');
            });
        }

        if (! Schema::hasTable('petty_cash_reconciliations')) {
            Schema::create('petty_cash_reconciliations', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('petty_cash_account_id')->constrained()->cascadeOnDelete();
                $table->date('reconciliation_date');
                $table->decimal('counted_amount', 16, 2);
                $table->decimal('system_amount', 16, 2);
                $table->decimal('variance', 16, 2);
                $table->string('notes')->nullable();
                $table->foreignId('reconciled_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['petty_cash_account_id', 'reconciliation_date'], 'pc_rec_account_date_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('petty_cash_reconciliations');
        Schema::dropIfExists('petty_cash_transactions');
        Schema::dropIfExists('petty_cash_accounts');
    }
};
