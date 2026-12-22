<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\StockAdjustment;
use App\Models\Supplier;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class VaultAdjustmentTraceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_store_vault_adjustment_requires_approval_and_only_changes_that_vault(): void
    {
        [$owner, $headers, $branch, $product] = $this->boot();

        $storeBatch = $this->seedBatch($branch, $product, 'store', 30, 50);
        $posBatch = $this->seedBatch($branch, $product, 'pos_sale', 10, 50);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'quantity' => 10,
            'low_stock_threshold' => null,
        ]);

        $adjustmentId = (int) $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/inventory/adjustments', [
                'branch_id' => $branch->id,
                'product_id' => $product->id,
                'vault' => 'store',
                'batch_id' => $storeBatch->id,
                'quantity' => -6,
                'reason' => 'Damaged in store',
            ])->assertOk()->json('data.id');

        $this->assertSame('pending', StockAdjustment::query()->findOrFail($adjustmentId)->status);
        $this->assertEquals(30, (float) $storeBatch->fresh()->quantity_available);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/inventory/approvals/{$adjustmentId}", ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.vault', 'store')
            ->assertJsonPath('data.batch_number', $storeBatch->batch_number);

        $this->assertEquals(24, (float) $storeBatch->fresh()->quantity_available);
        $this->assertEquals(10, (float) $posBatch->fresh()->quantity_available);
        $this->assertEquals(10, (float) InventoryBalance::query()
            ->where('branch_id', $branch->id)->where('product_id', $product->id)->value('quantity'));

        $movements = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/inventory/movements?vault=store&product_id='.$product->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $movements);
        $this->assertEquals(-6, $movements[0]['quantity']);
        $this->assertSame('store', $movements[0]['vault']);
        $this->assertSame($storeBatch->batch_number, $movements[0]['batch_number']);

        $trace = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/inventory/trace/{$product->id}?vault=store")
            ->assertOk()->json('data');
        $this->assertSame('store', $trace['vault']);
        $this->assertEquals(24, $trace['on_hand']);
        $this->assertCount(1, $trace['vault_batches']);
        $this->assertSame($storeBatch->batch_number, $trace['vault_batches'][0]['batch_number']);

        $posTrace = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/inventory/trace/{$product->id}?vault=pos_sale")
            ->assertOk()->json('data');
        $this->assertEquals(10, $posTrace['on_hand']);
        $this->assertSame($posBatch->batch_number, $posTrace['vault_batches'][0]['batch_number']);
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

    private function seedBatch(Branch $branch, Product $product, string $vault, float $qty, float $cost): StockBatch
    {
        return StockBatch::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'vault' => $vault,
            'product_id' => $product->id,
            'batch_number' => strtoupper($vault).'-ADJ-TEST',
            'expiry_date' => now()->addDays(60)->toDateString(),
            'quantity_received' => $qty,
            'quantity_available' => $qty,
            'cost_price' => $cost,
            'status' => 'available',
        ]);
    }
}
