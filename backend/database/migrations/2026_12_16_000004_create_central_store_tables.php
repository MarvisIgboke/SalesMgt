<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('stores')) {
            Schema::create('stores', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->string('name');
                $table->string('code')->nullable();
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->unique(['business_id', 'name']);
            });
        }

        if (! Schema::hasTable('store_stocks')) {
            Schema::create('store_stocks', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->decimal('quantity', 16, 2)->default(0);
                $table->decimal('avg_cost', 16, 2)->default(0);
                $table->timestamps();
                $table->unique(['store_id', 'product_id', 'variant_id'], 'store_stock_unique');
                $table->index('store_id');
            });
        }

        if (! Schema::hasTable('store_receipts')) {
            Schema::create('store_receipts', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_id')->constrained()->cascadeOnDelete();
                $table->foreignId('purchase_order_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('supplier_id')->nullable()->constrained()->nullOnDelete();
                $table->string('reference')->unique();
                $table->date('receipt_date');
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['store_id', 'receipt_date']);
            });
        }

        if (! Schema::hasTable('store_receipt_items')) {
            Schema::create('store_receipt_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_receipt_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->decimal('quantity', 16, 2)->default(0);
                $table->decimal('unit_cost', 16, 2)->default(0);
                $table->decimal('line_total', 16, 2)->default(0);
                $table->string('batch_number')->nullable();
                $table->date('expiry_date')->nullable();
                $table->timestamps();
                $table->index('store_receipt_id');
            });
        }

        if (! Schema::hasTable('store_requisitions')) {
            Schema::create('store_requisitions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->constrained()->cascadeOnDelete();
                $table->string('reference')->unique();
                $table->string('status')->default('pending');
                $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('approved_at')->nullable();
                $table->text('notes')->nullable();
                $table->timestamps();
                $table->index(['store_id', 'status']);
                $table->index(['branch_id', 'status']);
            });
        }

        if (! Schema::hasTable('store_requisition_items')) {
            Schema::create('store_requisition_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_requisition_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->decimal('requested_qty', 16, 2)->default(0);
                $table->decimal('approved_qty', 16, 2)->default(0);
                $table->decimal('issued_qty', 16, 2)->default(0);
                $table->decimal('unit_cost', 16, 2)->default(0);
                $table->string('notes')->nullable();
                $table->timestamps();
                $table->index('store_requisition_id');
            });
        }

        if (! Schema::hasTable('store_ledger_entries')) {
            Schema::create('store_ledger_entries', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('store_id')->constrained()->cascadeOnDelete();
                $table->date('entry_date');
                $table->string('type');
                $table->foreignId('product_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->decimal('quantity', 16, 2)->default(0);
                $table->decimal('balance_after', 16, 2)->default(0);
                $table->string('reference')->nullable();
                $table->string('description')->nullable();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('store_receipt_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('store_requisition_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['store_id', 'entry_date']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('store_ledger_entries');
        Schema::dropIfExists('store_requisition_items');
        Schema::dropIfExists('store_requisitions');
        Schema::dropIfExists('store_receipt_items');
        Schema::dropIfExists('store_receipts');
        Schema::dropIfExists('store_stocks');
        Schema::dropIfExists('stores');
    }
};
