<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->string('reference')->unique();
            $table->string('title')->nullable();
            $table->string('status')->default('open');
            $table->foreignId('opened_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('opened_at');
            $table->timestamp('closed_at')->nullable();
            $table->string('cancel_reason')->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['business_id', 'branch_id', 'status']);
            $table->index(['customer_id', 'status']);
        });

        Schema::create('customer_session_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_session_id')->constrained()->cascadeOnDelete();
            $table->string('source_type');
            $table->unsignedBigInteger('source_id');
            $table->string('transaction_type');
            $table->decimal('amount', 16, 2)->default(0);
            $table->string('currency', 8)->nullable();
            $table->foreignId('attached_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('attached_at')->nullable();
            $table->timestamps();

            $table->unique(['customer_session_id', 'source_type', 'source_id'], 'csi_session_source_unique');
            $table->unique(['source_type', 'source_id'], 'csi_source_unique');
            $table->index(['customer_session_id', 'attached_at']);
        });

        Schema::create('customer_session_reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_session_id')->constrained()->cascadeOnDelete();
            $table->string('report_no')->unique();
            $table->unsignedInteger('revision')->default(1);
            $table->timestamp('period_from')->nullable();
            $table->timestamp('period_to')->nullable();
            $table->unsignedInteger('total_transactions')->default(0);
            $table->decimal('total_sales', 16, 2)->default(0);
            $table->decimal('total_credit', 16, 2)->default(0);
            $table->decimal('total_payments', 16, 2)->default(0);
            $table->decimal('net_position', 16, 2)->default(0);
            $table->decimal('opening_balance', 16, 2)->default(0);
            $table->decimal('closing_balance', 16, 2)->default(0);
            $table->text('snapshot')->nullable();
            $table->foreignId('generated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('generated_at')->nullable();
            $table->timestamps();

            $table->index(['customer_session_id', 'revision']);
        });

        Schema::create('customer_invoices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_session_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference')->unique();
            $table->string('type')->default('credit');
            $table->string('status')->default('draft');
            $table->date('issue_date');
            $table->date('due_date')->nullable();
            $table->decimal('subtotal', 16, 2)->default(0);
            $table->decimal('discount_total', 16, 2)->default(0);
            $table->decimal('tax_total', 16, 2)->default(0);
            $table->decimal('total', 16, 2)->default(0);
            $table->decimal('amount_paid', 16, 2)->default(0);
            $table->decimal('balance_due', 16, 2)->default(0);
            $table->string('currency', 8)->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('voided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('void_reason')->nullable();
            $table->timestamps();

            $table->index(['business_id', 'status']);
            $table->index(['customer_id', 'issue_date']);
        });

        Schema::create('customer_invoice_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_invoice_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('line_no')->default(1);
            $table->string('source_type');
            $table->unsignedBigInteger('source_id');
            $table->string('description')->nullable();
            $table->decimal('quantity', 16, 2)->default(1);
            $table->decimal('unit_price', 16, 2)->default(0);
            $table->decimal('line_total', 16, 2)->default(0);
            $table->timestamps();

            $table->unique(['customer_invoice_id', 'source_type', 'source_id'], 'cii_invoice_source_unique');
            $table->index(['source_type', 'source_id']);
        });

        Schema::create('customer_receipts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('business_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_invoice_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_payment_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('sale_id')->nullable()->constrained()->nullOnDelete();
            $table->string('reference')->unique();
            $table->date('receipt_date');
            $table->decimal('amount', 16, 2)->default(0);
            $table->string('method')->nullable();
            $table->string('currency', 8)->nullable();
            $table->string('payee_name')->nullable();
            $table->text('snapshot')->nullable();
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['customer_id', 'receipt_date']);
        });

        Schema::table('customer_transactions', function (Blueprint $table) {
            $table->foreignId('customer_session_id')->nullable()->after('customer_id')->constrained()->nullOnDelete();
            $table->foreignId('invoice_id')->nullable()->after('customer_session_id')->constrained('customer_invoices')->nullOnDelete();
            $table->foreignId('payment_id')->nullable()->after('invoice_id')->constrained('customer_payments')->nullOnDelete();
            $table->foreignId('sale_id')->nullable()->after('payment_id')->constrained('sales')->nullOnDelete();
            $table->foreignId('reversal_of')->nullable()->after('sale_id')->constrained('customer_transactions')->nullOnDelete();
        });

        Schema::table('sales', function (Blueprint $table) {
            $table->foreignId('customer_session_id')->nullable()->after('customer_id')->constrained()->nullOnDelete();
        });

        Schema::table('customer_payments', function (Blueprint $table) {
            $table->foreignId('customer_invoice_id')->nullable()->after('customer_id')->constrained('customer_invoices')->nullOnDelete();
            $table->timestamp('confirmed_at')->nullable()->after('status');
            $table->foreignId('confirmed_by')->nullable()->after('confirmed_at')->constrained('users')->nullOnDelete();
        });

    }

    public function down(): void
    {
        Schema::table('customer_payments', function (Blueprint $table) {
            $table->dropColumn(['customer_invoice_id', 'confirmed_at', 'confirmed_by']);
        });
        Schema::table('sales', function (Blueprint $table) {
            $table->dropColumn('customer_session_id');
        });
        Schema::table('customer_transactions', function (Blueprint $table) {
            $table->dropColumn(['customer_session_id', 'invoice_id', 'payment_id', 'sale_id', 'reversal_of']);
        });
        Schema::dropIfExists('customer_receipts');
        Schema::dropIfExists('customer_invoice_items');
        Schema::dropIfExists('customer_invoices');
        Schema::dropIfExists('customer_session_reports');
        Schema::dropIfExists('customer_session_items');
        Schema::dropIfExists('customer_sessions');
    }
};
