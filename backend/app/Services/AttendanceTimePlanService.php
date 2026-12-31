<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AttendanceTimePlan;
use App\Models\AttendanceTimePlanAssignment;
use App\Models\AuditLog;
use App\Models\User;
use App\Models\UserTimePlan;
use App\Support\TenantContext;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AttendanceTimePlanService
{
    public const DEFAULT_PLAN = [
        'name' => 'Standard Day Shift',
        'description' => 'Default daily duty cycle for unassigned staff.',
        'workdays' => [1, 2, 3, 4, 5, 6, 7],
        'duty_hours' => 8,
        'clock_in_from' => '07:00',
        'clock_in_to' => '10:00',
        'clock_out_from' => '16:00',
        'clock_out_to' => '20:00',
        'late_after' => '08:00',
        'early_out_before' => '17:00',
        'is_default' => true,
        'is_active' => true,
    ];

    public function plans(): Collection
    {
        return AttendanceTimePlan::query()
            ->withCount('assignments')
            ->orderByDesc('is_default')
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->get()
            ->map(fn (AttendanceTimePlan $p) => $p->present() + ['assigned_staff_count' => (int) $p->assignments_count]);
    }

    /** @return array<string, array<int, string>> */
    public function rules(?AttendanceTimePlan $plan = null): array
    {
        $unique = Rule::unique('attendance_time_plans', 'name')
            ->where('business_id', TenantContext::businessId());
        if ($plan !== null) {
            $unique->ignore($plan->id);
        }

        return [
            'name' => ['required', 'string', 'max:120', $unique],
            'description' => ['nullable', 'string', 'max:500'],
            'workdays' => ['required', 'array', 'min:1', 'max:7'],
            'workdays.*' => ['integer', 'between:1,7', 'distinct'],
            'duty_hours' => ['required', 'numeric', 'min:0.5', 'max:24'],
            'clock_in_from' => ['required', 'date_format:H:i'],
            'clock_in_to' => ['required', 'date_format:H:i'],
            'clock_out_from' => ['required', 'date_format:H:i'],
            'clock_out_to' => ['required', 'date_format:H:i'],
            'late_after' => ['required', 'date_format:H:i'],
            'early_out_before' => ['required', 'date_format:H:i'],
            'is_active' => ['boolean'],
            'is_default' => ['boolean'],
        ];
    }

    /** @param array<string, mixed> $data */
    private function validateRange(array $data): void
    {
        $inFrom = self::minutes((string) $data['clock_in_from']);
        $inTo = self::minutes((string) $data['clock_in_to']);
        $outFrom = self::minutes((string) $data['clock_out_from']);
        $outTo = self::minutes((string) $data['clock_out_to']);
        $late = self::minutes((string) $data['late_after']);
        $early = self::minutes((string) $data['early_out_before']);

        abort_unless($inTo > $inFrom, 422, 'Clock-in end must be after clock-in start.');
        abort_unless($outFrom > $inFrom, 422, 'Clock-out start must be after clock-in start.');
        abort_unless($outTo > $outFrom, 422, 'Clock-out end must be after clock-out start.');
        abort_unless($late >= $inFrom && $late <= $inTo, 422, 'Late clock-in time must fall within the clock-in window.');
        abort_unless($early >= $outFrom && $early <= $outTo, 422, 'Early clock-out time must fall within the clock-out window.');
    }

    /** @param array<string, mixed> $data */
    public function create(User $actor, array $data): AttendanceTimePlan
    {
        $this->validateRange($data);
        $businessId = TenantContext::businessId();

        return DB::transaction(function () use ($actor, $data, $businessId) {
            $hasDefault = AttendanceTimePlan::query()->where('is_default', true)->where('is_active', true)->exists();
            $isDefault = ($data['is_default'] ?? false) || ! $hasDefault;
            if ($isDefault) {
                AttendanceTimePlan::query()->where('business_id', $businessId)->update(['is_default' => false]);
            }
            $plan = AttendanceTimePlan::create(array_merge($data, [
                'business_id' => $businessId,
                'workdays' => array_values(array_map('intval', $data['workdays'])),
                'is_default' => $isDefault,
                'is_active' => (bool) ($data['is_active'] ?? true),
                'created_by' => $actor->id,
            ]));
            AuditLog::record('attendance_time_plan.created', 'attendance_time_plan', (int) $plan->id, ['name' => $plan->name]);

            return $plan;
        });
    }

    /** @param array<string, mixed> $data */
    public function update(User $actor, AttendanceTimePlan $plan, array $data): AttendanceTimePlan
    {
        $this->validateRange($data);
        $businessId = TenantContext::businessId();

        return DB::transaction(function () use ($actor, $plan, $data, $businessId) {
            if (($data['is_default'] ?? false) && ! $plan->is_default) {
                AttendanceTimePlan::query()->where('business_id', $businessId)->update(['is_default' => false]);
            }
            $plan->forceFill(array_merge($data, [
                'workdays' => array_values(array_map('intval', $data['workdays'])),
                'is_active' => (bool) ($data['is_active'] ?? $plan->is_active),
            ]))->save();
            AuditLog::record('attendance_time_plan.updated', 'attendance_time_plan', (int) $plan->id, ['name' => $plan->name]);

            return $plan->fresh();
        });
    }

    public function toggle(User $actor, AttendanceTimePlan $plan): AttendanceTimePlan
    {
        $plan->forceFill(['is_active' => ! $plan->is_active])->save();
        AuditLog::record('attendance_time_plan.toggled', 'attendance_time_plan', (int) $plan->id, ['is_active' => $plan->is_active]);

        return $plan->fresh();
    }

    public function setDefault(User $actor, AttendanceTimePlan $plan): AttendanceTimePlan
    {
        abort_unless($plan->is_active, 422, 'Only an active Time Plan can be set as the business default.');
        DB::transaction(function () use ($actor, $plan) {
            AttendanceTimePlan::query()->where('business_id', TenantContext::businessId())->update(['is_default' => false]);
            $plan->forceFill(['is_default' => true, 'is_active' => true])->save();
            AuditLog::record('attendance_time_plan.default_set', 'attendance_time_plan', (int) $plan->id, ['name' => $plan->name]);
        });

        return $plan->fresh();
    }

    /** Staff list with each member's effective (assigned or default) plan. */
    public function assignments(): Collection
    {
        $businessId = TenantContext::businessId();
        $direct = UserTimePlan::query()->with('plan')->where('business_id', $businessId)->get()->keyBy('user_id');
        $default = $this->activeDefault();

        return User::query()
            ->where('business_id', $businessId)
            ->where('is_active', true)
            ->with('department')
            ->orderBy('name')
            ->get()
            ->reject(fn (User $u) => $u->isSuperAdmin())
            ->map(function (User $user) use ($direct, $default) {
                /** @var UserTimePlan|null $assignment */
                $assignment = $direct->get($user->id);
                $effective = $assignment?->plan?->is_active ? $assignment->plan : $default;

                return [
                    'user_id' => (int) $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                    'department' => $user->department?->name,
                    'assigned_plan_id' => $assignment && $assignment->plan?->is_active ? (int) $assignment->plan_id : null,
                    'assigned_plan_name' => $assignment && $assignment->plan?->is_active ? $assignment->plan->name : null,
                    'effective_plan_id' => $effective ? (int) $effective->id : null,
                    'effective_plan_name' => $effective?->name,
                    'is_inherited_default' => $effective !== null && ($assignment === null || ! $assignment->plan?->is_active),
                    'assigned_at' => $assignment?->created_at?->toIso8601String(),
                ];
            })->values();
    }

    public function assign(User $actor, int $userId, ?int $planId, ?string $note = null): void
    {
        $businessId = TenantContext::businessId();
        $user = User::query()->where('business_id', $businessId)->findOrFail($userId);
        abort_if($user->isSuperAdmin(), 422, 'Super Admin cannot be assigned a duty plan.');

        $plan = null;
        if ($planId !== null) {
            $plan = AttendanceTimePlan::query()->where('business_id', $businessId)->findOrFail($planId);
            abort_unless($plan->is_active, 422, 'A disabled Time Plan cannot be assigned.');
        }

        DB::transaction(function () use ($actor, $user, $plan, $businessId, $note) {
            $previous = UserTimePlan::query()->where('user_id', $user->id)->with('plan')->first();
            $previousId = $previous && $previous->plan?->is_active ? (int) $previous->time_plan_id : null;

            if ($plan === null) {
                $previous?->delete();
            } else {
                UserTimePlan::query()->updateOrCreate(
                    ['business_id' => $businessId, 'user_id' => $user->id],
                    ['time_plan_id' => $plan->id, 'assigned_by' => $actor->id],
                );
            }

            AttendanceTimePlanAssignment::create([
                'business_id' => $businessId,
                'user_id' => $user->id,
                'time_plan_id' => $plan?->id,
                'previous_plan_id' => $previousId,
                'assigned_by' => $actor->id,
                'note' => $note,
                'created_at' => now(),
            ]);
            AuditLog::record('attendance_time_plan.assigned', 'user', $user->id, [
                'time_plan_id' => $plan?->id, 'previous_plan_id' => $previousId,
            ]);
        });
    }

    public function history(int $userId = 0, int $limit = 50): Collection
    {
        return AttendanceTimePlanAssignment::query()
            ->with(['user', 'plan', 'previousPlan', 'assigner'])
            ->when($userId > 0, fn ($q) => $q->where('user_id', $userId))
            ->orderByDesc('id')
            ->limit(min($limit, 200))
            ->get()
            ->map(fn (AttendanceTimePlanAssignment $a) => $a->present());
    }

    public function activeDefault(): ?AttendanceTimePlan
    {
        return AttendanceTimePlan::query()
            ->where('is_default', true)
            ->where('is_active', true)
            ->first();
    }

    public function effectivePlan(User $user, Carbon $date): ?AttendanceTimePlan
    {
        $assignment = UserTimePlan::query()->with('plan')
            ->where('user_id', $user->id)
            ->first();
        if ($assignment !== null && $assignment->plan !== null && $assignment->plan->is_active) {
            return $assignment->plan;
        }

        $default = $this->activeDefault();
        if ($default !== null) {
            return $default;
        }

        // A brand-new business with no plans yet gets one standard default automatically;
        // if plans exist but all were deliberately disabled, punches stay blocked.
        if (! AttendanceTimePlan::query()->exists()) {
            $plan = AttendanceTimePlan::create(array_merge(self::DEFAULT_PLAN, [
                'business_id' => TenantContext::businessId(),
            ]));
            AuditLog::record('attendance_time_plan.created', 'attendance_time_plan', (int) $plan->id, ['name' => $plan->name, 'auto' => true]);

            return $plan;
        }

        return null;
    }

    /** @return array<string, mixed> */
    public function evaluatePunch(User $user, Carbon $when, string $kind): array
    {
        $plan = $this->effectivePlan($user, $when);
        if ($plan === null) {
            throw new ApiException('NO_ACTIVE_TIME_PLAN', 'No active Attendance Time Plan is configured for this business.', 422);
        }

        $workdays = array_values(array_map('intval', $plan->workdays ?? []));
        if (! in_array((int) $when->dayOfWeekIso, $workdays, true)) {
            $names = [1 => 'Monday', 2 => 'Tuesday', 3 => 'Wednesday', 4 => 'Thursday', 5 => 'Friday', 6 => 'Saturday', 7 => 'Sunday'];
            $dayNames = collect($workdays)->sort()->map(fn (int $d) => $names[$d] ?? (string) $d)->implode(', ');
            throw new ApiException('NON_WORKDAY', "The \"{$plan->name}\" duty cycle does not include {$when->dayName}. Working days: {$dayNames}.", 422);
        }

        $minutes = $when->hour * 60 + $when->minute;
        $from = $kind === 'in' ? $plan->clock_in_from : $plan->clock_out_from;
        $to = $kind === 'in' ? $plan->clock_in_to : $plan->clock_out_to;
        $fromMin = self::minutes((string) $from);
        $toMin = self::minutes((string) $to);
        if ($minutes < $fromMin || $minutes > $toMin) {
            throw new ApiException(
                'OUTSIDE_TIME_PLAN',
                sprintf('Clock %s is allowed from %s to %s under the "%s" Time Plan.', $kind, substr((string) $from, 0, 5), substr((string) $to, 0, 5), $plan->name),
                422,
            );
        }

        if ($kind === 'in') {
            $lateAfter = self::minutes((string) $plan->late_after);
            $isLate = $minutes > $lateAfter;

            return [
                'plan' => $plan,
                'is_late' => $isLate,
                'late_minutes' => $isLate ? $minutes - $lateAfter : 0,
                'is_early_out' => false,
                'early_out_minutes' => 0,
            ];
        }

        $earlyBefore = self::minutes((string) $plan->early_out_before);
        $isEarly = $minutes < $earlyBefore;

        return [
            'plan' => $plan,
            'is_late' => false,
            'late_minutes' => 0,
            'is_early_out' => $isEarly,
            'early_out_minutes' => $isEarly ? $earlyBefore - $minutes : 0,
        ];
    }

    public static function minutes(string $time): int
    {
        [$h, $m] = array_map('intval', explode(':', $time));

        return $h * 60 + $m;
    }
}
