<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Notification;
use App\Models\Product;
use App\Models\StockAdjustment;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StockAdjustmentApprovalTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_only_purchasing_can_increase_stock(): void
    {
        [$branch, $product] = $this->scene();
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/inventory/adjustments', [
                'product_id' => $product->id,
                'branch_id' => $branch->id,
                'quantity' => 5,
                'reason' => 'Found extra stock',
            ])->assertStatus(422)
            ->assertJsonPath('code', 'STOCK_INCREASE_PURCHASING_ONLY');

        $this->assertEquals(10, (float) $this->balance($branch, $product));
        $this->assertSame(0, StockAdjustment::query()->count());
    }

    public function test_reduction_is_pending_and_notifies_business_admin(): void
    {
        [$branch, $product, $manager] = $this->scene();

        $response = $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/inventory/adjustments', [
                'product_id' => $product->id,
                'branch_id' => $branch->id,
                'quantity' => -2,
                'reason' => 'Damaged units',
            ])->assertOk();

        $this->assertSame('pending', $response->json('data.status'));
        $this->assertEquals(10, (float) $this->balance($branch, $product));

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $notification = Notification::query()
            ->where('user_id', $admin->id)
            ->where('type', 'inventory.adjustment_pending')
            ->firstOrFail();

        $this->assertSame($response->json('data.id'), $notification->data['adjustment_id']);

        $trail = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson('/api/v1/inventory/adjustments?status=pending')
            ->assertOk();

        $pending = collect($trail->json('data'))->firstWhere('id', $response->json('data.id'));

        $this->assertNotNull($pending);
        $this->assertEquals(10, $pending['current_stock_qty']);
    }

    public function test_business_admin_approval_applies_reduction_and_notifies_requester(): void
    {
        [$branch, $product, $manager] = $this->scene();

        $adjustmentId = $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/inventory/adjustments', [
                'product_id' => $product->id,
                'branch_id' => $branch->id,
                'quantity' => -3,
                'reason' => 'Count correction',
            ])->assertOk()->json('data.id');

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/inventory/approvals/{$adjustmentId}", ['decision' => 'approved'])
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertEquals(7, (float) $this->balance($branch, $product));
        $this->assertEquals(10, (float) StockAdjustment::query()->findOrFail($adjustmentId)->balance_before);
        $this->assertEquals(7, (float) StockAdjustment::query()->findOrFail($adjustmentId)->balance_after);

        $this->assertSame(1, Notification::query()
            ->where('user_id', $manager->id)
            ->where('type', 'inventory.adjustment_decided')
            ->count());
    }

    public function test_inventory_officer_cannot_approve(): void
    {
        [$branch, $product, $manager] = $this->scene();

        $adjustmentId = $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/inventory/adjustments', [
                'product_id' => $product->id,
                'branch_id' => $branch->id,
                'quantity' => -1,
            ])->assertOk()->json('data.id');

        $officer = User::create([
            'name' => 'Inventory Officer',
            'email' => 'officer@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $officer->assignRole('Inventory Officer');

        $this->assertTrue($officer->can('inventory.approve'));

        $this->actingAs($officer, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/inventory/approvals/{$adjustmentId}", ['decision' => 'approved'])
            ->assertStatus(403);

        $this->assertSame('pending', StockAdjustment::query()->findOrFail($adjustmentId)->status);
        $this->assertEquals(10, (float) $this->balance($branch, $product));
    }

    public function test_rejected_adjustment_does_not_change_stock(): void
    {
        [$branch, $product, $manager] = $this->scene();

        $adjustmentId = $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/inventory/adjustments', [
                'product_id' => $product->id,
                'branch_id' => $branch->id,
                'quantity' => -2,
            ])->assertOk()->json('data.id');

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/inventory/approvals/{$adjustmentId}", [
                'decision' => 'rejected',
                'notes' => 'Already corrected in the last count.',
            ])->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->assertEquals(10, (float) $this->balance($branch, $product));
    }

    /**
     * @return array{0: Branch, 1: Product, 2: User}
     */
    private function scene(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'APPROVAL-TEST',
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
            'low_stock_threshold' => (float) $product->low_stock_threshold,
        ]);

        $manager = User::create([
            'name' => 'Store Manager',
            'email' => 'approval-manager@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        return [$branch, $product, $manager];
    }

    private function balance(Branch $branch, Product $product): float
    {
        return (float) InventoryBalance::query()
            ->where('branch_id', $branch->id)
            ->where('product_id', $product->id)
            ->value('quantity');
    }

    /**
     * @return array<string, string>
     */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
