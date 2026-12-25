<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\Business;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\PurchaseItem;
use App\Models\PurchaseOrder;
use App\Models\StockBatch;
use App\Models\Supplier;
use App\Models\User;
use App\Services\BatchNumberGenerator;
use App\Services\SupplierPayableService;
use App\Support\TenantContext;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** Rebuilds supplier demo data to the 1 PO -> 1 Invoice / 1 Payment -> 1 Receipt model. */
class SupplierPoRemodelSeeder extends Seeder
{
    public function run(): void
    {
        $business = Business::query()->where('slug', 'demo-retail')->first();
        $branch = Branch::query()->where('code', 'HQ')->first();
        $owner = User::query()->where('email', 'owner@demo.local')->first();
        if ($business === null || $branch === null || $owner === null) {
            return;
        }

        TenantContext::setBusinessId((int) $business->id);
        TenantContext::setBranchId((int) $branch->id);
        Auth::login($owner);

        $this->clearSupplierData((int) $business->id);

        $products = Product::query()->where('business_id', $business->id)->get()->keyBy('sku');
        $batchNumbers = app(BatchNumberGenerator::class);
        $payables = app(SupplierPayableService::class);

        $suppliers = [
            [
                'name' => 'Delta Foods Ltd',
                'contact_name' => 'Chidi Okonkwo',
                'phone' => '+234 803 410 2211',
                'email' => 'orders@deltafoods.demo',
                'address' => '14 Apapa Wharf Road, Lagos',
                'description' => 'Beverages, groceries and household supplies.',
                'orders' => [
                    ['vault' => 'pos_sale', 'sku' => 'WTR-75', 'qty' => 40, 'cost' => 120, 'expiry_days' => 180, 'freshness_days' => 60],
                    ['vault' => 'store', 'sku' => 'MILO-500', 'qty' => 20, 'cost' => 4200, 'expiry_days' => 240, 'freshness_days' => 90],
                ],
                'payments' => [[0, 2400], [1, 42000]],
            ],
            [
                'name' => 'Prime Packaging Co',
                'contact_name' => 'Amina Bello',
                'phone' => '+234 805 772 9080',
                'email' => 'sales@primepack.demo',
                'address' => '8 Ikeja Industrial Estate, Lagos',
                'description' => 'Pharmaceuticals, electronics and packaging materials.',
                'orders' => [
                    ['vault' => 'pos_sale', 'sku' => 'PARA-100', 'qty' => 30, 'cost' => 950, 'expiry_days' => 150, 'freshness_days' => 75],
                    ['vault' => 'store', 'sku' => 'SS-USB-C', 'qty' => 25, 'cost' => 1800, 'expiry_days' => 365, 'freshness_days' => null],
                ],
                'payments' => [[0, 15000]],
            ],
        ];

        foreach ($suppliers as $index => $spec) {
            $supplier = Supplier::create([
                'business_id' => (int) $business->id,
                'name' => $spec['name'],
                'contact_name' => $spec['contact_name'],
                'phone' => $spec['phone'],
                'email' => $spec['email'],
                'address' => $spec['address'],
                'description' => $spec['description'],
                'is_active' => true,
                'created_by' => $owner->id,
            ]);

            $invoices = [];
            foreach ($spec['orders'] as $orderIndex => $orderSpec) {
                $product = $products->get($orderSpec['sku']);
                if ($product === null) {
                    continue;
                }
                $total = round($orderSpec['qty'] * $orderSpec['cost'], 2);
                $batchNumber = $batchNumbers->next();
                $vault = $orderSpec['vault'];
                $destination = $vault === 'store' ? 'store' : 'direct';

                $order = PurchaseOrder::create([
                    'business_id' => (int) $business->id,
                    'branch_id' => $branch->id,
                    'supplier_id' => $supplier->id,
                    'reference' => sprintf('PO-DEMO-%d-%d', $index + 1, $orderIndex + 1),
                    'status' => $vault === 'store' ? 'store_received' : 'completed',
                    'destination' => $destination,
                    'total' => $total,
                    'created_by' => $owner->id,
                    'approved_by' => $owner->id,
                    'approved_at' => now()->subDays(6 - ($index * 2 + $orderIndex)),
                    'store_approved_by' => $vault === 'store' ? $owner->id : null,
                    'store_approved_at' => $vault === 'store' ? now()->subDays(5 - ($index * 2 + $orderIndex)) : null,
                    'created_at' => now()->subDays(7 - ($index * 2 + $orderIndex)),
                ]);

                PurchaseItem::create([
                    'purchase_order_id' => $order->id,
                    'product_id' => $product->id,
                    'quantity' => $orderSpec['qty'],
                    'unit_cost' => $orderSpec['cost'],
                    'batch_number' => $batchNumber,
                    'expiry_date' => now()->addDays($orderSpec['expiry_days'])->toDateString(),
                    'freshness_date' => $orderSpec['freshness_days'] === null
                        ? null
                        : now()->addDays($orderSpec['freshness_days'])->toDateString(),
                ]);

                StockBatch::create([
                    'business_id' => (int) $business->id,
                    'branch_id' => $branch->id,
                    'vault' => $vault,
                    'product_id' => $product->id,
                    'supplier_id' => $supplier->id,
                    'batch_number' => $batchNumber,
                    'quantity_received' => $orderSpec['qty'],
                    'quantity_available' => $orderSpec['qty'],
                    'cost_price' => $orderSpec['cost'],
                    'expiry_date' => now()->addDays($orderSpec['expiry_days'])->toDateString(),
                    'freshness_date' => $orderSpec['freshness_days'] === null
                        ? null
                        : now()->addDays($orderSpec['freshness_days'])->toDateString(),
                    'status' => 'available',
                    'created_at' => $order->created_at,
                ]);

                $balance = InventoryBalance::query()->firstOrNew([
                    'business_id' => (int) $business->id,
                    'branch_id' => $branch->id,
                    'product_id' => $product->id,
                ]);
                $balance->quantity = (float) $balance->quantity + (float) $orderSpec['qty'];
                $balance->save();

                // Exactly one approved invoice generated from this PO.
                $invoices[$orderIndex] = $payables->createInvoice($owner, [
                    'supplier_id' => $supplier->id,
                    'purchase_order_id' => $order->id,
                    'invoice_number' => sprintf('INV-DEMO-%d-%d', $index + 1, $orderIndex + 1),
                ]);
            }

            foreach ($spec['payments'] as $paymentIndex => [$invoiceIndex, $amount]) {
                if (! isset($invoices[$invoiceIndex])) {
                    continue;
                }
                $invoice = $invoices[$invoiceIndex];
                $payables->recordPayment($owner, [
                    'supplier_id' => $supplier->id,
                    'amount' => $amount,
                    'method' => $paymentIndex === 0 ? 'bank_transfer' : 'cash',
                    'payment_date' => now()->subDays(3 - $paymentIndex)->toDateString(),
                    'notes' => 'Demo supplier settlement',
                ]);
            }
        }

        TenantContext::reset();
    }

    private function clearSupplierData(int $businessId): void
    {
        $supplierIds = Supplier::query()->where('business_id', $businessId)->pluck('id')->all();
        $orderIds = PurchaseOrder::query()->where('business_id', $businessId)->pluck('id')->all();
        $batchNumbers = PurchaseItem::query()->whereIn('purchase_order_id', $orderIds)->pluck('batch_number')->filter()->all();

        DB::table('supplier_payment_allocations')->whereIn('supplier_payment_id',
            DB::table('supplier_payments')->whereIn('supplier_id', $supplierIds)->pluck('id'))->delete();
        DB::table('supplier_receipts')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('supplier_credit_notes')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('supplier_ledger_entries')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('supplier_accounts')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('supplier_invoice_items')->whereIn('supplier_invoice_id',
            DB::table('supplier_invoices')->whereIn('supplier_id', $supplierIds)->pluck('id'))->delete();
        DB::table('supplier_invoices')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('supplier_payments')->whereIn('supplier_id', $supplierIds)->delete();
        DB::table('purchase_order_evidences')->whereIn('purchase_order_id', $orderIds)->delete();
        DB::table('purchase_items')->whereIn('purchase_order_id', $orderIds)->delete();
        DB::table('purchase_orders')->whereIn('id', $orderIds)->delete();
        if ($batchNumbers !== []) {
            DB::table('stock_batches')->whereIn('batch_number', $batchNumbers)->delete();
        }
        Supplier::query()->whereIn('id', $supplierIds)->delete();
    }
}
