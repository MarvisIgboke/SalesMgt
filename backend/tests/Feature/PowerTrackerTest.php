<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\PowerDailySummary;
use App\Models\PowerLog;
use App\Models\PowerSource;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PowerTrackerTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_power_source_lifecycle_and_daily_summary(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $manager = $this->user('power-manager@demo.local', 'Power Manager', 'Store Manager');
        $admin = $this->user('power-admin@demo.local', 'Power Admin', 'Business Admin');
        $source = PowerSource::query()->where('name', 'GENERATOR')->firstOrFail();
        $headers = $this->headers($branch);

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/sources', [
                'name' => 'SOLAR',
                'code' => 'SOL',
                'type' => 'solar',
                'hourly_cost' => 50,
            ])->assertOk();

        $this->assertSame('SOLAR', $created->json('data.name'));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/logs/start', ['power_source_id' => $source->id])
            ->assertStatus(403);

        $started = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/logs/start', [
                'power_source_id' => $source->id,
                'started_at' => now()->subHours(2)->toIso8601String(),
                'start_note' => 'Mains outage',
            ])->assertOk()->json('data.id');

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/logs/start', ['power_source_id' => $source->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'SOURCE_ALREADY_ON');

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/power/logs/{$started}/stop", [
                'stopped_at' => now()->subHour()->toIso8601String(),
                'stop_note' => 'Mains restored',
            ])->assertOk()
            ->assertJsonPath('data.status', 'completed');

        $this->assertEquals(60, PowerLog::query()->findOrFail($started)->duration_minutes);

        $summary = PowerDailySummary::query()
            ->where('power_source_id', $source->id)
            ->whereDate('date', today())
            ->firstOrFail();

        $this->assertEquals(60, $summary->total_on_minutes);
        $this->assertEquals(1380, $summary->total_off_minutes);

        $today = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/power/today')
            ->assertOk()->json('data');

        $this->assertNotEmpty($today['cards']);
        $this->assertArrayHasKey('gaps', $today);

        $daily = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/power/daily')
            ->assertOk()->json('data');

        $this->assertNotEmpty($daily);
    }

    private function user(string $email, string $name, string $role): User
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $user = User::create([
            'name' => $name,
            'email' => $email,
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'salary' => 0,
            'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    /**
     * @return array<string, string>
     */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
