<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('purchase_items')) {
            Schema::table('purchase_items', function (Blueprint $table) {
                if (! Schema::hasColumn('purchase_items', 'batch_number')) {
                    $table->string('batch_number')->nullable()->after('unit_cost');
                }
                if (! Schema::hasColumn('purchase_items', 'manufacturing_date')) {
                    $table->date('manufacturing_date')->nullable()->after('batch_number');
                }
                if (! Schema::hasColumn('purchase_items', 'expiry_date')) {
                    $table->date('expiry_date')->nullable()->after('manufacturing_date');
                }
                if (! Schema::hasColumn('purchase_items', 'freshness_date')) {
                    $table->date('freshness_date')->nullable()->after('expiry_date');
                }
            });
        }

        if (Schema::hasTable('stock_batches')) {
            Schema::table('stock_batches', function (Blueprint $table) {
                if (! Schema::hasColumn('stock_batches', 'vault')) {
                    $table->string('vault')->default('pos_sale')->after('branch_id');
                }
                if (! Schema::hasColumn('stock_batches', 'freshness_date')) {
                    $table->date('freshness_date')->nullable()->after('expiry_date');
                }
                $table->index(['business_id', 'branch_id', 'vault', 'product_id'], 'batches_vault_idx');
            });
        }

        if (Schema::hasTable('inventory_transactions')) {
            Schema::table('inventory_transactions', function (Blueprint $table) {
                if (! Schema::hasColumn('inventory_transactions', 'vault')) {
                    $table->string('vault')->nullable()->after('branch_id');
                }
                $table->index(['business_id', 'branch_id', 'vault', 'happened_at'], 'tx_vault_idx');
            });
        }

        if (! Schema::hasTable('batch_sequences')) {
            Schema::create('batch_sequences', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->date('date');
                $table->unsignedInteger('last_number')->default(0);
                $table->timestamps();

                $table->unique(['business_id', 'date'], 'batch_sequence_unique');
            });
        }

        if (! Schema::hasTable('vault_transfers')) {
            Schema::create('vault_transfers', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->constrained()->cascadeOnDelete();
                $table->string('reference');
                $table->string('from_vault');
                $table->string('to_vault');
                $table->string('status')->default('pending');
                $table->string('reason')->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->string('rejection_reason')->nullable();
                $table->timestamp('decided_at')->nullable();
                $table->timestamps();

                $table->unique(['business_id', 'reference'], 'vault_transfer_reference_unique');
                $table->index(['business_id', 'branch_id', 'status'], 'vault_transfer_status_idx');
            });
        }

        if (! Schema::hasTable('vault_transfer_items')) {
            Schema::create('vault_transfer_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('vault_transfer_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->foreignId('batch_id')->nullable()->constrained('stock_batches')->nullOnDelete();
                $table->decimal('quantity', 16, 3);
                $table->timestamps();

                $table->index('vault_transfer_id', 'vault_transfer_item_link_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('vault_transfer_items');
        Schema::dropIfExists('vault_transfers');
        Schema::dropIfExists('batch_sequences');

        if (Schema::hasTable('inventory_transactions')) {
            Schema::table('inventory_transactions', fn (Blueprint $table) => $table->dropColumn('vault'));
        }
        if (Schema::hasTable('stock_batches')) {
            Schema::table('stock_batches', function (Blueprint $table) {
                $table->dropColumn(['vault', 'freshness_date']);
            });
        }
        if (Schema::hasTable('purchase_items')) {
            Schema::table('purchase_items', function (Blueprint $table) {
                $table->dropColumn(['batch_number', 'manufacturing_date', 'expiry_date', 'freshness_date']);
            });
        }
    }
};
