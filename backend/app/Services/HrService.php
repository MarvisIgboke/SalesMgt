<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\HrAttendance;
use App\Models\HrDocument;
use App\Models\HrLeaveBalance;
use App\Models\HrLeaveRequest;
use App\Models\HrLeaveType;
use App\Models\HrPayrollLine;
use App\Models\HrPayrollRun;
use App\Models\HrProfile;
use App\Models\Notification;
use App\Models\StaffSalaryAdjustment;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class HrService
{
    public function __construct(
        private readonly JournalService $journal,
        private readonly BranchGeofenceService $geofence,
        private readonly AttendanceTimePlanService $timePlans,
    ) {
    }

    // ------------------------------------------------------------ profiles

    public function ensureProfile(User $user): HrProfile
    {
        return HrProfile::query()->firstOrCreate(
            ['user_id' => $user->id],
            [
                'business_id' => TenantContext::businessId(),
                'employee_code' => 'EMP-'.str_pad((string) $user->id, 5, '0', STR_PAD_LEFT),
                'employment_type' => 'full_time',
                'hire_date' => $user->created_at?->toDateString(),
            ],
        );
    }

    public function employees(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = HrProfile::query()
            ->with(['user.roles', 'user.department'])
            ->when(! empty($filters['search']), function ($q) use ($filters) {
                $term = '%'.$filters['search'].'%';
                $q->whereHas('user', fn ($q2) => $q2->where('name', 'like', $term)
                    ->orWhere('email', 'like', $term)
                    ->orWhere('phone', 'like', $term));
                $q->orWhere('employee_code', 'like', $term)->orWhere('job_title', 'like', $term);
            })
            ->when(! empty($filters['department_id']), fn ($q) => $q->whereHas('user', fn ($q2) => $q2->where('department_id', (int) $filters['department_id'])))
            ->when(isset($filters['is_active']), fn ($q) => $q->whereHas('user', fn ($q2) => $q2->where('is_active', (bool) $filters['is_active'])))
            ->orderBy('employee_code');

        return $query->paginate($perPage);
    }

    public function updateProfile(User $user, array $data): HrProfile
    {
        $profile = $this->ensureProfile($user);
        $profile->fill(array_intersect_key($data, array_flip([
            'employee_code', 'job_title', 'employment_type', 'hire_date', 'date_of_birth',
            'sex', 'marital_status', 'nationality', 'address', 'city', 'state', 'postal_code',
            'emergency_contact_name', 'emergency_contact_phone', 'next_of_kin_name',
            'next_of_kin_relationship', 'notes',
        ])))->save();

        AuditLog::record('hr.profile_updated', 'hr_profile', $profile->id, ['user_id' => $user->id]);

        return $profile->fresh();
    }

    public function addDocument(User $user, array $data): HrDocument
    {
        $document = HrDocument::create([
            'business_id' => TenantContext::businessId(),
            'user_id' => (int) $data['user_id'],
            'name' => $data['name'],
            'type' => $data['type'] ?? null,
            'path' => $data['path'],
            'uploaded_by' => $user->id,
        ]);

        AuditLog::record('hr.document_uploaded', 'hr_document', $document->id, ['name' => $document->name]);

        return $document;
    }

    public function removeDocument(HrDocument $document): void
    {
        $document->delete();
    }

    // ---------------------------------------------------------- attendance

    public function checkIn(User $actor, array $data): HrAttendance
    {
        $target = $this->resolveTarget($actor, $data);
        $date = $data['date'] ?? now()->toDateString();
        $existing = HrAttendance::query()->where('user_id', $target->id)->whereDate('date', $date)->first();
        if ($existing !== null && $existing->check_in !== null) {
            throw new ApiException('ALREADY_CHECKED_IN', 'Already checked in for this date.', 422);
        }

        $checkIn = Carbon::parse($data['time'] ?? now());
        $evaluation = $this->timePlans->evaluatePunch($target, $checkIn, 'in');
        /** @var \App\Models\AttendanceTimePlan $plan */
        $plan = $evaluation['plan'];
        $geo = $this->geofence->verify($target, $this->coordinate($data['latitude'] ?? null), $this->coordinate($data['longitude'] ?? null));
        $fields = [
            'branch_id' => $geo['branch']->id ?? null,
            'gps_source' => $geo['source'] ?? null,
            'gps_distance_m' => $geo['distance_m'] ?? null,
            'check_in' => $checkIn,
            'is_late' => (bool) $evaluation['is_late'],
            'late_minutes' => (int) $evaluation['late_minutes'],
            'is_early_out' => false,
            'early_out_minutes' => 0,
            'time_plan_id' => (int) $plan->id,
            'time_plan_name' => $plan->name,
            'expected_hours' => (float) $plan->duty_hours,
            'note' => $data['note'] ?? null,
            'check_in_lat' => $this->coordinate($data['latitude'] ?? null),
            'check_in_lng' => $this->coordinate($data['longitude'] ?? null),
            'check_in_photo' => $data['check_in_photo'] ?? null,
            'recorded_by' => $actor->id,
        ];

        if ($existing !== null) {
            $existing->fill($fields)->save();
            return $existing->fresh();
        }

        return HrAttendance::create(array_merge([
            'business_id' => TenantContext::businessId(),
            'user_id' => $target->id,
            'date' => $date,
        ], $fields));
    }

    public function checkOut(User $actor, array $data): HrAttendance
    {
        $target = $this->resolveTarget($actor, $data);
        $date = $data['date'] ?? now()->toDateString();
        $record = HrAttendance::query()->where('user_id', $target->id)->whereDate('date', $date)->firstOrFail();
        if ($record->check_in === null) {
            throw new ApiException('NOT_CHECKED_IN', 'Check in first.', 422);
        }
        if ($record->check_out !== null) {
            throw new ApiException('ALREADY_CHECKED_OUT', 'Already checked out for this date.', 422);
        }

        $checkOut = Carbon::parse($data['time'] ?? now());
        $evaluation = $this->timePlans->evaluatePunch($target, $checkOut, 'out');
        /** @var \App\Models\AttendanceTimePlan $plan */
        $plan = $evaluation['plan'];
        $geo = $this->geofence->verify($target, $this->coordinate($data['latitude'] ?? null), $this->coordinate($data['longitude'] ?? null));
        $hours = round(Carbon::parse($record->check_in)->diffInMinutes($checkOut) / 60, 2);
        $record->forceFill([
            'check_out' => $checkOut,
            'hours' => $hours,
            'expected_hours' => (float) $plan->duty_hours,
            'hours_variance' => round($hours - (float) $plan->duty_hours, 2),
            'is_early_out' => (bool) $evaluation['is_early_out'],
            'early_out_minutes' => (int) $evaluation['early_out_minutes'],
            'time_plan_id' => (int) $plan->id,
            'time_plan_name' => $plan->name,
            'note' => $data['note'] ?? $record->note,
            'check_out_lat' => $this->coordinate($data['latitude'] ?? null),
            'check_out_lng' => $this->coordinate($data['longitude'] ?? null),
            'check_out_photo' => $data['check_out_photo'] ?? null,
            'gps_source' => $geo['source'] ?? null,
            'gps_distance_m' => $geo['distance_m'] ?? null,
            'branch_id' => $geo['branch']->id ?? ($record->branch_id ?? null),
            'recorded_by' => $actor->id,
        ])->save();

        return $record->fresh();
    }

    /** Allow HR/managers to log attendance on behalf of a staff member. */
    private function resolveTarget(User $actor, array $data): User
    {
        $targetId = isset($data['user_id']) && $data['user_id'] !== '' ? (int) $data['user_id'] : (int) $actor->id;
        if ($targetId === (int) $actor->id) {
            return $actor;
        }

        abort_unless($actor->can('hr.attendance.manage'), 403);

        return User::query()->findOrFail($targetId);
    }

    private function coordinate(mixed $value): ?float
    {
        if ($value === null || $value === '') {
            return null;
        }

        return round((float) $value, 7);
    }

    /** @param array<string, mixed> $filters */
    private function attendanceScope(array $filters): \Illuminate\Database\Eloquent\Builder
    {
        $query = HrAttendance::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->when(! empty($filters['user_id']), fn ($q) => $q->where('user_id', (int) $filters['user_id']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('date', '<=', $filters['to']));
    }

    public function attendance(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return $this->attendanceScope($filters)
            ->with('user')
            ->orderByDesc('date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    /** @param array<string, mixed> $filters
     *  @return array<string, float|int>
     */
    public function attendanceSummary(array $filters): array
    {
        $scope = $this->attendanceScope($filters);

        return [
            'total_records' => (int) $scope->count(),
            'total_duty_hours' => round((float) (clone $scope)->sum('hours'), 2),
            'total_late_clock_in' => (int) (clone $scope)->where('is_late', true)->count(),
            'total_early_clock_out' => (int) (clone $scope)->where('is_early_out', true)->count(),
        ];
    }

    // ---------------------------------------------------------------- leave

    public function leaveTypes(bool $includeInactive = false): \Illuminate\Support\Collection
    {
        return HrLeaveType::query()
            ->when(! $includeInactive, fn ($q) => $q->where('is_active', true))
            ->withCount('requests')
            ->orderBy('name')
            ->get();
    }

    /** @param array<string, mixed> $data */
    public function createLeaveType(array $data): HrLeaveType
    {
        return HrLeaveType::create(array_merge(['allowance_amount' => 0], $data, ['business_id' => TenantContext::businessId()]));
    }

    /** @param array<string, mixed> $data */
    public function updateLeaveType(HrLeaveType $type, array $data): HrLeaveType
    {
        $type->forceFill($data)->save();

        return $type->fresh();
    }

    public function deleteLeaveType(HrLeaveType $type): void
    {
        abort_unless($type->requests()->count() === 0, 422, 'This leave type has leave requests. Deactivate it instead of deleting.');
        $type->delete();
    }

    public function requestLeave(User $user, array $data): HrLeaveRequest
    {
        $type = HrLeaveType::query()->findOrFail((int) $data['hr_leave_type_id']);
        $from = Carbon::parse($data['from_date'])->startOfDay();
        $to = Carbon::parse($data['to_date'])->endOfDay();
        if ($to->lt($from)) {
            throw new ApiException('INVALID_RANGE', 'End date must be after the start date.', 422);
        }

        $days = 0;
        $cursor = $from->copy();
        while ($cursor->lte($to)) {
            if (! $cursor->isWeekend()) {
                $days++;
            }
            $cursor->addDay();
        }
        if ($days <= 0) {
            throw new ApiException('INVALID_RANGE', 'Leave must include at least one working day.', 422);
        }

        return DB::transaction(function () use ($user, $type, $from, $to, $days, $data) {
            if ((bool) $type->is_paid) {
                $balance = HrLeaveBalance::query()
                    ->where('user_id', $user->id)
                    ->where('hr_leave_type_id', $type->id)
                    ->where('year', $from->year)
                    ->first();
                if ($balance === null || round((float) $balance->opening - (float) $balance->used, 1) < $days) {
                    throw new ApiException('INSUFFICIENT_LEAVE', 'Not enough leave balance.', 422);
                }
            }

            $request = HrLeaveRequest::create([
                'business_id' => TenantContext::businessId(),
                'user_id' => $user->id,
                'hr_leave_type_id' => $type->id,
                'from_date' => $from->toDateString(),
                'to_date' => $to->toDateString(),
                'days' => $days,
                'allowance_amount' => array_key_exists('allowance_amount', $data) && $data['allowance_amount'] !== null && $data['allowance_amount'] !== ''
                    ? round((float) $data['allowance_amount'], 2)
                    : round((float) $type->allowance_amount, 2),
                'reason' => $data['reason'] ?? null,
                'status' => 'pending',
            ]);

            AuditLog::record('hr.leave_requested', 'hr_leave_request', $request->id, ['days' => $days]);

            return $request->load('type');
        });
    }

    public function decideLeave(User $user, HrLeaveRequest $request, bool $approve, ?string $note = null): HrLeaveRequest
    {
        if ($request->status !== 'pending') {
            throw new ApiException('LEAVE_NOT_PENDING', 'Only a pending leave request can be decided.', 422);
        }

        return DB::transaction(function () use ($user, $request, $approve, $note) {
            $request = HrLeaveRequest::query()->whereKey($request->id)->lockForUpdate()->firstOrFail();
            if ($request->status !== 'pending') {
                throw new ApiException('LEAVE_NOT_PENDING', 'This leave request was already decided.', 422);
            }

            $request->forceFill([
                'status' => $approve ? 'approved' : 'rejected',
                'approved_by' => $user->id,
                'decided_at' => now(),
                'decision_note' => $note,
            ])->save();

            if ($approve && $request->type?->is_paid) {
                $balance = HrLeaveBalance::query()
                    ->where('user_id', $request->user_id)
                    ->where('hr_leave_type_id', $request->hr_leave_type_id)
                    ->where('year', Carbon::parse($request->from_date)->year)
                    ->first();
                if ($balance !== null) {
                    $balance->used = round((float) $balance->used + (float) $request->days, 1);
                    $balance->save();
                }
            }

            // Post leave allowance as a pending bonus; finance must approve before payroll picks it up.
            if ($approve && (float) $request->allowance_amount > 0) {
                StaffSalaryAdjustment::query()->firstOrCreate(
                    [
                        'business_id' => TenantContext::businessId(),
                        'source_type' => 'leave_request',
                        'source_id' => (int) $request->id,
                    ],
                    [
                        'user_id' => (int) $request->user_id,
                        'month' => Carbon::parse($request->from_date)->startOfMonth()->toDateString(),
                        'type' => 'bonus',
                        'label' => 'Leave allowance - '.($request->type?->name ?? 'Leave'),
                        'amount' => round((float) $request->allowance_amount, 2),
                        'note' => 'Auto-posted on leave approval. Awaiting finance approval.',
                        'status' => 'pending',
                        'created_by' => $user->id,
                    ],
                );
            }

            Notification::notify(
                (int) $request->user_id,
                $approve ? 'hr.leave_approved' : 'hr.leave_rejected',
                $approve ? 'Leave approved' : 'Leave rejected',
                sprintf('Your leave request for %s day(s) was %s.', $request->days, $approve ? 'approved' : 'rejected'),
                ['hr_leave_request_id' => $request->id],
            );

            return $request->fresh('type');
        });
    }

    public function seedBalances(int $year): int
    {
        $count = 0;
        foreach (HrLeaveType::query()->where('is_active', true)->get() as $type) {
            foreach (HrProfile::query()->pluck('user_id') as $userId) {
                HrLeaveBalance::query()->firstOrCreate(
                    ['user_id' => (int) $userId, 'hr_leave_type_id' => $type->id, 'year' => $year],
                    ['business_id' => TenantContext::businessId(), 'opening' => (float) $type->annual_days, 'used' => 0],
                );
                $count++;
            }
        }

        return $count;
    }

    /** @param array<string, mixed> $filters */
    private function leaveScope(array $filters): \Illuminate\Database\Eloquent\Builder
    {
        return HrLeaveRequest::query()
            ->when(! empty($filters['user_id']), fn ($q) => $q->where('user_id', (int) $filters['user_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('from_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('from_date', '<=', $filters['to']));
    }

    public function leaveRequests(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return $this->leaveScope($filters)
            ->with(['user', 'type', 'documents'])
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    /** @param array<string, mixed> $filters
     *  @return array<string, int>
     */
    public function leaveSummary(array $filters): array
    {
        $scope = $this->leaveScope($filters);
        $today = now()->toDateString();
        $active = (clone $scope)->where('status', 'approved')
            ->whereDate('from_date', '<=', $today)
            ->whereDate('to_date', '>=', $today)
            ->count();

        return [
            'total_active_leave' => (int) $active,
            'total_pending_leave_requests' => (int) (clone $scope)->where('status', 'pending')->count(),
            'total_approved_leave' => (int) (clone $scope)->where('status', 'approved')->count(),
            'total_rejected_leave_request' => (int) (clone $scope)->where('status', 'rejected')->count(),
        ];
    }

    // -------------------------------------------------------------- payroll

    public function generatePayroll(User $user, string $month, array $lines = [], ?string $notes = null): HrPayrollRun
    {
        $monthDate = Carbon::parse($month.'-01')->startOfMonth();
        $start = $monthDate->copy();
        $end = $monthDate->copy()->endOfMonth();

        if (HrPayrollRun::query()->whereDate('month', $monthDate->toDateString())->exists()) {
            throw new ApiException('PAYROLL_EXISTS', 'A payroll run already exists for this month.', 422);
        }

        $workingDays = 0;
        $cursor = $start->copy();
        while ($cursor->lte($end)) {
            if (! $cursor->isWeekend()) {
                $workingDays++;
            }
            $cursor->addDay();
        }
        $workingDays = max(1, $workingDays);

        $input = collect($lines)->keyBy('user_id');
        $adjustments = StaffSalaryAdjustment::query()
            ->whereDate('month', $monthDate->toDateString())
            ->where('status', 'approved')
            ->get()
            ->groupBy('user_id');
        $staff = User::query()
            ->where('is_active', true)
            ->whereNotNull('business_id')
            ->get()
            ->map(fn (User $employee) => $this->ensureProfile($employee)->load('user'));

        return DB::transaction(function () use ($user, $monthDate, $start, $end, $workingDays, $input, $staff, $notes, $adjustments) {
            $run = HrPayrollRun::create([
                'business_id' => TenantContext::businessId(),
                'month' => $monthDate->toDateString(),
                'reference' => ReferenceGenerator::make('PAY'),
                'status' => 'draft',
                'generated_by' => $user->id,
                'notes' => $notes,
            ]);

            $grossTotal = 0;
            $deductionTotal = 0;

            foreach ($staff as $profile) {
                $employee = $profile->user;
                $basic = round((float) $employee->salary, 2);
                $lineInput = $input->get($employee->id) ?? [];

                $daysPresent = (int) HrAttendance::query()
                    ->where('user_id', $employee->id)
                    ->whereBetween('date', [$start->toDateString(), $end->toDateString()])
                    ->where('hours', '>', 0)
                    ->count();

                $paidLeave = 0;
                $unpaidLeave = 0;
                foreach (HrLeaveRequest::query()
                    ->with('type')
                    ->where('user_id', $employee->id)
                    ->where('status', 'approved')
                    ->where('from_date', '<=', $end->toDateString())
                    ->where('to_date', '>=', $start->toDateString())
                    ->get() as $leave) {
                    if ($leave->type?->is_paid) {
                        $paidLeave += (float) $leave->days;
                    } else {
                        $unpaidLeave += (float) $leave->days;
                    }
                }

                $overtimeHours = round((float) ($lineInput['overtime_hours'] ?? 0), 2);
                $hourlyRate = round($basic / ($workingDays * 8), 2);
                $overtimeAmount = round($overtimeHours * $hourlyRate * 1.5, 2);
                $bonus = round((float) ($lineInput['bonus'] ?? 0), 2);
                $staffAdjustments = $adjustments->get($employee->id, collect());

                $deductions = collect($lineInput['deductions'] ?? [])
                    ->map(fn ($row) => ['label' => (string) ($row['label'] ?? 'Deduction'), 'amount' => round((float) ($row['amount'] ?? 0), 2)])
                    ->filter(fn ($row) => $row['amount'] > 0)
                    ->values()->all();

                foreach ($staffAdjustments as $adjustment) {
                    if ($adjustment->type === 'bonus') {
                        $bonus = round($bonus + (float) $adjustment->amount, 2);
                    } elseif ($adjustment->type === 'deduction') {
                        $deductions[] = [
                            'label' => $adjustment->label,
                            'amount' => round((float) $adjustment->amount, 2),
                        ];
                    }
                }

                if ($unpaidLeave > 0) {
                    $deductions[] = [
                        'label' => 'Unpaid leave',
                        'amount' => round(($basic / $workingDays) * $unpaidLeave, 2),
                    ];
                }

                $totalDeductions = round(collect($deductions)->sum('amount'), 2);
                $gross = round($basic + $overtimeAmount + $bonus, 2);
                $net = round($gross - $totalDeductions, 2);
                $grossTotal += $gross;
                $deductionTotal += $totalDeductions;

                $line = HrPayrollLine::create([
                    'business_id' => TenantContext::businessId(),
                    'hr_payroll_run_id' => $run->id,
                    'user_id' => $employee->id,
                    'basic' => $basic,
                    'working_days' => $workingDays,
                    'days_present' => $daysPresent,
                    'paid_leave_days' => round($paidLeave, 1),
                    'unpaid_leave_days' => round($unpaidLeave, 1),
                    'overtime_hours' => $overtimeHours,
                    'overtime_rate' => $hourlyRate,
                    'overtime_amount' => $overtimeAmount,
                    'bonus' => $bonus,
                    'deductions' => $deductions,
                    'total_deductions' => $totalDeductions,
                    'net' => $net,
                    'snapshot' => $this->payslipData($profile, $run, [
                        // placeholder line data; filled after line creation below
                    ]),
                ]);

                $line->snapshot = $this->payslipData($profile, $run, $line->present());
                $line->save();
            }

            $run->forceFill([
                'total_gross' => round($grossTotal, 2),
                'total_deductions' => round($deductionTotal, 2),
                'total_net' => round($grossTotal - $deductionTotal, 2),
            ])->save();

            AuditLog::record('hr.payroll_generated', 'hr_payroll_run', $run->id, ['month' => $monthDate->toDateString()]);

            return $run->load('lines');
        });
    }

    public function verifyPayroll(User $user, HrPayrollRun $run): HrPayrollRun
    {
        if ($run->status !== 'draft') {
            throw new ApiException('PAYROLL_NOT_DRAFT', 'Only a draft payroll can be verified.', 422);
        }
        $run->forceFill(['status' => 'verified', 'verified_by' => $user->id])->save();
        AuditLog::record('hr.payroll_verified', 'hr_payroll_run', $run->id, []);

        return $run->fresh();
    }

    public function approvePayroll(User $user, HrPayrollRun $run): HrPayrollRun
    {
        if ($run->status !== 'verified') {
            throw new ApiException('PAYROLL_NOT_VERIFIED', 'Verify the payroll before approving.', 422);
        }

        return DB::transaction(function () use ($user, $run) {
            $category = ExpenseCategory::query()->where('name', 'Salaries')->first();
            foreach ($run->lines as $line) {
                if ($category !== null && (float) $line->net > 0) {
                    $employee = User::query()->find($line->user_id);
                    $branchId = $employee?->branch_ids[0]
                        ?? \App\Models\Branch::query()->where('is_active', true)->value('id');
                    Expense::create([
                        'business_id' => $run->business_id,
                        'branch_id' => $branchId,
                        'reference' => 'SAL-'.$run->reference.'-'.$line->user_id,
                        'expense_category_id' => $category->id,
                        'staff_id' => $line->user_id,
                        'description' => 'Salary '.$run->month->format('M Y'),
                        'amount' => (float) $line->net,
                        'status' => 'paid',
                        'submitted_by' => $user->id,
                        'approved_by' => $user->id,
                        'approved_at' => now(),
                        'expense_date' => $run->month,
                        'salary_month' => $run->month,
                    ]);
                }
            }

            $salaries = $this->journal->accountByCode('5200');
            $cash = $this->journal->accountByCode('1100');
            if ($salaries !== null && $cash !== null) {
                foreach ($run->lines as $line) {
                    if ((float) $line->net <= 0) {
                        continue;
                    }
                    $this->journal->postForSource(
                        $user,
                        'hr_payroll_line',
                        (int) $line->id,
                        'Salary '.$run->month->format('M Y').' — '.($line->user?->name ?? 'staff'),
                        $run->month->toDateString(),
                        $this->journal->accountLines($salaries, $cash, (float) $line->net, 'Salary '.$run->month->format('M Y')),
                        null,
                    );
                }
            }

            $run->forceFill(['status' => 'approved', 'approved_by' => $user->id])->save();
            AuditLog::record('hr.payroll_approved', 'hr_payroll_run', $run->id, []);

            return $run->fresh();
        });
    }

    public function payrollRuns(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        return HrPayrollRun::query()
            ->with('generator')
            ->when(! empty($filters['month']), fn ($q) => $q->whereDate('month', Carbon::parse($filters['month'].'-01')->toDateString()))
            ->when(empty($filters['month']) && ! empty($filters['from']), fn ($q) => $q->whereDate('month', '>=', Carbon::parse($filters['from'])->startOfMonth()->toDateString()))
            ->when(empty($filters['month']) && ! empty($filters['to']), fn ($q) => $q->whereDate('month', '<=', Carbon::parse($filters['to'])->endOfMonth()->toDateString()))
            ->orderByDesc('month')->orderByDesc('id')->paginate($perPage);
    }

    /** @param array<string, mixed> $filters
     *  @return array<string, float|int>
     */
    public function payrollSummary(array $filters): array
    {
        $lines = HrPayrollLine::query()
            ->with('run')
            ->when(! empty($filters['user_id']), fn ($q) => $q->where('user_id', (int) $filters['user_id']))
            ->when(! empty($filters['month']), fn ($q) => $q->whereHas('run', fn ($r) => $r->whereDate('month', Carbon::parse($filters['month'].'-01')->toDateString())))
            ->when(empty($filters['month']) && ! empty($filters['from']), fn ($q) => $q->whereHas('run', fn ($r) => $r->whereDate('month', '>=', Carbon::parse($filters['from'])->startOfMonth()->toDateString())))
            ->when(empty($filters['month']) && ! empty($filters['to']), fn ($q) => $q->whereHas('run', fn ($r) => $r->whereDate('month', '<=', Carbon::parse($filters['to'])->endOfMonth()->toDateString())))
            ->get();

        return [
            'total_salary_paid' => round((float) $lines->where('run.status', 'approved')->sum('net'), 2),
            'total_bonus' => round((float) $lines->sum('bonus'), 2),
            'total_deductions' => round((float) $lines->sum('total_deductions'), 2),
            'total_salary_count' => (int) $lines->count(),
        ];
    }

    /** @return \Illuminate\Support\Collection<int, StaffSalaryAdjustment> */
    public function salaryAdjustments(array $filters = []): \Illuminate\Support\Collection
    {
        return StaffSalaryAdjustment::query()
            ->with('user')
            ->when(! empty($filters['user_id']), fn ($q) => $q->where('user_id', (int) $filters['user_id']))
            ->when(! empty($filters['month']), fn ($q) => $q->whereDate('month', Carbon::parse($filters['month'].'-01')->toDateString()))
            ->orderByDesc('month')->orderByDesc('id')
            ->get();
    }

    /** @param array<string, mixed> $data */
    public function storeSalaryAdjustment(User $actor, array $data): StaffSalaryAdjustment
    {
        return DB::transaction(function () use ($actor, $data) {
            $adjustment = StaffSalaryAdjustment::create([
                'business_id' => TenantContext::businessId(),
                'user_id' => (int) $data['user_id'],
                'month' => Carbon::parse($data['month'].'-01')->toDateString(),
                'type' => $data['type'],
                'label' => $data['label'],
                'amount' => round((float) $data['amount'], 2),
                'note' => $data['note'] ?? null,
                'status' => 'pending',
                'created_by' => $actor->id,
            ]);
            AuditLog::record('hr.salary_adjustment_created', 'staff_salary_adjustment', (int) $adjustment->id, [
                'user_id' => $adjustment->user_id, 'type' => $adjustment->type, 'amount' => $adjustment->amount,
            ]);

            return $adjustment;
        });
    }

    public function approveSalaryAdjustment(User $actor, StaffSalaryAdjustment $adjustment): StaffSalaryAdjustment
    {
        if (($adjustment->status ?? 'pending') !== 'pending') {
            throw new ApiException('ADJUSTMENT_NOT_PENDING', 'Only a pending adjustment can be approved.', 422);
        }
        $adjustment->forceFill(['status' => 'approved', 'approved_by' => $actor->id, 'approved_at' => now()])->save();
        AuditLog::record('hr.salary_adjustment_approved', 'staff_salary_adjustment', (int) $adjustment->id, []);

        return $adjustment->fresh('user');
    }

    public function rejectSalaryAdjustment(User $actor, StaffSalaryAdjustment $adjustment, ?string $note = null): StaffSalaryAdjustment
    {
        if (($adjustment->status ?? 'pending') !== 'pending') {
            throw new ApiException('ADJUSTMENT_NOT_PENDING', 'Only a pending adjustment can be rejected.', 422);
        }
        $adjustment->forceFill([
            'status' => 'rejected',
            'approved_by' => $actor->id,
            'approved_at' => now(),
            'note' => $note ?: $adjustment->note,
        ])->save();
        AuditLog::record('hr.salary_adjustment_rejected', 'staff_salary_adjustment', (int) $adjustment->id, []);

        return $adjustment->fresh('user');
    }

    public function deleteSalaryAdjustment(StaffSalaryAdjustment $adjustment): void
    {
        $adjustment->delete();
        AuditLog::record('hr.salary_adjustment_deleted', 'staff_salary_adjustment', (int) $adjustment->id, []);
    }

    public function payslip(HrPayrollLine $line): array
    {
        $profile = HrProfile::query()->with('user.business')->where('user_id', $line->user_id)->first();

        return $this->payslipData($profile, $line->run, $line->present());
    }

    private function payslipData(?HrProfile $profile, ?HrPayrollRun $run, array $line): array
    {
        $business = $profile?->user?->business;

        return [
            'document_name' => 'Employee Payslip',
            'reference' => 'PS-'.($run?->reference ?? 'DRAFT').'-'.($line['user_id'] ?? ''),
            'business_name' => $business?->name,
            'business_address' => $business?->address,
            'business_phone' => $business?->phone,
            'business_email' => $business?->email,
            'employee' => [
                'name' => $profile?->user?->name,
                'employee_code' => $profile?->employee_code,
                'position' => $profile?->job_title ?? $profile?->user?->roles->first()?->name,
                'department' => $profile?->user?->department?->name,
            ],
            'month' => $run?->month?->toDateString(),
            'working_days' => $line['working_days'] ?? 0,
            'days_present' => $line['days_present'] ?? 0,
            'paid_leave_days' => $line['paid_leave_days'] ?? 0,
            'unpaid_leave_days' => $line['unpaid_leave_days'] ?? 0,
            'earnings' => [
                ['label' => 'Basic salary', 'amount' => (float) ($line['basic'] ?? 0)],
                ['label' => 'Overtime', 'amount' => (float) ($line['overtime_amount'] ?? 0)],
                ['label' => 'Bonus', 'amount' => (float) ($line['bonus'] ?? 0)],
            ],
            'deductions' => $line['deductions'] ?? [],
            'gross' => round((float) ($line['basic'] ?? 0) + (float) ($line['overtime_amount'] ?? 0) + (float) ($line['bonus'] ?? 0), 2),
            'total_deductions' => (float) ($line['total_deductions'] ?? 0),
            'net' => (float) ($line['net'] ?? 0),
        ];
    }
}
