<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('financial_audits', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference');
            $table->string('title');
            $table->date('period_from');
            $table->date('period_to');
            $table->foreignId('auditor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('status')->default('draft');
            $table->json('summary')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->foreignId('finalized_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('finalized_at')->nullable();
            $table->string('cancel_reason')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->unique(['business_id', 'reference']);
            $table->index(['business_id', 'status']);
        });

        Schema::create('financial_audit_lines', function (Blueprint $table) {
            $table->id();
            $table->foreignId('financial_audit_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sale_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('payment_id')->nullable()->constrained()->nullOnDelete();
            $table->string('sale_reference');
            $table->date('sale_date');
            $table->string('customer_name')->nullable();
            $table->string('sales_rep')->nullable();
            $table->string('branch')->nullable();
            $table->decimal('amount', 16, 2);
            $table->string('payment_method')->nullable();
            $table->string('sale_status')->nullable();
            $table->string('payment_status')->nullable();
            $table->string('review_status')->default('pending');
            $table->string('bank_reference')->nullable();
            $table->date('bank_statement_date')->nullable();
            $table->decimal('bank_amount', 16, 2)->nullable();
            $table->text('comment')->nullable();
            $table->string('evidence_path')->nullable();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();

            $table->unique(['financial_audit_id', 'sale_id']);
        });

        Schema::create('financial_audit_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('financial_audit_line_id')->constrained()->cascadeOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('previous_status')->nullable();
            $table->string('new_status');
            $table->text('comment')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_audit_reviews');
        Schema::dropIfExists('financial_audit_lines');
        Schema::dropIfExists('financial_audits');
    }
};
