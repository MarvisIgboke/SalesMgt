<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryTransaction;
use App\Models\Product;
use App\Models\PurchaseItem;
use App\Models\StockBatch;
use App\Models\Supplier;
use App\Models\User;
use App\Models\VaultTransfer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class VaultManagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_po_lines_get_sequential_batch_numbers_and_expiry_dates(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'store',
                'items' => [
                    [
                        'product_id' => $product->id,
                        'quantity' => 12,
                        'unit_cost' => 100,
                        'manufacturing_date' => now()->toDateString(),
                        'expiry_date' => now()->addDays(45)->toDateString(),
                        'freshness_date' => now()->addDays(10)->toDateString(),
                    ],
                    [
                        'product_id' => $product->id,
                        'quantity' => 8,
                        'unit_cost' => 100,
                        'expiry_date' => now()->addDays(90)->toDateString(),
                    ],
                ],
            ])->assertOk();

        $items = PurchaseItem::query()->where('purchase_order_id', $response->json('data.id'))->orderBy('id')->get();
        $this->assertCount(2, $items);
        $this->assertMatchesRegularExpression('/^BAT-\d{8}-0001$/', (string) $items[0]->batch_number);
        $this->assertMatchesRegularExpression('/^BAT-\d{8}-0002$/', (string) $items[1]->batch_number);
        $this->assertSame(now()->addDays(45)->toDateString(), $items[0]->expiry_date->toDateString());
        $this->assertSame(now()->addDays(10)->toDateString(), $items[0]->freshness_date->toDateString());
        $this->assertSame(now()->addDays(90)->toDateString(), $items[1]->expiry_date->toDateString());
    }

    public function test_direct_and_store_po_receipts_populate_their_vaults_with_po_batch_data(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $directId = (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'direct',
                'items' => [[
                    'product_id' => $product->id,
                    'quantity' => 15,
                    'unit_cost' => 80,
                    'expiry_date' => now()->addDays(60)->toDateString(),
                ]],
            ])->assertOk()->json('data.id');

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$directId}/approve", ['destination' => 'direct'])
            ->assertOk();

        $posBatch = StockBatch::query()->where('vault', 'pos_sale')->firstOrFail();
        $this->assertEquals(15, (float) $posBatch->quantity_available);
        $this->assertSame(now()->addDays(60)->toDateString(), $posBatch->expiry_date->toDateString());
        $this->assertNotEmpty($posBatch->batch_number);

        $storeId = (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'store',
                'items' => [[
                    'product_id' => $product->id,
                    'quantity' => 25,
                    'unit_cost' => 80,
                    'expiry_date' => now()->addDays(120)->toDateString(),
                    'freshness_date' => now()->addDays(20)->toDateString(),
                ]],
            ])->assertOk()->json('data.id');

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$storeId}/approve", ['destination' => 'store'])
            ->assertOk();
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$storeId}/store-approve", [])
            ->assertOk();

        $storeBatch = StockBatch::query()->where('vault', 'store')->firstOrFail();
        $this->assertEquals(25, (float) $storeBatch->quantity_available);
        $this->assertSame(now()->addDays(120)->toDateString(), $storeBatch->expiry_date->toDateString());
        $this->assertSame(now()->addDays(20)->toDateString(), $storeBatch->freshness_date->toDateString());
        $this->assertNotSame($posBatch->batch_number, $storeBatch->batch_number);
    }

    public function test_dashboard_reports_vault_stats_lists_charts_and_performance(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $this->seedVaultStock($branch, $product, 'pos_sale', 10, 50);
        $this->seedVaultStock($branch, $product, 'store', 30, 50);
        $this->seedVaultStock($branch, $product, 'expired_damaged', 5, 50);

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/vaults/dashboard')->assertOk();

        $data = $response->json('data');
        $this->assertEquals(10, $data['stats']['pos_sale']['quantity']);
        $this->assertEquals(500, $data['stats']['pos_sale']['amount']);
        $this->assertSame(1, $data['stats']['pos_sale']['product_count']);
        $this->assertEquals(30, $data['stats']['store']['quantity']);
        $this->assertEquals(5, $data['stats']['expired_damaged']['quantity']);
        $this->assertEquals(45, $data['totals']['quantity']);
        $this->assertCount(3, $data['charts']['value_share']);
        $this->assertCount(1, $data['vault_lists']['store']);
        $this->assertCount(1, $data['all_products']);
        $this->assertCount(3, $data['performance']);
    }

    public function test_store_staff_can_request_transfer_and_only_permitted_admin_approves(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $source = $this->seedVaultStock($branch, $product, 'store', 40, 60, now()->addDays(15)->toDateString());

        $keeper = User::create([
            'name' => 'Store Keeper', 'email' => 'vault-keeper@demo.local', 'password' => 'password',
            'business_id' => (int) $owner->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $keeper->assignRole('Store Manager');

        $request = $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id,
                'from_vault' => 'store',
                'to_vault' => 'pos_sale',
                'items' => [['product_id' => $product->id, 'batch_id' => $source->id, 'quantity' => 12]],
            ])->assertOk()->json('data');

        $transferId = (int) $request['id'];
        $this->assertSame('pending', $request['status']);
        $this->assertEquals(40, (float) $source->fresh()->quantity_available);
        $this->assertSame(1, count($this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/vaults/dashboard')->assertOk()->json('data.pending_transfers')));

        // Store staff cannot approve.
        $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/vaults/transfers/{$transferId}/decide", ['decision' => 'approved'])
            ->assertStatus(403);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/vaults/transfers/{$transferId}/decide", ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $this->assertEquals(28, (float) $source->fresh()->quantity_available);
        $destination = StockBatch::query()->where('vault', 'pos_sale')->where('batch_number', $source->batch_number)->firstOrFail();
        $this->assertEquals(12, (float) $destination->quantity_available);
        $this->assertSame($source->expiry_date->toDateString(), $destination->expiry_date->toDateString());
        $this->assertSame(2, InventoryTransaction::query()->where('reference', $request['reference'])->count());
    }

    public function test_rejected_transfer_leaves_stock_untouched_and_expired_vault_requires_reason(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $source = $this->seedVaultStock($branch, $product, 'pos_sale', 20, 40);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id,
                'from_vault' => 'pos_sale',
                'to_vault' => 'expired_damaged',
                'items' => [['product_id' => $product->id, 'quantity' => 4]],
            ])->assertStatus(422)->assertJsonPath('code', 'REASON_REQUIRED');

        $transferId = (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id,
                'from_vault' => 'pos_sale',
                'to_vault' => 'expired_damaged',
                'reason' => 'Damaged packaging',
                'items' => [['product_id' => $product->id, 'quantity' => 4]],
            ])->assertOk()->json('data.id');

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/vaults/transfers/{$transferId}/decide", ['decision' => 'rejected', 'notes' => 'Return to sale'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->assertEquals(20, (float) $source->fresh()->quantity_available);
        $this->assertSame(0, StockBatch::query()->where('vault', 'expired_damaged')->count());
    }

    public function test_expiry_quarantine_transfer_moves_batch_only_after_approval(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $expired = now()->subDays(3)->toDateString();
        $source = $this->seedVaultStock($branch, $product, 'pos_sale', 12, 40, $expired);

        $keeper = User::create([
            'name' => 'Quarantine Keeper', 'email' => 'quarantine-keeper@demo.local', 'password' => 'password',
            'business_id' => (int) $owner->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $keeper->assignRole('Store Manager');

        $transfer = $this->actingAs($keeper, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id,
                'from_vault' => 'pos_sale',
                'to_vault' => 'expired_damaged',
                'reason' => 'Expired stock — move to quarantine',
                'items' => [['product_id' => $product->id, 'batch_id' => $source->id, 'quantity' => 12]],
            ])->assertOk()->json('data');
        $this->assertSame('pending', $transfer['status']);
        $this->assertSame('expired_damaged', $transfer['to_vault']);
        $this->assertSame('pos_sale', $source->fresh()->vault);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers/'.$transfer['id'].'/decide', ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $this->assertEquals(0, (float) $source->fresh()->quantity_available);
        $destination = StockBatch::query()->where('vault', 'expired_damaged')
            ->where('batch_number', $source->batch_number)->firstOrFail();
        $this->assertEquals(12, (float) $destination->quantity_available);
        $this->assertSame($expired, $destination->expiry_date->toDateString());
        $this->assertSame('Expired stock — move to quarantine', $transfer['reason']);
    }

    public function test_pos_sale_is_blocked_when_pos_vault_is_short(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $this->seedVaultStock($branch, $product, 'store', 50, 40);

        $this->expectException(\App\Exceptions\ApiException::class);
        $this->expectExceptionMessage('POS/SALE vault');

        app(\App\Services\InventoryService::class)->consumeFefo(
            (int) $branch->id,
            (int) $product->id,
            null,
            5,
            'out',
            'TEST-POS',
            (int) $owner->id,
        );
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

        return [$owner, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id], $branch, $product];
    }

    private function seedVaultStock(Branch $branch, Product $product, string $vault, float $quantity, float $cost, ?string $expiry = null): StockBatch
    {
        return StockBatch::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'vault' => $vault,
            'product_id' => $product->id,
            'batch_number' => strtoupper($vault).'-TEST-1',
            'expiry_date' => $expiry,
            'quantity_received' => $quantity,
            'quantity_available' => $quantity,
            'cost_price' => $cost,
            'status' => 'available',
        ]);
    }
}
