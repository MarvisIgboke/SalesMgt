<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\HrDocument;
use App\Models\HrLeaveRequest;
use App\Models\HrLeaveType;
use App\Models\HrPayrollLine;
use App\Models\HrPayrollRun;
use App\Models\HrProfile;
use App\Models\StaffEngagementDocument;
use App\Models\User;
use App\Services\HrService;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

class HrController extends Controller
{
    public function __construct(private readonly HrService $hr)
    {
    }

    private function authorize(Request $request, string $permission): void
    {
        abort_unless($request->user()->can($permission), 403);
    }

    /**
     * Resolve a target user_id for read endpoints.
     * Managers (hr.view) may query any user; others are restricted to themselves.
     */
    private function scopedUserId(Request $request, ?string $selfPermission = null): int
    {
        $actor = $request->user();
        if ($actor->can('hr.view')) {
            return (int) $request->query('user_id', 0);
        }

        if ($selfPermission !== null) {
            abort_unless($actor->can($selfPermission), 403);
        }

        $requested = (int) $request->query('user_id', 0);
        if ($requested !== 0 && $requested !== (int) $actor->id) {
            abort(403, 'You may only view your own records.');
        }

        return (int) $actor->id;
    }

    public function overview(Request $request)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::success([
            'employees' => (int) HrProfile::query()->whereHas('user', fn ($q) => $q->where('is_active', true))->count(),
            'leave_types' => (int) $this->hr->leaveTypes()->count(),
            'pending_leave' => (int) HrLeaveRequest::query()->where('status', 'pending')->count(),
            'attendance_today' => (int) \App\Models\HrAttendance::query()->whereDate('date', today())->count(),
            'payroll_runs' => (int) HrPayrollRun::query()->count(),
        ]);
    }

    public function employees(Request $request)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::paginator(
            $this->hr->employees($request->only(['search', 'department_id', 'is_active']), (int) $request->query('per_page', 15)),
            map: fn (HrProfile $profile) => $profile->present(),
        );
    }

    public function employee(Request $request, int $user)
    {
        $this->authorize($request, 'hr.view');

        $profile = HrProfile::query()->with('user')->where('user_id', $user)->firstOrFail();
        $data = $profile->present();
        $data['documents'] = HrDocument::query()->where('user_id', $user)->orderByDesc('id')->get()
            ->map(fn (HrDocument $doc) => $doc->present())->all();
        $data['leave_balances'] = \App\Models\HrLeaveBalance::query()
            ->with('type')->where('user_id', $user)->where('year', now()->year)->get()
            ->map(fn ($balance) => $balance->present())->all();
        $data['recent_attendance'] = \App\Models\HrAttendance::query()
            ->where('user_id', $user)->orderByDesc('date')->limit(10)->get()
            ->map(fn ($row) => $row->present())->all();

        return ApiResponse::success($data);
    }

    public function updateProfile(Request $request, int $user)
    {
        $this->authorize($request, 'hr.manage');

        $data = $request->validate([
            'employee_code' => ['nullable', 'string', 'max:40'],
            'job_title' => ['nullable', 'string', 'max:120'],
            'employment_type' => ['nullable', 'in:full_time,part_time,contract,intern'],
            'hire_date' => ['nullable', 'date'],
            'date_of_birth' => ['nullable', 'date'],
            'sex' => ['nullable', 'string', 'max:20'],
            'marital_status' => ['nullable', 'string', 'max:20'],
            'nationality' => ['nullable', 'string', 'max:80'],
            'address' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:80'],
            'state' => ['nullable', 'string', 'max:80'],
            'postal_code' => ['nullable', 'string', 'max:20'],
            'emergency_contact_name' => ['nullable', 'string', 'max:120'],
            'emergency_contact_phone' => ['nullable', 'string', 'max:30'],
            'next_of_kin_name' => ['nullable', 'string', 'max:120'],
            'next_of_kin_relationship' => ['nullable', 'string', 'max:80'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $employee = User::query()->findOrFail($user);

        return ApiResponse::success(
            $this->hr->updateProfile($employee, $data)->present(),
            'Employee profile updated.',
        );
    }

    public function uploadDocument(Request $request, int $user)
    {
        $this->authorize($request, 'hr.manage');

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'type' => ['nullable', 'string', 'max:60'],
            'file' => ['required', 'file', 'max:5120'],
        ]);
        User::query()->findOrFail($user);

        return ApiResponse::success(
            $this->hr->addDocument($request->user(), [
                'user_id' => $user,
                'name' => $data['name'],
                'type' => $data['type'] ?? null,
                'path' => '/storage/'.$request->file('file')->store('hr-documents', 'public'),
            ])->present(),
            'Document uploaded.',
        );
    }

    public function deleteDocument(Request $request, int $document)
    {
        $this->authorize($request, 'hr.manage');

        $this->hr->removeDocument(HrDocument::query()->findOrFail($document));

        return ApiResponse::success(null, 'Document removed.');
    }

    public function checkIn(Request $request)
    {
        $this->authorize($request, 'hr.attendance');

        $data = $request->validate([
            'user_id' => ['nullable', 'integer', 'exists:users,id'],
            'date' => ['nullable', 'date'],
            'time' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:255'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'photo' => ['nullable', 'file', 'max:5120'],
        ]);

        if ($request->hasFile('photo')) {
            $data['check_in_photo'] = '/storage/'.$request->file('photo')->store('hr-attendance', 'public');
        }

        return ApiResponse::success($this->hr->checkIn($request->user(), $data)->present(), 'Checked in.');
    }

    public function checkOut(Request $request)
    {
        $this->authorize($request, 'hr.attendance');

        $data = $request->validate([
            'user_id' => ['nullable', 'integer', 'exists:users,id'],
            'date' => ['nullable', 'date'],
            'time' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:255'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
            'photo' => ['nullable', 'file', 'max:5120'],
        ]);

        if ($request->hasFile('photo')) {
            $data['check_out_photo'] = '/storage/'.$request->file('photo')->store('hr-attendance', 'public');
        }

        return ApiResponse::success($this->hr->checkOut($request->user(), $data)->present(), 'Checked out.');
    }

    public function attendance(Request $request)
    {
        $userId = $this->scopedUserId($request, 'hr.attendance');
        $filters = $request->only(['from', 'to']);
        if ($userId > 0) {
            $filters['user_id'] = $userId;
        }

        return ApiResponse::paginator(
            $this->hr->attendance($filters, (int) $request->query('per_page', 15)),
            map: fn ($row) => $row->present(),
        );
    }

    public function attendanceSummary(Request $request)
    {
        $userId = $this->scopedUserId($request, 'hr.attendance');
        $filters = $request->only(['from', 'to']);
        if ($userId > 0) {
            $filters['user_id'] = $userId;
        }

        return ApiResponse::success($this->hr->attendanceSummary($filters));
    }

    public function leaveTypes(Request $request)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::success(
            $this->hr->leaveTypes($request->boolean('all'))->map(fn ($type) => $type->present())->all()
        );
    }

    public function storeLeaveType(Request $request)
    {
        $this->authorize($request, 'hr.manage');
        $data = $request->validate($this->leaveTypeRules());
        $type = $this->hr->createLeaveType($data);
        AuditLog::record('hr.leave_type_created', 'hr_leave_type', (int) $type->id, ['name' => $type->name]);

        return ApiResponse::success($type->present(), 'Leave type created.');
    }

    public function updateLeaveType(Request $request, int $type)
    {
        $this->authorize($request, 'hr.manage');
        $record = HrLeaveType::query()->findOrFail($type);
        $data = $request->validate($this->leaveTypeRules($record));
        $updated = $this->hr->updateLeaveType($record, $data);
        AuditLog::record('hr.leave_type_updated', 'hr_leave_type', (int) $updated->id, ['name' => $updated->name]);

        return ApiResponse::success($updated->present(), 'Leave type updated.');
    }

    public function deleteLeaveType(Request $request, int $type)
    {
        $this->authorize($request, 'hr.manage');
        $record = HrLeaveType::query()->findOrFail($type);
        $this->hr->deleteLeaveType($record);
        AuditLog::record('hr.leave_type_deleted', 'hr_leave_type', $type, ['name' => $record->name]);

        return ApiResponse::success(null, 'Leave type deleted.');
    }

    /** @return array<string, array<int, string>> */
    private function leaveTypeRules(?HrLeaveType $type = null): array
    {
        $uniqueName = \Illuminate\Validation\Rule::unique('hr_leave_types', 'name')->where('business_id', TenantContext::businessId());
        $uniqueCode = \Illuminate\Validation\Rule::unique('hr_leave_types', 'code')->where('business_id', TenantContext::businessId());
        if ($type !== null) {
            $uniqueName->ignore($type->id);
            $uniqueCode->ignore($type->id);
        }

        return [
            'name' => ['required', 'string', 'max:120', $uniqueName],
            'code' => ['required', 'string', 'max:30', $uniqueCode],
            'annual_days' => ['required', 'numeric', 'min:0', 'max:365'],
            'allowance_amount' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'is_paid' => ['boolean'],
            'is_active' => ['boolean'],
        ];
    }

    public function seedBalances(Request $request)
    {
        $this->authorize($request, 'hr.manage');

        $count = $this->hr->seedBalances((int) $request->query('year', now()->year));

        return ApiResponse::success(['seeded' => $count], 'Leave balances seeded.');
    }

    public function leaveRequests(Request $request)
    {
        $userId = $this->scopedUserId($request, 'hr.leave.request');
        $filters = $request->only(['status', 'from', 'to']);
        if ($userId > 0) {
            $filters['user_id'] = $userId;
        }

        return ApiResponse::paginator(
            $this->hr->leaveRequests($filters, (int) $request->query('per_page', 15)),
            map: fn (HrLeaveRequest $row) => $row->present(),
        );
    }

    public function leaveSummary(Request $request)
    {
        $userId = $this->scopedUserId($request, 'hr.leave.request');
        $filters = $request->only(['status', 'from', 'to']);
        if ($userId > 0) {
            $filters['user_id'] = $userId;
        }

        return ApiResponse::success($this->hr->leaveSummary($filters));
    }

    public function requestLeave(Request $request)
    {
        $this->authorize($request, 'hr.leave.request');

        $data = $request->validate([
            'hr_leave_type_id' => ['required', 'integer', 'exists:hr_leave_types,id'],
            'from_date' => ['required', 'date'],
            'to_date' => ['required', 'date'],
            'reason' => ['nullable', 'string', 'max:500'],
            'allowance_amount' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
            'documents' => ['nullable', 'array', 'max:5'],
            'documents.*' => ['file', 'mimes:jpg,jpeg,png,webp,gif,pdf,xls,xlsx,csv', 'max:10240'],
        ]);

        $record = \Illuminate\Support\Facades\DB::transaction(function () use ($request, $data) {
            $created = $this->hr->requestLeave($request->user(), $data);
            foreach ($request->file('documents', []) as $file) {
                /** @var UploadedFile $file */
                StaffEngagementDocument::create([
                    'business_id' => TenantContext::businessId(),
                    'attachable_type' => $created->getMorphClass(),
                    'attachable_id' => (int) $created->id,
                    'path' => '/storage/'.$file->store('staff-engagement', 'public'),
                    'original_name' => $file->getClientOriginalName(),
                    'mime' => $file->getMimeType(),
                    'size' => $file->getSize(),
                    'uploaded_by' => $request->user()->id,
                ]);
            }

            return $created->load('documents');
        });

        return ApiResponse::success($record->present(), 'Leave request submitted.');
    }

    public function approveLeave(Request $request, int $leave)
    {
        return $this->decideLeave($request, $leave, true);
    }

    public function rejectLeave(Request $request, int $leave)
    {
        return $this->decideLeave($request, $leave, false);
    }

    private function decideLeave(Request $request, int $leave, bool $approve)
    {
        $this->authorize($request, 'hr.leave.approve');

        $data = $request->validate(['note' => ['nullable', 'string', 'max:255']]);
        $model = HrLeaveRequest::query()->findOrFail($leave);

        return ApiResponse::success(
            $this->hr->decideLeave($request->user(), $model, $approve, $data['note'] ?? null)->present(),
            $approve ? 'Leave approved.' : 'Leave rejected.',
        );
    }

    public function payrollRuns(Request $request)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::paginator(
            $this->hr->payrollRuns($request->only(['month', 'from', 'to']), (int) $request->query('per_page', 15)),
            map: fn (HrPayrollRun $run) => $run->present(),
        );
    }

    public function payrollSummary(Request $request)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::success($this->hr->payrollSummary($request->only(['user_id', 'month', 'from', 'to'])));
    }

    public function salaryAdjustments(Request $request)
    {
        $actor = $request->user();
        if (! $actor->can('hr.view')) {
            // Staff may only view their own adjustments.
            $requested = (int) $request->query('user_id', 0);
            abort_if($requested !== 0 && $requested !== (int) $actor->id, 403, 'You may only view your own records.');
            $filters = $request->only(['month']);
            $filters['user_id'] = (int) $actor->id;
        } else {
            $filters = $request->only(['user_id', 'month']);
        }

        return ApiResponse::success(
            $this->hr->salaryAdjustments($filters)->map(fn ($a) => $a->present())->all()
        );
    }

    public function storeSalaryAdjustment(Request $request)
    {
        $this->authorize($request, 'hr.payroll.run');
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'month' => ['required', 'date_format:Y-m'],
            'type' => ['required', 'in:bonus,deduction'],
            'label' => ['required', 'string', 'max:80'],
            'amount' => ['required', 'numeric', 'min:0.01', 'max:100000000'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success($this->hr->storeSalaryAdjustment($request->user(), $data)->present(), 'Salary adjustment saved.');
    }

    public function deleteSalaryAdjustment(Request $request, int $adjustment)
    {
        $this->authorize($request, 'hr.payroll.run');
        $this->hr->deleteSalaryAdjustment(\App\Models\StaffSalaryAdjustment::query()->findOrFail($adjustment));

        return ApiResponse::success(null, 'Salary adjustment removed.');
    }

    public function approveSalaryAdjustment(Request $request, int $adjustment)
    {
        abort_unless($request->user()->can('finance.payment_approve'), 403);
        $record = \App\Models\StaffSalaryAdjustment::query()->findOrFail($adjustment);

        return ApiResponse::success($this->hr->approveSalaryAdjustment($request->user(), $record)->present(), 'Adjustment approved by finance.');
    }

    public function rejectSalaryAdjustment(Request $request, int $adjustment)
    {
        abort_unless($request->user()->can('finance.payment_approve'), 403);
        $data = $request->validate(['note' => ['nullable', 'string', 'max:255']]);
        $record = \App\Models\StaffSalaryAdjustment::query()->findOrFail($adjustment);

        return ApiResponse::success($this->hr->rejectSalaryAdjustment($request->user(), $record, $data['note'] ?? null)->present(), 'Adjustment rejected.');
    }

    public function generatePayroll(Request $request)
    {
        $this->authorize($request, 'hr.payroll.run');

        $data = $request->validate([
            'month' => ['required', 'date_format:Y-m'],
            'notes' => ['nullable', 'string', 'max:500'],
            'lines' => ['nullable', 'array'],
            'lines.*.user_id' => ['required_with:lines', 'integer', 'exists:users,id'],
            'lines.*.overtime_hours' => ['nullable', 'numeric', 'min:0'],
            'lines.*.bonus' => ['nullable', 'numeric', 'min:0'],
            'lines.*.deductions' => ['nullable', 'array'],
            'lines.*.deductions.*.label' => ['required_with:lines.*.deductions', 'string', 'max:80'],
            'lines.*.deductions.*.amount' => ['required_with:lines.*.deductions', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->hr->generatePayroll($request->user(), $data['month'], $data['lines'] ?? [], $data['notes'] ?? null)->present(true),
            'Payroll generated.',
        );
    }

    public function payrollRun(Request $request, int $run)
    {
        $this->authorize($request, 'hr.view');

        return ApiResponse::success(HrPayrollRun::query()->findOrFail($run)->present(true));
    }

    public function verifyPayroll(Request $request, int $run)
    {
        $this->authorize($request, 'hr.payroll.run');

        return ApiResponse::success(
            $this->hr->verifyPayroll($request->user(), HrPayrollRun::query()->findOrFail($run))->present(),
            'Payroll verified.',
        );
    }

    public function approvePayroll(Request $request, int $run)
    {
        // Finance must approve before a payroll run affects the accounting core.
        abort_unless($request->user()->can('finance.payment_approve'), 403);

        return ApiResponse::success(
            $this->hr->approvePayroll($request->user(), HrPayrollRun::query()->findOrFail($run))->present(),
            'Payroll approved by finance and salary expenses posted.',
        );
    }

    public function payslip(Request $request, int $line)
    {
        $record = HrPayrollLine::query()->findOrFail($line);
        $actor = $request->user();
        if ((int) $record->user_id !== (int) $actor->id) {
            abort_unless($actor->can('hr.view'), 403);
        }

        return ApiResponse::success($this->hr->payslip($record));
    }

    public function employeePayslip(Request $request, int $user)
    {
        $actor = $request->user();
        if ((int) $user !== (int) $actor->id) {
            abort_unless($actor->can('hr.view'), 403);
        }

        $month = (string) $request->query('month', now()->format('Y-m'));
        $line = HrPayrollLine::query()
            ->where('user_id', $user)
            ->whereHas('run', fn ($q) => $q->whereDate('month', $month.'-01'))
            ->firstOrFail();

        return ApiResponse::success($this->hr->payslip($line));
    }
}
