<?php

namespace App\Http\Controllers;

use App\Models\AccountingPeriod;
use App\Models\JournalEntry;
use App\Services\AccountingPeriodService;
use App\Services\BudgetService;
use App\Services\JournalService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class AccountingDashboardController extends Controller
{
    public function __construct(
        private readonly JournalService $journal,
        private readonly BudgetService $budgets,
        private readonly AccountingPeriodService $periods,
    ) {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('journal.view'), 403);

        $asOf = $request->filled('as_of')
            ? Carbon::parse($request->query('as_of'))->toDateString()
            : now()->toDateString();
        $monthStart = Carbon::parse($asOf)->startOfMonth()->toDateString();
        $monthEnd = Carbon::parse($asOf)->endOfMonth()->toDateString();

        $balanceSheet = $this->journal->balanceSheet($asOf);
        $allBalances = array_merge(
            $balanceSheet['assets'],
            $balanceSheet['liabilities'],
            $balanceSheet['equity'],
        );
        $byCode = collect($allBalances)->keyBy('code');
        $cashAccounts = ['1100', '1150', '1200'];

        $profit = $this->journal->profitAndLoss($monthStart, $monthEnd);
        $budget = $this->budgets->report($monthStart);
        $closePeriod = AccountingPeriod::query()->whereDate('period', $monthStart)->first();
        $checklist = $this->periods->checklist($monthStart);

        $trend = [];
        for ($i = 5; $i >= 0; $i -= 1) {
            $month = Carbon::parse($monthStart)->subMonths($i);
            $result = $this->journal->profitAndLoss(
                $month->copy()->startOfMonth()->toDateString(),
                $month->copy()->endOfMonth()->toDateString(),
            );
            $trend[] = [
                'month' => $month->format('M Y'),
                'income' => $result['total_income'],
                'expenses' => $result['total_expenses'],
            ];
        }

        return ApiResponse::success([
            'as_of' => $asOf,
            'cash_and_bank' => round(array_sum(array_map(
                fn (string $code) => (float) ($byCode->get($code)['balance'] ?? 0),
                $cashAccounts,
            )), 2),
            'receivables' => round((float) ($byCode->get('1300')['balance'] ?? 0), 2),
            'payables' => round((float) ($byCode->get('2100')['balance'] ?? 0), 2),
            'income_mtd' => $profit['total_income'],
            'expenses_mtd' => $profit['total_expenses'],
            'net_income_mtd' => $profit['net_income'],
            'budget' => [
                'total_budget' => $budget['total_budget'],
                'total_actual' => $budget['total_actual'],
                'utilisation_pct' => $budget['total_budget'] > 0
                    ? round($budget['total_actual'] / $budget['total_budget'] * 100, 2)
                    : null,
            ],
            'close' => [
                'status' => $closePeriod?->status ?? 'open',
                'checks_completed' => collect($checklist)->filter(fn ($check) => $check['status'] === 'completed')->count(),
                'checks_total' => count($checklist),
            ],
            'journals' => [
                'posted' => (int) JournalEntry::query()->where('status', 'posted')->count(),
                'reversed' => (int) JournalEntry::query()->where('status', 'reversed')->count(),
                'last_entry_date' => JournalEntry::query()->max('entry_date'),
            ],
            'trend' => $trend,
            'income_breakdown' => collect($profit['income'])
                ->map(fn (array $row) => ['label' => $row['code'].' '.$row['name'], 'value' => $row['balance']])
                ->values()
                ->all(),
            'expense_breakdown' => collect($profit['expenses'])
                ->map(fn (array $row) => ['label' => $row['code'].' '.$row['name'], 'value' => $row['balance']])
                ->values()
                ->all(),
        ]);
    }
}
