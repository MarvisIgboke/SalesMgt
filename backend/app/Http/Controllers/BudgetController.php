<?php

namespace App\Http\Controllers;

use App\Models\AccountingBudget;
use App\Services\BudgetService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class BudgetController extends Controller
{
    public function __construct(private readonly BudgetService $budgets)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('budget.view'), 403);

        return ApiResponse::success($this->budgets->report(
            $request->filled('period') ? $request->query('period') : now()->toDateString(),
        ));
    }

    public function periods(Request $request)
    {
        abort_unless($request->user()->can('budget.view'), 403);

        return ApiResponse::success($this->budgets->periods());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('budget.manage'), 403);

        $data = $request->validate([
            'period' => ['required', 'date'],
            'account_id' => ['required', 'integer', 'exists:accounts,id'],
            'amount' => ['required', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->budgets->upsert(
                $request->user(),
                $data['period'],
                (int) $data['account_id'],
                (float) $data['amount'],
                $data['notes'] ?? null,
            )->present(),
            'Budget saved.',
        );
    }

    public function destroy(Request $request, int $budget)
    {
        abort_unless($request->user()->can('budget.manage'), 403);

        $this->budgets->remove(AccountingBudget::query()->findOrFail($budget));

        return ApiResponse::success(null, 'Budget removed.');
    }
}
