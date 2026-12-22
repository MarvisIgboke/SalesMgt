<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('customer_deposits')) {
            Schema::create('customer_deposits', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained()->nullOnDelete();
                $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
                $table->foreignId('opened_session_id')->nullable()->constrained('customer_sessions')->nullOnDelete();
                $table->string('reference')->unique();
                $table->decimal('amount', 16, 2)->default(0);
                $table->decimal('available_balance', 16, 2)->default(0);
                $table->decimal('total_deducted', 16, 2)->default(0);
                $table->decimal('total_refunded', 16, 2)->default(0);
                $table->string('status')->default('active');
                $table->string('method')->nullable();
                $table->text('notes')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index(['business_id', 'customer_id', 'status'], 'cd_customer_status_idx');
                $table->index(['business_id', 'branch_id', 'status'], 'cd_branch_status_idx');
            });
        }

        if (! Schema::hasTable('customer_deposit_ledger_entries')) {
            Schema::create('customer_deposit_ledger_entries', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('customer_deposit_id')->constrained()->cascadeOnDelete();
                $table->foreignId('customer_id')->constrained()->cascadeOnDelete();
                $table->foreignId('customer_session_id')->nullable()->constrained('customer_sessions')->nullOnDelete();
                $table->string('type');
                $table->decimal('amount', 16, 2);
                $table->decimal('balance_after', 16, 2)->default(0);
                $table->string('reference')->nullable();
                $table->unsignedBigInteger('sale_id')->nullable();
                $table->foreignId('receipt_id')->nullable()->constrained('customer_receipts')->nullOnDelete();
                $table->string('description')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('happened_at')->useCurrent();
                $table->timestamps();

                $table->index(['customer_deposit_id', 'happened_at'], 'cdle_deposit_idx');
                $table->index(['business_id', 'customer_id', 'created_at'], 'cdle_customer_idx');
            });
        }

        if (Schema::hasTable('customer_receipts')) {
            Schema::table('customer_receipts', function (Blueprint $table) {
                if (! Schema::hasColumn('customer_receipts', 'customer_deposit_id')) {
                    $table->foreignId('customer_deposit_id')->nullable()->constrained('customer_deposits')->nullOnDelete()->after('customer_payment_id');
                }
                if (! Schema::hasColumn('customer_receipts', 'type')) {
                    $table->string('type')->default('payment')->after('reference');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('customer_receipts')) {
            Schema::table('customer_receipts', function (Blueprint $table) {
                $table->dropColumn(['customer_deposit_id', 'type']);
            });
        }
        Schema::dropIfExists('customer_deposit_ledger_entries');
        Schema::dropIfExists('customer_deposits');
    }
};
