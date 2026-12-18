<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\IncomeCategory;
use App\Models\JournalEntry;
use App\Models\User;
use App\Services\JournalService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AccountingCoreTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_balance_sheet_balances_after_cash_sale(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'description' => 'Cash sale',
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1500],
                    ['account_id' => $sales->id, 'credit' => 1500],
                ],
            ])->assertOk();

        $bs = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/journal/balance-sheet')->assertOk()->json('data');

        $this->assertTrue($bs['balanced']);
        $this->assertEquals(1500, $bs['total_assets']);
        $this->assertEquals(1500, $bs['net_income']);
        $this->assertEquals(1500, $bs['total_equity']);
        $this->assertEquals(0, $bs['total_liabilities']);
    }

    public function test_closed_period_blocks_posting_until_reopened(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();
        $period = now()->startOfMonth()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/checks/complete-all', ['period' => $period])
            ->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period, 'notes' => 'Month-end close'])
            ->assertOk()->assertJsonPath('data.status', 'closed');

        $calendar = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting-periods')->assertOk()->json('data');
        $this->assertSame('closed', collect($calendar)->firstWhere('period', $period)['status']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 100],
                    ['account_id' => $sales->id, 'credit' => 100],
                ],
            ])->assertStatus(422)->assertJsonPath('code', 'PERIOD_CLOSED');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/reopen', ['period' => $period])
            ->assertOk()->assertJsonPath('data.status', 'open');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 100],
                    ['account_id' => $sales->id, 'credit' => 100],
                ],
            ])->assertOk();
    }

    public function test_income_approval_auto_posts_one_journal_entry(): void
    {
        [$admin, $headers] = $this->boot();
        $category = IncomeCategory::query()->firstOrFail();

        $income = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/incomes', [
                'income_category_id' => $category->id,
                'description' => 'Consulting',
                'amount' => 800,
                'income_date' => now()->toDateString(),
            ])->assertOk()->json('data');

        $this->assertSame('pending', $income['status']);
        $this->assertSame(0, JournalEntry::query()->where('source_type', 'income')->count());

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/incomes/{$income['id']}/decide", ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'posted');

        $journal = JournalEntry::query()
            ->where('source_type', 'income')
            ->where('source_id', $income['id'])
            ->firstOrFail();
        $this->assertEquals(800, (float) $journal->lines()->sum('debit'));
        $this->assertEquals(800, (float) $journal->lines()->sum('credit'));

        $again = app(JournalService::class)->postForSource(
            $admin,
            'income',
            (int) $income['id'],
            'again',
            now()->toDateString(),
            [],
        );
        $this->assertSame($journal->id, $again->id);
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'income')->count());
    }

    public function test_expense_approval_auto_posts_to_journal(): void
    {
        [$admin, $headers] = $this->boot();

        $expense = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/expenses', [
                'description' => 'Office rent',
                'amount' => 400,
                'category' => 'Rent',
                'date' => now()->toDateString(),
            ])->assertOk()->json('data');

        $this->assertSame('pending', $expense['status']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/expenses/{$expense['id']}/decision", ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $journal = JournalEntry::query()
            ->where('source_type', 'expense')
            ->where('source_id', $expense['id'])
            ->firstOrFail();
        $this->assertEquals(400, (float) $journal->lines()->sum('debit'));
        $this->assertEquals(400, (float) $journal->lines()->sum('credit'));
    }

    public function test_close_requires_checks_and_records_snapshot_and_events(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();
        $period = now()->startOfMonth()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1000],
                    ['account_id' => $sales->id, 'credit' => 1000],
                ],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period])
            ->assertStatus(422)->assertJsonPath('code', 'CHECKLIST_INCOMPLETE');

        $checks = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting-periods/checklist?period='.$period)
            ->assertOk()->json('data');
        $this->assertCount(6, $checks);
        $this->assertTrue(collect($checks)->every(fn ($check) => $check['status'] === 'pending'));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/checks/complete', [
                'period' => $period, 'code' => 'trial_balance', 'notes' => 'Verified',
            ])->assertOk()->assertJsonPath('data.status', 'completed');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period])
            ->assertStatus(422)->assertJsonPath('code', 'CHECKLIST_INCOMPLETE');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/checks/complete-all', ['period' => $period])
            ->assertOk();

        $closed = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period, 'notes' => 'Month-end'])
            ->assertOk()->json('data');
        $this->assertSame('closed', $closed['status']);
        $this->assertNotEmpty($closed['snapshot']);
        $this->assertTrue($closed['snapshot']['trial_balance_balanced']);
        $this->assertEquals(1000, $closed['snapshot']['total_debit']);

        $events = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting-periods/events?period='.$period)
            ->assertOk()->json('data');
        $this->assertContains('check.completed', array_column($events, 'event'));
        $this->assertContains('period.closed', array_column($events, 'event'));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/reopen', ['period' => $period, 'reason' => 'Correction required'])
            ->assertOk();

        $events = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting-periods/events?period='.$period)
            ->assertOk()->json('data');
        $this->assertContains('period.reopened', array_column($events, 'event'));
    }

    public function test_period_close_requires_bank_reconciliation(): void
    {
        [$admin, $headers] = $this->boot();
        $period = now()->startOfMonth()->toDateString();

        $bankAccount = \App\Models\BankAccount::query()->create([
            'business_id' => (int) $admin->business_id,
            'code' => 'BANK-CLOSE',
            'name' => 'Close Bank',
            'chart_account_id' => Account::query()->where('code', '1200')->firstOrFail()->id,
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/checks/complete-all', ['period' => $period])
            ->assertOk();

        $checklist = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting-periods/checklist?period='.$period)
            ->assertOk()->json('data');
        $cashCheck = collect($checklist)->firstWhere('code', 'cash_reconciliation');
        $this->assertTrue($cashCheck['requires_bank_reconciliation']);
        $this->assertFalse($cashCheck['bank_reconciliation_satisfied']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period])
            ->assertStatus(422)->assertJsonPath('code', 'BANK_RECONCILIATION_REQUIRED');

        \App\Models\BankReconciliation::query()->create([
            'business_id' => (int) $admin->business_id,
            'bank_account_id' => (int) $bankAccount->id,
            'reconciliation_date' => $period,
            'statement_balance' => 0,
            'system_balance' => 0,
            'variance' => 0,
            'reconciled_by' => $admin->id,
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/accounting-periods/close', ['period' => $period])
            ->assertOk()->assertJsonPath('data.status', 'closed');
    }

    public function test_profit_and_loss_reports_net_income(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();
        $salaries = Account::query()->where('code', '5200')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1000],
                    ['account_id' => $sales->id, 'credit' => 1000],
                ],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'lines' => [
                    ['account_id' => $salaries->id, 'debit' => 400],
                    ['account_id' => $cash->id, 'credit' => 400],
                ],
            ])->assertOk();

        $pl = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/journal/profit-and-loss')->assertOk()->json('data');

        $this->assertEquals(1000, $pl['total_income']);
        $this->assertEquals(400, $pl['total_expenses']);
        $this->assertEquals(600, $pl['net_income']);
        $this->assertCount(1, $pl['income']);
        $this->assertCount(1, $pl['expenses']);
    }

    public function test_general_ledger_groups_postings_by_account(): void
    {
        [$admin, $headers, $cash, $sales] = $this->boot();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => now()->toDateString(),
                'description' => 'Cash sale',
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 750],
                    ['account_id' => $sales->id, 'credit' => 750],
                ],
            ])->assertOk();

        $ledger = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/journal/general-ledger')->assertOk()->json('data');

        $cashLedger = collect($ledger['accounts'])->firstWhere('code', '1100');
        $salesLedger = collect($ledger['accounts'])->firstWhere('code', '4100');
        $this->assertNotNull($cashLedger);
        $this->assertNotNull($salesLedger);
        $this->assertEquals(750, $cashLedger['closing_balance']);
        $this->assertEquals(750, $salesLedger['closing_balance']);
        $this->assertCount(2, collect($ledger['accounts'])->filter(fn ($account) => in_array($account['code'], ['1100', '4100'], true)));
    }

    /** @return array{0: User, 1: array<string, string>, 2: Account, 3: Account} */
    private function boot(): array
    {
        return [
            User::query()->where('email', 'owner@demo.local')->firstOrFail(),
            [
                'Accept' => 'application/json',
                'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            ],
            Account::query()->where('code', '1100')->firstOrFail(),
            Account::query()->where('code', '4100')->firstOrFail(),
        ];
    }
}
