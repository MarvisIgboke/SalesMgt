<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('bank_accounts')) {
            Schema::create('bank_accounts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->string('code');
                $table->string('name');
                $table->string('account_number')->nullable();
                $table->foreignId('chart_account_id')->constrained('accounts')->cascadeOnDelete();
                $table->decimal('opening_balance', 16, 2)->default(0);
                $table->string('status')->default('active');
                $table->timestamps();

                $table->unique(['business_id', 'code']);
                $table->index(['business_id', 'status'], 'bank_acc_business_status_idx');
            });
        }

        if (! Schema::hasTable('bank_reconciliations')) {
            Schema::create('bank_reconciliations', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('bank_account_id')->constrained()->cascadeOnDelete();
                $table->date('reconciliation_date');
                $table->decimal('statement_balance', 16, 2);
                $table->decimal('system_balance', 16, 2);
                $table->decimal('variance', 16, 2);
                $table->unsignedInteger('matched_count')->default(0);
                $table->unsignedInteger('unmatched_count')->default(0);
                $table->string('notes')->nullable();
                $table->foreignId('reconciled_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['bank_account_id', 'reconciliation_date'], 'bank_rec_account_date_idx');
            });
        }

        if (! Schema::hasTable('bank_statement_lines')) {
            Schema::create('bank_statement_lines', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('bank_account_id')->constrained()->cascadeOnDelete();
                $table->date('statement_date');
                $table->string('description');
                $table->string('reference')->nullable();
                $table->decimal('amount', 16, 2);
                $table->string('status')->default('unmatched');
                $table->foreignId('journal_line_id')->nullable()->constrained('journal_lines')->nullOnDelete();
                $table->foreignId('reconciliation_id')->nullable()->constrained('bank_reconciliations')->nullOnDelete();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['bank_account_id', 'statement_date'], 'bank_stmt_account_date_idx');
                $table->index(['business_id', 'status'], 'bank_stmt_business_status_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('bank_statement_lines');
        Schema::dropIfExists('bank_reconciliations');
        Schema::dropIfExists('bank_accounts');
    }
};
