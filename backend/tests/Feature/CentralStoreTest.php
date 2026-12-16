<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Store;
use App\Models\StoreRequisition;
use App\Models\StoreStock;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CentralStoreTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_goods_received_into_store_increase_stock_and_ledger(): void
    {
        [$admin, $branch, $product, $headers] = $this->boot();
        $order = $this->approvedOrder($branch, $product, $admin);

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/receive', [
                'purchase_order_id' => $order->id,
                'receipt_date' => now()->toDateString(),
            ])->assertOk();

        $this->assertNotEmpty($response->json('data.reference'));
        $this->assertEquals(100, (float) StoreStock::query()->value('quantity'));

        $ledger = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/store/ledger')->assertOk()->json('data');
        $this->assertCount(1, $ledger);
        $this->assertEquals(100, $ledger[0]['quantity']);
        $this->assertEquals('receipt_in', $ledger[0]['type']);
    }

    public function test_approved_requisition_updates_branch_pos_stock(): void
    {
        [$admin, $branch, $product, $headers] = $this->boot();
        $order = $this->approvedOrder($branch, $product, $admin);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/receive', ['purchase_order_id' => $order->id])->assertOk();

        $manager = $this->makeUser('branch-manager@demo.local', 'Branch Manager', 'Branch Manager', $branch);
        $keeper = $this->makeUser('store-keeper@demo.local', 'Store Keeper', 'Store Manager', $branch);

        $requestId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/requests', [
                'branch_id' => $branch->id,
                'items' => [['product_id' => $product->id, 'requested_qty' => 30]],
            ])->assertOk()->json('data.id');

        $itemId = StoreRequisition::query()->findOrFail($requestId)->items()->value('id');

        $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/store/requests/{$requestId}/approve", [
                'lines' => [['item_id' => $itemId, 'approved_qty' => 30]],
            ])->assertOk()->assertJsonPath('data.status', 'issued');

        $this->assertEquals(70, (float) StoreStock::query()->value('quantity'));
        $this->assertEquals(30, (float) InventoryBalance::query()
            ->where('branch_id', $branch->id)->where('product_id', $product->id)->value('quantity'));
    }

    public function test_partial_approval_keeps_backorder_and_reject_works(): void
    {
        [$admin, $branch, $product, $headers] = $this->boot();
        $order = $this->approvedOrder($branch, $product, $admin);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/receive', ['purchase_order_id' => $order->id])->assertOk();

        $keeper = $this->makeUser('partial-keeper@demo.local', 'Partial Keeper', 'Store Manager', $branch);
        $manager = $this->makeUser('partial-manager@demo.local', 'Partial Manager', 'Branch Manager', $branch);

        $requestId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/requests', [
                'branch_id' => $branch->id,
                'items' => [['product_id' => $product->id, 'requested_qty' => 80]],
            ])->assertOk()->json('data.id');
        $item = StoreRequisition::query()->findOrFail($requestId)->items()->first();

        $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/store/requests/{$requestId}/approve", [
                'lines' => [['item_id' => $item->id, 'approved_qty' => 25]],
            ])->assertOk()->assertJsonPath('data.status', 'partially_issued');

        $item->refresh();
        $this->assertEquals(25, (float) $item->issued_qty);
        $this->assertEquals(55, (float) $item->present()['balance_qty']);

        $secondId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/requests', [
                'branch_id' => $branch->id,
                'items' => [['product_id' => $product->id, 'requested_qty' => 5]],
            ])->assertOk()->json('data.id');
        $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/store/requests/{$secondId}/reject", ['reason' => 'Out of stock'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');
    }

    public function test_over_approval_is_rejected(): void
    {
        [$admin, $branch, $product, $headers] = $this->boot();
        $order = $this->approvedOrder($branch, $product, $admin);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/receive', ['purchase_order_id' => $order->id])->assertOk();

        $keeper = $this->makeUser('over-keeper@demo.local', 'Over Keeper', 'Store Manager', $branch);
        $manager = $this->makeUser('over-manager@demo.local', 'Over Manager', 'Branch Manager', $branch);

        $requestId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/requests', [
                'branch_id' => $branch->id,
                'items' => [['product_id' => $product->id, 'requested_qty' => 40]],
            ])->assertOk()->json('data.id');
        $item = StoreRequisition::query()->findOrFail($requestId)->items()->first();

        $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/store/requests/{$requestId}/approve", [
                'lines' => [['item_id' => $item->id, 'approved_qty' => 500]],
            ])->assertStatus(422)->assertJsonPath('code', 'OVER_APPROVAL');
    }

    public function test_store_eod_reports_activity(): void
    {
        [$admin, $branch, $product, $headers] = $this->boot();
        $order = $this->approvedOrder($branch, $product, $admin);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/store/receive', ['purchase_order_id' => $order->id])->assertOk();

        $doc = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/store/eod?date='.now()->toDateString())
            ->assertOk()->json('data');

        $this->assertSame('Store End of Day Report', $doc['document_name']);
        $this->assertSame('Central Store', $doc['branch_name']);
        $this->assertCount(3, $doc['sections']);
        $this->assertEquals(100, collect($doc['sections'][0]['kpis'])->firstWhere('label', 'Goods received')['value']);
    }

    /** @return array{0: User, 1: Branch, 2: Product, 3: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        return [$admin, $branch, $product, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }

    private function makeUser(string $email, string $name, string $role, Branch $branch): User
    {
        $user = User::create([
            'name' => $name, 'email' => $email, 'password' => 'password',
            'business_id' => $branch->business_id, 'branch_ids' => [$branch->id],
            'salary' => 0, 'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    private function approvedOrder(Branch $branch, Product $product, User $admin): PurchaseOrder
    {
        $supplier = \App\Models\Supplier::query()->first();
        if ($supplier === null) {
            $supplier = \App\Models\Supplier::create([
                'business_id' => $branch->business_id,
                'name' => 'Store Test Supplier',
                'contact_name' => 'Supplier Rep',
                'created_by' => $admin->id,
            ]);
        }

        $order = PurchaseOrder::create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'PO-STORE-'.random_int(1000, 9999),
            'supplier_id' => $supplier->id,
            'status' => 'approved',
            'total' => 100 * (float) $product->cost_price,
            'created_by' => $admin->id,
        ]);
        $order->items()->create([
            'product_id' => $product->id,
            'variant_id' => null,
            'quantity' => 100,
            'unit_cost' => (float) $product->cost_price,
        ]);

        return $order;
    }
}
