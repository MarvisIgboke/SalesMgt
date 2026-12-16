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

        $this->assertSame('Personal End of Day Report', $doc['document_name']);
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

    /** @return array{0: User, 1: Branch, 2: array<string, string>} */
    private function bootRep(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        return [$rep, $branch, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }
}
