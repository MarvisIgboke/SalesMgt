<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AccountingDashboardTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_dashboard_reports_balances_income_budget_and_close_status(): void
    {
        [$admin, $headers, $period] = $this->boot();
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

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/budgets', [
                'period' => $period,
                'account_id' => $sales->id,
                'amount' => 1200,
            ])->assertOk();

        $data = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting/dashboard')
            ->assertOk()->json('data');

        $this->assertEquals(600, $data['cash_and_bank']);
        $this->assertEquals(1000, $data['income_mtd']);
        $this->assertEquals(400, $data['expenses_mtd']);
        $this->assertEquals(600, $data['net_income_mtd']);
        $this->assertEquals(1200, $data['budget']['total_budget']);
        $this->assertEquals(1400, $data['budget']['total_actual']);
        $this->assertEquals(116.67, $data['budget']['utilisation_pct']);
        $this->assertSame('open', $data['close']['status']);
        $this->assertSame(6, $data['close']['checks_total']);
        $this->assertCount(6, $data['trend']);
        $this->assertSame(2, $data['journals']['posted']);
    }

    public function test_staff_without_permission_cannot_view_dashboard(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting/dashboard')->assertStatus(403);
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
