<?php

namespace App\Services;

use App\Models\CustomerAccount;
use App\Models\CustomerPayment;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\Income;
use App\Models\Payment;
use App\Models\PowerDailySummary;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleSession;
use App\Models\SaleSessionStockCount;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\SupplierAccount;
use App\Models\User;
use App\Models\Wallet;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class EndOfDayReportService
{
    public function build(string $date, ?int $branchId): array
    {
        $day = Carbon::parse($date);
        $from = $day->copy()->startOfDay();
        $to = $day->copy()->endOfDay();
        $businessId = TenantContext::businessId();

        $salesQuery = Sale::query()
            ->whereBetween('created_at', [$from, $to])
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId));

        $eligibleStatuses = ['completed', 'verified', 'partially_refunded'];
        $sales = (clone $salesQuery)->whereIn('status', $eligibleStatuses)->get(['id', 'user_id', 'total', 'discount_total', 'payment_status', 'branch_id']);
        $saleIds = $sales->pluck('id')->all();

        $payments = $saleIds === []
            ? collect()
            : Payment::query()
                ->whereIn('sale_id', $saleIds)
                ->whereIn('status', ['confirmed', 'completed'])
                ->get(['sale_id', 'method', 'amount']);

        $cashTotal = (float) $payments->where('method', 'cash')->sum('amount');
        $posTotal = (float) $payments->where('method', '!=', 'cash')->sum('amount');
        $creditTotal = (float) $sales->where('payment_status', 'credit')->sum('total');
        $salesTotal = (float) $sales->sum('total');
        $discountTotal = (float) $sales->sum('discount_total');

        $expenses = Expense::query()
            ->where(function ($q) use ($day) {
                $q->whereDate('expense_date', $day->toDateString())
                    ->orWhere(function ($sub) use ($day) {
                        $sub->whereNull('expense_date')->whereDate('created_at', $day->toDateString());
                    });
            })
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->with(['category', 'branch', 'submitter', 'approver'])
            ->orderBy('id')
            ->get();

        $expensesTotal = (float) $expenses->whereIn('status', ['approved', 'paid'])->sum('amount');

        $shifts = Shift::query()
            ->with(['branch', 'user', 'closedBy'])
            ->where(function ($q) use ($from, $to) {
                $q->whereBetween('opened_at', [$from, $to])->orWhereBetween('closed_at', [$from, $to]);
            })
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->orderBy('opened_at')
            ->get();

        $shiftRows = $shifts->map(function (Shift $shift) {
            $detail = app(ShiftService::class)->detail($shift);

            return [
                'id' => (int) $shift->id,
                'reference' => $shift->reference,
                'branch' => $shift->branch?->name,
                'operator' => $shift->user?->name,
                'closed_by' => $shift->closedBy?->name,
                'status' => $shift->status,
                'opened_at' => $shift->opened_at?->toIso8601String(),
                'closed_at' => $shift->closed_at?->toIso8601String(),
                'opening_float' => (float) ($detail['kpis']['opening_float'] ?? 0),
                'gross_sales' => (float) ($detail['kpis']['gross_sales'] ?? 0),
                'cash_sales' => (float) ($detail['kpis']['net_cash_sales'] ?? 0),
                'digital_sales' => (float) ($detail['kpis']['digital_pos'] ?? 0),
                'expected_drawer' => (float) ($detail['kpis']['expected_drawer'] ?? 0),
                'actual_cash' => $shift->actual_cash === null ? null : (float) $shift->actual_cash,
                'variance' => $shift->variance === null ? null : (float) $shift->variance,
                'assigned_reps' => collect($shift->assignedUserIds())->count(),
            ];
        })->values()->all();

        $sessions = SaleSession::query()
            ->with(['shift', 'branch', 'user', 'closedBy'])
            ->where(function ($q) use ($from, $to) {
                $q->whereBetween('opened_at', [$from, $to])->orWhereBetween('closed_at', [$from, $to]);
            })
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->orderBy('opened_at')
            ->get();

        $sessionRows = $sessions->map(fn (SaleSession $session) => [
            'id' => (int) $session->id,
            'reference' => $session->reference,
            'shift_reference' => $session->shift?->reference,
            'user' => $session->user?->name,
            'status' => $session->status,
            'opened_at' => $session->opened_at?->toIso8601String(),
            'closed_at' => $session->closed_at?->toIso8601String(),
            'opening_balance' => (float) $session->opening_balance,
            'closing_amount' => $session->closing_amount === null ? null : (float) $session->closing_amount,
            'expected_cash' => (float) $session->expected_cash,
            'cash_variance' => $session->variance === null ? null : (float) $session->variance,
            'sales_total' => (float) $session->sales_total,
            'sales_count' => (int) $session->sales_count,
            'opening_stock_value' => (float) $session->opening_stock_value,
            'closing_stock_value' => $session->closing_stock_value === null ? null : (float) $session->closing_stock_value,
            'stock_variance' => $session->stock_variance === null ? null : (float) $session->stock_variance,
            'closed_by' => $session->closedBy?->name,
        ])->values()->all();

        $attendants = $sales->groupBy('user_id')->map(function (Collection $rows, $userId) {
            $user = User::query()->find($userId);

            return [
                'user_id' => (int) $userId,
                'name' => $user?->name ?? 'Unknown',
                'role' => $user?->getRoleNames()->first() ?? 'Staff',
                'sales_count' => $rows->count(),
                'sales_total' => round((float) $rows->sum('total'), 2),
                'discount_total' => round((float) $rows->sum('discount_total'), 2),
                'credit_total' => round((float) $rows->where('payment_status', 'credit')->sum('total'), 2),
                'average_basket' => $rows->count() > 0
                    ? round((float) $rows->sum('total') / $rows->count(), 2)
                    : 0,
            ];
        })->sortByDesc('sales_total')->values()->all();

        $items = $saleIds === []
            ? collect()
            : SaleItem::query()
                ->whereIn('sale_id', $saleIds)
                ->with('product')
                ->get(['sale_id', 'product_id', 'variant_id', 'name', 'sku', 'quantity', 'line_total', 'discount', 'cost_price']);

        $itemsSold = $items->groupBy(fn ($item) => $item->product_id.':'.($item->variant_id ?? 0))
            ->map(function (Collection $rows) {
                $first = $rows->first();
                $qty = (float) $rows->sum('quantity');
                $revenue = (float) $rows->sum('line_total');
                $cost = (float) $rows->sum(fn ($row) => (float) $row->cost_price * (float) $row->quantity);

                return [
                    'product' => $first->name,
                    'sku' => $first->sku,
                    'product_id' => (int) $first->product_id,
                    'department' => $first->product?->department?->name,
                    'quantity' => round($qty, 3),
                    'revenue' => round($revenue, 2),
                    'discount' => round((float) $rows->sum('discount'), 2),
                    'cost' => round($cost, 2),
                    'margin' => round($revenue - $cost, 2),
                ];
            })
            ->sortByDesc('revenue')
            ->values()
            ->all();

        $closedSessionIds = $sessions->where('status', 'closed')->pluck('id')->all();
        $stockCounts = $closedSessionIds === []
            ? collect()
            : SaleSessionStockCount::query()
                ->whereIn('sale_session_id', $closedSessionIds)
                ->where('phase', 'close')
                ->with('lines')
                ->get();

        $stockAtClose = $stockCounts->flatMap(function (SaleSessionStockCount $count) {
            return $count->lines->map(fn ($line) => [
                'session' => $count->saleSession?->reference,
                'product' => $line->product_name,
                'sku' => $line->sku,
                'system_qty' => (float) $line->system_qty,
                'counted_qty' => (float) $line->counted_qty,
                'variance_qty' => (float) $line->variance_qty,
                'variance_value' => (float) $line->variance_value,
            ]);
        })->values()->all();

        $tillVariance = (float) $shifts->sum('variance');
        $sessionCashVariance = (float) $sessions->sum('variance');
        $sessionStockVariance = (float) $sessions->sum('stock_variance');

        $variance = [
            'till' => round($tillVariance, 2),
            'cash' => round($sessionCashVariance, 2),
            'stock' => round($sessionStockVariance, 2),
            'count' => round((float) $stockCounts->sum('variance_value_total'), 2),
            'total' => round($tillVariance + $sessionCashVariance + $sessionStockVariance, 2),
        ];

        $stockAddedRows = StockBatch::query()
            ->whereDate('created_at', $day->toDateString())
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->with(['product', 'branch', 'supplier'])
            ->orderBy('id')
            ->get();

        $stockAdded = $stockAddedRows->map(fn (StockBatch $batch) => [
            'batch' => $batch->batch_number,
            'product' => $batch->product?->name,
            'sku' => $batch->product?->sku,
            'branch' => $batch->branch?->name,
            'quantity' => (float) $batch->quantity_received,
            'cost_price' => (float) $batch->cost_price,
            'value' => round((float) $batch->quantity_received * (float) $batch->cost_price, 2),
            'supplier' => $batch->supplier?->name,
        ])->all();

        $wallet = Wallet::query()->where('business_id', $businessId)->first();
        $tillCash = (float) Shift::query()
            ->where('status', 'open')
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->sum('expected_cash');
        $receivables = (float) CustomerAccount::query()->where('business_id', $businessId)->sum('balance');
        $payables = (float) SupplierAccount::query()->where('business_id', $businessId)->sum('balance');
        $walletBalance = (float) ($wallet?->balance ?? 0);

        $balances = [
            'wallet_balance' => $walletBalance,
            'wallet_pending' => (float) ($wallet?->pending ?? 0),
            'till_cash' => round($tillCash, 2),
            'receivables' => round($receivables, 2),
            'payables' => round($payables, 2),
            'net_position' => round($walletBalance + $tillCash + $receivables - $payables, 2),
        ];

        $payload = [
            'date' => $day->toDateString(),
            'branch' => [
                'id' => $branchId,
                'name' => $branchId === null
                    ? 'All branches'
                    : (\App\Models\Branch::query()->whereKey($branchId)->value('name') ?? 'Branch'),
            ],
            'generated_at' => now()->toIso8601String(),
            'kpis' => [
                'total_sales' => round($salesTotal, 2),
                'total_cash' => round($cashTotal, 2),
                'total_credit' => round($creditTotal, 2),
                'total_pos' => round($posTotal, 2),
                'total_discount' => round($discountTotal, 2),
                'expenses_total' => round($expensesTotal, 2),
                'net_position' => $balances['net_position'],
                'transactions' => count($saleIds),
            ],
            'shifts' => $shiftRows,
            'sale_sessions' => $sessionRows,
            'attendants' => $attendants,
            'items_sold' => $itemsSold,
            'stock_at_close' => $stockAtClose,
            'variance' => $variance,
            'stock_added' => $stockAdded,
            'expenses' => $expenses->map(fn (Expense $expense) => [
                'reference' => $expense->reference,
                'description' => $expense->description,
                'category' => $expense->category?->name,
                'branch' => $expense->branch?->name,
                'amount' => (float) $expense->amount,
                'status' => $expense->status,
                'submitted_by' => $expense->submitter?->name,
                'approved_by' => $expense->approver?->name,
                'date' => ($expense->expense_date ?? $expense->created_at)?->toDateString(),
            ])->all(),
            'power' => PowerDailySummary::query()
                ->with('source')
                ->whereDate('date', $day->toDateString())
                ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
                ->orderBy('power_source_id')
                ->get()
                ->map(fn (PowerDailySummary $summary) => [
                    'source' => $summary->source?->name,
                    'type' => $summary->source?->type,
                    'on_minutes' => (int) $summary->total_on_minutes,
                    'off_minutes' => (int) $summary->total_off_minutes,
                    'sessions' => (int) $summary->sessions,
                    'estimated_cost' => (float) $summary->estimated_cost,
                ])->all(),
            'incomes' => Income::query()
                ->with('category')
                ->whereDate('income_date', $day->toDateString())
                ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
                ->orderBy('id')
                ->get()
                ->map(fn (Income $income) => [
                    'reference' => $income->reference,
                    'description' => $income->description,
                    'category' => $income->category?->name,
                    'source' => $income->source,
                    'amount' => (float) $income->amount,
                    'status' => $income->status,
                    'date' => $income->income_date?->toDateString(),
                ])->all(),
            'credit' => [
                'credit_sales' => (int) Sale::query()->whereIn('id', $saleIds)->where('payment_status', 'credit')->count(),
                'credit_amount' => round((float) Sale::query()->whereIn('id', $saleIds)->where('payment_status', 'credit')->sum('total'), 2),
                'payments_received' => round((float) CustomerPayment::query()
                    ->whereDate('created_at', $day->toDateString())
                    ->sum('amount'), 2),
                'outstanding' => round((float) CustomerAccount::query()->sum('balance'), 2),
                'overdue_invoices' => (int) \App\Models\CustomerInvoice::query()
                    ->where('status', '!=', 'paid')
                    ->where('due_date', '<', $day->toDateString())
                    ->count(),
            ],
            'audit' => [
                'pending_approvals' => (int) FinanceApproval::query()->where('status', 'pending')->count(),
                'pending_verifications' => (int) Sale::query()->whereIn('id', $saleIds)->where('verification_status', 'pending')->count(),
                'open_stock_findings' => (int) \App\Models\AuditLine::query()->where('status', 'open')->count(),
            ],
            'balances' => $balances,
        ];

        $payload['audit_hash'] = hash('sha256', json_encode([
            $payload['date'],
            $payload['branch'],
            $payload['kpis'],
            $payload['variance'],
            $payload['items_sold'],
        ]));

        return $payload;
    }
}
