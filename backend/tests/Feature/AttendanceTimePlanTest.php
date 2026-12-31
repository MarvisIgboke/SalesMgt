<?php

namespace Tests\Feature;

use App\Models\AttendanceTimePlan;
use App\Models\HrAttendance;
use App\Models\User;
use App\Models\UserTimePlan;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class AttendanceTimePlanTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    /** @return array{0: User, 1: array<string, string>, 2: User, 3: User} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $outsider = User::query()->where('email', 'admin@demo.local')->firstOrFail();
        $headers = [
            'X-Business-Id' => (string) $admin->business_id,
            'X-Requested-With' => 'XMLHttpRequest',
        ];

        return [$admin, $headers, $staff, $outsider];
    }

    /** @return array<string, mixed> */
    private function planPayload(array $override = []): array
    {
        return array_merge([
            'name' => 'Morning Shift',
            'description' => 'Weekday morning duty',
            'workdays' => [1, 2, 3, 4, 5],
            'duty_hours' => 8,
            'clock_in_from' => '07:30',
            'clock_in_to' => '09:30',
            'clock_out_from' => '16:00',
            'clock_out_to' => '18:00',
            'late_after' => '08:00',
            'early_out_before' => '17:00',
            'is_active' => true,
        ], $override);
    }

    public function test_plans_can_be_created_edited_disabled_and_defaulted_with_permission_gate(): void
    {
        [$admin, $headers, $staff] = $this->boot();

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/attendance/time-plans')->assertStatus(403);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload(['clock_in_to' => '07:00']))
            ->assertStatus(422);

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload())
            ->assertOk()->assertJsonPath('data.name', 'Morning Shift')->json('data');
        $id = $created['id'];

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/attendance/time-plans/{$id}", $this->planPayload(['duty_hours' => 7.5, 'is_default' => true]))
            ->assertOk()->assertJsonPath('data.duty_hours', 7.5)->assertJsonPath('data.is_default', true);

        $this->assertSame(1, AttendanceTimePlan::query()->where('is_default', true)->count());

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/attendance/time-plans/{$id}/toggle")
            ->assertOk()->assertJsonPath('data.is_active', false);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/attendance/time-plans/{$id}/default")
            ->assertStatus(422);
    }

    public function test_assignment_history_and_default_fallback_work(): void
    {
        [$admin, $headers, $staff] = $this->boot();
        $planId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload())
            ->assertOk()->json('data.id');

        $list = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/attendance/time-plans')->assertOk()->json('data');
        $this->assertTrue(collect($list['assignments'])->firstWhere('user_id', $staff->id)['is_inherited_default']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $planId, 'note' => 'Shift change'])
            ->assertOk();

        $this->assertSame($planId, UserTimePlan::query()->where('user_id', $staff->id)->value('time_plan_id'));
        $history = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/attendance/time-plans/history?user_id='.$staff->id)->assertOk()->json('data');
        $this->assertSame('Morning Shift', $history[0]['time_plan_name']);
        $this->assertSame('Shift change', $history[0]['note']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id])
            ->assertOk();
        $this->assertNull(UserTimePlan::query()->where('user_id', $staff->id)->first());

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/attendance/time-plans/{$planId}/toggle")
            ->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $planId])
            ->assertStatus(422);
    }

    public function test_time_plan_enforces_windows_workdays_late_early_and_expected_hours(): void
    {
        [$admin, $headers, $staff] = $this->boot();
        $planId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload())
            ->assertOk()->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $planId])
            ->assertOk();

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/attendance/time-plans/mine')->assertOk()
            ->assertJsonPath('data.is_assigned', true)
            ->assertJsonPath('data.plan.name', 'Morning Shift');

        // Find a Monday for the workday / non-workday checks.
        $monday = Carbon::now()->startOfWeek()->setTime(8, 15);
        $sunday = Carbon::now()->endOfWeek()->setTime(8, 15);

        // Outside clock-in window -> hard block.
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => $monday->toDateString(), 'time' => $monday->copy()->setTime(6, 45)->toIso8601String(),
            ])->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_TIME_PLAN');

        // Non-working day -> hard block.
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => $sunday->toDateString(), 'time' => $sunday->toIso8601String(),
            ])->assertStatus(422)->assertJsonPath('code', 'NON_WORKDAY');

        // Inside window but after late_after (08:15 > 08:00) -> recorded and flagged late.
        $checkedIn = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => $monday->toDateString(), 'time' => $monday->toIso8601String(),
            ])->assertOk()
            ->assertJsonPath('data.is_late', true)
            ->assertJsonPath('data.late_minutes', 15)
            ->assertJsonPath('data.time_plan_name', 'Morning Shift')
            ->assertJsonPath('data.expected_hours', 8)
            ->json('data');

        // Outside clock-out window -> hard block.
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-out', [
                'date' => $monday->toDateString(), 'time' => $monday->copy()->setTime(18, 30)->toIso8601String(),
            ])->assertStatus(422)->assertJsonPath('code', 'OUTSIDE_TIME_PLAN');

        // Inside window but before early_out_before (16:30 < 17:00) -> flagged early out.
        $checkedOut = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-out', [
                'date' => $monday->toDateString(), 'time' => $monday->copy()->setTime(16, 30)->toIso8601String(),
            ])->assertOk()
            ->assertJsonPath('data.is_early_out', true)
            ->assertJsonPath('data.early_out_minutes', 30)
            ->assertJsonPath('data.hours', 8.25)
            ->assertJsonPath('data.hours_variance', 0.25)
            ->json('data');

        // Editing the plan does not change the historical snapshot.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/attendance/time-plans/{$planId}", $this->planPayload(['name' => 'Renamed Shift', 'duty_hours' => 9]));
        $record = HrAttendance::query()->findOrFail($checkedIn['id']);
        $this->assertSame('Morning Shift', $record->time_plan_name);
        $this->assertEquals(8, (float) $record->expected_hours);
        $this->assertSame($planId, $record->time_plan_id);
        $this->assertEquals(8.25, (float) HrAttendance::query()->findOrFail($checkedOut['id'])->hours);
    }

    public function test_disabling_in_use_plan_falls_back_to_default_and_disabling_all_plans_blocks_punches(): void
    {
        [$admin, $headers, $staff] = $this->boot();
        $planId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload())
            ->assertOk()->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $planId])
            ->assertOk();

        $default = AttendanceTimePlan::query()->where('is_default', true)->firstOrFail();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/attendance/time-plans/{$planId}/toggle")
            ->assertOk();

        $plan = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/attendance/time-plans/mine')->assertOk()->json('data');
        $this->assertFalse($plan['is_assigned']);
        $this->assertSame($default->name, $plan['plan']['name']);

        // Disabled default plan with explicit assignment falls back to no plan -> blocked.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $default->id])
            ->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/attendance/time-plans/{$default->id}/toggle")
            ->assertOk();

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => now()->toDateString(), 'time' => now()->setTime(8, 0)->toIso8601String(),
            ])->assertStatus(422)->assertJsonPath('code', 'NO_ACTIVE_TIME_PLAN');
    }

    public function test_attendance_summary_respects_date_range_and_staff_filters(): void
    {
        [$admin, $headers, $staff, $outsider] = $this->boot();
        $planId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans', $this->planPayload())
            ->assertOk()->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/attendance/time-plans/assign', ['user_id' => $staff->id, 'time_plan_id' => $planId])
            ->assertOk();

        $monday = Carbon::now()->startOfWeek()->setTime(8, 15);
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => $monday->toDateString(), 'time' => $monday->toIso8601String(),
            ])->assertOk();
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-out', [
                'date' => $monday->toDateString(), 'time' => $monday->copy()->setTime(16, 30)->toIso8601String(),
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/attendance/summary')->assertOk()
            ->assertJsonPath('data.total_records', 1)
            ->assertJsonPath('data.total_duty_hours', 8.25)
            ->assertJsonPath('data.total_late_clock_in', 1)
            ->assertJsonPath('data.total_early_clock_out', 1);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/attendance/summary?from='.$monday->copy()->addDay()->toDateString())
            ->assertOk()
            ->assertJsonPath('data.total_records', 0)
            ->assertJsonPath('data.total_duty_hours', 0)
            ->assertJsonPath('data.total_late_clock_in', 0)
            ->assertJsonPath('data.total_early_clock_out', 0);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/attendance/summary?user_id='.$outsider->id)
            ->assertOk()->assertJsonPath('data.total_records', 0);
    }
}
