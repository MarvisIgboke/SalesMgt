<?php

namespace App\Http\Controllers;

use App\Models\StaffBankAccount;
use App\Models\User;
use App\Services\StaffBankAccountService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class StaffBankAccountController extends Controller
{
    public function __construct(private readonly StaffBankAccountService $service)
    {
    }

    private function authorize(Request $request, string ...$permissions): void
    {
        $user = $request->user();
        abort_unless(
            $user->hasRole('Super Admin') || $user->hasRole('Business Admin')
                || collect($permissions)->contains(fn (string $permission) => $user->can($permission)),
            403,
        );
    }

    public function index(Request $request)
    {
        $this->authorize($request, 'staff.view', 'hr.view', 'finance.view');

        return ApiResponse::success($this->service->list($request->user(), $request->only(['user_id', 'status'])));
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
            'account_name' => ['required', 'string', 'max:180'],
            'account_number' => ['required', 'string', 'max:60'],
            'bank_name' => ['required', 'string', 'max:180'],
            'bank_code' => ['nullable', 'string', 'max:30'],
            'branch_name' => ['nullable', 'string', 'max:180'],
            'swift_code' => ['nullable', 'string', 'max:30'],
            'is_primary' => ['nullable', 'boolean'],
        ]);

        $employee = User::query()->findOrFail((int) $data['user_id']);
        $account = $this->service->register($request->user(), $employee, $data);

        return ApiResponse::success(
            $account->present($this->service->canSeeFullNumbers($request->user())),
            'Bank account attached and sent to finance for verification.',
            201,
        );
    }

    public function update(Request $request, int $account)
    {
        $data = $request->validate([
            'account_name' => ['sometimes', 'required', 'string', 'max:180'],
            'account_number' => ['sometimes', 'required', 'string', 'max:60'],
            'bank_name' => ['sometimes', 'required', 'string', 'max:180'],
            'bank_code' => ['nullable', 'string', 'max:30'],
            'branch_name' => ['nullable', 'string', 'max:180'],
            'swift_code' => ['nullable', 'string', 'max:30'],
            'is_primary' => ['nullable', 'boolean'],
        ]);

        $model = StaffBankAccount::query()->findOrFail($account);
        $updated = $this->service->update($request->user(), $model, $data);

        return ApiResponse::success(
            $updated->present($this->service->canSeeFullNumbers($request->user())),
            'Bank account updated and returned to finance for verification.',
        );
    }

    public function verify(Request $request, int $account)
    {
        $data = $request->validate(['note' => ['nullable', 'string', 'max:500']]);
        $model = StaffBankAccount::query()->findOrFail($account);

        return ApiResponse::success(
            $this->service->verify($request->user(), $model, $data['note'] ?? null)->present(true),
            'Bank account verified and active for salary payment instructions.',
        );
    }

    public function reject(Request $request, int $account)
    {
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:500']]);
        $model = StaffBankAccount::query()->findOrFail($account);

        return ApiResponse::success(
            $this->service->reject($request->user(), $model, $data['reason'] ?? null)->present(true),
            'Bank account rejected.',
        );
    }

    public function deactivate(Request $request, int $account)
    {
        $model = StaffBankAccount::query()->findOrFail($account);

        return ApiResponse::success(
            $this->service->deactivate($request->user(), $model)->present(true),
            'Bank account deactivated.',
        );
    }

    public function instruction(Request $request)
    {
        $this->authorize($request, 'hr.view', 'hr.payroll.run', 'finance.view');
        $data = $request->validate(['month' => ['required', 'date_format:Y-m']]);

        return ApiResponse::success($this->service->instruction($data['month']));
    }

    public function instructionExcel(Request $request)
    {
        $this->authorize($request, 'hr.view', 'hr.payroll.run', 'finance.view');
        $data = $request->validate(['month' => ['required', 'date_format:Y-m']]);
        $instruction = $this->service->instruction($data['month']);
        $this->service->recordExport($request->user(), $instruction);
        $bytes = $this->service->buildXlsx($instruction);

        return new Response($bytes, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="'.$instruction['reference'].'.xlsx"',
            'Content-Length' => (string) strlen($bytes),
            'Cache-Control' => 'no-store',
        ]);
    }

    public function exports(Request $request)
    {
        $this->authorize($request, 'hr.view', 'finance.view');

        return ApiResponse::success($this->service->exports());
    }
}
