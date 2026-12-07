<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\Sale;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class FinanceApprovalFlowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_default_mode_is_full_gate(): void
    {
        $this->assertSame('full_gate', \App\Services\FinanceApprovalService::mode());
    }

    public function test_sale_is_verified_only_after_finance_approval_and_receipt_can_be_attached(): void
    {
        Storage::fake('public');

        [$rep, $product, $branch] = $this->saleScene();
        $finance = $this->financeOfficer($branch);

        $reference = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 3])
            ->assertOk()->json('data.reference');

        $charge = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $reference,
                'method' => 'cash',
                'cash_received' => 1000,
            ])->assertOk();

        $this->assertSame('awaiting_verification', $charge->json('data.status'));
        $saleId = $charge->json('data.sale.id');

        $this->assertEquals(10, (float) InventoryBalance::query()
            ->where('product_id', $product->id)->value('quantity'));

        $approval = FinanceApproval::query()
            ->where('subject_type', 'sale')
            ->where('subject_id', $saleId)
            ->firstOrFail();

        $this->assertSame('sale_verification', $approval->kind);

        $upload = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->post("/api/v1/pos/sales/{$saleId}/receipt", [
                'receipt' => UploadedFile::fake()->image('receipt.png'),
            ])->assertOk();

        $this->assertNotEmpty($upload->json('data.receipt_path'));

        $queue = $this->actingAs($finance, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/finance/requests')
            ->assertOk();

        $this->assertNotEmpty($queue->json('data'));

        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $sale = Sale::query()->findOrFail($saleId);
        $this->assertSame('verified', $sale->status);
        $this->assertSame('verified', $sale->verification_status);
        $this->assertEquals(7, (float) InventoryBalance::query()
            ->where('product_id', $product->id)->value('quantity'));
    }

    public function test_discount_sale_is_tagged_for_finance_approval(): void
    {
        [$rep, $product, $branch] = $this->saleScene();
        $this->financeOfficer($branch);

        $reference = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 2])
            ->assertOk()->json('data.reference');

        $cart = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->putJson('/api/v1/pos/cart/items/1', [
                'reference' => $reference,
                'quantity' => 2,
                'discount' => 50,
            ])->assertOk();

        $this->assertEquals(50, $cart->json('data.discount_total'));

        $charge = $this->actingAs($rep, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $reference,
                'method' => 'cash',
                'cash_received' => 1000,
            ])->assertOk();

        $approval = FinanceApproval::query()
            ->where('subject_type', 'sale')
            ->where('subject_id', $charge->json('data.sale.id'))
            ->firstOrFail();

        $this->assertSame('discount_sale', $approval->kind);
    }

    public function test_price_change_waits_for_finance_approval(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $finance = $this->financeOfficer(Branch::query()->where('code', 'HQ')->firstOrFail());
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->putJson("/api/v1/products/{$product->id}", [
                'selling_price' => 999,
                'department_id' => $product->department_id,
            ])->assertOk();

        $this->assertEquals(200, (float) $product->fresh()->selling_price);

        $approval = FinanceApproval::query()
            ->where('subject_type', 'product')
            ->where('subject_id', $product->id)
            ->firstOrFail();

        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers())
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertEquals(999, (float) $product->fresh()->selling_price);
    }

    public function test_expense_is_approved_through_finance_queue(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $finance = $this->financeOfficer(Branch::query()->where('code', 'HQ')->firstOrFail());

        $expense = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/expenses', [
                'description' => 'Office supplies',
                'amount' => 500,
            ])->assertOk()->json('data.id');

        $approval = FinanceApproval::query()
            ->where('subject_type', 'expense')
            ->where('subject_id', $expense)
            ->firstOrFail();

        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers())
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('approved', Expense::query()->findOrFail($expense)->status);
    }

    /**
     * @return array{0: User, 1: Product, 2: Branch}
     */
    private function saleScene(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'FIN-TEST',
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
            'low_stock_threshold' => 0,
        ]);

        $manager = User::create([
            'name' => 'Finance Test Manager',
            'email' => 'fin-manager@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $rep = User::create([
            'name' => 'Finance Test Rep',
            'email' => 'fin-rep@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'department_id' => $department->id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shift = \App\Models\Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-FIN-TEST',
            'user_id' => $manager->id,
            'status' => 'open',
            'assigned_user_ids' => [$rep->id],
            'opened_at' => now(),
            'opening_cash' => 0,
            'expected_cash' => 0,
            'approval_status' => 'approved',
        ]);

        $session = \App\Models\SaleSession::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'shift_id' => $shift->id,
            'user_id' => $rep->id,
            'reference' => 'SES-FIN-TEST',
            'status' => 'open',
            'opened_at' => now(),
            'opening_balance' => 0,
            'expected_cash' => 0,
            'opening_stock_qty' => 10,
            'opening_stock_value' => 1200,
            'approval_status' => 'approved',
        ]);

        return [$rep, $product, $branch];
    }

    private function financeOfficer(Branch $branch): User
    {
        $user = User::create([
            'name' => 'Finance Officer',
            'email' => 'fin-officer@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $user->assignRole('Finance Officer');

        return $user;
    }

    /**
     * @return array<string, string>
     */
    private function headers(?Branch $branch = null): array
    {
        return [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) ($branch?->id ?? 1),
        ];
    }
}
