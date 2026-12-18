<?php

namespace App\Http\Controllers;

use App\Models\AccountingPeriod;
use App\Services\AccountingPeriodService;
use App\Services\BankReconciliationService;
use App\Services\BudgetService;
use App\Services\FixedAssetService;
use App\Services\JournalService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class ReportPackController extends Controller
{
    public function __construct(
        private readonly JournalService $journal,
        private readonly BudgetService $budgets,
        private readonly BankReconciliationService $banks,
        private readonly FixedAssetService $assets,
        private readonly AccountingPeriodService $periods,
    ) {
    }

    public function show(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        $period = $request->filled('period')
            ? Carbon::parse($request->query('period'))->startOfMonth()->toDateString()
            : now()->startOfMonth()->toDateString();
        $end = Carbon::parse($period)->endOfMonth()->toDateString();

        $closed = AccountingPeriod::query()
            ->whereDate('period', $period)
            ->first();

        return ApiResponse::success([
            'period' => $period,
            'period_end' => $end,
            'generated_at' => now()->toIso8601String(),
            'trial_balance' => $this->journal->trialBalance($period, $end),
            'balance_sheet' => $this->journal->balanceSheet($end),
            'profit_and_loss' => $this->journal->profitAndLoss($period, $end),
            'budget' => $this->budgets->report($period),
            'bank_reconciliations' => collect($this->banks->accounts())
                ->map(fn (array $account) => $this->banks->summary(
                    \App\Models\BankAccount::query()->findOrFail((int) $account['id']),
                    $end,
                ))
                ->values()
                ->all(),
            'depreciation' => $this->assets->preview($period),
            'close' => $closed?->present(),
            'checklist' => $this->periods->checklist($period),
        ]);
    }
}
