<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StaffEodTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_sales_rep_can_generate_own_personal_eod(): void
    {
        [$rep, $branch, $headers] = $this->bootRep();
        $product = Product::query()->firstOrFail();

        Sale::create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'user_id' => $rep->id,
            'reference' => 'SAL-EOD-TEST',
            'status' => 'completed',
            'subtotal' => 2500,
            'total' => 2500,
            'currency' => 'NGN',
            'payment_status' => 'paid',
            'paid_amount' => 2500,
            'change_due' => 0,
            'requires_approval' => false,
        ]);

        $doc = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/eod?date='.now()->toDateString())
            ->assertOk()->json('data');

        $this->assertSame('Sales Representative End of Day Report', $doc['document_name']);
        $this->assertSame($rep->name, $doc['staff_name']);
        $this->assertSame('Sales Representative', $doc['staff_position']);
        $this->assertSame(now()->toDateString(), $doc['report_date']);
        $this->assertNotEmpty($doc['business_name']);
        $this->assertNotEmpty($doc['audit_hash']);
        $this->assertSame('rep', $doc['role_category']);

        $sections = collect($doc['sections'])->keyBy('title');
        $this->assertTrue($sections->has('Sales Handled'));
        $this->assertEquals(2500, collect($sections['Sales Handled']['kpis'])->firstWhere('label', 'Gross sales')['value']);
        $this->assertCount(1, $sections['Sales Handled']['rows']);
        $this->assertSame('SAL-EOD-TEST', $sections['Sales Handled']['rows'][0]['Reference']);
    }

    public function test_manager_can_generate_another_staff_members_eod(): void
    {
        [$rep, $branch] = $this->bootRep();
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $doc = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/eod?user_id='.$rep->id.'&date='.now()->toDateString())
            ->assertOk()->json('data');

        $this->assertSame($rep->name, $doc['staff_name']);
        $this->assertSame('rep', $doc['role_category']);
    }

    public function test_rep_cannot_view_another_staff_members_eod(): void
    {
        [$rep, $branch] = $this->bootRep();
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/eod?user_id='.$admin->id)
            ->assertStatus(403);
    }

    public function test_finance_staff_gets_finance_decisions_section(): void
    {
        $finance = User::query()->where('email', 'accountant@demo.local')->first();
        if ($finance === null) {
            $finance = User::create([
                'name' => 'Finance Tester', 'email' => 'finance-eod@demo.local',
                'password' => 'password', 'business_id' => 1, 'branch_ids' => [1],
                'salary' => 0, 'is_active' => true,
            ]);
            $finance->assignRole('Finance Officer');
        }
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => '1'];

        $doc = $this->actingAs($finance, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/eod?date='.now()->toDateString())
            ->assertOk()->json('data');

        $this->assertSame('finance', $doc['role_category']);
        $this->assertTrue(collect($doc['sections'])->contains(fn ($section) => $section['title'] === 'Finance Decisions'));
    }

    public function test_eod_sections_and_titles_follow_staff_role(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => '1'];

        $matrix = [
            'Sales Representative' => ['rep', 'Sales Representative End of Day Report', ['Shift & Sale Session Activity', 'Sales Handled', 'Cash & Tender Reconciliation', 'Customer Deposits & Sessions', 'Stock / Vault Requests', 'My Attendance', 'My Tasks / EOD Notes']],
            'Store Manager' => ['manager', 'Store / Branch Manager End of Day Report', ['Shift & Sale Session Oversight', 'Branch Sales Summary', 'Cash & Vault Movements', 'Store Operations', 'Expenses & Income Submitted', 'Team Attendance & Leave']],
            'Branch Manager' => ['manager', 'Store / Branch Manager End of Day Report', ['Shift & Sale Session Oversight', 'Branch Sales Summary']],
            'Inventory Officer' => ['inventory', 'Inventory & Purchasing End of Day Report', ['Purchasing', 'Stock & Vault Activity', 'Store Operations', 'Expenses Submitted']],
            'Purchase Officer' => ['inventory', 'Inventory & Purchasing End of Day Report', ['Purchasing', 'Stock & Vault Activity']],
            'Finance Officer' => ['finance', 'Finance End of Day Report', ['Finance Decisions', 'Money Movements', 'Income & Expense Ledger', 'Payroll & Salary', 'Accounting & Reconciliation']],
            'HR Officer' => ['hr', 'HR End of Day Report', ['Staff Roster Changes', 'Attendance & Time Plans', 'Leave', 'Payroll & Salary', 'Staff Documents & Engagement']],
            'Auditor' => ['audit', 'Audit End of Day Report', ['Audit Findings Recorded', 'Review Coverage', 'Compliance Exceptions']],
            'Financial Auditor' => ['audit', 'Audit End of Day Report', ['Audit Findings Recorded', 'Review Coverage']],
            'Business Admin' => ['admin', 'Business Admin End of Day Report', ['Executive Overview', 'Branch & Rep Performance', 'Approvals & Decisions', 'Exceptions & Variances', 'System & Settings Changes']],
            'Super Admin' => ['admin', 'Business Admin End of Day Report', ['Executive Overview', 'Branch & Rep Performance']],
        ];

        foreach ($matrix as $role => [$category, $title, $expected]) {
            $user = User::create([
                'name' => 'EOD '.$role,
                'email' => 'eod-'.strtolower(str_replace(' ', '-', $role)).'@demo.local',
                'password' => 'password',
                'business_id' => $admin->business_id,
                'branch_ids' => [1],
                'is_active' => true,
            ]);
            $user->assignRole($role);

            $doc = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/staff/eod?user_id='.$user->id.'&date='.now()->toDateString())
                ->assertOk()->json('data');

            $this->assertSame($category, $doc['role_category'], $role);
            $this->assertSame($title, $doc['document_name'], $role);
            $titles = collect($doc['sections'])->pluck('title')->all();
            foreach ($expected as $section) {
                $this->assertContains($section, $titles, $role.' missing '.$section);
            }
            $this->assertSame('Activity Log', end($titles), $role.' must end with Activity Log');
            if (! in_array($category, ['admin', 'audit', 'finance'], true)) {
                $this->assertNotContains('Finance Decisions', $titles, $role);
            }
            if (! in_array($category, ['admin', 'audit', 'rep'], true)) {
                $this->assertNotContains('Cash & Tender Reconciliation', $titles, $role);
            }
        }
    }

    /** @return array{0: User, 1: Branch, 2: array<string, string>} */
    private function bootRep(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        return [$rep, $branch, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }
}
