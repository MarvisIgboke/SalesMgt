<?php

namespace Tests\Feature;

use App\Models\AccountingEntry;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerDeposit;
use App\Models\CustomerDepositLedgerEntry;
use App\Models\CustomerReceipt;
use App\Models\CustomerTransaction;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerDepositTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_deposit_requires_open_session_issues_receipt_and_has_dedicated_ledger(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        CustomerAccount::query()->where('customer_id', $customer->id)->update(['balance' => 2000]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash',
            ])->assertStatus(422)->assertJsonPath('code', 'NO_OPEN_SESSION');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash', 'notes' => 'Advance for restock',
            ])->assertOk()->json('data');

        $this->assertEquals(5000, $created['amount']);
        $this->assertEquals(5000, $created['available_balance']);
        $this->assertSame('active', $created['status']);
        $this->assertCount(1, $created['ledger']);
        $this->assertSame('deposit', $created['ledger'][0]['type']);
        $this->assertEquals(5000, $created['ledger'][0]['balance_after']);
        $this->assertCount(1, $created['receipts']);
        $this->assertSame('deposit', $created['receipts'][0]['type']);

        // AR balance is untouched by receiving a deposit.
        $this->assertEquals(2000, (float) CustomerAccount::query()->where('customer_id', $customer->id)->value('balance'));
        $this->assertSame(1, AccountingEntry::query()->where('source_type', 'customer_deposit')->where('direction', 'debit')->count());
        $this->assertSame(1, AccountingEntry::query()->where('source_type', 'customer_deposit_liability')->where('direction', 'credit')->count());

        // Deduct in a different open session for the same customer.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$created['opened_session_id']}/close", ['notes' => 'First session'])
            ->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        $entry = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$created['id']}/deduct", ['amount' => 1500, 'description' => 'Draw down'])
            ->assertOk()->json('data');

        $this->assertSame('deduction', $entry['type']);
        $this->assertEquals(-1500, $entry['amount']);
        $this->assertEquals(3500, $entry['balance_after']);
        $this->assertEquals(3500, (float) CustomerDeposit::findOrFail($created['id'])->available_balance);
        // Deposit was already credited on the customer ledger; applying it does not double-credit.
        $this->assertSame(0, CustomerTransaction::query()->where('type', 'deposit_deduction')->count());
        $this->assertEquals(5000, (float) CustomerTransaction::query()->where('customer_id', $customer->id)->orderByDesc('id')->value('balance_after'));
        $this->assertSame(2, CustomerDepositLedgerEntry::query()->where('customer_deposit_id', $created['id'])->count());

        $ledger = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits/ledger?customer_deposit_id={$created['id']}")
            ->assertOk()->json('data');
        $this->assertCount(2, $ledger);

        $refund = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$created['id']}/refund", ['amount' => 3500])
            ->assertOk()->json('data');
        $this->assertSame('refund', $refund['entry']['type']);
        $this->assertEquals(0, (float) CustomerDeposit::findOrFail($created['id'])->available_balance);
        $this->assertSame('depleted', CustomerDeposit::findOrFail($created['id'])->status);
        $this->assertSame('refund', CustomerReceipt::query()->findOrFail($refund['receipt_id'])->type);
    }

    public function test_deposit_receipt_endpoint_returns_existing_receipt_or_issues_one(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 7500, 'method' => 'cash',
            ])->assertOk()->json('data');

        $first = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$created['id']}/receipt")
            ->assertOk()->json('data');
        $this->assertSame($created['receipts'][0]['id'], $first['id']);
        $this->assertSame($created['receipts'][0]['reference'], $first['reference']);
        $this->assertSame(1, CustomerReceipt::query()->where('customer_deposit_id', $created['id'])->where('type', 'deposit')->count());

        // Deposit with no receipt yet gets one issued on demand.
        CustomerReceipt::query()->where('customer_deposit_id', $created['id'])->delete();
        $issued = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$created['id']}/receipt")
            ->assertOk()->json('data');
        $this->assertNotNull($issued['id']);
        $this->assertSame('deposit', CustomerReceipt::query()->findOrFail($issued['id'])->type);
        $this->assertSame(1, CustomerReceipt::query()->where('customer_deposit_id', $created['id'])->where('type', 'deposit')->count());
    }

    public function test_pos_checkout_can_pay_sale_from_customer_deposit(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $department = Department::query()->where('code', 'BEV')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $headers['X-Branch-Id'] = (string) $branch->id;

        StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'vault' => 'pos_sale', 'batch_number' => 'DEP-POS-TEST',
            'quantity_received' => 20, 'quantity_available' => 20,
            'cost_price' => (float) $product->cost_price, 'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'quantity' => 20, 'low_stock_threshold' => 0,
        ]);

        $rep = User::create([
            'name' => 'Deposit Rep', 'email' => 'deposit-rep@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'department_id' => $department->id,
            'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shift = \App\Models\Shift::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SHF-DEP-TEST', 'user_id' => $rep->id, 'status' => 'open',
            'assigned_user_ids' => [$rep->id], 'opened_at' => now(),
            'opening_cash' => 0, 'expected_cash' => 0, 'approval_status' => 'approved',
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => $shift->id, 'user_id' => $rep->id, 'reference' => 'SES-DEP-TEST',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
            'expected_cash' => 0, 'opening_stock_qty' => 20, 'opening_stock_value' => 2400,
            'approval_status' => 'approved',
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();
        $depositId = (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 10000, 'method' => 'bank_transfer',
            ])->assertOk()->json('data.id');

        $cartRef = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 1])
            ->assertOk()->json('data.reference');
        $cart = \App\Models\PosCart::query()->where('reference', $cartRef)->firstOrFail();
        $saleTotal = (float) $cart->total;

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cartRef,
                'customer_id' => $customer->id,
                'method' => 'deposit',
                'customer_deposit_id' => $depositId,
            ])->assertOk();

        $saleId = (int) \App\Models\Sale::query()->where('customer_id', $customer->id)->latest('id')->value('id');
        $this->assertSame('paid', \App\Models\Sale::query()->findOrFail($saleId)->payment_status);
        $this->assertEquals(10000 - $saleTotal, (float) CustomerDeposit::findOrFail($depositId)->available_balance);
        $deduction = CustomerDepositLedgerEntry::query()->where('customer_deposit_id', $depositId)->where('type', 'deduction')->firstOrFail();
        $this->assertEquals(-$saleTotal, (float) $deduction->amount);
        $this->assertNotNull($deduction->sale_id);
    }

    public function test_deposit_payment_in_full_gate_mode_deducts_on_finance_approval(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $this->setFinanceMode('full_gate');

        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        StockBatch::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'vault' => 'pos_sale', 'product_id' => $product->id, 'batch_number' => 'DEP-FG-TEST',
            'quantity_received' => 20, 'quantity_available' => 20,
            'cost_price' => (float) $product->cost_price, 'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'product_id' => $product->id, 'quantity' => 20, 'low_stock_threshold' => 0,
        ]);
        $shift = \App\Models\Shift::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SHF-DEP-FG', 'user_id' => $admin->id, 'status' => 'open',
            'assigned_user_ids' => [$admin->id], 'opened_at' => now(),
            'opening_cash' => 0, 'expected_cash' => 0, 'approval_status' => 'approved',
        ]);
        \App\Models\SaleSession::query()->create([
            'business_id' => (int) $branch->business_id, 'branch_id' => $branch->id,
            'shift_id' => $shift->id, 'user_id' => $admin->id, 'reference' => 'SES-DEP-FG',
            'status' => 'open', 'opened_at' => now(), 'opening_balance' => 0,
            'expected_cash' => 0, 'opening_stock_qty' => 20, 'opening_stock_value' => 2400,
            'approval_status' => 'approved',
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();
        $deposit = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash',
            ])->assertOk()->json('data');

        $cartRef = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/cart/items', ['product_id' => $product->id, 'quantity' => 2])
            ->assertOk()->json('data.reference');
        $charge = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/pos/sales/charge', [
                'reference' => $cartRef, 'customer_id' => $customer->id,
                'method' => 'deposit', 'customer_deposit_id' => $deposit['id'],
            ])->assertOk()->json('data');
        $this->assertSame('awaiting_verification', $charge['status']);

        $approval = \App\Models\FinanceApproval::query()
            ->where('subject_type', 'sale')->where('subject_id', $charge['sale']['id'])->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/finance/requests/'.$approval->id.'/decide', ['decision' => 'approved'])
            ->assertOk();

        $entry = CustomerDepositLedgerEntry::query()->where('customer_deposit_id', $deposit['id'])
            ->where('type', 'deduction')->firstOrFail();
        $this->assertEquals(-400, (float) $entry->amount);
        $this->assertEquals(4600, (float) CustomerDeposit::findOrFail($deposit['id'])->available_balance);
    }

    public function test_deposit_operations_can_be_pinned_to_the_viewed_session(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $sessionA = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');
        $otherBranch = Branch::query()->whereKeyNot($branch->id)->firstOrFail();
        // One open session per customer globally: cannot open another while A is open.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $otherBranch->id])
            ->assertStatus(422)->assertJsonPath('code', 'SESSION_ALREADY_OPEN');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions/'.$sessionA['id'].'/close', ['notes' => 'Done'])
            ->assertOk();
        $sessionB = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');

        $this->assertNotSame($sessionA['id'], $sessionB['id']);

        $deposit = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 2000, 'method' => 'cash',
                'customer_session_id' => $sessionB['id'],
            ])->assertOk()->json('data');
        $this->assertSame($sessionB['id'], $deposit['opened_session_id']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits/'.$deposit['id'].'/deduct', [
                'amount' => 500, 'customer_session_id' => $sessionB['id'],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits/'.$deposit['id'].'/refund', [
                'amount' => 1500, 'customer_session_id' => $sessionB['id'],
            ])->assertOk();

        $entries = CustomerDepositLedgerEntry::query()->where('customer_deposit_id', $deposit['id'])->get();
        $this->assertCount(3, $entries);
        foreach ($entries as $entry) {
            $this->assertSame((int) $sessionB['id'], (int) $entry->customer_session_id);
        }

        // A session belonging to another customer is rejected.
        $otherCustomer = Customer::create(['business_id' => (int) $branch->business_id, 'name' => 'Other QA Customer']);
        $foreignSession = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $otherCustomer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', [
                'customer_id' => $customer->id, 'amount' => 100, 'customer_session_id' => $foreignSession['id'],
            ])->assertStatus(422)->assertJsonPath('code', 'INVALID_SESSION');
    }

    public function test_deposit_summary_and_list_can_be_scoped_to_opened_session(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash'])
            ->assertOk()->json('data');
        $sessionId = (int) $created['opened_session_id'];

        // Close the first session and open a second one for the customer.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$sessionId}/close", ['notes' => 'First session'])
            ->assertOk();
        $second = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');
        $secondSessionId = (int) $second['id'];

        // Summary scoped to the deposit's session reflects that session's deposit.
        $summaryScoped = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits/summary?customer_id={$customer->id}&opened_session_id={$sessionId}")
            ->assertOk()->json('data');
        $this->assertEquals(1, $summaryScoped['total_deposits']);
        $this->assertEquals(5000, $summaryScoped['total_deposited']);
        $this->assertEquals(5000, $summaryScoped['available_balance']);

        // Summary scoped to another session has no deposits.
        $summaryOther = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits/summary?customer_id={$customer->id}&opened_session_id={$secondSessionId}")
            ->assertOk()->json('data');
        $this->assertEquals(0, $summaryOther['total_deposits']);
        $this->assertEquals(0, $summaryOther['total_deposited']);
        $this->assertEquals(0, $summaryOther['available_balance']);

        // List scoped to the session returns only that session's active deposit.
        $listScoped = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits?customer_id={$customer->id}&opened_session_id={$sessionId}&status=active&per_page=50")
            ->assertOk()->json('data');
        $this->assertCount(1, $listScoped);

        $listOther = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits?customer_id={$customer->id}&opened_session_id={$secondSessionId}&status=active&per_page=50")
            ->assertOk()->json('data');
        $this->assertCount(0, $listOther);
    }

    public function test_session_deposit_summary_uses_ledger_entries_attributed_to_each_session(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        // Session A: receive a 5,000 deposit.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();
        $deposit = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 5000, 'method' => 'cash'])
            ->assertOk()->json('data');
        $sessionA = (int) $deposit['opened_session_id'];

        // Session B: deduct 1,500 and refund 1,000 from the deposit opened in A.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$sessionA}/close", ['notes' => 'First session'])
            ->assertOk();
        $sessionB = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');
        $sessionBId = (int) $sessionB['id'];

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$deposit['id']}/deduct", [
                'amount' => 1500, 'customer_session_id' => $sessionBId,
            ])->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-deposits/{$deposit['id']}/refund", [
                'amount' => 1000, 'customer_session_id' => $sessionBId,
            ])->assertOk();

        $summaryA = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits/session-summary?customer_session_id={$sessionA}")
            ->assertOk()->json('data');
        $this->assertEquals(5000, $summaryA['total_deposited']);
        $this->assertSame(1, $summaryA['deposit_count']);
        $this->assertEquals(0, $summaryA['total_deducted']);
        $this->assertEquals(0, $summaryA['total_refunded']);
        $this->assertEquals(5000, $summaryA['available_balance']);

        $summaryB = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits/session-summary?customer_session_id={$sessionBId}")
            ->assertOk()->json('data');
        $this->assertEquals(0, $summaryB['total_deposited']);
        $this->assertSame(0, $summaryB['deposit_count']);
        $this->assertEquals(1500, $summaryB['total_deducted']);
        $this->assertEquals(1000, $summaryB['total_refunded']);
        $this->assertEquals(-2500, $summaryB['available_balance']);

        // Session Net balance is the signed customer ledger balance as of each session.
        $sessionsList = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-sessions?per_page=50')
            ->assertOk()->json('data');
        $rowA = collect($sessionsList)->firstWhere('id', $sessionA);
        $this->assertEquals(5000, $rowA['ledger_balance']);
        $this->assertEquals(5000, $rowA['total_credit']);
        $this->assertEquals(0, $rowA['total_debit']);
        $this->assertEquals(0, $rowA['total_receivable']);
        $this->assertEquals(5000, $rowA['total_deposit_balance']);

        $rowB = collect($sessionsList)->firstWhere('id', $sessionBId);
        $this->assertEquals(4000, $rowB['ledger_balance']);
        $this->assertEquals(0, $rowB['total_credit']);
        $this->assertEquals(1000, $rowB['total_debit']);
        $this->assertEquals(0, $rowB['total_receivable']);
        $this->assertEquals(4000, $rowB['total_deposit_balance']);
        $detailB = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-sessions/{$sessionBId}")
            ->assertOk()->json('data');
        $this->assertEquals(4000, $detailB['totals']['ledger_balance']);

        // Deposits with activity in session B are returned by the session-scoped list.
        $listB = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-deposits?customer_session_id={$sessionBId}&per_page=50")
            ->assertOk()->json('data');
        $this->assertCount(1, $listB);
        $this->assertSame($deposit['id'], $listB[0]['id']);
    }

    public function test_customer_ledger_running_balance_uses_credit_minus_debit_and_deposit_sign(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk();

        // Deposit of 35,000 => positive ledger balance (Deposit).
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-deposits', ['customer_id' => $customer->id, 'amount' => 35000, 'method' => 'cash'])
            ->assertOk();

        // Approved Debit Customer charge of 10,000 => 25,000 Deposit remaining.
        $requested = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/debit-customer', [
                'customer_id' => $customer->id, 'type' => 'charge_customer', 'amount' => 10000,
            ])->assertOk()->json('data');
        $approval = \App\Models\FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $requested['id'])
            ->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $entries = CustomerTransaction::query()->where('customer_id', $customer->id)->orderBy('id')->get();
        $this->assertCount(2, $entries);
        $running = 0;
        foreach ($entries as $entry) {
            $running = round($running + (float) $entry->credit - (float) $entry->debit, 2);
            $this->assertEquals($running, (float) $entry->balance_after);
        }
        $this->assertEquals(25000, $running);
    }

    /** @return array{0: User, 1: Branch, 2: Customer, 3: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id,
            'name' => 'Deposit Customer',
            'credit_limit' => 50000,
        ]);
        CustomerAccount::create([
            'business_id' => (int) $branch->business_id,
            'customer_id' => $customer->id,
            'balance' => 0,
        ]);

        return [$admin, $branch, $customer, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }
}
