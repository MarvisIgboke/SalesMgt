<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\GoodsReceipt;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Store;
use App\Models\StoreStock;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class PurchaseWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_purchase_officer_can_initiate_but_cashier_cannot(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $officer = User::create([
            'name' => 'Purchase Officer', 'email' => 'po@demo.local', 'password' => 'password',
            'business_id' => (int) $owner->business_id, 'is_active' => true,
        ]);
        $officer->assignRole('Purchase Officer');

        $this->actingAs($officer, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', $this->orderPayload($branch, $product))
            ->assertOk()->assertJsonPath('data.status', 'pending_approval');

        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', $this->orderPayload($branch, $product))
            ->assertStatus(403);
    }

    public function test_direct_approval_updates_branch_stock_immediately(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $orderId = $this->createOrder($owner, $headers, $branch, $product);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$orderId}/approve", ['destination' => 'direct'])
            ->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.destination', 'direct');

        $balance = InventoryBalance::query()
            ->where('product_id', $product->id)->where('branch_id', $branch->id)->first();
        $this->assertEquals(10, (float) $balance->quantity);
        $this->assertSame(1, GoodsReceipt::query()->count());
    }

    public function test_store_destination_waits_for_store_approval(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $orderId = $this->createOrder($owner, $headers, $branch, $product);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$orderId}/approve", ['destination' => 'store'])
            ->assertOk()
            ->assertJsonPath('data.status', 'awaiting_store')
            ->assertJsonPath('data.destination', 'store');

        // No branch stock yet.
        $this->assertSame(0, (int) InventoryBalance::query()
            ->where('product_id', $product->id)->where('branch_id', $branch->id)->count());

        $store = Store::query()->create([
            'business_id' => (int) $owner->business_id,
            'name' => 'Central Store',
            'code' => 'MAIN',
            'is_active' => true,
        ]);
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$orderId}/store-approve", [])
            ->assertOk()->assertJsonPath('data.status', 'store_received');

        $stock = StoreStock::query()->where('store_id', $store->id)
            ->where('product_id', $product->id)->firstOrFail();
        $this->assertEquals(10, (float) $stock->quantity);
    }

    public function test_evidence_images_are_limited_to_five(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $orderId = $this->createOrder($owner, $headers, $branch, $product);

        for ($i = 0; $i < 5; $i += 1) {
            $this->actingAs($owner, 'sanctum')->withHeaders($headers)
                ->post("/api/v1/purchasing/orders/{$orderId}/evidences", [
                    'evidences' => [UploadedFile::fake()->image("evidence-{$i}.png")],
                ])->assertOk();
        }
        $this->assertSame(5, PurchaseOrder::query()->findOrFail($orderId)->evidences()->count());

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/purchasing/orders/{$orderId}/evidences", [
                'evidences' => [UploadedFile::fake()->image('evidence-6.png')],
            ])->assertStatus(422)->assertJsonPath('code', 'TOO_MANY_EVIDENCES');
    }

    public function test_destination_can_be_chosen_at_creation(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $payload = $this->orderPayload($branch, $product);
        $payload['destination'] = 'store';

        $orderId = (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', $payload)
            ->assertOk()->assertJsonPath('data.destination', 'store')->json('data.id');

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$orderId}/approve", [])
            ->assertOk()
            ->assertJsonPath('data.status', 'awaiting_store')
            ->assertJsonPath('data.destination', 'store');
    }

    public function test_csv_import_creates_pending_orders(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $csv = "product,quantity,unit_cost,branch\n"
            ."{$product->name},4,100,{$branch->name}\n"
            ."{$product->name},6,100,{$branch->name}\n";

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/purchasing/orders/import', [
                'file' => UploadedFile::fake()->createWithContent('orders.csv', $csv),
            ])->assertOk();

        $this->assertSame(2, $response->json('data.imported'));
        $this->assertSame(2, PurchaseOrder::query()->where('status', 'pending_approval')->count());
    }

    public function test_csv_import_skips_blank_quantity_rows_from_prefilled_template(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $other = \App\Models\Product::query()->whereKeyNot($product->id)->firstOrFail();
        $csv = "reference,branch,product,quantity,unit_cost\n"
            ."PO-IMPORT-1,{$branch->name},{$product->sku},3,100\n"
            ."PO-IMPORT-1,{$branch->name},{$other->sku},,\n"
            ."PO-IMPORT-1,{$branch->name},{$other->sku},0,100\n"
            ."PO-IMPORT-1,{$branch->name},{$product->sku},2,100\n";

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/purchasing/orders/import', [
                'file' => UploadedFile::fake()->createWithContent('template.csv', $csv),
            ])->assertOk();

        $this->assertSame(1, $response->json('data.imported'));
        $order = PurchaseOrder::query()->where('status', 'pending_approval')->firstOrFail();
        $this->assertSame(2, $order->items()->count());
        $this->assertEquals(500, (float) $order->total);

        $blank = "reference,branch,product,quantity\n"
            ."PO-IMPORT-2,{$branch->name},{$product->sku},\n";
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/purchasing/orders/import', [
                'file' => UploadedFile::fake()->createWithContent('blank.csv', $blank),
            ])->assertStatus(422)->assertJsonPath('code', 'NO_QUANTITIES');
    }

    /** @return array{0: User, 1: array<string, string>, 2: Branch, 3: Product} */
    private function boot(): array
    {
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->firstOrFail();

        if (Supplier::query()->count() === 0) {
            Supplier::query()->create(['business_id' => (int) $owner->business_id, 'name' => 'Test Supplier']);
        }

        return [
            $owner,
            ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id],
            $branch,
            $product,
        ];
    }

    /** @param array<string, string> $headers */
    private function orderPayload(Branch $branch, Product $product): array
    {
        return [
            'branch_id' => $branch->id,
            'items' => [['product_id' => $product->id, 'quantity' => 10, 'unit_cost' => 120]],
        ];
    }

    /** @param array<string, string> $headers */
    private function createOrder(User $owner, array $headers, Branch $branch, Product $product): int
    {
        return (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', $this->orderPayload($branch, $product))
            ->assertOk()->json('data.id');
    }
}
