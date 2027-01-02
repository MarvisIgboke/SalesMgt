<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\FinanceApproval;
use App\Models\Income;
use App\Models\IncomeCategory;
use App\Services\FinanceApprovalService;
use App\Services\IncomeService;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;

class IncomeController extends Controller
{
    public function __construct(
        private readonly IncomeService $incomes,
        private readonly FinanceApprovalService $finance,
    ) {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('income.view'), 403);

        $status = (string) $request->query('status', 'all');
        $paginator = Income::query()
            ->with(['category', 'branch', 'recorder', 'approver'])
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')))
            ->when($request->filled('category_id'), fn ($q) => $q->where('income_category_id', (int) $request->query('category_id')))
            ->when($request->filled('from'), fn ($q) => $q->where('income_date', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->where('income_date', '<=', $request->query('to')))
            ->when($request->filled('search'), function ($q) use ($request) {
                $term = '%'.$request->string('search').'%';
                $q->where(fn ($sub) => $sub->where('description', 'like', $term)->orWhere('reference', 'like', $term));
            })
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator(
            $paginator,
            map: fn (Income $income) => $income->present(),
            extra: ['summary' => $this->summary($request)],
        );
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('income.create'), 403);

        $data = $request->validate([
            'income_category_id' => ['required', 'integer', 'exists:income_categories,id'],
            'branch_id' => ['nullable', 'integer'],
            'description' => ['required', 'string', 'max:255'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'income_date' => ['nullable', 'date'],
            'receipt' => ['nullable', 'file', 'max:4096', 'mimes:jpg,jpeg,png,pdf,webp'],
        ]);

        if ($request->hasFile('receipt')) {
            $data['receipt_path'] = '/storage/'.$request->file('receipt')->store('income-receipts', 'public');
        }

        $income = $this->incomes->request($request->user(), $data);

        return ApiResponse::success($income->present(), 'Income submitted for finance approval.');
    }

    public function decide(Request $request, int $income)
    {
        $data = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $model = Income::query()->findOrFail($income);
        $approval = FinanceApproval::query()
            ->where('subject_type', 'income')
            ->where('subject_id', $model->id)
            ->where('status', 'pending')
            ->first();

        if ($approval === null) {
            throw new ApiException('NO_PENDING_APPROVAL', 'No pending approval exists for this income.', 422);
        }

        $this->finance->decide($approval, $data['decision'], $request->user(), $data['notes'] ?? null);

        return ApiResponse::success($model->fresh(['category', 'branch', 'recorder', 'approver'])->present(), 'Decision recorded.');
    }

    public function categories(Request $request)
    {
        abort_unless($request->user()->can('income.view'), 403);

        return ApiResponse::success(
            IncomeCategory::query()->orderBy('name')->get()->map(fn (IncomeCategory $category) => $category->toApi())->all(),
        );
    }

    public function storeCategory(Request $request)
    {
        abort_unless($request->user()->can('income.create'), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'code' => ['nullable', 'string', 'max:20'],
            'description' => ['nullable', 'string', 'max:255'],
        ]);

        $category = IncomeCategory::query()->firstOrCreate(
            ['business_id' => TenantContext::businessId(), 'name' => trim($data['name'])],
            ['code' => $data['code'] ?? null, 'description' => $data['description'] ?? null, 'is_active' => true],
        );

        return ApiResponse::success($category->toApi(), 'Income category created.');
    }

    private function summary(Request $request): array
    {
        $query = Income::query()->when(
            $request->filled('branch_id'),
            fn ($q) => $q->where('branch_id', (int) $request->query('branch_id')),
        );
        \App\Support\TenantContext::scopeToBranch($query);

        return [
            'pending' => (float) (clone $query)->where('status', 'pending')->sum('amount'),
            'posted' => (float) (clone $query)->whereIn('status', ['approved', 'posted'])->sum('amount'),
            'rejected' => (float) (clone $query)->where('status', 'rejected')->sum('amount'),
            'sales_income' => (float) (clone $query)->where('source', 'sale')->sum('amount'),
        ];
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->query('per_page', 20), 1), 100);
    }
}
