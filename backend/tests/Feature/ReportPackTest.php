<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\BankAccount;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReportPackTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_report_pack_bundles_all_period_reports(): void
    {
        [$admin, $headers, $period] = $this->boot();
        $cash = Account::query()->where('code', '1100')->firstOrFail();
        $sales = Account::query()->where('code', '4100')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/journal', [
                'entry_date' => $period,
                'lines' => [
                    ['account_id' => $cash->id, 'debit' => 2000],
                    ['account_id' => $sales->id, 'credit' => 2000],
                ],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/budgets', [
                'period' => $period,
                'account_id' => $sales->id,
                'amount' => 2500,
            ])->assertOk();

        BankAccount::query()->create([
            'business_id' => (int) $admin->business_id,
            'code' => 'BANK-PACK',
            'name' => 'Pack Bank',
            'chart_account_id' => (int) Account::query()->where('code', '1200')->firstOrFail()->id,
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/fixed-assets', [
                'asset_code' => 'FA-PACK',
                'name' => 'Laptop',
                'cost' => 1200,
                'useful_life_months' => 12,
                'acquisition_date' => $period,
            ])->assertOk();

        $pack = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting/report-pack?period='.$period)
            ->assertOk()->json('data');

        $this->assertSame($period, $pack['period']);
        $this->assertTrue($pack['trial_balance']['balanced']);
        $this->assertTrue($pack['balance_sheet']['balanced']);
        $this->assertEquals(2000, $pack['profit_and_loss']['net_income']);
        $this->assertEquals(2500, $pack['budget']['total_budget']);
        $this->assertCount(1, $pack['bank_reconciliations']);
        $this->assertCount(1, $pack['depreciation']);
        $this->assertNotNull($pack['generated_at']);
    }

    public function test_staff_without_permission_cannot_view_report_pack(): void
    {
        $cashier = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
        ];

        $this->actingAs($cashier, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/accounting/report-pack')->assertStatus(403);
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
