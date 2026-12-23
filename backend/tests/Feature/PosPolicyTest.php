<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Department;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosPolicyTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_only_sales_representatives_can_charge_except_business_admin(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $manager = User::create([
            'name' => 'POS Restricted Manager', 'email' => 'pos-restricted@demo.local',
            'password' => 'password', 'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $this->assertFalse($manager->hasRole('Sales Representative'));
        $this->assertTrue($admin->hasRole('Sales Representative'));

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers())
            ->postJson('/api/v1/pos/sales/charge', [
                'method' => 'cash',
                'cash_received' => 1000,
            ])->assertStatus(403)
            ->assertJsonPath('code', 'SALES_REP_ONLY');
    }

    public function test_manager_cannot_charge_without_sales_representative_role(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $manager = User::create([
            'name' => 'POS Manager',
            'email' => 'pos-manager@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/pos/sales/charge', [
                'method' => 'cash',
                'cash_received' => 1000,
            ])->assertStatus(403)
            ->assertJsonPath('code', 'SALES_REP_ONLY');
    }

    public function test_search_can_be_filtered_by_department(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $pharmacy = Department::query()->where('code', 'PHA')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($this->headers())
            ->getJson("/api/v1/pos/search?department_id={$pharmacy->id}&per_page=100")
            ->assertOk();

        $departments = collect($response->json('data'))->pluck('department')->unique()->values()->all();

        $this->assertNotEmpty($departments);
        $this->assertSame(['Pharmacy'], $departments);
    }

    public function test_rep_cannot_search_another_department(): void
    {
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $pharmacy = Department::query()->where('code', 'PHA')->firstOrFail();

        $this->actingAs($rep, 'sanctum')->withHeaders($this->headers())
            ->getJson("/api/v1/pos/search?department_id={$pharmacy->id}")
            ->assertStatus(403)
            ->assertJsonPath('code', 'DEPT_FORBIDDEN');
    }

    /**
     * @return array<string, string>
     */
    private function headers(?Branch $branch = null): array
    {
        return [
            'Accept' => 'application/json',
            'X-Branch-Id' => (string) ($branch?->id ?? Branch::query()->where('code', 'HQ')->firstOrFail()->id),
        ];
    }
}
