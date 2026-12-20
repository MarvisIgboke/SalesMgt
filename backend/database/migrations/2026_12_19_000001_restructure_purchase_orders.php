<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('purchase_orders')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                if (! Schema::hasColumn('purchase_orders', 'destination')) {
                    $table->string('destination')->nullable()->after('status');
                }
                if (! Schema::hasColumn('purchase_orders', 'approved_by')) {
                    $table->foreignId('approved_by')->nullable()->after('destination')->constrained('users')->nullOnDelete();
                }
                if (! Schema::hasColumn('purchase_orders', 'approved_at')) {
                    $table->timestamp('approved_at')->nullable()->after('approved_by');
                }
                if (! Schema::hasColumn('purchase_orders', 'store_approved_by')) {
                    $table->foreignId('store_approved_by')->nullable()->after('approved_at')->constrained('users')->nullOnDelete();
                }
                if (! Schema::hasColumn('purchase_orders', 'store_approved_at')) {
                    $table->timestamp('store_approved_at')->nullable()->after('store_approved_by');
                }
                if (! Schema::hasColumn('purchase_orders', 'decision_notes')) {
                    $table->string('decision_notes')->nullable()->after('notes');
                }
            });
        }

        if (! Schema::hasTable('purchase_order_evidences')) {
            Schema::create('purchase_order_evidences', function (Blueprint $table) {
                $table->id();
                $table->foreignId('business_id')->constrained()->cascadeOnDelete();
                $table->foreignId('purchase_order_id')->constrained('purchase_orders')->cascadeOnDelete();
                $table->string('path');
                $table->string('original_name')->nullable();
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();

                $table->index('purchase_order_id', 'po_evidence_order_idx');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('purchase_order_evidences');
        if (Schema::hasTable('purchase_orders')) {
            Schema::table('purchase_orders', function (Blueprint $table) {
                foreach (['decision_notes', 'store_approved_at', 'store_approved_by', 'approved_at', 'approved_by', 'destination'] as $column) {
                    if (Schema::hasColumn('purchase_orders', $column)) {
                        $table->dropColumn($column);
                    }
                }
            });
        }
    }
};
