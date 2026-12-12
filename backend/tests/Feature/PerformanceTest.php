<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PerformanceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_performance_ranks_products_departments_staff_and_branches(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'PERF-TEST',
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

        $rep = User::create([
            'name' => 'Top Rep',
            'email' => 'perf-rep@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'department_id' => $department->id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shift = Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-PERF',
            'user_id' => $admin->id,
            'status' => 'open',
            'assigned_user_ids' => [$rep->id],
            'opened_at' => now(),
            'opening_cash' => 0,
            'expected_cash' => 0,
            'approval_status' => 'approved',
        ]);
        SaleSession::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'shift_id' => $shift->id,
            'user_id' => $rep->id,
            'reference' => 'SES-PERF',
            'status' => 'open',
            'opened_at' => now(),
            'opening_balance' => 0,
            'expected_cash' => 0,
            'opening_stock_qty' => 10,
            'opening_stock_value' => 1200,
            'approval_status' => 'approved',
        ]);

        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $reference = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 3])
            ->assertOk()->json('data.reference');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $reference,
                'method' => 'cash',
                'cash_received' => 1000,
            ])->assertOk();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/performance?period=today')
            ->assertOk();

        $data = $response->json('data');

        $this->assertEquals(600, $data['summary']['gross_sales']);
        $this->assertEquals(3, $data['summary']['units_sold']);
        $this->assertSame(1, $data['products'][0]['rank']);
        $this->assertSame('Mineral Water 75cl', $data['products'][0]['name']);
        $this->assertSame('Beverages', $data['departments'][0]['name']);
        $this->assertSame('Top Rep', $data['staff'][0]['name']);
        $this->assertSame('Headquarters', $data['branches'][0]['name']);
        $this->assertCount(1, $data['trend']);
    }
}
