<?php

namespace Tests\Feature;

use App\Models\AccountingEntry;
use App\Models\Branch;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\Income;
use App\Models\IncomeCategory;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AccountingFeatureTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_income_requires_finance_approval_and_posts_to_ledger(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $finance = $this->financeOfficer();
        $category = IncomeCategory::query()->where('name', 'Supplier Rebate')->firstOrFail();

        $income = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/incomes', [
                'income_category_id' => $category->id,
                'description' => 'Rebate',
                'amount' => 500,
                'income_date' => now()->toDateString(),
            ])->assertOk()->json('data.id');

        $this->assertSame('pending', Income::query()->findOrFail($income)->status);
        $this->assertSame(0, AccountingEntry::query()->where('source_type', 'income')->count());

        $approval = FinanceApproval::query()
            ->where('subject_type', 'income')
            ->where('subject_id', $income)
            ->firstOrFail();

        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers())
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('posted', Income::query()->findOrFail($income)->status);
        $this->assertEquals(500, AccountingEntry::query()->where('source_type', 'income')->sum('amount'));
    }

    public function test_salary_expense_is_created_from_staff_salary_and_approved_by_finance(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $finance = $this->financeOfficer();
        $member = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $member->update(['salary' => 300000]);

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/accounting/salaries', [
                'staff_id' => $member->id,
                'salary_month' => now()->toDateString(),
            ])->assertOk();

        $expense = Expense::query()->findOrFail($response->json('data.id'));
        $this->assertEquals(300000, $expense->amount);
        $this->assertSame('Salaries', $expense->category?->name);

        $approval = FinanceApproval::query()
            ->where('subject_type', 'expense')
            ->where('subject_id', $expense->id)
            ->firstOrFail();

        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers())
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('approved', $expense->fresh()->status);
        $this->assertEquals(300000, AccountingEntry::query()->where('source_type', 'expense')->sum('amount'));
    }

    public function test_accounting_summary_reports_income_expense_and_net(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $finance = $this->financeOfficer();
        $category = IncomeCategory::query()->where('name', 'Other Income')->firstOrFail();

        $income = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/incomes', [
                'income_category_id' => $category->id,
                'description' => 'Misc',
                'amount' => 1000,
            ])->assertOk()->json('data.id');

        $approval = FinanceApproval::query()->where('subject_type', 'income')->where('subject_id', $income)->firstOrFail();
        $this->actingAs($finance, 'sanctum')->withHeaders($this->headers())
            ->postJson("/api/v1/finance/requests/{$approval->id}/decide", ['decision' => 'approved'])
            ->assertOk();

        $summary = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->getJson('/api/v1/accounting/summary')
            ->assertOk()->json('data');

        $this->assertEquals(1000, $summary['income']);
        $this->assertEquals(1000, $summary['net_profit']);
    }

    public function test_expense_category_can_be_created(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/expenses/categories', ['name' => 'Staff Welfare'])
            ->assertOk();

        $this->assertSame('Staff Welfare', $response->json('data.name'));
        $this->assertDatabaseHas('expense_categories', ['name' => 'Staff Welfare']);
    }

    private function financeOfficer(): User
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $user = User::create([
            'name' => 'Accountant',
            'email' => 'accountant@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'salary' => 0,
            'is_active' => true,
        ]);
        $user->assignRole('Finance Officer');

        return $user;
    }

    /**
     * @return array<string, string>
     */
    private function headers(): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => '1'];
    }
}
