<?php

namespace App\Http\Controllers;

use App\Models\AttendanceTimePlan;
use App\Services\AttendanceTimePlanService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class AttendanceTimePlanController extends Controller
{
    public function __construct(private readonly AttendanceTimePlanService $plans)
    {
    }

    private function authorize(Request $request): void
    {
        abort_unless($request->user()->can('staff.edit'), 403);
    }

    public function index(Request $request)
    {
        $this->authorize($request);

        return ApiResponse::success([
            'plans' => $this->plans->plans()->all(),
            'assignments' => $this->plans->assignments()->all(),
            'history' => $this->plans->history(0, 30)->all(),
        ]);
    }

    public function myPlan(Request $request)
    {
        $user = $request->user();
        $plan = $this->plans->effectivePlan($user, now());
        $assignment = \App\Models\UserTimePlan::query()->with('plan')
            ->where('user_id', $user->id)->first();

        return ApiResponse::success([
            'is_assigned' => $assignment !== null && $assignment->plan?->is_active === true,
            'plan' => $plan?->present(),
        ]);
    }

    public function store(Request $request)
    {
        $this->authorize($request);
        $data = $request->validate($this->plans->rules());
        $plan = $this->plans->create($request->user(), $data);

        return ApiResponse::success($plan->present(), 'Attendance Time Plan created.');
    }

    public function update(Request $request, int $plan)
    {
        $this->authorize($request);
        $record = AttendanceTimePlan::query()->findOrFail($plan);
        $data = $request->validate($this->plans->rules($record));
        $updated = $this->plans->update($request->user(), $record, $data);

        return ApiResponse::success($updated->present(), 'Attendance Time Plan updated.');
    }

    public function toggle(Request $request, int $plan)
    {
        $this->authorize($request);
        $record = AttendanceTimePlan::query()->findOrFail($plan);
        $updated = $this->plans->toggle($request->user(), $record);

        return ApiResponse::success($updated->present(), $updated->is_active ? 'Time Plan enabled.' : 'Time Plan disabled.');
    }

    public function setDefault(Request $request, int $plan)
    {
        $this->authorize($request);
        $record = AttendanceTimePlan::query()->findOrFail($plan);
        $updated = $this->plans->setDefault($request->user(), $record);

        return ApiResponse::success($updated->present(), 'Business default Time Plan updated.');
    }

    public function assign(Request $request)
    {
        $this->authorize($request);
        $data = $request->validate([
            'user_id' => ['required', 'integer'],
            'time_plan_id' => ['nullable', 'integer'],
            'note' => ['nullable', 'string', 'max:300'],
        ]);
        $this->plans->assign(
            $request->user(),
            (int) $data['user_id'],
            isset($data['time_plan_id']) && $data['time_plan_id'] !== '' ? (int) $data['time_plan_id'] : null,
            $data['note'] ?? null,
        );

        return ApiResponse::success(null, 'Staff Time Plan assignment saved.');
    }

    public function history(Request $request)
    {
        $this->authorize($request);
        $data = $request->validate(['user_id' => ['nullable', 'integer'], 'limit' => ['nullable', 'integer', 'min:1', 'max:200']]);

        return ApiResponse::success($this->plans->history((int) ($data['user_id'] ?? 0), (int) ($data['limit'] ?? 50))->all());
    }
}
