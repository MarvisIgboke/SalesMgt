<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\BankAccount;
use App\Models\JournalEntry;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class BankReconciliationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_bank_account_is_registered_with_balances(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();

        $accounts = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/bank-reconciliation/accounts')->assertOk()->json('data');

        $this->assertCount(1, $accounts);
        $this->assertSame('1200', $accounts[0]['chart_account_code']);
        $this->assertEquals(0, $accounts[0]['system_balance']);
        $this->assertEquals(0, $accounts[0]['statement_balance']);
    }

    public function test_statement_line_matches_a_bank_journal_posting(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();
        $this->postBankReceipt($admin, $headers, 1000);

        $line = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/lines", [
                'date' => now()->toDateString(),
                'description' => 'Customer transfer',
                'amount' => 1000,
            ])->assertOk()->json('data');

        $this->assertSame('unmatched', $line['status']);

        $matched = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/lines/{$line['id']}/match")
            ->assertOk()->json('data');

        $this->assertSame('matched', $matched['status']);
        $this->assertNotNull($matched['journal_line_id']);
        $this->assertNotNull($matched['matched_reference']);

        $summary = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/summary")
            ->assertOk()->json('data');

        $this->assertEquals(1000, $summary['system_balance']);
        $this->assertEquals(1000, $summary['statement_balance']);
        $this->assertEquals(0, $summary['variance']);
        $this->assertSame(1, $summary['matched_count']);
        $this->assertSame(0, $summary['unmatched_count']);
    }

    public function test_unmatch_releases_the_journal_posting(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();
        $this->postBankReceipt($admin, $headers, 1000);

        $line = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/lines", [
                'description' => 'Transfer', 'amount' => 1000,
            ])->assertOk()->json('data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/lines/{$line['id']}/match")->assertOk();

        $released = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/lines/{$line['id']}/unmatch")
            ->assertOk()->json('data');

        $this->assertSame('unmatched', $released['status']);
        $this->assertNull($released['journal_line_id']);
    }

    public function test_reconciliation_records_variance_and_outstanding_items(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();
        $this->postBankReceipt($admin, $headers, 1000);

        $matched = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/lines", [
                'description' => 'Transfer', 'amount' => 1000,
            ])->assertOk()->json('data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/lines/{$matched['id']}/match")->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/lines", [
                'description' => 'Bank charge', 'amount' => -50,
            ])->assertOk();

        $record = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/reconcile", [
                'date' => now()->toDateString(),
                'notes' => 'Charge not yet posted',
            ])->assertOk()->json('data');

        $this->assertEquals(950, $record['statement_balance']);
        $this->assertEquals(1000, $record['system_balance']);
        $this->assertEquals(-50, $record['variance']);
        $this->assertSame(1, $record['matched_count']);
        $this->assertSame(1, $record['unmatched_count']);
    }

    public function test_matching_without_a_posting_is_rejected(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();

        $line = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/lines", [
                'description' => 'Unknown transfer', 'amount' => 750,
            ])->assertOk()->json('data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/bank-reconciliation/lines/{$line['id']}/match")
            ->assertStatus(422)->assertJsonPath('code', 'NO_MATCHING_POSTING');
    }

    public function test_statement_lines_can_be_imported_from_csv_without_duplicates(): void
    {
        [$admin, $headers, $bankAccount] = $this->boot();
        $csv = "date,description,reference,amount\n"
            ."2026-12-18,Customer deposit,DEP-1,1000\n"
            ."2026-12-18,Bank charge,,-50\n"
            ."invalid,Bad row,,x\n";
        $file = UploadedFile::fake()->createWithContent('statement.csv', $csv);

        $first = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/import", ['file' => $file])
            ->assertOk()->json('data');

        $this->assertSame(2, $first['imported']);
        $this->assertSame(1, $first['skipped']);
        $this->assertCount(1, $first['errors']);

        $second = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/bank-reconciliation/accounts/{$bankAccount->id}/import", [
                'file' => UploadedFile::fake()->createWithContent('statement.csv', $csv),
            ])->assertOk()->json('data');

        $this->assertSame(0, $second['imported']);
        $this->assertSame(3, $second['skipped']);
        $this->assertSame(2, \App\Models\BankStatementLine::query()->count());
    }

    public function test_staff_without_permission_cannot_view_accounts(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/bank-reconciliation/accounts')->assertStatus(403);
    }

    /** @param array<string, string> $headers */
    private function postBankReceipt(User $admin, array $headers, float $amount): void
    {
        $bank = Account::query()->where('code', '1200')->firstOrFail();
        $sales = Account::query()->where('code', '4100')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'description' => 'Bank receipt',
                'lines' => [
                    ['account_id' => $bank->id, 'debit' => $amount],
                    ['account_id' => $sales->id, 'credit' => $amount],
                ],
            ])->assertOk();
    }

    /** @return array{0: User, 1: array<string, string>, 2: BankAccount} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];
        $account = BankAccount::query()->create([
            'business_id' => (int) $admin->business_id,
            'code' => 'BANK-MAIN',
            'name' => 'Main Bank',
            'chart_account_id' => (int) Account::query()->where('code', '1200')->firstOrFail()->id,
            'opening_balance' => 0,
        ]);

        return [$admin, $headers, $account];
    }
}
