<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Notification;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FreshnessAlertTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_overdue_freshness_is_reported_and_notified(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $product->update([
            'freshness_days' => 10,
            'expiry_date' => now()->addYear()->toDateString(),
        ]);

        $this->stock($product, $branch, now()->subDays(12));

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/inventory/batches?per_page=100')
            ->assertOk();

        $row = collect($response->json('data'))->firstWhere('product_id', $product->id);

        $this->assertNotNull($row);
        $this->assertTrue($row['freshness_expired']);
        $this->assertSame(10, $row['freshness_days']);
        $this->assertSame(now()->subDays(12)->toDateString(), $row['stocked_at']);
        $this->assertGreaterThan(0, $response->json('meta.summary.overdue_freshness.count'));

        $this->assertSame(1, Notification::query()
            ->where('user_id', $admin->id)
            ->where('type', 'inventory.freshness_overdue')
            ->count());

        // Repeated reads must not create duplicate notifications.
        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/inventory/batches?per_page=100')
            ->assertOk();

        $this->assertSame(1, Notification::query()
            ->where('user_id', $admin->id)
            ->where('type', 'inventory.freshness_overdue')
            ->count());
    }

    public function test_freshness_only_product_without_expiry_date_is_listed(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $product->update(['freshness_days' => 10, 'expiry_date' => null]);

        $this->stock($product, $branch, now()->subDays(12));

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/inventory/batches?per_page=100')
            ->assertOk();

        $row = collect($response->json('data'))->firstWhere('product_id', $product->id);

        $this->assertNotNull($row);
        $this->assertTrue($row['freshness_expired']);
        $this->assertNull($row['expiry_date']);
    }

    public function test_expired_product_raises_notification(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $product->update(['expiry_date' => now()->subDays(2)->toDateString()]);

        $this->stock($product, $branch, now()->subDays(20));

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/inventory/batches?per_page=100')
            ->assertOk();

        $this->assertSame(1, Notification::query()
            ->where('user_id', $admin->id)
            ->where('type', 'inventory.product_expired')
            ->count());
    }

    private function stock(Product $product, Branch $branch, \Illuminate\Support\Carbon $stockedAt): void
    {
        StockBatch::query()->insert([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'FRESH-'.$product->id,
            'quantity_received' => 5,
            'quantity_available' => 5,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
            'created_at' => $stockedAt,
            'updated_at' => $stockedAt,
        ]);

        InventoryBalance::query()->insert([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'quantity' => 5,
            'low_stock_threshold' => 0,
            'created_at' => $stockedAt,
            'updated_at' => $stockedAt,
        ]);
    }

    /**
     * @return array<string, string>
     */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
