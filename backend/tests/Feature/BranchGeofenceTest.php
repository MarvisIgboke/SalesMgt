<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\HrAttendance;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BranchGeofenceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_only_business_admin_sets_gps_and_default_radius_is_500m(): void
    {
        [$admin, $branch, $rep, $headers] = $this->boot();

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/branches/{$branch->id}/gps", [
                'latitude' => 6.5244, 'longitude' => 3.3792,
            ])->assertStatus(403);

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/branches/{$branch->id}/gps", [
                'latitude' => 6.5244, 'longitude' => 3.3792,
            ])->assertOk()->json('data');

        $this->assertEquals(6.5244, $response['latitude']);
        $this->assertEquals(3.3792, $response['longitude']);
        $this->assertSame(500, $response['allowed_radius_m']);
    }

    public function test_attendance_and_shift_session_pos_are_geofenced_and_admin_is_exempt(): void
    {
        [$admin, $branch, $rep, $headers] = $this->boot();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $headers['X-Branch-Id'] = (string) $branch->id;

        // No GPS configured yet -> no geofence.
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', ['time' => now()->setTime(8, 0)->toIso8601String(), 'note' => 'No GPS branch'])
            ->assertOk();
        HrAttendance::query()->delete();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/branches/{$branch->id}/gps", [
                'latitude' => 6.5244, 'longitude' => 3.3792, 'allowed_radius_m' => 500,
            ])->assertOk();

        // Missing auto GPS -> blocked.
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', ['time' => now()->setTime(8, 0)->toIso8601String(), 'note' => 'No GPS'])
            ->assertStatus(403)->assertJsonPath('code', 'GPS_REQUIRED');

        // Far away (~11km) -> blocked.
        $far = ['latitude' => 6.62, 'longitude' => 3.38];
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', $far + ['time' => now()->setTime(8, 0)->toIso8601String(), 'note' => 'Far'])
            ->assertStatus(403)->assertJsonPath('code', 'OUTSIDE_BRANCH_RADIUS');

        // Business Admin is exempt.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', ['time' => now()->setTime(8, 0)->toIso8601String(), 'note' => 'Admin remote'])
            ->assertOk();
        HrAttendance::query()->delete();

        // Nearby (~50m) -> allowed, records auto GPS.
        $near = ['latitude' => 6.5248, 'longitude' => 3.3792];
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', $near + ['time' => now()->setTime(8, 0)->toIso8601String(), 'note' => 'On site'])
            ->assertOk();
        $attendance = HrAttendance::query()->where('user_id', $rep->id)->firstOrFail();
        $this->assertSame('auto', $attendance->gps_source);
        $this->assertEquals($branch->id, $attendance->branch_id);
        $this->assertLessThan(500, (float) $attendance->gps_distance_m);

        // Store Manager opens shift outside radius -> blocked; admin opens shift (exempt).
        $manager = User::create([
            'name' => 'Geo Manager', 'email' => 'geo-manager@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');
        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', $far + ['branch_id' => $branch->id, 'opening_cash' => 0])
            ->assertStatus(403)->assertJsonPath('code', 'OUTSIDE_BRANCH_RADIUS');
        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', $near + ['branch_id' => $branch->id, 'opening_cash' => 0])
            ->assertOk();

        // Stock + POS charge by rep outside radius -> blocked, inside -> allowed.
        StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'vault' => 'pos_sale', 'batch_number' => 'GEO-TEST',
            'quantity_received' => 20, 'quantity_available' => 20,
            'cost_price' => (float) $product->cost_price, 'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'quantity' => 20, 'low_stock_threshold' => 0,
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => \App\Models\Shift::query()->where('branch_id', $branch->id)->latest('id')->value('id'),
            'user_id' => $rep->id, 'reference' => 'SES-GEO-TEST', 'status' => 'open',
            'opened_at' => now(), 'opening_balance' => 0, 'expected_cash' => 0,
            'opening_stock_qty' => 20, 'opening_stock_value' => 2400, 'approval_status' => 'approved',
        ]);

        $cartRef = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 1])
            ->assertOk()->json('data.reference');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', $far + [
                'reference' => $cartRef, 'method' => 'cash', 'cash_received' => 10000,
            ])->assertStatus(403)->assertJsonPath('code', 'OUTSIDE_BRANCH_RADIUS');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', $near + [
                'reference' => $cartRef, 'method' => 'cash', 'cash_received' => 10000,
            ])->assertOk();

        $sale = \App\Models\Sale::query()->where('branch_id', $branch->id)->latest('id')->firstOrFail();
        $this->assertSame('auto', $sale->gps_source);
        $this->assertEquals(6.5248, $sale->gps_lat);
        $this->assertNotNull($department);
    }

    /** @return array{0: User, 1: Branch, 2: User, 3: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $rep->forceFill(['branch_ids' => [$branch->id]])->save();

        return [$admin, $branch, $rep, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }
}
