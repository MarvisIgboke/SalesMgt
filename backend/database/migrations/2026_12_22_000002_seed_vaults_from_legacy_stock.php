<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        DB::table('stock_batches')->orderBy('id')->chunkById(200, function ($rows) {
            foreach ($rows as $row) {
                $update = [];
                if ($row->batch_number === null) {
                    $update['batch_number'] = 'LEGACY-BATCH-'.$row->id;
                }
                if ($row->vault === null) {
                    $update['vault'] = 'pos_sale';
                }
                if ($update !== []) {
                    DB::table('stock_batches')->where('id', $row->id)->update($update);
                }
            }
        });

        DB::table('purchase_items')->orderBy('id')->chunkById(200, function ($rows) {
            foreach ($rows as $row) {
                if ($row->batch_number === null) {
                    DB::table('purchase_items')->where('id', $row->id)->update([
                        'batch_number' => 'LEGACY-PO-'.$row->id,
                    ]);
                }
            }
        });

        DB::table('inventory_transactions')
            ->whereNull('vault')
            ->update(['vault' => 'pos_sale']);

        if (! Schema::hasTable('store_stocks')) {
            return;
        }

        $now = now();
        $branchCache = [];
        DB::table('store_stocks')->orderBy('id')->chunkById(200, function ($rows) use ($now, &$branchCache) {
            foreach ($rows as $row) {
                if ((float) $row->quantity <= 0) {
                    continue;
                }

                $businessId = (int) $row->business_id;
                if (! array_key_exists($businessId, $branchCache)) {
                    $branchCache[$businessId] = (int) (DB::table('branches')->where('business_id', $businessId)->orderBy('id')->value('id') ?? 0);
                }
                $branchId = $branchCache[$businessId];
                if ($branchId === 0) {
                    continue;
                }

                $exists = DB::table('stock_batches')
                    ->where('business_id', $businessId)
                    ->where('vault', 'store')
                    ->where('branch_id', $branchId)
                    ->where('product_id', $row->product_id)
                    ->where('variant_id', $row->variant_id)
                    ->where('batch_number', 'LEGACY-STORE-'.$row->id)
                    ->exists();

                if ($exists) {
                    continue;
                }

                DB::table('stock_batches')->insert([
                    'business_id' => $businessId,
                    'branch_id' => $branchId,
                    'product_id' => $row->product_id,
                    'variant_id' => $row->variant_id,
                    'vault' => 'store',
                    'batch_number' => 'LEGACY-STORE-'.$row->id,
                    'quantity_received' => $row->quantity,
                    'quantity_available' => $row->quantity,
                    'cost_price' => $row->avg_cost ?? 0,
                    'status' => 'available',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        });
    }

    public function down(): void
    {
        // Legacy backfill is intentionally irreversible.
    }
};
