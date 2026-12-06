<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StaffListingTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_super_admins_are_not_listed_as_staff(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => '1']);

        $list = $this->getJson('/api/v1/staff?per_page=100')->assertOk();
        $emails = collect($list->json('data'))->pluck('email')->all();

        $this->assertNotContains('admin@demo.local', $emails);
        $this->assertContains('cashier@demo.local', $emails);

        $summary = $this->getJson('/api/v1/staff/summary')->assertOk();
        $memberEmails = collect($summary->json('data.members'))->pluck('email')->all();

        $this->assertNotContains('admin@demo.local', $memberEmails);
        $this->assertContains('cashier@demo.local', $memberEmails);
    }
}
