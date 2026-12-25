<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Enforce 1 PO -> 1 Invoice and 1 Payment -> 1 Receipt, plus payment document attachments. */
    public function up(): void
    {
        Schema::table('supplier_invoices', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_invoices', 'purchase_order_id')) {
                $table->unsignedBigInteger('purchase_order_id')->nullable()->after('supplier_id');
            }
        });

        $this->addUniqueIfMissing('supplier_invoices', 'purchase_order_id', 'supplier_invoices_po_unique');
        $this->addUniqueIfMissing('supplier_receipts', 'supplier_payment_id', 'supplier_receipts_payment_unique');

        Schema::table('supplier_payments', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_payments', 'attachment_path')) {
                $table->string('attachment_path')->nullable()->after('notes');
            }
        });

        Schema::table('supplier_ledger_entries', function (Blueprint $table) {
            if (! Schema::hasColumn('supplier_ledger_entries', 'purchase_order_id')) {
                $table->unsignedBigInteger('purchase_order_id')->nullable()->after('supplier_invoice_id');
            }
        });
    }

    public function down(): void
    {
        foreach ([
            ['supplier_ledger_entries', 'purchase_order_id'],
            ['supplier_payments', 'attachment_path'],
        ] as [$table, $column]) {
            if (Schema::hasColumn($table, $column)) {
                Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dropColumn($column));
            }
        }

        foreach ([
            ['supplier_receipts', 'supplier_receipts_payment_unique'],
            ['supplier_invoices', 'supplier_invoices_po_unique'],
        ] as [$table, $index]) {
            if ($this->hasIndex($table, $index)) {
                Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dropUnique($index));
            }
        }
    }

    private function hasIndex(string $table, string $index): bool
    {
        return collect(Schema::getIndexes($table))->contains('name', $index);
    }

    private function addUniqueIfMissing(string $table, string $column, string $index): void
    {
        if ($this->hasIndex($table, $index)) {
            return;
        }

        // Deduplicate any legacy rows before enforcing uniqueness (keep earliest).
        $duplicates = DB::table($table)
            ->whereNotNull($column)
            ->select($column, DB::raw('MIN(id) as keep_id'), DB::raw('COUNT(*) as total'))
            ->groupBy($column)
            ->having('total', '>', 1)
            ->get();
        foreach ($duplicates as $duplicate) {
            DB::table($table)->where($column, $duplicate->{$column})
                ->where('id', '!=', $duplicate->keep_id)->delete();
        }

        Schema::table($table, fn (Blueprint $blueprint) => $blueprint->unique($column, $index));
    }
};
