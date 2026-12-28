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
}
