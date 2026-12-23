<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\PurchaseItem;
use App\Models\SaleItem;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ProductUnitsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_product_units_can_be_created_and_seeded_demo_exists(): void
    {
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $headers = ['Accept' => 'application/json'];

        $waterUnits = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/products/{$product->id}/units")->assertOk()->json('data');
        $bag = collect($waterUnits)->firstWhere('name', 'Bag');
        $this->assertNotNull($bag);
        $this->assertEquals(20, $bag['conversion_factor']);

        $created = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/products/{$product->id}/units", [
                'name' => 'Pallet', 'conversion_factor' => 400, 'selling_price' => 80000,
            ])->assertOk()->json('data');
        $this->assertEquals(400, $created['conversion_factor']);
        $this->assertEquals(80000, $created['selling_price']);
        $this->assertFalse($created['is_base']);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/products/{$product->id}/units/{$created['id']}")
            ->assertOk();
        $this->assertFalse(ProductUnit::query()->findOrFail($created['id'])->is_active);
    }

    public function test_po_and_pos_convert_larger_units_to_base_stock(): void
    {
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $bag = ProductUnit::query()->where('product_id', $product->id)->where('name', 'Bag')->firstOrFail();

        $order = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'branch_id' => $branch->id,
                'destination' => 'direct',
                'items' => [[
                    'product_id' => $product->id,
                    'product_unit_id' => $bag->id,
                    'quantity' => 2,
                    'unit_cost' => 2000,
                ]],
            ])->assertOk()->json('data');

        $line = PurchaseItem::query()->where('purchase_order_id', $order['id'])->firstOrFail();
        $this->assertSame('Bag', $line->unit_name);
        $this->assertEquals(20, (float) $line->conversion_factor);
        $this->assertEquals(2, (float) $line->quantity);
        $this->assertEquals(40, (float) $line->base_quantity);
        $this->assertEquals(4000, (float) $order['total']);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/purchasing/orders/{$order['id']}/approve", ['destination' => 'direct'])
            ->assertOk();

        $batch = StockBatch::query()->where('batch_number', $line->batch_number)->firstOrFail();
        $this->assertEquals(40, (float) $batch->quantity_available);
        $this->assertEquals(100, (float) $batch->cost_price);
        $this->assertEquals(40, (float) InventoryBalance::query()->where('product_id', $product->id)->value('quantity'));

        $rep = User::create([
            'name' => 'Unit Rep', 'email' => 'unit-rep@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'department_id' => $department->id,
            'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shift = \App\Models\Shift::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SHF-UNIT-TEST', 'user_id' => $rep->id, 'status' => 'open',
            'assigned_user_ids' => [$rep->id], 'opened_at' => now(),
            'opening_cash' => 0, 'expected_cash' => 0, 'approval_status' => 'approved',
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => $shift->id, 'user_id' => $rep->id, 'reference' => 'SES-UNIT-TEST',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
            'expected_cash' => 0, 'opening_stock_qty' => 40, 'opening_stock_value' => 4000,
            'approval_status' => 'approved',
        ]);

        $cart = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', [
                'product_id' => $product->id, 'quantity' => 1, 'product_unit_id' => $bag->id,
            ])->assertOk()->json('data');
        $cartLine = collect($cart['items'])->first();
        $this->assertSame('Bag', $cartLine['unit_name']);
        $this->assertEquals(20, $cartLine['base_quantity']);

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cart['reference'], 'method' => 'cash', 'cash_received' => 10000,
            ])->assertOk();

        $sold = SaleItem::query()->firstOrFail();
        $this->assertEquals(20, (float) $sold->quantity);
        $this->assertEquals(1, (float) $sold->unit_quantity);
        $this->assertSame('Bag', $sold->unit_name);
        $this->assertEquals(20, (float) $batch->fresh()->quantity_available);
    }
}
