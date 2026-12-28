<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\FinanceApproval;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\Refund;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RefundApprovalTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_refund_executes_only_after_finance_approval(): void
    {
        [$admin, $branch, $product, $saleId, $saleItemId] = $this->completedCashSale();

        $requested = $this->postJson("/api/v1/sales/{$saleId}/refund", [
            'reason' => 'Damaged goods',
            'items' => [['sale_item_id' => $saleItemId, 'quantity' => 2]],
        ])->assertOk();

        $requested->assertJsonPath('data.refund.status', 'pending')
            ->assertJsonPath('data.refund.type', 'refund_to_customer')
            ->assertJsonPath('data.sale.status', 'completed');
        $this->assertSame(6.0, $this->balanceFor($product, $branch));
        $this->assertSame('pending', Refund::query()->findOrFail($requested->json('data.refund.id'))->status);

        $approval = FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $requested->json('data.refund.id'))
            ->firstOrFail();
        $this->assertSame('refund', $approval->kind);

        $decided = $this->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();
        $decided->assertJsonPath('data.subject.reference', $requested->json('data.refund.reference'));

        $this->assertSame('completed', Refund::query()->findOrFail($approval->subject_id)->status);
        $this->assertSame('partially_refunded', $this->saleStatus($saleId));
        $this->assertSame(8.0, $this->balanceFor($product, $branch));

        $this->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertStatus(422);
    }

    public function test_debit_customer_charge_type_waits_for_finance_and_leaves_stock_untouched(): void
    {
        [$admin, $branch, $product, $saleId, $saleItemId] = $this->completedCashSale();

        $requested = $this->postJson("/api/v1/sales/{$saleId}/refund", [
            'type' => 'charge_customer',
            'reason' => 'Additional charge',
            'items' => [['sale_item_id' => $saleItemId, 'quantity' => 1]],
        ])->assertOk();
        $requested->assertJsonPath('data.refund.type', 'charge_customer')
            ->assertJsonPath('data.refund.status', 'pending');

        $approval = FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $requested->json('data.refund.id'))
            ->firstOrFail();

        $this->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('completed', Refund::query()->findOrFail($approval->subject_id)->status);
        $this->assertSame('completed', $this->saleStatus($saleId));
        $this->assertSame(6.0, $this->balanceFor($product, $branch));
    }

    public function test_finance_rejection_leaves_sale_and_stock_untouched(): void
    {
        [$admin, $branch, $product, $saleId, $saleItemId] = $this->completedCashSale();

        $requested = $this->postJson("/api/v1/sales/{$saleId}/refund", [
            'reason' => 'Customer changed mind',
            'items' => [['sale_item_id' => $saleItemId, 'quantity' => 2]],
        ])->assertOk();

        $approval = FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $requested->json('data.refund.id'))
            ->firstOrFail();

        $this->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'rejected'])
            ->assertOk();

        $this->assertSame('rejected', Refund::query()->findOrFail($approval->subject_id)->status);
        $this->assertSame('completed', $this->saleStatus($saleId));
        $this->assertSame(6.0, $this->balanceFor($product, $branch));

        // A rejected request does not block a new refund for the same items.
        $retry = $this->postJson("/api/v1/sales/{$saleId}/refund", [
            'reason' => 'Approved return',
            'items' => [['sale_item_id' => $saleItemId, 'quantity' => 2]],
        ])->assertOk();

        $newApproval = FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $retry->json('data.refund.id'))
            ->firstOrFail();

        $this->postJson("/api/v1/finance/requests/{$newApproval->id}/decide", ['decision' => 'approved'])
            ->assertOk();
        $this->assertSame(8.0, $this->balanceFor($product, $branch));
        $this->assertSame('partially_refunded', $this->saleStatus($saleId));
    }

    /** @return array{0: User, 1: Branch, 2: Product, 3: int, 4: int} */
    private function completedCashSale(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $admin->assignRole('Sales Representative');
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        $this->actingAs($admin, 'sanctum')
            ->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]);

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'REFUND-TEST-'.$product->id,
            'expiry_date' => null,
            'quantity_received' => 10,
            'quantity_available' => 10,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'quantity' => 10,
            'low_stock_threshold' => $product->low_stock_threshold,
        ]);

        Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-REFUND-'.$branch->id,
            'user_id' => $admin->id,
            'status' => 'open',
            'assigned_user_ids' => [],
            'opened_at' => now(),
            'opening_cash' => 0,
            'expected_cash' => 0,
        ]);

        $this->postJson('/api/v1/sale-sessions/open', [
            'shift_id' => Shift::query()->where('branch_id', $branch->id)->value('id'),
            'opening_balance' => 0,
            'stock_confirmation' => $this->stockConfirmation(),
        ])->assertOk();

        $reference = $this->postJson('/api/v1/pos/cart/items', [
            'product_id' => $product->id,
            'quantity' => 4,
        ])->assertOk()->json('data.reference');

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference,
            'method' => 'cash',
            'cash_received' => 800,
        ])->assertOk();

        $saleId = (int) $charge->json('data.sale.id');
        $saleItemId = (int) $this->getJson("/api/v1/sales/{$saleId}")->assertOk()->json('data.items.0.id');

        return [$admin, $branch, $product, $saleId, $saleItemId];
    }

    private function balanceFor(Product $product, Branch $branch): float
    {
        return (float) InventoryBalance::query()
            ->where('branch_id', $branch->id)
            ->where('product_id', $product->id)
            ->whereNull('variant_id')
            ->value('quantity');
    }

    private function saleStatus(int $saleId): string
    {
        return (string) $this->getJson("/api/v1/sales/{$saleId}")->assertOk()->json('data.status');
    }
}
