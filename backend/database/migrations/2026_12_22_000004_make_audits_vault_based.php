<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('audits') && ! Schema::hasColumn('audits', 'vault')) {
            Schema::table('audits', function (Blueprint $table) {
                $table->string('vault')->nullable()->after('branch_id');
                $table->index(['business_id', 'vault', 'status'], 'audits_vault_idx');
            });
            DB::table('audits')->whereNull('vault')->update(['vault' => 'pos_sale']);
        }

        if (! Schema::hasTable('audit_lines')) {
            return;
        }

        Schema::table('audit_lines', function (Blueprint $table) {
            if (! Schema::hasColumn('audit_lines', 'vault')) {
                $table->string('vault')->nullable()->after('audit_id');
            }
            if (! Schema::hasColumn('audit_lines', 'batch_id')) {
                $table->foreignId('batch_id')->nullable()->constrained('stock_batches')->nullOnDelete()->after('variant_id');
            }
            if (! Schema::hasColumn('audit_lines', 'batch_number')) {
                $table->string('batch_number')->nullable()->after('batch_id');
            }
            if (! Schema::hasColumn('audit_lines', 'expiry_date')) {
                $table->date('expiry_date')->nullable()->after('batch_number');
            }
            if (! Schema::hasColumn('audit_lines', 'freshness_date')) {
                $table->date('freshness_date')->nullable()->after('expiry_date');
            }
        });

        DB::table('audit_lines')->whereNull('vault')->update(['vault' => 'pos_sale']);

        Schema::table('audit_lines', function (Blueprint $table) {
            // Add the wider index first so it continues to support the audit_id foreign key.
            $table->unique(['audit_id', 'vault', 'product_id', 'variant_id', 'batch_id'], 'audit_lines_vault_batch_unique');
            $table->dropUnique('audit_lines_audit_id_product_id_variant_id_unique');
        });
    }

    public function down(): void
    {
        if (Schema::hasTable('audit_lines')) {
            Schema::table('audit_lines', function (Blueprint $table) {
                $table->dropUnique('audit_lines_vault_batch_unique');
                $table->unique(['audit_id', 'product_id', 'variant_id'], 'audit_lines_audit_id_product_id_variant_id_unique');
                $table->dropColumn(['vault', 'batch_id', 'batch_number', 'expiry_date', 'freshness_date']);
            });
        }
        if (Schema::hasTable('audits')) {
            Schema::table('audits', fn (Blueprint $table) => $table->dropColumn('vault'));
        }
    }
};
