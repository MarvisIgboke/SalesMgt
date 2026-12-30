<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerTransaction;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CustomerVirtualLedgerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_virtual_ledger_is_built_from_selected_and_manual_lines_without_posting_to_customer_transactions(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id,
            'name' => 'Virtual Ledger Customer',
            'credit_limit' => 50000,
        ]);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $source = CustomerTransaction::create([
            'business_id' => (int) $branch->business_id,
            'customer_id' => $customer->id,
            'type' => 'deposit',
            'credit' => 50000,
            'debit' => 0,
            'balance_after' => 50000,
            'created_by' => $owner->id,
        ]);
        $originalCount = CustomerTransaction::query()->count();

        $payload = [
            'customer_id' => $customer->id,
            'title' => 'September statement',
            'lines' => [
                [
                    'source_type' => 'ledger', 'source_id' => $source->id,
                    'date' => '2026-09-01', 'type' => 'deposit', 'reference' => 'RDEP-1',
                    'description' => 'Selected deposit', 'debit' => 0, 'credit' => 50000,
                ],
                [
                    'source_type' => 'manual', 'date' => '2026-09-05', 'type' => 'manual charge',
                    'reference' => null, 'description' => 'Manual adjustment', 'debit' => 70000, 'credit' => 0,
                ],
            ],
        ];

        $created = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-virtual-ledgers', $payload)
            ->assertOk()->json('data');

        $this->assertSame(0.0, (float) $created['opening_balance']);
        $this->assertEquals(50000, $created['total_credit']);
        $this->assertEquals(70000, $created['total_debit']);
        $this->assertEquals(-20000, $created['closing_balance']);
        $this->assertSame('receivable', $created['balance_type']);
        $this->assertCount(2, $created['lines']);
        $this->assertEquals(50000, $created['lines'][0]['balance_after']);
        $this->assertEquals(-20000, $created['lines'][1]['balance_after']);
        $this->assertSame($originalCount, CustomerTransaction::query()->count());

        $listed = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-virtual-ledgers?customer_id='.$customer->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $listed);
        $this->assertSame($created['reference'], $listed[0]['reference']);

        $shown = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/customer-virtual-ledgers/'.$created['id'])
            ->assertOk()->json('data');
        $this->assertEquals(-20000, $shown['closing_balance']);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->deleteJson('/api/v1/customer-virtual-ledgers/'.$created['id'])
            ->assertOk();
        $this->assertSame(0, \App\Models\CustomerVirtualLedger::query()->count());
        $this->assertSame($originalCount, CustomerTransaction::query()->count());
    }

    public function test_positive_virtual_ledger_balance_is_a_deposit_balance_and_rejects_invalid_lines(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $owner = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $customer = Customer::create([
            'business_id' => (int) $branch->business_id,
            'name' => 'Deposit Virtual Customer',
        ]);
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $created = $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-virtual-ledgers', [
                'customer_id' => $customer->id,
                'lines' => [
                    ['source_type' => 'manual', 'description' => 'Advance', 'debit' => 0, 'credit' => 15000],
                    ['source_type' => 'manual', 'description' => 'Part settlement', 'debit' => 5000, 'credit' => 0],
                ],
            ])->assertOk()->json('data');

        $this->assertEquals(10000, $created['closing_balance']);
        $this->assertSame('deposit', $created['balance_type']);

        $this->actingAs($owner, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/customer-virtual-ledgers', [
                'customer_id' => $customer->id,
                'lines' => [['source_type' => 'manual', 'debit' => 0, 'credit' => 0]],
            ])->assertStatus(422)->assertJsonPath('code', 'INVALID_LINE');
    }
}
