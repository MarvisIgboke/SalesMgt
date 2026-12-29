<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerRecordsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_global_customer_record_endpoints_are_filterable(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $customer = Customer::query()->where('name', '!=', 'Walk-in Customer')->first();

        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) $branch->id,
        ];

        foreach (['payments', 'deposits', 'receipts', 'refunds', 'ledger'] as $endpoint) {
            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/customer-records/'.$endpoint)
                ->assertOk()
                ->assertJsonStructure(['success', 'data', 'meta' => ['total']]);
        }

        if ($customer !== null) {
            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/customer-records/ledger?customer_id='.$customer->id)
                ->assertOk();

            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/customer-records/payments?customer_id='.$customer->id)
                ->assertOk();
        }

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/sales?from=2026-01-01&to=2026-12-31')
            ->assertOk()
            ->assertJsonStructure(['data', 'meta' => ['summary' => ['tenders']]]);
    }

    public function test_ledger_stats_follow_credit_debit_and_signed_balance_rules(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id,
            'name' => 'Ledger Stats Customer',
            'tier' => 'Silver',
            'credit_limit' => 400000,
            'created_by' => $admin->id,
        ]);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        \App\Models\CustomerTransaction::query()->where('customer_id', $customer->id)->delete();
        \App\Models\CustomerTransaction::create([
            'business_id' => (int) $branch->business_id, 'customer_id' => $customer->id,
            'type' => 'deposit', 'debit' => 0, 'credit' => 50000, 'balance_after' => 50000,
        ]);
        \App\Models\CustomerTransaction::create([
            'business_id' => (int) $branch->business_id, 'customer_id' => $customer->id,
            'type' => 'charge', 'debit' => 70000, 'credit' => 0, 'balance_after' => -20000,
        ]);

        $stats = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-records/ledger-stats?customer_id='.$customer->id)
            ->assertOk()->json('data');

        $this->assertEquals(50000, $stats['total_credit']);
        $this->assertEquals(70000, $stats['total_debit']);
        $this->assertEquals(20000, $stats['total_receivable']);
        $this->assertEquals(0, $stats['total_deposits']);
    }
}
