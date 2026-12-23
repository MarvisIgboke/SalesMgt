<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use App\Support\PermissionCatalog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BusinessAdminUnrestrictedTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_business_admin_has_every_permission_role_gate_and_branch_access(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $admin->forceFill(['branch_ids' => [999], 'revoked_permissions' => ['purchases.approve']])->save();

        $this->assertTrue($admin->isBusinessAdmin());
        foreach (PermissionCatalog::all() as $permission) {
            $this->assertTrue($admin->can($permission), "Business Admin missing {$permission}");
        }
        $this->assertTrue($admin->hasRole('Sales Representative'));
        $this->assertTrue($admin->hasRole('Store Manager'));
        $this->assertTrue($admin->hasAllRoles(['Sales Representative', 'Store Manager']));
        $this->assertTrue($admin->hasAnyRole('Auditor'));
        $this->assertTrue($admin->hasBranchAccess(999));
        $this->assertTrue($admin->hasBranchAccess(12345));
        $this->assertTrue($admin->can('any.custom.gate'));

        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $this->assertFalse($cashier->isBusinessAdmin());
        $this->assertFalse($cashier->hasRole('Store Manager'));
        $this->assertFalse($cashier->can('staff.create'));
    }

    public function test_business_admin_can_open_shift_and_charge_pos_outside_geofence(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/branches/{$branch->id}/gps", [
                'latitude' => 6.5244, 'longitude' => 3.3792, 'allowed_radius_m' => 500,
            ])->assertOk();

        // Store Manager-only shift gate bypassed; geofence exempt.
        $shift = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', ['branch_id' => $branch->id, 'opening_cash' => 0])
            ->assertOk()->json('data');

        // Sales Representative-only POS charge gate bypassed; geofence exempt.
        StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'vault' => 'pos_sale', 'batch_number' => 'BA-ADMIN-TEST',
            'quantity_received' => 10, 'quantity_available' => 10,
            'cost_price' => (float) $product->cost_price, 'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'quantity' => 10, 'low_stock_threshold' => 0,
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => $shift['id'], 'user_id' => $admin->id, 'reference' => 'SES-BA-ADMIN',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
            'expected_cash' => 0, 'opening_stock_qty' => 10, 'opening_stock_value' => 2000,
            'approval_status' => 'approved',
        ]);

        $cartRef = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 1])
            ->assertOk()->json('data.reference');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cartRef, 'method' => 'cash', 'cash_received' => 1000,
            ])->assertOk()->assertJsonPath('data.status', 'completed');
    }
}
