<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Supplier;
use App\Models\SupplierPayment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SupplierReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_report_has_heading_stats_and_line_items(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->firstOrFail();
        $supplier = Supplier::query()->create([
            'business_id' => (int) $admin->business_id,
            'name' => 'Report Supplier',
            'description' => 'Bottled water',
            'created_by' => $admin->id,
        ]);

        $orderId = (int) $this->actingAs($admin, 'sanctum')->withHeaders([
            'Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id,
        ])->postJson('/api/v1/purchasing/orders', [
            'supplier_id' => $supplier->id,
            'branch_id' => $branch->id,
            'items' => [['product_id' => $product->id, 'quantity' => 5, 'unit_cost' => 20]],
        ])->assertOk()->json('data.id');

        SupplierPayment::query()->create([
            'business_id' => (int) $admin->business_id,
            'supplier_id' => $supplier->id,
            'purchase_order_id' => $orderId,
            'amount' => 50,
            'method' => 'cash',
            'created_by' => $admin->id,
        ]);

        $data = $this->actingAs($admin, 'sanctum')->withHeaders([
            'Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id,
        ])->getJson('/api/v1/suppliers/report?from='.now()->subDay()->toDateString().'&to='.now()->addDay()->toDateString())
            ->assertOk()->json('data');

        $this->assertSame('Suppliers & Purchase Orders Report', $data['title']);
        $this->assertNotEmpty($data['business_name']);
        $this->assertSame(1, $data['stats']['total_suppliers']);
        $this->assertSame(1, $data['stats']['total_po']);
        $this->assertEquals(100, $data['stats']['total_spend']);
        $this->assertEquals(50, $data['stats']['payments_value']);
        $this->assertCount(1, $data['suppliers']);
        $this->assertCount(1, $data['items']);
        $this->assertCount(1, $data['orders']);
    }
}
