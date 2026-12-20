<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Supplier;
use App\Models\SupplierPayment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SupplierDashboardTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_dashboard_returns_stats_charts_and_performance(): void
    {
        [$admin, $headers] = $this->boot();
        $supplier = Supplier::query()->firstOrFail();
        $product = Product::query()->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'supplier_id' => $supplier->id,
                'branch_id' => 1,
                'items' => [['product_id' => $product->id, 'quantity' => 2, 'unit_cost' => 100]],
            ])->assertOk();

        $data = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/suppliers/dashboard')
            ->assertOk()->json('data');

        $this->assertSame(Supplier::query()->count(), $data['stats']['total_suppliers']);
        $this->assertSame(1, $data['stats']['total_po']);
        $this->assertSame(1, $data['stats']['pending_po']);
        $this->assertEquals(200, $data['stats']['total_spend']);
        $this->assertIsArray($data['spend_share']);
        $this->assertNotEmpty($data['monthly_spend']);
        $this->assertNotEmpty($data['payables_trend']);
        $this->assertNotEmpty($data['performance']);
    }

    public function test_supplier_can_be_toggled(): void
    {
        [$admin, $headers] = $this->boot();
        $supplier = Supplier::query()->firstOrFail();
        $this->assertTrue((bool) $supplier->is_active);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/suppliers/{$supplier->id}/toggle")
            ->assertOk()->assertJsonPath('data.is_active', false);

        $this->assertFalse((bool) $supplier->fresh()->is_active);
    }

    public function test_po_payments_and_ledger_endpoints_work(): void
    {
        [$admin, $headers] = $this->boot();
        $supplier = Supplier::query()->firstOrFail();
        $product = Product::query()->firstOrFail();

        $orderId = (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/purchasing/orders', [
                'supplier_id' => $supplier->id,
                'branch_id' => 1,
                'items' => [['product_id' => $product->id, 'quantity' => 1, 'unit_cost' => 50]],
            ])->assertOk()->json('data.id');

        SupplierPayment::query()->create([
            'business_id' => (int) $admin->business_id,
            'supplier_id' => $supplier->id,
            'purchase_order_id' => $orderId,
            'amount' => 50,
            'reference' => 'PAY-PO-1',
            'method' => 'cash',
            'created_by' => $admin->id,
        ]);

        $payments = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/purchasing/orders/{$orderId}/payments")
            ->assertOk()->json('data');
        $this->assertCount(1, $payments);

        $ledger = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/purchasing/orders/{$orderId}/ledger")
            ->assertOk()->json('data');
        $this->assertCount(1, $ledger);
        $this->assertSame('payment', $ledger[0]['type']);
    }

    public function test_supplier_description_can_be_saved(): void
    {
        [$admin, $headers] = $this->boot();
        $supplier = Supplier::query()->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/suppliers/{$supplier->id}", [
                'description' => 'Supplies bottled water and detergents across all branches.',
            ])->assertOk();

        $this->assertSame(
            'Supplies bottled water and detergents across all branches.',
            $response->json('data.description'),
        );
        $this->assertSame(
            'Supplies bottled water and detergents across all branches.',
            $supplier->fresh()->description,
        );
    }

    public function test_cashier_cannot_toggle_a_supplier(): void
    {
        [$admin] = $this->boot();
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $supplier = Supplier::query()->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/suppliers/{$supplier->id}/toggle")
            ->assertStatus(403);
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        if (Supplier::query()->count() === 0) {
            Supplier::query()->create([
                'business_id' => (int) $admin->business_id,
                'name' => 'Dashboard Supplier',
                'created_by' => $admin->id,
            ]);
        }

        return [
            $admin,
            [
                'Accept' => 'application/json',
                'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            ],
        ];
    }
}
