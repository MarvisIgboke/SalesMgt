<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Audit;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerDeposit;
use App\Models\Department;
use App\Models\InventoryTransaction;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use App\Models\VaultTransfer;
use App\Models\VaultTransferItem;
use App\Services\AuditService;
use App\Services\CustomerDepositService;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/** Idempotent demo enrichment: departments, vault batches/transfers, audits and deposits. */
class DemoPolishSeeder extends Seeder
{
    public function run(): void
    {
        $business = \App\Models\Business::query()->where('slug', 'demo-retail')->first();
        $branch = Branch::query()->where('code', 'HQ')->first();
        $owner = User::query()->where('email', 'owner@demo.local')->first();
        if ($business === null || $branch === null || $owner === null) {
            return;
        }

        TenantContext::setBusinessId((int) $business->id);
        TenantContext::setBranchId((int) $branch->id);
        Auth::login($owner);

        $this->assignDepartments((int) $business->id);
        $this->seedVaultActivity((int) $business->id, $branch, $owner);
        $this->seedAudits($owner);
        $this->seedDeposits($owner);

        TenantContext::reset();
    }

    private function assignDepartments(int $businessId): void
    {
        $map = [
            'CC-50' => 'BEV', 'WTR-75' => 'BEV',
            'MILO-500' => 'GRO', 'PARA-100' => 'PHA',
            'SS-USB-C' => 'ELE', 'DET-1' => 'HOU',
        ];
        foreach ($map as $sku => $code) {
            $product = Product::query()->where('business_id', $businessId)->where('sku', $sku)->first();
            $dept = Department::query()->where('business_id', $businessId)->where('code', $code)->first();
            if ($product !== null && $dept !== null) {
                $product->forceFill(['department_id' => $dept->id])->save();
            }
        }
    }

    private function seedVaultActivity(int $businessId, Branch $branch, User $owner): void
    {
        $products = Product::query()->where('business_id', $businessId)->get()->keyBy('sku');
        $now = now();

        $batches = [
            ['DEMO-POS-WTR', 'pos_sale', 'WTR-75', 100, 120, $now->copy()->addDays(45)->toDateString(), null],
            ['DEMO-POS-PARA', 'pos_sale', 'PARA-100', 25, 950, $now->copy()->addDays(120)->toDateString(), null],
            ['DEMO-POS-DET', 'pos_sale', 'DET-1', 18, 700, null, $now->copy()->addDays(20)->toDateString()],
            ['DEMO-STORE-WTR', 'store', 'WTR-75', 60, 120, $now->copy()->addDays(60)->toDateString(), null],
            ['DEMO-STORE-CC', 'store', 'CC-50', 40, 180, $now->copy()->addDays(90)->toDateString(), null],
            ['DEMO-STORE-MILO', 'store', 'MILO-500', 12, 4200, null, $now->copy()->addDays(14)->toDateString()],
            ['DEMO-EXP-PARA', 'expired_damaged', 'PARA-100', 6, 950, $now->copy()->subDays(5)->toDateString(), null],
            ['DEMO-EXP-CC', 'expired_damaged', 'CC-50', 4, 180, null, null],
        ];

        foreach ($batches as [$batchNo, $vault, $sku, $qty, $cost, $expiry, $freshness]) {
            $product = $products->get($sku);
            if ($product === null) {
                continue;
            }
            $demoBatch = StockBatch::query()->firstOrCreate(
                ['batch_number' => $batchNo],
                [
                    'business_id' => $businessId, 'branch_id' => $branch->id,
                    'vault' => $vault, 'product_id' => $product->id,
                    'manufacturing_date' => $now->copy()->subDays(10),
                    'expiry_date' => $expiry, 'freshness_date' => $freshness,
                    'quantity_received' => $qty, 'quantity_available' => $qty,
                    'cost_price' => $cost, 'status' => 'available',
                ],
            );

            if (! InventoryTransaction::query()->where('reference', 'DEMO-OPEN-'.$batchNo)->exists()) {
                InventoryTransaction::create([
                    'business_id' => $businessId, 'branch_id' => $branch->id,
                    'vault' => $vault, 'product_id' => $product->id,
                    'batch_id' => $demoBatch->id, 'type' => 'in',
                    'quantity' => $qty, 'reason' => 'Demo opening stock',
                    'reference' => 'DEMO-OPEN-'.$batchNo,
                    'happened_at' => $now->copy()->subDays(3), 'created_by' => $owner->id,
                ]);
            }
        }

        // Approved & pending vault transfers with paired IN/OUT movements.
        $transfers = [
            [
                'reference' => 'VTR-DEMO-1', 'from' => 'store', 'to' => 'pos_sale',
                'status' => 'approved', 'sku' => 'WTR-75', 'qty' => 10,
                'reason' => 'Replenish POS shelf', 'batch' => 'DEMO-STORE-WTR',
            ],
            [
                'reference' => 'VTR-DEMO-2', 'from' => 'pos_sale', 'to' => 'store',
                'status' => 'approved', 'sku' => 'CC-50', 'qty' => 5,
                'reason' => 'Return overstock', 'batch' => null,
            ],
            [
                'reference' => 'VTR-DEMO-3', 'from' => 'pos_sale', 'to' => 'expired_damaged',
                'status' => 'pending', 'sku' => 'PARA-100', 'qty' => 3,
                'reason' => 'Damaged carton on shelf', 'batch' => 'DEMO-POS-PARA',
            ],
        ];

        foreach ($transfers as $spec) {
            if (VaultTransfer::query()->where('reference', $spec['reference'])->exists()) {
                continue;
            }
            $product = $products->get($spec['sku']);
            if ($product === null) {
                continue;
            }
            $sourceBatch = $spec['batch'] !== null
                ? StockBatch::query()->where('batch_number', $spec['batch'])->first()
                : StockBatch::query()->where('vault', $spec['from'])->where('product_id', $product->id)
                    ->where('quantity_available', '>=', $spec['qty'])->first();
            if ($sourceBatch === null) {
                continue;
            }

            $transfer = VaultTransfer::create([
                'business_id' => $businessId, 'branch_id' => $branch->id,
                'reference' => $spec['reference'], 'from_vault' => $spec['from'],
                'to_vault' => $spec['to'], 'status' => $spec['status'],
                'reason' => $spec['reason'], 'requested_by' => $owner->id,
                'approved_by' => $spec['status'] === 'approved' ? $owner->id : null,
                'decided_at' => $spec['status'] === 'approved' ? $now : null,
            ]);
            VaultTransferItem::create([
                'business_id' => $businessId, 'vault_transfer_id' => $transfer->id,
                'product_id' => $product->id, 'batch_id' => $sourceBatch->id,
                'quantity' => $spec['qty'],
            ]);

            if ($spec['status'] === 'approved') {
                $sourceBatch->quantity_available = round((float) $sourceBatch->quantity_available - $spec['qty'], 3);
                $sourceBatch->save();

                $destBatch = StockBatch::query()->firstOrCreate(
                    [
                        'business_id' => $businessId, 'branch_id' => $branch->id,
                        'vault' => $spec['to'], 'product_id' => $product->id,
                        'batch_number' => $sourceBatch->batch_number,
                        'expiry_date' => $sourceBatch->expiry_date,
                        'freshness_date' => $sourceBatch->freshness_date,
                    ],
                    [
                        'cost_price' => (float) $sourceBatch->cost_price,
                        'quantity_received' => 0, 'quantity_available' => 0, 'status' => 'available',
                    ],
                );
                $destBatch->quantity_received = round((float) $destBatch->quantity_received + $spec['qty'], 3);
                $destBatch->quantity_available = round((float) $destBatch->quantity_available + $spec['qty'], 3);
                $destBatch->save();

                foreach ([$spec['from'] => -$spec['qty'], $spec['to'] => $spec['qty']] as $vault => $signed) {
                    InventoryTransaction::create([
                        'business_id' => $businessId, 'branch_id' => $branch->id,
                        'vault' => $vault, 'product_id' => $product->id,
                        'batch_id' => $vault === $spec['from'] ? $sourceBatch->id : $destBatch->id,
                        'type' => $signed > 0 ? 'vault_transfer_in' : 'vault_transfer_out',
                        'quantity' => $signed, 'reason' => $spec['reason'],
                        'reference' => $transfer->reference, 'happened_at' => $now,
                        'created_by' => $owner->id,
                    ]);
                }
            }
        }
    }

    private function seedAudits(User $owner): void
    {
        $service = app(AuditService::class);
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();

        $storeAudit = Audit::query()->where('general_findings', 'like', '%DEMO-STORE-AUDIT%')->first();
        if ($storeAudit === null) {
            $audit = $service->create($owner, ['branch_id' => $branch->id, 'vault' => 'store']);
            $firstLine = $audit->lines()->first();
            if ($firstLine !== null) {
                $service->update($audit, $owner, [
                    'general_findings' => 'DEMO-STORE-AUDIT: Store vault physical count verified with minor variance.',
                    'recommendations' => 'Investigate shelf count variance and execute adjustment.',
                    'lines' => [[
                        'id' => $firstLine->id,
                        'counted_qty' => max(0, (float) $firstLine->system_qty - 2),
                        'note' => '2 units missing',
                    ]],
                ]);
                $service->submit($audit->fresh(), $owner);
            }
        }

        $posAudit = Audit::query()->where('general_findings', 'like', '%DEMO-POS-AUDIT%')->first();
        if ($posAudit === null) {
            $audit = $service->create($owner, ['branch_id' => $branch->id, 'vault' => 'pos_sale']);
            $firstLine = $audit->lines()->first();
            $payload = [
                'general_findings' => 'DEMO-POS-AUDIT: POS/SALE vault count reconciled with no discrepancies.',
                'recommendations' => 'Continue routine cycle counts.',
            ];
            if ($firstLine !== null) {
                $payload['lines'] = [['id' => $firstLine->id, 'counted_qty' => (float) $firstLine->system_qty]];
            }
            $service->update($audit, $owner, $payload);
            $service->submit($audit->fresh(), $owner);
            $service->execute($audit->fresh(), $owner);
        }
    }

    private function seedDeposits(User $owner): void
    {
        $service = app(CustomerDepositService::class);
        $customer = Customer::query()->where('name', 'Demo Credit Customer')->first();
        if ($customer === null) {
            return;
        }

        $existing = CustomerDeposit::query()->where('notes', 'like', '%DEMO-DEPOSIT%')->first();
        if ($existing !== null) {
            return;
        }

        $session = \App\Models\CustomerSession::query()->where('customer_id', $customer->id)
            ->where('status', 'open')->first();
        if ($session === null) {
            $session = app(\App\Services\CustomerSessionService::class)->open($owner, [
                'customer_id' => $customer->id, 'branch_id' => 1, 'title' => 'Deposit demo session',
            ]);
        }

        $deposit = $service->create($owner, [
            'customer_id' => $customer->id, 'branch_id' => 1,
            'amount' => 15000, 'method' => 'bank_transfer',
            'notes' => 'DEMO-DEPOSIT: Customer advance for monthly supplies',
        ]);
        $service->deduct($owner, $deposit->fresh(), [
            'amount' => 3500, 'description' => 'DEMO-DEPOSIT: Applied to store purchase',
        ]);
    }
}
