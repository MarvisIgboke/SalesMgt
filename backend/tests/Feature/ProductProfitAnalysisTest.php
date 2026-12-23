<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProductProfitAnalysisTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_profit_analysis_calculates_product_cost_revenue_and_filters(): void
    {
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $water = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $other = Product::query()->where('sku', 'DET-1')->firstOrFail();
        $bev = Department::query()->where('code', 'BEV')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $sale = Sale::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SAL-PROFIT-1', 'user_id' => $owner->id, 'status' => 'completed',
            'subtotal' => 4000, 'total' => 4000, 'currency' => 'NGN',
            'payment_status' => 'paid', 'paid_amount' => 4000, 'change_due' => 0,
            'requires_approval' => false,
        ]);
        SaleItem::create([
            'sale_id' => $sale->id, 'product_id' => $water->id, 'name' => $water->name,
            'sku' => $water->sku, 'quantity' => 10, 'unit_price' => 200,
            'cost_price' => 120, 'line_total' => 2000, 'discount' => 0, 'tax' => 0,
        ]);
        SaleItem::create([
            'sale_id' => $sale->id, 'product_id' => $other->id, 'name' => $other->name,
            'sku' => $other->sku, 'quantity' => 2, 'unit_price' => 1000,
            'cost_price' => 700, 'line_total' => 2000, 'discount' => 0, 'tax' => 0,
        ]);

        $data = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/sales/profit-analysis')
            ->assertOk()->json('data');

        $this->assertEquals(4000, $data['stats']['total_revenue']);
        $this->assertEquals(2600, $data['stats']['total_cost']);
        $this->assertEquals(1400, $data['stats']['total_profit']);
        $this->assertEquals(35.0, $data['stats']['profit_margin_pct']);
        $this->assertEquals(12, $data['stats']['units_sold']);
        $this->assertCount(2, $data['products']);
        $this->assertNotEmpty($data['charts']['profit_share']);
        $this->assertNotEmpty($data['charts']['monthly_profit']);
        $this->assertNotEmpty($data['charts']['margin_trend']);

        $waterRow = collect($data['products'])->firstWhere('product_id', $water->id);
        $this->assertEquals(800, $waterRow['profit']);
        $this->assertEquals(40.0, $waterRow['margin_pct']);

        $filtered = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/sales/profit-analysis?department_id='.$bev->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $filtered['products']);
        $this->assertEquals(800, $filtered['stats']['total_profit']);

        $byProduct = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/sales/profit-analysis?product_id='.$other->id)
            ->assertOk()->json('data');
        $this->assertEquals(600, $byProduct['stats']['total_profit']);
    }
}
