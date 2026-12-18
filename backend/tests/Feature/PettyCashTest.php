<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\JournalEntry;
use App\Models\JournalLine;
use App\Models\PettyCashAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PettyCashTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_float_is_created_and_listed_with_balance(): void
    {
        [$admin, $headers] = $this->boot();

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/petty-cash/accounts', [
                'code' => 'PC-MAIN',
                'name' => 'Main Float',
                'opening_balance' => 100,
                'float_limit' => 1000,
            ])->assertOk()->json('data');

        $this->assertSame('PC-MAIN', $created['code']);
        $this->assertEquals(100, $created['opening_balance']);

        $accounts = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/petty-cash/accounts')->assertOk()->json('data');

        $main = collect($accounts)->firstWhere('code', 'PC-MAIN');
        $this->assertNotNull($main);
        $this->assertEquals(100, $main['balance']);
    }

    public function test_topup_increases_float_and_posts_balanced_journal(): void
    {
        [$admin, $headers, $account] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/topup", [
                'amount' => 500,
                'date' => now()->toDateString(),
                'description' => 'Initial float',
            ])->assertOk();

        $this->assertEquals(500, $account->fresh()->balance());

        $entry = JournalEntry::query()->where('source_type', 'petty_cash_topup')->firstOrFail();
        $this->assertEquals(500, (float) $entry->lines()->sum('debit'));
        $this->assertEquals(500, (float) $entry->lines()->sum('credit'));

        $debit = $entry->lines()->where('debit', '>', 0)->firstOrFail();
        $credit = $entry->lines()->where('credit', '>', 0)->firstOrFail();
        $this->assertSame('1150', $debit->account->code);
        $this->assertSame('1100', $credit->account->code);
    }

    public function test_disbursement_decreases_float_and_posts_expense_journal(): void
    {
        [$admin, $headers, $account] = $this->boot();
        $this->topUp($admin, $headers, $account, 500);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/disburse", [
                'amount' => 200,
                'date' => now()->toDateString(),
                'category' => 'Rent',
                'payee' => 'Landlord',
                'description' => 'Office rent',
            ])->assertOk();

        $this->assertEquals(300, $account->fresh()->balance());

        $entry = JournalEntry::query()->where('source_type', 'petty_cash_disbursement')->firstOrFail();
        $debit = $entry->lines()->where('debit', '>', 0)->firstOrFail();
        $credit = $entry->lines()->where('credit', '>', 0)->firstOrFail();
        $this->assertSame('5300', $debit->account->code);
        $this->assertSame('1150', $credit->account->code);
    }

    public function test_disbursement_over_available_float_is_rejected(): void
    {
        [$admin, $headers, $account] = $this->boot();
        $this->topUp($admin, $headers, $account, 100);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/disburse", [
                'amount' => 150,
            ])->assertStatus(422)->assertJsonPath('code', 'INSUFFICIENT_FLOAT');

        $this->assertEquals(100, $account->fresh()->balance());
    }

    public function test_topup_respects_float_limit(): void
    {
        [$admin, $headers] = $this->boot();
        $account = PettyCashAccount::query()->create([
            'business_id' => 1,
            'code' => 'PC-LIMIT',
            'name' => 'Limited Float',
            'opening_balance' => 0,
            'float_limit' => 200,
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/topup", ['amount' => 250])
            ->assertStatus(422)->assertJsonPath('code', 'FLOAT_LIMIT_EXCEEDED');
    }

    public function test_reconciliation_records_variance(): void
    {
        [$admin, $headers, $account] = $this->boot();
        $this->topUp($admin, $headers, $account, 500);

        $record = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/reconcile", [
                'counted_amount' => 480,
                'date' => now()->toDateString(),
                'notes' => 'Short by 20',
            ])->assertOk()->json('data');

        $this->assertEquals(500, $record['system_amount']);
        $this->assertEquals(480, $record['counted_amount']);
        $this->assertEquals(-20, $record['variance']);
    }

    public function test_statement_returns_running_balance(): void
    {
        [$admin, $headers, $account] = $this->boot();
        $this->topUp($admin, $headers, $account, 500);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/disburse", [
                'amount' => 200,
                'category' => 'Rent',
            ])->assertOk();

        $statement = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/petty-cash/accounts/{$account->id}/statement")
            ->assertOk()->json('data');

        $this->assertCount(2, $statement['rows']);
        $this->assertEquals(500, $statement['rows'][0]['balance']);
        $this->assertEquals(300, $statement['rows'][1]['balance']);
        $this->assertEquals(300, $statement['closing_balance']);
        $this->assertEquals(500, $statement['total_topups']);
        $this->assertEquals(200, $statement['total_spend']);
    }

    public function test_staff_without_permission_cannot_view_floats(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/petty-cash/accounts')->assertStatus(403);
    }

    /** @param array<string, string> $headers */
    private function topUp(User $admin, array $headers, PettyCashAccount $account, float $amount): void
    {
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/petty-cash/accounts/{$account->id}/topup", ['amount' => $amount])
            ->assertOk();
    }

    /** @return array{0: User, 1: array<string, string>, 2: PettyCashAccount} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];
        $account = PettyCashAccount::query()->create([
            'business_id' => (int) $admin->business_id,
            'code' => 'PC-TEST',
            'name' => 'Test Float',
            'opening_balance' => 0,
        ]);

        // Ensure the ledger accounts used by the journal hooks exist for this business.
        Account::query()->where('code', '1150')->firstOrFail();

        return [$admin, $headers, $account];
    }
}
