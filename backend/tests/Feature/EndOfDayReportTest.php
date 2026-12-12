<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\Expense;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EndOfDayReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_report_contains_all_requested_sections(): void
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
            'batch_number' => 'EOD-TEST',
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
            'name' => 'EOD Rep',
            'email' => 'eod-rep@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'department_id' => $department->id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-EOD',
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
            'shift_id' => Shift::query()->where('reference', 'SHF-EOD')->value('id'),
            'user_id' => $rep->id,
            'reference' => 'SES-EOD',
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

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/expenses', ['description' => 'EOD supplies', 'amount' => 250])
            ->assertOk();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/reports/end-of-day?date='.now()->toDateString())
            ->assertOk();

        $data = $response->json('data');

        foreach ([
            'kpis', 'shifts', 'sale_sessions', 'attendants', 'items_sold',
            'stock_at_close', 'variance', 'stock_added', 'expenses', 'power', 'balances', 'audit_hash',
        ] as $section) {
            $this->assertArrayHasKey($section, $data);
        }

        $this->assertEquals(600, $data['kpis']['total_sales']);
        $this->assertEquals(600, $data['kpis']['total_cash']);
        $this->assertCount(1, $data['shifts']);
        $this->assertCount(1, $data['sale_sessions']);
        $this->assertCount(1, $data['items_sold']);
        $this->assertGreaterThanOrEqual(1, count($data['stock_added']));
        $this->assertEquals(250, collect($data['expenses'])->firstWhere('description', 'EOD supplies')['amount']);
    }
}
