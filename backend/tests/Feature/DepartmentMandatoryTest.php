<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DepartmentMandatoryTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_product_requires_a_department(): void
    {
        $headers = $this->adminHeaders();

        $this->postJson('/api/v1/products', [
            'name' => 'Unassigned Product',
            'cost_price' => 100,
            'selling_price' => 150,
        ], $headers)
            ->assertStatus(422)
            ->assertJsonPath('errors.department_id.0', 'The department id field is required.');
    }

    public function test_product_can_be_created_with_a_department(): void
    {
        $department = Department::query()->where('code', 'GEN')->firstOrFail();

        $this->postJson('/api/v1/products', [
            'name' => 'Assigned Product',
            'department_id' => $department->id,
            'cost_price' => 100,
            'selling_price' => 150,
        ], $this->adminHeaders())->assertOk()->assertJsonPath('data.department_id', $department->id);
    }

    public function test_sales_representative_requires_a_department(): void
    {
        $this->postJson('/api/v1/staff', [
            'name' => 'Rep Without Department',
            'email' => 'rep-nodept@demo.local',
            'password' => 'password123',
            'salary' => 250000,
            'roles' => ['Sales Representative'],
        ], $this->adminHeaders())
            ->assertStatus(422)
            ->assertJsonPath('code', 'DEPARTMENT_REQUIRED');
    }

    public function test_other_roles_may_remain_unassigned_but_rep_cannot_be_removed_from_department(): void
    {
        $headers = $this->adminHeaders();
        $department = Department::query()->where('code', 'GEN')->firstOrFail();

        $id = $this->postJson('/api/v1/staff', [
            'name' => 'Rep With Department',
            'email' => 'rep-dept@demo.local',
            'password' => 'password123',
            'salary' => 250000,
            'roles' => ['Sales Representative'],
            'department_id' => $department->id,
        ], $headers)->assertOk()->json('data.id');

        $this->putJson("/api/v1/staff/{$id}", [
            'department_id' => null,
        ], $headers)->assertStatus(422)->assertJsonPath('code', 'DEPARTMENT_REQUIRED');

        $this->assertNotNull(User::query()->findOrFail($id)->department_id);
    }

    /**
     * @return array<string, string>
     */
    private function adminHeaders(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum');

        return ['Accept' => 'application/json', 'X-Branch-Id' => '1'];
    }
}
