<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DepartmentFilterTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_products_can_be_filtered_by_department(): void
    {
        $this->actingAs($this->admin());

        $pharmacy = Department::query()->where('code', 'PHA')->firstOrFail();

        $response = $this->getJson("/api/v1/products?department_id={$pharmacy->id}&per_page=100")
            ->assertOk();

        $rows = $response->json('data');
        $this->assertNotEmpty($rows);

        foreach ($rows as $product) {
            $this->assertSame($pharmacy->id, $product['department_id']);
        }
    }

    public function test_staff_summary_can_be_filtered_by_department(): void
    {
        $this->actingAs($this->admin());

        $beverages = Department::query()->where('code', 'BEV')->firstOrFail();

        $response = $this->getJson("/api/v1/staff/summary?department_id={$beverages->id}")
            ->assertOk();

        $emails = collect($response->json('data.members'))->pluck('email')->all();

        $this->assertContains('cashier@demo.local', $emails);
        $this->assertNotContains('owner@demo.local', $emails);
    }

    public function test_departments_include_staff_names_and_emails(): void
    {
        $this->actingAs($this->admin());

        $response = $this->getJson('/api/v1/departments?with_counts=true')->assertOk();

        $beverages = collect($response->json('data'))->firstWhere('code', 'BEV');

        $this->assertNotEmpty($beverages['staff_members']);
        $this->assertSame(
            'cashier@demo.local',
            collect($beverages['staff_members'])->firstWhere('name', 'Demo Cashier')['email'],
        );
    }

    private function admin(): User
    {
        return User::query()->where('email', 'owner@demo.local')->firstOrFail();
    }
}
