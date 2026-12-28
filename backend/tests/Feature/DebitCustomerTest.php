<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerTransaction;
use App\Models\FinanceApproval;
use App\Models\Refund;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DebitCustomerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_standalone_debit_customer_queues_for_finance_and_posts_debit_on_session_ledger(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id, 'name' => 'Debit Customer', 'credit_limit' => 100000,
        ]);
        CustomerAccount::create([
            'business_id' => (int) $branch->business_id, 'customer_id' => $customer->id, 'balance' => 0,
        ]);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        // Requires an open customer session.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/debit-customer', [
                'customer_id' => $customer->id, 'type' => 'charge_customer', 'amount' => 2500,
            ])->assertStatus(422)->assertJsonPath('code', 'NO_OPEN_SESSION');

        $sessionId = (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-sessions', ['customer_id' => $customer->id, 'branch_id' => $branch->id])
            ->assertOk()->json('data.id');

        $requested = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/debit-customer', [
                'customer_id' => $customer->id, 'type' => 'charge_customer', 'amount' => 2500, 'reason' => 'Service charge',
            ])->assertOk()->json('data');
        $this->assertSame('pending', $requested['status']);
        $this->assertSame('charge_customer', $requested['type']);
        $this->assertSame($sessionId, $requested['customer_session_id']);
        $this->assertNull(Refund::query()->findOrFail($requested['id'])->sale_id);
        $this->assertSame(0, CustomerTransaction::query()->where('customer_id', $customer->id)->count());

        $approval = FinanceApproval::query()
            ->where('subject_type', 'refund')
            ->where('subject_id', $requested['id'])
            ->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('completed', Refund::query()->findOrFail($requested['id'])->status);
        $entry = CustomerTransaction::query()->where('customer_id', $customer->id)->firstOrFail();
        $this->assertSame('debit_customer_charge', $entry->type);
        $this->assertEquals(2500, (float) $entry->debit);
        $this->assertEquals(0, (float) $entry->credit);
        $this->assertSame($sessionId, (int) $entry->customer_session_id);

        $feed = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-records/refunds?customer_id='.$customer->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $feed);
        $this->assertSame('charge_customer', $feed[0]['type']);
        $this->assertNull($feed[0]['sale_id']);
    }
}
