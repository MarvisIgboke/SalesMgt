<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Guard every column: DDL is auto-committed on MySQL, so a partially
        // applied migration must be safe to re-run.
        Schema::table('supplier_invoices', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_invoices', 'reference')) {
                $table->string('reference')->nullable()->unique()->after('id');
            }
            if (! Schema::hasColumn('supplier_invoices', 'source')) {
                $table->string('source')->default('manual')->after('reference');
            }
            if (! Schema::hasColumn('supplier_invoices', 'source_reference')) {
                $table->string('source_reference')->nullable()->after('source');
            }
            if (! Schema::hasColumn('supplier_invoices', 'issue_date')) {
                $table->date('issue_date')->nullable()->after('invoice_number');
            }
            if (! Schema::hasColumn('supplier_invoices', 'currency')) {
                $table->string('currency', 8)->nullable()->after('amount');
            }
            if (! Schema::hasColumn('supplier_invoices', 'subtotal')) {
                $table->decimal('subtotal', 16, 2)->default(0)->after('currency');
            }
            if (! Schema::hasColumn('supplier_invoices', 'discount_total')) {
                $table->decimal('discount_total', 16, 2)->default(0)->after('subtotal');
            }
            if (! Schema::hasColumn('supplier_invoices', 'tax_total')) {
                $table->decimal('tax_total', 16, 2)->default(0)->after('discount_total');
            }
            if (! Schema::hasColumn('supplier_invoices', 'amount_allocated')) {
                $table->decimal('amount_allocated', 16, 2)->default(0)->after('tax_total');
            }
            if (! Schema::hasColumn('supplier_invoices', 'balance_due')) {
                $table->decimal('balance_due', 16, 2)->default(0)->after('amount_allocated');
            }
            if (! Schema::hasColumn('supplier_invoices', 'submitted_by')) {
                $table->foreignId('submitted_by')->nullable()->constrained('users')->nullOnDelete()->after('status');
            }
            if (! Schema::hasColumn('supplier_invoices', 'approved_by')) {
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete()->after('submitted_by');
            }
            if (! Schema::hasColumn('supplier_invoices', 'approved_at')) {
                $table->timestamp('approved_at')->nullable()->after('approved_by');
            }
            if (! Schema::hasColumn('supplier_invoices', 'attachment_path')) {
                $table->string('attachment_path')->nullable()->after('approved_at');
            }
            if (! Schema::hasColumn('supplier_invoices', 'notes')) {
                $table->text('notes')->nullable()->after('attachment_path');
            }
            if (! Schema::hasColumn('supplier_invoices', 'void_reason')) {
                $table->string('void_reason')->nullable()->after('notes');
            }
        });

        Schema::table('supplier_payments', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_payments', 'reference')) {
                $table->string('reference')->nullable()->unique()->after('id');
            }
            if (! Schema::hasColumn('supplier_payments', 'payment_date')) {
                $table->date('payment_date')->nullable()->after('reference');
            }
            if (! Schema::hasColumn('supplier_payments', 'currency')) {
                $table->string('currency', 8)->nullable()->after('amount');
            }
            if (! Schema::hasColumn('supplier_payments', 'bank_reference')) {
                $table->string('bank_reference')->nullable()->after('method');
            }
            if (! Schema::hasColumn('supplier_payments', 'unapplied_amount')) {
                $table->decimal('unapplied_amount', 16, 2)->default(0)->after('amount');
            }
            if (! Schema::hasColumn('supplier_payments', 'approved_by')) {
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete()->after('recorded_by');
            }
            if (! Schema::hasColumn('supplier_payments', 'approved_at')) {
                $table->timestamp('approved_at')->nullable()->after('approved_by');
            }
            if (! Schema::hasColumn('supplier_payments', 'status')) {
                $table->string('status')->default('confirmed')->after('unapplied_amount');
            }
            if (! Schema::hasColumn('supplier_payments', 'receipt_id')) {
                $table->unsignedBigInteger('receipt_id')->nullable()->after('approved_at');
            }
        });

        Schema::table('supplier_accounts', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_accounts', 'credit_balance')) {
                $table->decimal('credit_balance', 16, 2)->default(0)->after('balance');
            }
            if (! Schema::hasColumn('supplier_accounts', 'last_ledger_id')) {
                $table->unsignedBigInteger('last_ledger_id')->nullable()->after('credit_balance');
            }
            if (! Schema::hasColumn('supplier_accounts', 'drift_detected')) {
                $table->boolean('drift_detected')->default(false)->after('last_ledger_id');
            }
        });

        foreach (['supplier_invoice_items', 'supplier_payment_allocations', 'supplier_receipts', 'supplier_credit_notes', 'supplier_ledger_entries'] as $newTable) {
            if (Schema::hasTable($newTable)) {
                continue;
            }

            match ($newTable) {
                'supplier_invoice_items' => Schema::create($newTable, function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('supplier_invoice_id')->constrained()->cascadeOnDelete();
                    $table->unsignedInteger('line_no')->default(1);
                    $table->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
                    $table->string('description')->nullable();
                    $table->decimal('quantity', 16, 2)->default(1);
                    $table->decimal('unit_price', 16, 2)->default(0);
                    $table->decimal('tax_rate', 8, 2)->default(0);
                    $table->decimal('discount', 16, 2)->default(0);
                    $table->decimal('line_total', 16, 2)->default(0);
                    $table->timestamps();
                    $table->index(['supplier_invoice_id', 'line_no']);
                }),
                'supplier_payment_allocations' => Schema::create($newTable, function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('supplier_payment_id')->constrained('supplier_payments')->cascadeOnDelete();
                    $table->foreignId('supplier_invoice_id')->constrained()->cascadeOnDelete();
                    $table->decimal('amount', 16, 2)->default(0);
                    $table->foreignId('allocated_by')->nullable()->constrained('users')->nullOnDelete();
                    $table->timestamp('allocated_at')->nullable();
                    $table->timestamps();
                    $table->unique(['supplier_payment_id', 'supplier_invoice_id'], 'spa_payment_invoice_unique');
                    $table->index('supplier_invoice_id');
                }),
                'supplier_receipts' => Schema::create($newTable, function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                    $table->foreignId('supplier_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('supplier_payment_id')->constrained('supplier_payments')->cascadeOnDelete();
                    $table->string('reference')->unique();
                    $table->date('receipt_date');
                    $table->decimal('amount', 16, 2)->default(0);
                    $table->string('currency', 8)->nullable();
                    $table->string('method')->nullable();
                    $table->text('snapshot')->nullable();
                    $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
                    $table->timestamp('voided_at')->nullable();
                    $table->timestamps();
                    $table->index(['supplier_id', 'receipt_date']);
                }),
                'supplier_credit_notes' => Schema::create($newTable, function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('supplier_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('supplier_invoice_id')->nullable()->constrained()->nullOnDelete();
                    $table->string('reference')->unique();
                    $table->date('issue_date');
                    $table->decimal('amount', 16, 2)->default(0);
                    $table->string('reason')->nullable();
                    $table->string('status')->default('draft');
                    $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                    $table->timestamp('approved_at')->nullable();
                    $table->timestamps();
                    $table->index(['supplier_id', 'status']);
                }),
                'supplier_ledger_entries' => Schema::create($newTable, function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                    $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                    $table->foreignId('supplier_id')->constrained()->cascadeOnDelete();
                    $table->date('entry_date');
                    $table->string('type');
                    $table->decimal('debit', 16, 2)->default(0);
                    $table->decimal('credit', 16, 2)->default(0);
                    $table->decimal('balance_after', 16, 2)->default(0);
                    $table->string('reference')->nullable();
                    $table->string('description')->nullable();
                    $table->foreignId('supplier_invoice_id')->nullable()->constrained()->nullOnDelete();
                    $table->foreignId('supplier_payment_id')->nullable()->constrained('supplier_payments')->nullOnDelete();
                    $table->foreignId('supplier_receipt_id')->nullable()->constrained('supplier_receipts')->nullOnDelete();
                    $table->foreignId('credit_note_id')->nullable()->constrained('supplier_credit_notes')->nullOnDelete();
                    $table->foreignId('reversal_of')->nullable()->constrained('supplier_ledger_entries')->nullOnDelete();
                    $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                    $table->timestamps();
                    $table->index(['supplier_id', 'entry_date']);
                    $table->index('supplier_invoice_id');
                    $table->index('supplier_payment_id');
                }),
            };
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_ledger_entries');
        Schema::dropIfExists('supplier_credit_notes');
        Schema::dropIfExists('supplier_receipts');
        Schema::dropIfExists('supplier_payment_allocations');
        Schema::dropIfExists('supplier_invoice_items');

        Schema::table('supplier_accounts', function (Blueprint $table) {
            $table->dropColumn(['credit_balance', 'last_ledger_id', 'drift_detected']);
        });
        Schema::table('supplier_payments', function (Blueprint $table) {
            $table->dropColumn([
                'payment_date', 'currency', 'bank_reference', 'unapplied_amount', 'status',
                'approved_by', 'approved_at', 'receipt_id',
            ]);
        });
        Schema::table('supplier_invoices', function (Blueprint $table) {
            $table->dropColumn([
                'reference', 'source', 'source_reference', 'issue_date', 'currency', 'subtotal',
                'discount_total', 'tax_total', 'amount_allocated', 'balance_due', 'submitted_by',
                'approved_by', 'approved_at', 'attachment_path', 'notes', 'void_reason',
            ]);
        });
    }
};
