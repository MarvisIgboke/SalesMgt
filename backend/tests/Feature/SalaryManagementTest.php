<?php

namespace Tests\Feature;

use App\Models\Expense;
use App\Models\JournalEntry;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SalaryManagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    /** @return array{0: User, 1: array<string, string>, 2: User, 3: User, 4: User} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $hr = $this->makeUser('hr-salary@demo.local', 'Salary HR', 'HR Officer', $admin);
        $finance = $this->makeUser('finance-salary@demo.local', 'Salary Finance', 'Finance Officer', $admin);
        $headers = ['X-Business-Id' => (string) $admin->business_id, 'X-Requested-With' => 'XMLHttpRequest'];

        return [$admin, $headers, $hr, $finance, $staff];
    }

    private function makeUser(string $email, string $name, string $role, User $admin): User
    {
        $user = User::create([
            'name' => $name, 'email' => $email, 'password' => 'password',
            'business_id' => $admin->business_id, 'branch_ids' => $admin->branch_ids,
            'department_id' => 1, 'salary' => 100000, 'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    public function test_salary_adjustments_flow_into_payroll_and_summary(): void
    {
        [$admin, $headers, $hr, $finance, $staff] = $this->boot();
        $month = now()->format('Y-m');

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/salary-adjustments', [
                'user_id' => $staff->id, 'month' => $month, 'type' => 'bonus', 'label' => 'Target bonus', 'amount' => 5000,
            ])->assertStatus(403);

        $bonus = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/salary-adjustments', [
                'user_id' => $staff->id, 'month' => $month, 'type' => 'bonus', 'label' => 'Target bonus', 'amount' => 5000,
            ])->assertOk()->assertJsonPath('data.amount', 5000)->json('data.id');

        $deduction = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/salary-adjustments', [
                'user_id' => $staff->id, 'month' => $month, 'type' => 'deduction', 'label' => 'Salary advance', 'amount' => 2000,
            ])->assertOk()->json('data.id');

        $listed = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/salary-adjustments?month={$month}&user_id={$staff->id}")
            ->assertOk()->json('data');
        $this->assertCount(2, $listed);

        $run = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/payroll/runs', ['month' => $month])
            ->assertOk()->json('data');
        $line = collect($run['lines'])->firstWhere('user_id', $staff->id);
        $this->assertEquals(5000, (float) $line['bonus']);
        $this->assertEquals(2000, (float) $line['total_deductions']);
        $this->assertContains('Salary advance', array_column($line['deductions'], 'label'));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/payroll/summary?month={$month}&user_id={$staff->id}")
            ->assertOk()
            ->assertJsonPath('data.total_salary_paid', 0)
            ->assertJsonPath('data.total_bonus', 5000)
            ->assertJsonPath('data.total_deductions', 2000)
            ->assertJsonPath('data.total_salary_count', 1);

        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/hr/salary-adjustments/{$bonus}")->assertOk();
        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/hr/salary-adjustments/{$deduction}")->assertOk();
        $this->assertCount(0, $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/salary-adjustments')->json('data'));
    }

    public function test_payroll_only_affects_accounting_after_finance_approval(): void
    {
        [$admin, $headers, $hr, $finance, $staff] = $this->boot();
        $month = now()->format('Y-m');

        $run = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/payroll/runs', ['month' => $month])->assertOk()->json('data');

        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/verify")->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/payroll/summary?month={$month}")
            ->assertOk()->assertJsonPath('data.total_salary_paid', 0);
        $this->assertSame(0, Expense::query()->where('salary_month', $month.'-01')->count());
        $this->assertSame(0, JournalEntry::query()->where('source_type', 'hr_payroll_line')->count());

        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/approve")->assertStatus(403);
        $this->actingAs($finance, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $this->assertGreaterThan(0, Expense::query()->whereDate('salary_month', $month.'-01')->count());
        $this->assertGreaterThan(0, JournalEntry::query()->where('source_type', 'hr_payroll_line')->count());
        $summary = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/payroll/summary?month={$month}")->assertOk()->json('data');
        $this->assertEquals((float) $run['total_net'], (float) $summary['total_salary_paid']);
    }
}
