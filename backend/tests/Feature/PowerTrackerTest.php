<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Business;
use App\Models\Notification;
use App\Models\PowerDailySummary;
use App\Models\PowerLog;
use App\Models\PowerSource;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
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
        Carbon::setTestNow(today()->copy()->setTime(12, 0));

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

        // Business Admin is unrestricted and can also start/stop power logs.
        $adminLogId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/logs/start', [
                'power_source_id' => $source->id,
                'started_at' => now()->subMinutes(2)->toIso8601String(),
            ])->assertOk()->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/power/logs/{$adminLogId}/stop", [
                'stopped_at' => now()->subMinute()->toIso8601String(),
            ])->assertOk();
        PowerLog::query()->whereKey($adminLogId)->delete();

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
        $this->assertArrayHasKey('intervals', $today['cards'][0]);

        $daily = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/power/daily')
            ->assertOk()->json('data');

        $this->assertNotEmpty($daily);

        Carbon::setTestNow();
    }

    public function test_corrections_are_same_day_and_owner_only(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-12 12:00:00'));

        try {
            $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
            $manager = $this->user('correct-owner@demo.local', 'Correction Owner', 'Store Manager');
            $other = $this->user('correct-other@demo.local', 'Other Manager', 'Store Manager');
            $source = PowerSource::query()->where('name', 'MAINS')->firstOrFail();
            $headers = $this->headers($branch);

            $logId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/power/logs/start', [
                    'power_source_id' => $source->id,
                    'started_at' => '2026-12-12T08:00:00+00:00',
                ])->assertOk()->json('data.id');

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/stop", [
                    'stopped_at' => '2026-12-12T10:00:00+00:00',
                ])->assertOk();

            $this->actingAs($other, 'sanctum')->withHeaders($headers)
                ->putJson("/api/v1/power/logs/{$logId}", [
                    'started_at' => '2026-12-12T07:00:00+00:00',
                ])->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->putJson("/api/v1/power/logs/{$logId}", [
                    'started_at' => '2026-12-12T07:30:00+00:00',
                    'stopped_at' => '2026-12-12T10:00:00+00:00',
                ])->assertOk()->assertJsonPath('data.duration_minutes', 150);

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->putJson("/api/v1/power/logs/{$logId}", [
                    'started_at' => '2026-12-12T11:00:00+00:00',
                    'stopped_at' => '2026-12-12T10:00:00+00:00',
                ])->assertStatus(422);
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_logs_spanning_midnight_are_split_across_days(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-12 10:00:00'));

        try {
            $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
            $manager = $this->user('midnight-manager@demo.local', 'Midnight Manager', 'Store Manager');
            $source = PowerSource::query()->where('name', 'GENERATOR')->firstOrFail();
            $headers = $this->headers($branch);

            $logId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/power/logs/start', [
                    'power_source_id' => $source->id,
                    'started_at' => '2026-12-11T23:00:00+00:00',
                ])->assertOk()->json('data.id');

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/stop", [
                    'stopped_at' => '2026-12-12T01:00:00+00:00',
                ])->assertOk();

            $previous = PowerDailySummary::query()
                ->where('power_source_id', $source->id)
                ->whereDate('date', '2026-12-11')
                ->firstOrFail();
            $current = PowerDailySummary::query()
                ->where('power_source_id', $source->id)
                ->whereDate('date', '2026-12-12')
                ->firstOrFail();

            $this->assertEquals(60, $previous->total_on_minutes);
            $this->assertEquals(60, $current->total_on_minutes);
            $this->assertEquals(1380, $previous->total_off_minutes);
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_long_run_and_no_power_gap_notify_business_admin(): void
    {
        config()->set('power.long_run_minutes', 60);
        config()->set('power.gap_alert_minutes', 30);
        Carbon::setTestNow(Carbon::parse('2026-12-12 12:00:00'));

        try {
            $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
            $manager = $this->user('alert-manager@demo.local', 'Alert Manager', 'Store Manager');
            $admin = $this->user('alert-admin@demo.local', 'Alert Admin', 'Business Admin');
            $source = PowerSource::query()->where('name', 'MAINS')->firstOrFail();
            $headers = $this->headers($branch);

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/power/logs/start', [
                    'power_source_id' => $source->id,
                    'started_at' => '2026-12-12T08:00:00+00:00',
                ])->assertOk();

            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/power/today')->assertOk();

            $this->assertSame(1, Notification::query()
                ->where('user_id', $admin->id)
                ->where('type', 'power.source_left_on')
                ->count());
            $this->assertSame(1, Notification::query()
                ->where('user_id', $admin->id)
                ->where('type', 'power.no_power_gap')
                ->count());

            // Re-reading must not duplicate alerts.
            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/power/today')->assertOk();

            $this->assertSame(1, Notification::query()
                ->where('user_id', $admin->id)
                ->where('type', 'power.source_left_on')
                ->count());
            $this->assertSame(1, Notification::query()
                ->where('user_id', $admin->id)
                ->where('type', 'power.no_power_gap')
                ->count());
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_completed_log_void_requires_admin_and_reason(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-12 12:00:00'));

        try {
            $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
            $manager = $this->user('void-manager@demo.local', 'Void Manager', 'Store Manager');
            $admin = $this->user('void-admin@demo.local', 'Void Admin', 'Business Admin');
            $source = PowerSource::query()->where('name', 'INVERTER')->firstOrFail();
            $headers = $this->headers($branch);

            $logId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/power/logs/start', [
                    'power_source_id' => $source->id,
                    'started_at' => '2026-12-12T08:00:00+00:00',
                ])->assertOk()->json('data.id');

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/stop", [
                    'stopped_at' => '2026-12-12T09:00:00+00:00',
                ])->assertOk();

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/cancel", ['reason' => 'mistake'])
                ->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');

            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/cancel")
                ->assertStatus(403)->assertJsonPath('code', 'FORBIDDEN');

            $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->postJson("/api/v1/power/logs/{$logId}/cancel", ['reason' => 'duplicate entry'])
                ->assertOk()->assertJsonPath('data.status', 'cancelled');

            $summary = PowerDailySummary::query()
                ->where('power_source_id', $source->id)
                ->whereDate('date', '2026-12-12')
                ->firstOrFail();
            $this->assertEquals(0, $summary->total_on_minutes);
            $this->assertEquals(1440, $summary->total_off_minutes);
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_deactivated_source_cannot_be_started(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $manager = $this->user('inactive-manager@demo.local', 'Inactive Manager', 'Store Manager');
        $admin = $this->user('inactive-admin@demo.local', 'Inactive Admin', 'Business Admin');
        $source = PowerSource::query()->where('name', 'MAINS')->firstOrFail();
        $headers = $this->headers($branch);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/power/sources/{$source->id}", ['is_active' => false])
            ->assertOk();

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/power/logs/start', ['power_source_id' => $source->id])
            ->assertStatus(422)
            ->assertJsonPath('code', 'SOURCE_INACTIVE');
    }

    public function test_branch_filter_does_not_leak_sources_from_other_businesses(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $admin = $this->user('isolation-admin@demo.local', 'Isolation Admin', 'Business Admin');
        $headers = $this->headers($branch);

        $other = Business::create([
            'name' => 'Other Business',
            'slug' => 'other-business',
            'currency' => 'NGN',
            'timezone' => 'UTC',
        ]);

        PowerSource::query()->forceCreate([
            'business_id' => $other->id,
            'branch_id' => null,
            'name' => 'FOREIGN',
            'code' => 'FOR',
            'type' => 'other',
            'hourly_cost' => 0,
            'is_active' => true,
            'sort_order' => 0,
        ]);

        $names = collect($this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/power/sources')
            ->assertOk()->json('data'))
            ->pluck('name')->all();

        $this->assertNotContains('FOREIGN', $names);

        $today = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/power/today')
            ->assertOk()->json('data');

        $this->assertNotContains('FOREIGN', collect($today['cards'])->pluck('source.name')->all());
    }

    public function test_running_source_does_not_create_a_future_gap(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-12 12:00:00'));

        try {
            $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
            $manager = $this->user('gap-manager@demo.local', 'Gap Manager', 'Store Manager');
            $admin = $this->user('gap-admin@demo.local', 'Gap Admin', 'Business Admin');
            $source = PowerSource::query()->where('name', 'MAINS')->firstOrFail();
            $headers = $this->headers($branch);

            $this->actingAs($manager, 'sanctum')->withHeaders($headers)
                ->postJson('/api/v1/power/logs/start', [
                    'power_source_id' => $source->id,
                    'started_at' => '2026-12-12T08:00:00+00:00',
                ])->assertOk();

            $today = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
                ->getJson('/api/v1/power/today')
                ->assertOk()->json('data');

            foreach ($today['gaps'] as $gap) {
                $this->assertLessThanOrEqual(
                    Carbon::parse('2026-12-12 12:00:00')->timestamp,
                    Carbon::parse($gap['to'])->timestamp,
                );
            }
        } finally {
            Carbon::setTestNow();
        }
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
