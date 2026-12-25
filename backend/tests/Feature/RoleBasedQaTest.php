<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RoleBasedQaTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_role_boundaries_hold_across_pos_vault_deposits_audits_and_finance(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $make = function (string $email, string $role) use ($branch) {
            $user = User::create([
                'name' => $role, 'email' => $email, 'password' => 'password',
                'business_id' => (int) $branch->business_id,
                'branch_ids' => [$branch->id], 'is_active' => true,
            ]);
            $user->assignRole($role);

            return $user;
        };

        $rep = $make('qa-rep@demo.local', 'Sales Representative');
        $manager = $make('qa-manager@demo.local', 'Store Manager');
        $branchManager = $make('qa-branch@demo.local', 'Branch Manager');
        $finance = $make('qa-finance@demo.local', 'Finance Officer');
        $auditor = $make('qa-auditor@demo.local', 'Auditor');
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $customer = $this->customer($branch);

        // Vault approval: only Business Admin.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])
            ->assertOk();
        $deposit = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash'])
            ->assertOk()->json('data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id, 'from_vault' => 'store', 'to_vault' => 'pos_sale',
                'items' => [['product_id' => Product::where('sku', 'WTR-75')->value('id'), 'quantity' => 1]],
            ])->assertStatus(422)->assertJsonPath('code', 'INSUFFICIENT_VAULT_STOCK');

        foreach ([$rep, $manager, $branchManager, $finance, $auditor] as $user) {
            $this->assertFalse($user->can('vault.approve'), $user->email.' must not approve vault transfers');
            $this->assertFalse($user->can('staff.create'), $user->email.' must not create staff');
        }
        $this->assertTrue($admin->can('vault.approve'));
        $this->assertTrue($admin->can('staff.create'));

        // POS charge: Sales Rep and Business Admin only.
        foreach ([$manager, $branchManager] as $user) {
            $this->actingAs($user, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/pos/sales/charge', ['method' => 'cash', 'cash_received' => 1000])
                ->assertStatus(403)->assertJsonPath('code', 'SALES_REP_ONLY');
        }
        foreach ([$finance, $auditor] as $user) {
            $this->actingAs($user, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/pos/sales/charge', ['method' => 'cash', 'cash_received' => 1000])
                ->assertStatus(403);
        }

        // Shift open: Store Manager, Branch Manager and Business Admin.
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', ['branch_id' => $branch->id])
            ->assertStatus(403);
        $this->actingAs($finance, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', ['branch_id' => $branch->id])
            ->assertStatus(403);
        $this->actingAs($branchManager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', ['branch_id' => $branch->id])
            ->assertStatus(403)->assertJsonPath('code', 'SHIFT_MANAGER_ONLY');
        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', ['branch_id' => $branch->id])
            ->assertOk();

        // Audits: Auditor records, only Business Admin executes.
        $this->assertTrue($auditor->can('audit.view'));
        $this->assertTrue($auditor->can('audit.record'));
        $this->assertFalse($auditor->can('audit.execute'));
        $this->assertFalse($branchManager->can('audit.record'));
        $this->assertTrue($admin->can('audit.execute'));

        // Finance approvals: Finance Officer and Business Admin.
        $this->assertTrue($finance->can('finance.payment_approve'));
        $this->assertTrue($finance->can('purchases.approve'));
        $this->assertFalse($rep->can('finance.payment_approve'));
        $this->assertFalse($auditor->can('purchases.approve'));

        // Deposits: Sales Rep & Store Manager create/deduct; refund only Manager/Finance/Admin.
        $this->assertTrue($rep->can('customer_deposit.create'));
        $this->assertTrue($rep->can('customer_deposit.deduct'));
        $this->assertFalse($rep->can('customer_deposit.refund'));
        $this->assertTrue($manager->can('customer_deposit.refund'));
        $this->assertTrue($finance->can('customer_deposit.refund'));
        $this->assertFalse($branchManager->can('customer_deposit.create'));

        // Profit analysis read access.
        foreach ([$rep, $manager, $finance, $auditor, $admin] as $user) {
            $this->actingAs($user, 'sanctum')->withHeaders($headers)->getJson('/api/v1/sales/profit-analysis')
                ->assertOk();
        }

        $this->assertSame(5000.0, (float) $deposit['available_balance']);
    }

    public function test_business_admin_can_open_shift(): void
    {
        $branch = Branch::query()->where('code', 'FST')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $shift = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', [
                'branch_id' => $branch->id,
                'opening_cash' => 1000,
            ])->assertOk()->json('data');

        $this->assertSame((int) $admin->id, (int) $shift['user_id']);
        $this->assertSame((int) $branch->id, (int) $shift['branch_id']);
        $this->assertSame('open', $shift['status']);
        $this->assertTrue(\App\Models\Shift::query()->whereKey($shift['id'])->exists());
    }

    public function test_api_workflows_enforce_transfer_deposit_and_admin_boundaries(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
        $make = function (string $email, string $role) use ($branch) {
            $user = User::create([
                'name' => $role, 'email' => $email, 'password' => 'password',
                'business_id' => (int) $branch->business_id,
                'branch_ids' => [$branch->id], 'is_active' => true,
            ]);
            $user->assignRole($role);

            return $user;
        };
        $rep = $make('qa2-rep@demo.local', 'Sales Representative');
        $manager = $make('qa2-manager@demo.local', 'Store Manager');
        $auditor = $make('qa2-auditor@demo.local', 'Auditor');
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $customer = $this->customer($branch);
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        // Business Admin is unrestricted across every permission and branch.
        foreach (\App\Support\PermissionCatalog::all() as $permission) {
            $this->assertTrue($admin->can($permission), 'Business Admin must have '.$permission);
        }
        foreach (Branch::query()->get() as $other) {
            $this->assertTrue($admin->hasBranchAccess((int) $other->id));
        }
        $this->assertFalse($rep->hasBranchAccess((int) Branch::query()->whereKeyNot($branch->id)->firstOrFail()->id));

        // Store Manager requests a vault transfer; only Business Admin approves.
        $batch = \App\Models\StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'vault' => 'store', 'product_id' => $product->id, 'batch_number' => 'QA-TRF-0001',
            'quantity_received' => 20, 'quantity_available' => 20,
            'cost_price' => (float) $product->cost_price, 'status' => 'available',
        ]);
        $transfer = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers', [
                'branch_id' => $branch->id, 'from_vault' => 'store', 'to_vault' => 'pos_sale',
                'items' => [['product_id' => $product->id, 'batch_id' => $batch->id, 'quantity' => 5]],
            ])->assertOk()->json('data');
        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers/'.$transfer['id'].'/decide', ['decision' => 'approved'])
            ->assertStatus(403);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/vaults/transfers/'.$transfer['id'].'/decide', ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertEquals(15, (float) $batch->fresh()->quantity_available);

        // Deposit creation: Sales Rep allowed, Auditor blocked.
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])->assertOk();
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 2000, 'method' => 'cash'])
            ->assertOk()->assertJsonPath('data.available_balance', 2000);
        $this->actingAs($auditor, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 1000, 'method' => 'cash'])
            ->assertStatus(403);
        $deposit = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 1000, 'method' => 'cash'])
            ->assertOk()->json('data');
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits/'.$deposit['id'].'/refund', ['amount' => 1000])
            ->assertStatus(403);
        $refund = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits/'.$deposit['id'].'/refund', ['amount' => 1000])
            ->assertOk()->json('data');
        $this->assertSame('refund', $refund['entry']['type']);
        $this->assertEquals(0, (float) \App\Models\CustomerDeposit::findOrFail($deposit['id'])->available_balance);
    }

    private function customer(Branch $branch): \App\Models\Customer
    {
        return \App\Models\Customer::create([
            'business_id' => (int) $branch->business_id, 'name' => 'QA Customer',
        ]);
    }
}
