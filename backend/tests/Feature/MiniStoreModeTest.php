<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MiniStoreModeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_mini_mode_setting_is_reflected_in_business_context(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => '1'];

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/settings/mini-mode')
            ->assertOk()->assertJsonPath('data.mini_mode', false);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson('/api/v1/settings/mini-mode', ['mini_mode' => true])
            ->assertOk()->assertJsonPath('data.mini_mode', true);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/business/context')
            ->assertOk()->assertJsonPath('data.mini_mode', true);
    }

    public function test_mini_mode_forces_the_single_active_store(): void
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => '1'])
            ->putJson('/api/v1/settings/mini-mode', ['mini_mode' => true])
            ->assertOk();

        $context = $this->actingAs($admin, 'sanctum')->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => '2'])
            ->getJson('/api/v1/business/context')
            ->assertOk()->json('data');

        $firstBranchId = \App\Models\Branch::query()->where('is_active', true)->orderBy('id')->value('id');
        $this->assertSame((int) $firstBranchId, (int) $context['branch']['id']);
        $this->assertTrue($context['mini_mode']);
    }

    public function test_non_admin_cannot_change_store_mode(): void
    {
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => '1'];

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->putJson('/api/v1/settings/mini-mode', ['mini_mode' => true])
            ->assertStatus(403);
    }
}
