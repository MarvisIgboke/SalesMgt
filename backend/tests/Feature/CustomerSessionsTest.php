<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\BusinessSetting;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerInvoice;
use App\Models\CustomerPayment;
use App\Models\CustomerReceipt;
use App\Models\CustomerSession;
use App\Models\CustomerTransaction;
use App\Models\Sale;
use App\Models\User;
use App\Services\CustomerSessionService;
use App\Support\TenantContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerSessionsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_session_lifecycle_groups_transactions_and_freezes_report(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        $sessionId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', [
                'customer_id' => $customer->id,
                'title' => 'October restock',
            ])->assertOk()->json('data.id');

        $session = CustomerSession::query()->findOrFail($sessionId);
        $this->assertSame('open', $session->status);

        $sale = $this->creditSale($customer, $branch, $admin, 1500);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$session->id}/items", [
                'source_type' => 'sale', 'source_id' => $sale->id,
            ])->assertOk();

        $this->charge($customer, $branch, $admin, 1500, $sale->reference, $sale->id, $session->id);

        $paymentId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-payments', [
                'customer_id' => $customer->id,
                'amount' => 500,
                'method' => 'cash',
                'customer_session_id' => $session->id,
            ])->assertOk()->json('data.id');

        $detail = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-sessions/{$session->id}")
            ->assertOk()->json('data');

        $this->assertSame(2, $detail['totals']['transactions']);
        $this->assertEquals(1500, $detail['totals']['sales']);
        $this->assertEquals(500, $detail['totals']['payments']);
        $this->assertEquals(1000, $detail['totals']['net']);

        $report = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$session->id}/close", ['notes' => 'Settled partly'])
            ->assertOk()->json('data');

        $this->assertEquals(1500, $report['total_sales']);
        $this->assertEquals(500, $report['total_payments']);
        $this->assertEquals(1000, $report['net_position']);
        $this->assertCount(2, $report['snapshot']['lines']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-sessions/{$session->id}/items", [
                'source_type' => 'payment', 'source_id' => $paymentId,
            ])->assertStatus(422)->assertJsonPath('code', 'SESSION_NOT_OPEN');
    }

    public function test_only_one_open_session_per_customer_and_branch(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])
            ->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'SESSION_ALREADY_OPEN');
    }

    public function test_pos_sale_is_auto_linked_to_the_open_customer_session(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();

        $sessionId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id])
            ->assertOk()->json('data.id');

        $sale = $this->creditSale($customer, $branch, $admin, 1250);
        TenantContext::setBusinessId((int) $branch->business_id);
        TenantContext::setBranchId((int) $branch->id);
        CustomerSessionService::linkSale($sale);
        TenantContext::reset();

        $this->assertEquals($sessionId, (int) $sale->fresh()->customer_session_id);
        $this->assertSame(1, CustomerSession::query()->findOrFail($sessionId)->items()->count());
    }

    public function test_credit_invoice_issue_and_double_invoice_prevention(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $sale = $this->creditSale($customer, $branch, $admin, 2400);

        $eligible = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-invoices/eligible-credits?customer_id='.$customer->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $eligible);
        $this->assertEquals(2400, $eligible[0]['amount']);

        $invoiceId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-invoices', [
                'customer_id' => $customer->id,
                'items' => [['source_type' => 'sale', 'source_id' => $sale->id]],
                'due_date' => now()->addDays(14)->toDateString(),
            ])->assertOk()->json('data.id');

        $invoice = CustomerInvoice::query()->findOrFail($invoiceId);
        $this->assertEquals(2400, $invoice->total);
        $this->assertEquals('issued', $invoice->status);
        $this->assertCount(1, $invoice->items);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-invoices', [
                'customer_id' => $customer->id,
                'items' => [['source_type' => 'sale', 'source_id' => $sale->id]],
            ])->assertStatus(422)->assertJsonPath('code', 'ITEM_NOT_ELIGIBLE');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-invoices/eligible-credits?customer_id='.$customer->id)
            ->assertOk()->assertJsonCount(0, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-invoices/{$invoice->id}/void", ['reason' => 'Wrong customer'])
            ->assertOk()->assertJsonPath('data.status', 'voided');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-invoices/eligible-credits?customer_id='.$customer->id)
            ->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_credit_invoice_uses_only_eligible_credit_sales_and_preserves_session_and_currency(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $session = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data');

        $paid = Sale::create([
            'business_id' => $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SAL-CUST-PAID', 'customer_id' => $customer->id, 'user_id' => $admin->id,
            'status' => 'completed', 'subtotal' => 400, 'total' => 400,
            'currency' => 'NGN', 'payment_status' => 'paid', 'paid_amount' => 400,
        ]);
        $credit = $this->creditSale($customer, $branch, $admin, 1200);

        foreach ([$paid, $credit] as $sale) {
            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/customer-sessions/{$session['id']}/items", [
                    'source_type' => 'sale', 'source_id' => $sale->id,
                ])->assertOk();
        }

        $eligible = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-invoices/eligible-credits?customer_id='.$customer->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $eligible);
        $this->assertSame($credit->id, $eligible[0]['id']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-invoices', [
                'customer_id' => $customer->id,
                'customer_session_id' => $session['id'],
                'items' => [['source_type' => 'sale', 'source_id' => $paid->id]],
            ])->assertStatus(422)->assertJsonPath('code', 'ITEM_NOT_ELIGIBLE');

        $invoice = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-invoices', [
                'customer_id' => $customer->id,
                'customer_session_id' => $session['id'],
                'items' => [['source_type' => 'sale', 'source_id' => $credit->id]],
            ])->assertOk()->json('data');

        $this->assertEquals(1200, $invoice['total']);
        $this->assertSame('NGN', $invoice['currency']);
        $this->assertSame((int) $session['id'], (int) $invoice['customer_session_id']);
    }

    public function test_payment_confirmation_generates_receipt_and_updates_invoice(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $sale = $this->creditSale($customer, $branch, $admin, 1800);
        $this->charge($customer, $branch, $admin, 1800, $sale->reference, $sale->id);

        $invoiceId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-invoices', [
                'customer_id' => $customer->id,
                'items' => [['source_type' => 'sale', 'source_id' => $sale->id]],
            ])->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-payments', [
                'customer_id' => $customer->id,
                'amount' => 1800,
                'method' => 'cash',
                'customer_invoice_id' => $invoiceId,
            ])->assertOk()->assertJsonPath('data.status', 'confirmed');

        $invoice = CustomerInvoice::query()->findOrFail($invoiceId);
        $this->assertEquals('paid', $invoice->status);
        $this->assertEquals(1800, $invoice->amount_paid);
        $this->assertEquals(0, $invoice->balance_due);

        $receipt = CustomerReceipt::query()->firstOrFail();
        $this->assertSame($invoice->id, (int) $receipt->customer_invoice_id);
        $this->assertNotEmpty($receipt->snapshot);
        $this->assertSame(1, CustomerReceipt::query()->count(), 'Receipt must be generated once.');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customer-receipts/{$receipt->id}/document")
            ->assertOk()->assertJsonPath('data.amount', 1800);

        $this->assertEquals(0, (float) $customer->fresh()->account->balance);
    }

    public function test_finance_confirmation_mode_queues_payment_until_confirmed(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        BusinessSetting::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => null,
            'setting_key' => 'customer_payment_confirmation_mode',
            'value' => 'finance',
        ]);

        $paymentId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-payments', [
                'customer_id' => $customer->id,
                'amount' => 750,
                'method' => 'bank_transfer',
            ])->assertOk()->json('data.id');

        $this->assertSame('pending', CustomerPayment::query()->findOrFail($paymentId)->status);
        $this->assertSame(0, CustomerReceipt::query()->count());
        $this->assertSame(0, CustomerTransaction::query()->where('customer_id', $customer->id)->count());

        $result = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/customer-payments/{$paymentId}/confirm")
            ->assertOk()->json('data');

        $this->assertSame('confirmed', $result['status']);
        $this->assertNotEmpty($result['receipt_reference']);
        $this->assertSame(1, CustomerReceipt::query()->count());
        $this->assertSame(1, CustomerTransaction::query()->where('customer_id', $customer->id)->count());
    }

    public function test_ledger_endpoint_returns_linked_entries(): void
    {
        [$admin, $branch, $customer, $headers] = $this->boot();
        $sale = $this->creditSale($customer, $branch, $admin, 900);
        $entry = $this->charge($customer, $branch, $admin, 900, $sale->reference, $sale->id);

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/customers/{$customer->id}/ledger")
            ->assertOk();

        $row = collect($response->json('data'))->firstWhere('id', $entry->id);
        $this->assertNotNull($row);
        $this->assertEquals(900, $row['debit']);
        $this->assertEquals($sale->id, $row['sale_id']);
        $this->assertEquals(-900, $row['balance']);
    }

    /** @return array{0: User, 1: Branch, 2: Customer, 3: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();

        $customer = Customer::create([
            'business_id' => $branch->business_id,
            'name' => 'Ledger Customer',
            'credit_limit' => 50000,
            'created_by' => $admin->id,
        ]);
        CustomerAccount::create([
            'business_id' => $branch->business_id,
            'customer_id' => $customer->id,
            'balance' => 0,
        ]);

        return [$admin, $branch, $customer, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }

    private function creditSale(Customer $customer, Branch $branch, User $admin, float $total): Sale
    {
        return Sale::create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SAL-CUST-'.strtoupper(substr(bin2hex(random_bytes(3)), 0, 6)),
            'customer_id' => $customer->id,
            'user_id' => $admin->id,
            'status' => 'completed',
            'verification_status' => 'pending',
            'subtotal' => $total,
            'total' => $total,
            'currency' => 'NGN',
            'payment_status' => 'credit',
            'paid_amount' => 0,
            'change_due' => 0,
            'requires_approval' => false,
        ]);
    }

    private function charge(Customer $customer, Branch $branch, User $admin, float $amount, string $reference, ?int $saleId = null, ?int $sessionId = null): CustomerTransaction
    {
        $account = CustomerAccount::query()->where('customer_id', $customer->id)->firstOrFail();
        $account->balance = round((float) $account->balance + $amount, 2);
        $account->save();

        return CustomerTransaction::create([
            'business_id' => $branch->business_id,
            'customer_id' => $customer->id,
            'customer_session_id' => $sessionId,
            'sale_id' => $saleId,
            'type' => 'charge',
            'description' => 'Credit sale',
            'debit' => $amount,
            'credit' => 0,
            'balance_after' => -round((float) $account->balance, 2),
            'reference' => $reference,
            'created_by' => $admin->id,
        ]);
    }
}
