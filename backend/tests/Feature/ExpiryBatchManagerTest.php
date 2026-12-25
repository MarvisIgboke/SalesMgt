<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Product;
use App\Models\PurchaseItem;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class ExpiryBatchManagerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_expiry_manager_tracks_each_po_item_batch_separately(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'direct',
                'items' => [
                    [
                        'product_id' => $product->id,
                        'quantity' => 6,
                        'unit_cost' => 100,
                        'expiry_date' => now()->subDays(2)->toDateString(),
                        'freshness_date' => now()->addDays(10)->toDateString(),
                    ],
                    [
                        'product_id' => $product->id,
                        'quantity' => 9,
                        'unit_cost' => 100,
                        'expiry_date' => now()->addDays(120)->toDateString(),
                    ],
                ],
            ])->assertOk();

        $poReference = (string) $response->json('data.reference');
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders/'.$response->json('data.id').'/approve', ['destination' => 'direct'])
            ->assertOk();

        $lines = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?per_page=100')
            ->assertOk()
            ->json('data');

        $items = collect($lines)->filter(fn ($row) => ($row['po_reference'] ?? null) === $poReference)->values();
        $this->assertCount(2, $items);
        $this->assertNotSame($items[0]['batch_number'], $items[1]['batch_number']);
        $this->assertSame('pos_sale', $items[0]['vault']);
        $this->assertEquals(6, $items[0]['quantity_available']);
        $this->assertEquals(9, $items[1]['quantity_available']);
        $this->assertSame(now()->subDays(2)->toDateString(), $items[0]['expiry_date']);
        $this->assertSame('expired', $items[0]['bucket']);
        $this->assertSame(now()->addDays(120)->toDateString(), $items[1]['expiry_date']);
        $this->assertSame('stable', $items[1]['bucket']);
        $this->assertTrue($items[0]['freshness_expired'] === false);
    }

    public function test_expiry_manager_filters_by_vault_and_searches_batch_and_po_reference(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $order = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'store',
                'items' => [[
                    'product_id' => $product->id,
                    'quantity' => 12,
                    'unit_cost' => 50,
                    'expiry_date' => now()->addDays(20)->toDateString(),
                    'freshness_date' => now()->subDays(1)->toDateString(),
                ]],
            ])->assertOk()->json('data');

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders/'.$order['id'].'/approve', ['destination' => 'store'])
            ->assertOk();
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders/'.$order['id'].'/store-approve', [])
            ->assertOk();

        $storeRows = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?vault=store')
            ->assertOk()
            ->json('data');

        $this->assertCount(1, $storeRows);
        $row = $storeRows[0];
        $this->assertSame('store', $row['vault']);
        $this->assertSame('Store Vault', $row['vault_label']);
        $this->assertSame($order['reference'], $row['po_reference']);
        $this->assertSame(now()->subDays(1)->toDateString(), $row['freshness_date']);
        $this->assertTrue($row['freshness_expired']);
        $this->assertSame('near', $row['bucket']);

        $byBatch = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?search='.urlencode((string) $row['batch_number']))
            ->assertOk()->json('data');
        $this->assertCount(1, $byBatch);
        $this->assertSame($order['reference'], $byBatch[0]['po_reference']);
        $this->assertSame(1, PurchaseItem::query()->where('batch_number', $row['batch_number'])->count());

        $response = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?vault=store')
            ->assertOk();
        $freshnessSummary = $response->json('meta.summary.overdue_freshness');
        $this->assertSame(1, $freshnessSummary['count']);
        $this->assertEquals(12, $freshnessSummary['quantity']);
        $this->assertSame(1, $response->json('meta.summary.all.count'));
        $this->assertSame(1, $response->json('meta.vault_summary.store.overdue_freshness.count'));
        $this->assertSame(0, $response->json('meta.vault_summary.pos_sale.overdue_freshness.count'));
        $this->assertArrayHasKey('expired_damaged', $response->json('meta.vault_summary'));
    }

    public function test_po_batch_list_filters_by_batch_number_and_stocked_date(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $oldDate = now()->subDays(5)->toDateString();
        $today = now()->toDateString();

        $makeBatch = function (string $stockedOn) use ($owner, $headers, $branch, $product) {
            $order = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/purchasing/orders', [
                    'branch_id' => $branch->id,
                    'destination' => 'direct',
                    'items' => [[
                        'product_id' => $product->id,
                        'quantity' => 5,
                        'unit_cost' => 100,
                        'expiry_date' => now()->addDays(60)->toDateString(),
                    ]],
                ])->assertOk()->json('data');
            $this->actingAs($owner, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/purchasing/orders/'.$order['id'].'/approve', ['destination' => 'direct'])
                ->assertOk();
            $batchNumber = (string) PurchaseItem::query()->where('purchase_order_id', $order['id'])->value('batch_number');
            \App\Models\StockBatch::query()->where('batch_number', $batchNumber)
                ->where('branch_id', $branch->id)
                ->update(['created_at' => Carbon::parse($stockedOn)->setTime(10, 0)]);

            return ['reference' => (string) $order['reference'], 'batch' => $batchNumber];
        };

        $old = $makeBatch($oldDate);
        $new = $makeBatch($today);
        $this->assertNotSame($old['batch'], $new['batch']);

        $byBatch = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?search='.urlencode($new['batch']))
            ->assertOk()->json('data');
        $this->assertCount(1, $byBatch);
        $this->assertSame($new['reference'], $byBatch[0]['po_reference']);
        $this->assertSame($today, $byBatch[0]['stocked_at']);

        $byDate = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?date_from='.$oldDate.'&date_to='.$oldDate)
            ->assertOk()->json('data');
        $this->assertCount(1, $byDate);
        $this->assertSame($old['batch'], $byDate[0]['batch_number']);
        $this->assertSame($old['reference'], $byDate[0]['po_reference']);

        $combined = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?search='.urlencode($old['batch']).'&date_from='.$today)
            ->assertOk()->json('data');
        $this->assertCount(0, $combined);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?date_from=not-a-date')
            ->assertStatus(422);
    }

    public function test_batches_can_be_filtered_by_supplier(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();
        $supplier = Supplier::create(['business_id' => (int) $branch->business_id, 'name' => 'Batch Supplier']);

        \App\Models\StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'vault' => 'pos_sale', 'product_id' => $product->id, 'supplier_id' => $supplier->id,
            'batch_number' => 'SUP-BATCH-1', 'quantity_received' => 10, 'quantity_available' => 10,
            'cost_price' => 100, 'status' => 'available',
        ]);

        $rows = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?supplier_id='.$supplier->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $rows);
        $this->assertSame('SUP-BATCH-1', $rows[0]['batch_number']);
        $this->assertSame((int) $supplier->id, (int) $rows[0]['supplier_id']);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/batches?supplier_id=999999')
            ->assertOk()->assertJsonCount(0, 'data');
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
}
