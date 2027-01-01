<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerPayment;
use App\Models\Payment;
use App\Models\Sale;
use App\Models\SaleReceipt;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StaffPaymentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_payments_received_by_sales_rep_are_documented_and_filterable(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $headers = ['X-Business-Id' => (string) $admin->business_id, 'X-Requested-With' => 'XMLHttpRequest'];
        $customer = Customer::query()->create([
            'business_id' => $branch->business_id,
            'name' => 'Payment Evidence Customer',
            'phone' => '+2348000000099',
        ]);

        $sale = Sale::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'user_id' => $rep->id,
            'reference' => 'SAL-PAY-DOC',
            'customer_id' => $customer->id,
            'status' => 'completed',
            'subtotal' => 1500,
            'tax_total' => 0,
            'discount_total' => 0,
            'total' => 1500,
            'currency' => 'NGN',
            'payment_status' => 'paid',
            'paid_amount' => 1500,
            'change_due' => 0,
        ]);
        $payment = Payment::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'sale_id' => $sale->id,
            'customer_id' => $customer->id,
            'reference' => 'PAY-POS-DOC',
            'method' => 'cash',
            'source' => 'pos_sale',
            'amount' => 1500,
            'currency' => 'NGN',
            'status' => 'confirmed',
            'cash_received' => 2000,
            'change_due' => 500,
            'created_by' => $rep->id,
            'confirmed_by' => $rep->id,
        ]);
        SaleReceipt::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'payment_id' => $payment->id,
            'sale_id' => $sale->id,
            'customer_id' => $customer->id,
            'reference' => 'RCP-POS-DOC',
            'receipt_date' => now()->toDateString(),
            'amount' => 1500,
            'method' => 'cash',
            'currency' => 'NGN',
            'status' => 'issued',
            'issued_by' => $rep->id,
            'issued_at' => now(),
            'snapshot' => ['reference' => 'RCP-POS-DOC', 'amount' => 1500],
        ]);
        CustomerPayment::query()->create([
            'business_id' => $branch->business_id,
            'customer_id' => $customer->id,
            'reference' => 'PAY-CUST-DOC',
            'amount' => 2500,
            'method' => 'transfer',
            'status' => 'confirmed',
            'recorded_by' => $rep->id,
            'confirmed_by' => $rep->id,
            'confirmed_at' => now(),
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/'.$rep->id.'/payments')
            ->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.receipt_reference', 'RCP-POS-DOC')
            ->assertJsonPath('data.0.sale_reference', 'SAL-PAY-DOC');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/'.$rep->id.'/payments/summary')
            ->assertOk()
            ->assertJsonPath('data.total_payments', 2)
            ->assertJsonPath('data.total_received', 4000)
            ->assertJsonPath('data.cash_received', 1500)
            ->assertJsonPath('data.digital_received', 2500)
            ->assertJsonPath('data.receipts_documented', 1)
            ->assertJsonPath('data.change_due', 500);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/'.$rep->id.'/payments?method=cash')
            ->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.reference', 'PAY-POS-DOC');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/'.$rep->id.'/payments?from='.now()->addYear()->toDateString())
            ->assertOk()->assertJsonCount(0, 'data');
    }
}
