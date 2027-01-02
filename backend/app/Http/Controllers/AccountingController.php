<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AccountingEntry;
use App\Models\Expense;
use App\Models\ExpenseCategory;
use App\Models\User;
use App\Services\AccountingService;
use App\Services\FinanceApprovalService;
use App\Support\ApiResponse;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class AccountingController extends Controller
{
    public function __construct(
        private readonly AccountingService $accounting,
        private readonly FinanceApprovalService $finance,
    ) {
    }

    public function summary(Request $request)
    {
        abort_unless($request->user()->can('accounting.view'), 403);

        [$from, $to] = $this->range($request);

        return ApiResponse::success(
            $this->accounting->summary($from, $to, $this->branchId($request)),
        );
    }

    public function ledger(Request $request)
    {
        abort_unless($request->user()->can('accounting.view'), 403);

        [$from, $to] = $this->range($request);
        $query = AccountingEntry::query()
            ->with('creator')
            ->when($this->branchId($request) !== null, fn ($q) => $q->where('branch_id', $this->branchId($request)))
            ->when($from !== null, fn ($q) => $q->where('entry_date', '>=', $from->toDateString()))
            ->when($to !== null, fn ($q) => $q->where('entry_date', '<=', $to->toDateString()))
            ->when($request->filled('direction'), fn ($q) => $q->where('direction', $request->query('direction')))
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->query('category')))
            ->orderByDesc('entry_date')
            ->orderByDesc('id');

        $paginator = $query->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (AccountingEntry $entry) => $entry->present());
    }

    public function salaries(Request $request)
    {
        abort_unless($request->user()->can('accounting.view'), 403);

        $month = $request->query('month', now()->format('Y-m'));
        $period = Carbon::parse($month.'-01');

        $staff = User::query()
            ->where('business_id', TenantContext::businessId())
            ->where('salary', '>', 0)
            ->orderBy('name')
            ->get(['id', 'name', 'email', 'salary']);

        $paidIds = Expense::query()
            ->where('business_id', TenantContext::businessId())
            ->whereMonth('salary_month', $period->month)
            ->whereYear('salary_month', $period->year)
            ->whereIn('status', ['approved', 'paid'])
            ->pluck('staff_id')
            ->all();

        $rows = $staff->map(fn (User $member) => [
            'staff_id' => (int) $member->id,
            'name' => $member->name,
            'email' => $member->email,
            'monthly_salary' => (float) $member->salary,
            'status' => in_array($member->id, $paidIds, true) ? 'paid' : 'pending',
        ])->all();

        return ApiResponse::success([
            'month' => $period->toDateString(),
            'staff' => $rows,
            'total' => round((float) $staff->sum('salary'), 2),
            'paid_total' => round((float) $staff->filter(fn ($member) => in_array($member->id, $paidIds, true))->sum('salary'), 2),
        ]);
    }

    public function createSalary(Request $request)
    {
        abort_unless($request->user()->can('salary.manage'), 403);

        $data = $request->validate([
            'staff_id' => ['required', 'integer', 'exists:users,id'],
            'salary_month' => ['required', 'date'],
            'branch_id' => ['nullable', 'integer'],
        ]);

        $member = User::query()->findOrFail((int) $data['staff_id']);

        if ((float) $member->salary <= 0) {
            throw new ApiException('SALARY_NOT_SET', 'This staff member has no salary configured.', 422);
        }

        $period = Carbon::parse($data['salary_month']);
        $exists = Expense::query()
            ->where('staff_id', $member->id)
            ->whereMonth('salary_month', $period->month)
            ->whereYear('salary_month', $period->year)
            ->whereNotIn('status', ['rejected', 'cancelled'])
            ->exists();

        if ($exists) {
            throw new ApiException('SALARY_ALREADY_REQUESTED', 'A salary expense already exists for this month.', 422);
        }

        $category = ExpenseCategory::query()
            ->where('business_id', TenantContext::businessId())
            ->where('name', 'Salaries')
            ->first();

        $expense = Expense::query()->create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $data['branch_id'] ?? TenantContext::branchId(),
            'reference' => ReferenceGenerator::make('SAL'),
            'expense_category_id' => $category?->id,
            'staff_id' => (int) $member->id,
            'salary_month' => $period->toDateString(),
            'description' => sprintf('Salary %s - %s', $member->name, $period->format('F Y')),
            'amount' => (float) $member->salary,
            'status' => 'pending',
            'submitted_by' => $request->user()->id,
            'expense_date' => $period->toDateString(),
        ]);

        $this->finance->request(
            $request->user(),
            'expense',
            (int) $expense->id,
            FinanceApprovalService::SALARY_EXPENSE,
            [],
            [],
            'Salary payment requires finance approval.',
        );

        return ApiResponse::success(['id' => (int) $expense->id, 'reference' => $expense->reference], 'Salary submitted for finance approval.');
    }

    private function range(Request $request): array
    {
        return [
            $request->filled('from') ? Carbon::parse($request->query('from'))->startOfDay() : null,
            $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : null,
        ];
    }

    private function branchId(Request $request): ?int
    {
        return $request->filled('branch_id') ? (int) $request->query('branch_id') : \App\Support\TenantContext::branchId();
    }
}
