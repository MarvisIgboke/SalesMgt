<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StoreManagerPermissionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_store_manager_has_dashboard_but_cannot_create_staff_or_roles(): void
    {
        $branch = Branch::query()->where('code', 'FST')->firstOrFail();

        $manager = User::create([
            'name' => 'Festac Manager',
            'email' => 'manager@festac.test',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $this->assertTrue($manager->can('dashboard.view'));
        $this->assertFalse($manager->can('staff.create'));
        $this->assertFalse($manager->can('staff.edit'));
        $this->assertFalse($manager->can('staff.permissions'));

        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff', [
                'name' => 'Cannot Create',
                'email' => 'cannot-create@festac.test',
                'roles' => ['Sales Representative'],
            ])->assertStatus(403);

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/roles', [
                'name' => 'Cannot Create Role',
                'permissions' => ['dashboard.view'],
            ])->assertStatus(403);
    }

    public function test_context_defaults_to_the_users_only_branch(): void
    {
        $branch = Branch::query()->where('code', 'FST')->firstOrFail();

        $manager = User::create([
            'name' => 'Festac Only Manager',
            'email' => 'festac-only@test.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        // No X-Branch-Id header: the controller should pick the user's branch.
        $response = $this->actingAs($manager, 'sanctum')
            ->withHeaders(['Accept' => 'application/json'])
            ->getJson('/api/v1/business/context')
            ->assertOk();

        $this->assertSame($branch->id, $response->json('data.branch.id'));
        $this->assertSame('FST', $response->json('data.branch.code'));
    }
}
