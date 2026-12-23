<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Idempotent demo sales for the Product Profit Analysis dashboard. */
class ProfitAnalysisDemoSeeder extends Seeder
{
    public function run(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->first();
        $user = User::query()->where('email', 'owner@demo.local')->first();
        if ($branch === null || $user === null) {
            return;
        }

        $products = Product::query()->whereIn('sku', ['WTR-75', 'DET-1', 'MILO-500', 'CC-50', 'SS-USB-C'])
            ->get()->keyBy('sku');
        if ($products->isEmpty()) {
            return;
        }

        $scenarios = [
            [
                'reference' => 'SAL-PROFIT-DEMO-1',
                'date' => now()->subDays(2),
                'lines' => [['WTR-75', 24], ['MILO-500', 6], ['CC-50', 18]],
            ],
            [
                'reference' => 'SAL-PROFIT-DEMO-2',
                'date' => now()->subDays(18),
                'lines' => [['DET-1', 8], ['WTR-75', 30], ['SS-USB-C', 3]],
            ],
            [
                'reference' => 'SAL-PROFIT-DEMO-3',
                'date' => now()->subDays(52),
                'lines' => [['MILO-500', 10], ['WTR-75', 40], ['DET-1', 5], ['CC-50', 12]],
            ],
        ];

        DB::transaction(function () use ($scenarios, $branch, $user, $products) {
            foreach ($scenarios as $scenario) {
                if (Sale::query()->where('reference', $scenario['reference'])->exists()) {
                    continue;
                }

                $subtotal = 0.0;
                $items = [];
                foreach ($scenario['lines'] as [$sku, $qty]) {
                    $product = $products->get($sku);
                    if ($product === null) {
                        continue;
                    }
                    $unitPrice = (float) $product->selling_price;
                    $costPrice = (float) $product->cost_price;
                    $lineTotal = round($unitPrice * $qty, 2);
                    $subtotal += $lineTotal;
                    $items[] = [
                        'product_id' => $product->id,
                        'name' => $product->name,
                        'sku' => $product->sku,
                        'quantity' => $qty,
                        'unit_price' => $unitPrice,
                        'cost_price' => $costPrice,
                        'discount' => 0,
                        'tax' => 0,
                        'line_total' => $lineTotal,
                    ];
                }

                if ($items === []) {
                    continue;
                }

                $sale = Sale::create([
                    'business_id' => (int) $branch->business_id,
                    'branch_id' => $branch->id,
                    'reference' => $scenario['reference'],
                    'user_id' => $user->id,
                    'status' => 'completed',
                    'verification_status' => 'verified',
                    'subtotal' => round($subtotal, 2),
                    'total' => round($subtotal, 2),
                    'currency' => 'NGN',
                    'payment_status' => 'paid',
                    'paid_amount' => round($subtotal, 2),
                    'change_due' => 0,
                    'requires_approval' => false,
                    'created_at' => Carbon::parse($scenario['date']),
                    'updated_at' => Carbon::parse($scenario['date']),
                ]);

                foreach ($items as $item) {
                    $sale->items()->create($item);
                }
            }
        });
    }
}
