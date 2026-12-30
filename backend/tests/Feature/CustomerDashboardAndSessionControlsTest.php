<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerTransaction;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\Sale;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerDashboardAndSessionControlsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_open_session_permission_sale_limit_and_department_allowlist(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();
        $customer = $this->customer($branch);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $rep = User::create([
            'name' => 'Session Rep', 'email' => 'session-rep@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'department_id' => $department->id,
            'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');
        $this->assertTrue($rep->can('customer_session.open'));

        $finance = User::create([
            'name' => 'Session Finance', 'email' => 'session-fin@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $finance->assignRole('Finance Officer');
        $this->assertFalse($finance->can('customer_session.open'));

        $this->actingAs($finance, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])
            ->assertStatus(403);

        $session = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', [
                'customer_id' => $customer->id,
                'branch_id' => $branch->id,
                'title' => 'VIP account run',
                'sale_limit' => 5000,
                'allowed_department_ids' => [$department->id],
            ])->assertOk()->json('data');

        $this->assertEquals(5000, $session['sale_limit']);
        $this->assertSame([$department->id], $session['allowed_department_ids']);
    }

    public function test_dashboard_returns_stats_charts_and_customer_performance(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $customer = $this->customer($branch);
        CustomerAccount::query()->where('customer_id', $customer->id)->update(['balance' => 750]);
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        Sale::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SAL-CUST-DASH', 'customer_id' => $customer->id, 'user_id' => $owner->id,
            'status' => 'completed', 'verification_status' => 'pending',
            'subtotal' => 1200, 'total' => 1200, 'currency' => 'NGN',
            'payment_status' => 'credit', 'paid_amount' => 0, 'change_due' => 0, 'requires_approval' => false,
        ]);
        CustomerTransaction::create([
            'business_id' => (int) $branch->business_id, 'customer_id' => $customer->id,
            'type' => 'charge', 'debit' => 1200, 'credit' => 0, 'balance_after' => -750,
            'created_by' => $owner->id,
        ]);

        $data = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customers/dashboard')
            ->assertOk()->json('data');

        $this->assertGreaterThanOrEqual(1, $data['stats']['total_customers']);
        $this->assertGreaterThanOrEqual(750, $data['stats']['total_receivable']);
        $this->assertSame(1, $data['stats']['total_open_sessions']);
        $this->assertSame(1, $data['stats']['total_active_customers']);
        $this->assertArrayHasKey('spend_share', $data['charts']);
        $this->assertArrayHasKey('monthly_sales', $data['charts']);
        $this->assertArrayHasKey('monthly_collections', $data['charts']);
        $this->assertArrayHasKey('transaction_trend', $data['charts']);
        $this->assertNotEmpty($data['performance']['monthly']);

        $row = collect($data['performance']['by_customer'])->firstWhere('customer_id', $customer->id);
        $this->assertNotNull($row);
        $this->assertGreaterThanOrEqual(1200, $row['sales_value']);
        $this->assertEquals(1200, $row['average_order_value']);
        $this->assertEquals(750, $row['outstanding_balance']);
        $this->assertEquals(0, $row['overall_credit']);
        $this->assertEquals(1200, $row['overall_debit']);
        $this->assertEquals(1200, $row['total_receivable']);
        $this->assertEquals(0, $row['total_deposit_balance']);

        $summary = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customers/summary')
            ->assertOk()->json('data');
        $card = collect($summary['customers'])->firstWhere('id', $customer->id);
        $this->assertEquals(0, $card['overall_credit']);
        $this->assertEquals(1200, $card['overall_debit']);
        $this->assertEquals(-750, $card['net_balance']);
    }

    public function test_dashboard_performance_includes_deposit_activity_without_customer_sales(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $customer = $this->customer($branch);
        CustomerTransaction::create([
            'business_id' => (int) $branch->business_id,
            'customer_id' => $customer->id,
            'type' => 'deposit',
            'debit' => 0,
            'credit' => 50000,
            'balance_after' => 50000,
            'created_by' => $owner->id,
        ]);
        CustomerTransaction::create([
            'business_id' => (int) $branch->business_id,
            'customer_id' => $customer->id,
            'type' => 'deposit_refund',
            'debit' => 10000,
            'credit' => 0,
            'balance_after' => 40000,
            'created_by' => $owner->id,
        ]);

        $data = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customers/dashboard')
            ->assertOk()->json('data');

        $row = collect($data['performance']['by_customer'])->firstWhere('customer_id', $customer->id);
        $this->assertNotNull($row);
        $this->assertEquals(40000, $row['deposits_value']);
        $this->assertEquals(40000, $row['collections_value']);
        $this->assertEquals(2, $row['transactions']);
        $this->assertNotNull($row['last_activity_at']);
        $this->assertEquals(50000, $row['overall_credit']);
        $this->assertEquals(10000, $row['overall_debit']);
        $this->assertEquals(0, $row['total_receivable']);
        $this->assertEquals(40000, $row['total_deposit_balance']);
        $this->assertEquals(40000, $data['performance']['total_collections']);
        $this->assertEquals(40000, $data['performance']['total_deposits']);
        $this->assertEquals(50000, $data['performance']['total_credit']);
        $this->assertEquals(10000, $data['performance']['total_debit']);
        $this->assertEquals(40000, $data['performance']['total_deposit_balance']);
        $this->assertGreaterThanOrEqual(2, $data['performance']['total_transactions']);

        $summary = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customers/summary')
            ->assertOk()->json('data');
        $card = collect($summary['customers'])->firstWhere('id', $customer->id);
        $this->assertEquals(50000, $card['overall_credit']);
        $this->assertEquals(10000, $card['overall_debit']);
        $this->assertEquals(40000, $card['net_balance']);
    }

    public function test_pos_blocks_sales_outside_allowed_departments_and_above_sale_limit(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $allowed = Department::query()->where('code', 'BEV')->firstOrFail();
        $blocked = Department::query()->where('code', '!=', 'BEV')->firstOrFail();
        $allowedProduct = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $blockedProduct = Product::query()->create([
            'business_id' => (int) $branch->business_id,
            'department_id' => $blocked->id,
            'name' => 'Restricted Dept Item',
            'sku' => 'CSES-BLOCK-ITEM',
            'cost_price' => 100,
            'selling_price' => 300,
            'is_active' => true,
        ]);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        foreach ([$allowedProduct, $blockedProduct] as $product) {
            StockBatch::create([
                'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
                'product_id' => $product->id, 'vault' => 'pos_sale', 'batch_number' => 'CSES-TEST-'.$product->id,
                'quantity_received' => 50, 'quantity_available' => 50,
                'cost_price' => (float) $product->cost_price, 'status' => 'available',
            ]);
            InventoryBalance::create([
                'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
                'product_id' => $product->id, 'quantity' => 50, 'low_stock_threshold' => 0,
            ]);
        }

        $rep = User::create([
            'name' => 'POS Session Rep', 'email' => 'pos-session-rep@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'department_id' => $allowed->id,
            'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shift = \App\Models\Shift::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SHF-CSES-TEST', 'user_id' => $rep->id, 'status' => 'open',
            'assigned_user_ids' => [$rep->id], 'opened_at' => now(),
            'opening_cash' => 0, 'expected_cash' => 0, 'approval_status' => 'approved',
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => $shift->id, 'user_id' => $rep->id, 'reference' => 'SES-CSES-TEST',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
            'expected_cash' => 0, 'opening_stock_qty' => 10, 'opening_stock_value' => 1200,
            'approval_status' => 'approved',
        ]);

        $customer = $this->customer($branch);

        // Session allows only another department; the rep's BEV product must be blocked at charge.
        $first = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', [
                'customer_id' => $customer->id, 'branch_id' => $branch->id,
                'allowed_department_ids' => [$blocked->id],
            ])->assertOk()->json('data.id');

        $cartRef = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $allowedProduct->id, 'quantity' => 1])
            ->assertOk()->json('data.reference');
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cartRef, 'customer_id' => $customer->id,
                'method' => 'cash', 'cash_received' => 10000,
            ])
            ->assertStatus(403)->assertJsonPath('code', 'CUSTOMER_SESSION_DEPT_FORBIDDEN');

        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$first}/cancel", ['reason' => 'Test reset'])
            ->assertOk();

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', [
                'customer_id' => $customer->id, 'branch_id' => $branch->id,
                'sale_limit' => 200, 'allowed_department_ids' => [$allowed->id],
            ])->assertOk();

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['reference' => $cartRef, 'product_id' => $allowedProduct->id, 'quantity' => 2])
            ->assertOk();
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cartRef, 'customer_id' => $customer->id,
                'method' => 'cash', 'cash_received' => 10000,
            ])
            ->assertStatus(422)->assertJsonPath('code', 'CUSTOMER_SESSION_SALE_LIMIT');
    }

    private function customer(Branch $branch): Customer
    {
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id,
            'name' => 'Remodel Test Customer',
            'credit_limit' => 50000,
        ]);
        CustomerAccount::create([
            'business_id' => (int) $branch->business_id,
            'customer_id' => $customer->id,
            'balance' => 0,
        ]);

        return $customer;
    }
}
