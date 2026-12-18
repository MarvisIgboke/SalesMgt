<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\AccountingBudget;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BudgetTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_report_compares_budget_to_actual_with_variance_flags(): void
    {
        [$admin, $headers, $period] = $this->boot();
        $this->postSaleAndRent($admin, $headers, $period);
        $this->saveBudget($admin, $headers, $period, '4100', 1200);
        $this->saveBudget($admin, $headers, $period, '5300', 500);

        $report = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/budgets?period='.$period)->assertOk()->json('data');

        $sales = collect($report['rows'])->firstWhere('code', '4100');
        $rent = collect($report['rows'])->firstWhere('code', '5300');
        $this->assertEquals(1200, $sales['budget']);
        $this->assertEquals(1000, $sales['actual']);
        $this->assertEquals(-200, $sales['variance']);
        $this->assertFalse($sales['favourable']);
        $this->assertEquals(500, $rent['budget']);
        $this->assertEquals(400, $rent['actual']);
        $this->assertEquals(-100, $rent['variance']);
        $this->assertTrue($rent['favourable']);

        $this->assertEquals(1700, $report['total_budget']);
        $this->assertEquals(1400, $report['total_actual']);
        $this->assertEquals(1, $report['favourable_count']);
        $this->assertEquals(1, $report['unfavourable_count']);
    }

    public function test_saving_a_budget_twice_updates_the_same_record(): void
    {
        [$admin, $headers, $period] = $this->boot();

        $first = $this->saveBudget($admin, $headers, $period, '4100', 1000);
        $second = $this->saveBudget($admin, $headers, $period, '4100', 1500);

        $this->assertSame($first['id'], $second['id']);
        $this->assertEquals(1500, $second['amount']);
        $this->assertSame(1, AccountingBudget::query()->count());
    }

    public function test_unbudgeted_account_with_activity_is_included(): void
    {
        [$admin, $headers, $period] = $this->boot();
        $cash = Account::query()->where('code', '1100')->firstOrFail();
        $other = Account::query()->where('code', '4200')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => $period,
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 300],
                    ['account_id' => $other->id, 'credit' => 300],
                ],
            ])->assertOk();

        $report = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/budgets?period='.$period)->assertOk()->json('data');

        $row = collect($report['rows'])->firstWhere('code', '4200');
        $this->assertNotNull($row);
        $this->assertFalse($row['has_budget']);
        $this->assertEquals(0, $row['budget']);
        $this->assertEquals(300, $row['actual']);
    }

    public function test_budget_can_be_removed_and_periods_are_listed(): void
    {
        [$admin, $headers, $period] = $this->boot();
        $budget = $this->saveBudget($admin, $headers, $period, '4100', 1000);

        $periods = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/budgets/periods')->assertOk()->json('data');
        $this->assertContains($period, $periods);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/budgets/{$budget['id']}")->assertOk();

        $this->assertSame(0, AccountingBudget::query()->count());
    }

    public function test_staff_without_permission_cannot_view_budgets(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/budgets')->assertStatus(403);
    }

    /** @param array<string, string> $headers */
    private function saveBudget(User $admin, array $headers, string $period, string $code, float $amount): array
    {
        return $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/budgets', [
                'period' => $period,
                'account_id' => (int) Account::query()->where('code', $code)->firstOrFail()->id,
                'amount' => $amount,
            ])->assertOk()->json('data');
    }

    /** @param array<string, string> $headers */
    private function postSaleAndRent(User $admin, array $headers, string $period): void
    {
        $cash = Account::query()->where('code', '1100')->firstOrFail();
        $sales = Account::query()->where('code', '4100')->firstOrFail();
        $rent = Account::query()->where('code', '5300')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => $period,
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 1000],
                    ['account_id' => $sales->id, 'credit' => 1000],
                ],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => $period,
                'lines' => [
                    ['account_id' => $rent->id, 'debit' => 400],
                    ['account_id' => $cash->id, 'credit' => 400],
                ],
            ])->assertOk();
    }

    /** @return array{0: User, 1: array<string, string>, 2: string} */
    private function boot(): array
    {
        return [
            User::query()->where('email', 'owner@demo.local')->firstOrFail(),
            [
                'Accept' => 'application/json',
                'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            ],
            now()->startOfMonth()->toDateString(),
        ];
    }
}
