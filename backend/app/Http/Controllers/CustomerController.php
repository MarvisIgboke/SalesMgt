<?php

namespace App\Http\Controllers;

use App\Models\Business;
use App\Models\Customer;
use App\Models\CustomerPayment;
use App\Models\CustomerSession;
use App\Models\CustomerTransaction;
use App\Models\Sale;
use Illuminate\Support\Carbon;
use App\Services\CustomerLedgerService;
use App\Models\AuditLog;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class CustomerController extends Controller
{
    private const CREDIT_DUE = 500_000;

    public const TIERS = ['Platinum B2B', 'Black Card VIP', 'Gold', 'Silver', 'Standard'];

    /** Default credit limits per tier (top tier has the highest default). */
    public const TIER_DEFAULT_CREDIT_LIMITS = [
        'Platinum B2B' => 1_000_000,
        'Black Card VIP' => 800_000,
        'Gold' => 600_000,
        'Silver' => 400_000,
        'Standard' => 200_000,
    ];

    public function __construct(private readonly CustomerLedgerService $ledger)
    {
    }

    public function index(Request $request)
    {
        $this->authorize($request, ['customers.view', 'sales.create']);

        $paginator = Customer::query()
            ->with('account')
            ->withSum(['sales as total_purchases' => fn ($q) => $q->whereIn('status', ['completed', 'verified', 'partially_refunded'])->when(TenantContext::hasBranch(), fn ($x) => $x->where('branch_id', TenantContext::branchId()))], 'total')
            ->when($request->filled('search'), function ($query) use ($request) {
                $term = '%'.$request->string('search').'%';
                $query->where(fn ($q) => $q->where('name', 'like', $term)
                    ->orWhere('phone', 'like', $term)
                    ->orWhere('email', 'like', $term));
            })
            ->orderBy('name')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (Customer $customer) => $this->present($customer));
    }

    /**
     * CRM telemetry for the customer accounts dashboard: profile + AR ledger
     * KPIs, credit filters and a per-customer roster with lifetime
     * spend, 30d volume, credit utilisation and dates.
     */
    public function summary(Request $request)
    {
        $this->authorize($request, ['customers.view', 'sales.create']);

        $businessId = TenantContext::businessId();
        $currency = Business::query()->whereKey($businessId)->value('currency') ?? 'NGN';

        $customers = Customer::query()
            ->with('account')
            ->orderBy('name')
            ->get();

        $completed = ['completed', 'verified', 'partially_refunded'];
        $since30 = now()->subDays(30);
        $since60 = now()->subDays(60);
        $weekAgo = now()->subDays(7);

        $lifetime = $this->salesByCustomer($businessId, $completed);
        $recent = $this->salesByCustomer($businessId, $completed, $since30);
        $previous = $this->salesByCustomer($businessId, $completed, $since60, $since30);

        $ledgerTotals = \App\Models\CustomerTransaction::query()
            ->where('business_id', $businessId)
            ->selectRaw('customer_id, SUM(credit) AS total_credit, SUM(debit) AS total_debit')
            ->groupBy('customer_id')
            ->get()
            ->keyBy('customer_id');
        $ledgerBalances = \App\Models\CustomerTransaction::query()
            ->where('business_id', $businessId)
            ->orderByDesc('id')
            ->get(['customer_id', 'balance_after'])
            ->unique('customer_id')
            ->keyBy('customer_id');

        $gmv30 = (float) $recent->sum('value');
        $orders30 = (int) $recent->sum('orders');
        $gmvPrev = (float) $previous->sum('value');

        $arTotal = 0.0;
        $arAccounts = 0;
        $dueHigh = 0;
        $creditAccounts = 0;
        $currentAccounts = 0;
        $limitTotal = 0.0;
        $available = 0.0;
        $walkin = 0;
        $newThisWeek = 0;
        $repeatBuyers = 0;
        $lifetimeOrders = 0;

        $cards = [];

        foreach ($customers as $customer) {
            $balance = max(0, (float) ($customer->account->balance ?? 0));
            $limit = $customer->credit_limit === null ? null : (float) $customer->credit_limit;
            $hasCredit = $limit !== null && $limit > 0;
            $row = $lifetime->get($customer->id);
            $spend = (float) ($row->value ?? 0);
            $orders = (int) ($row->orders ?? 0);
            $isWalkin = $customer->phone === null && $customer->email === null;

            $arTotal += $balance;
            if ($balance > 0) {
                $arAccounts++;
            }
            if ($balance > self::CREDIT_DUE) {
                $dueHigh++;
            }

            if ($hasCredit) {
                $creditAccounts++;
                $limitTotal += $limit;
                $available += max($limit - $balance, 0);
                if ($balance <= $limit) {
                    $currentAccounts++;
                }
            }
            if ($isWalkin) {
                $walkin++;
            }
            if ($customer->created_at !== null && $customer->created_at->gte($weekAgo)) {
                $newThisWeek++;
            }
            if ($orders >= 2) {
                $repeatBuyers++;
            }
            $lifetimeOrders += $orders;

            $recentRow = $recent->get($customer->id);
            $utilisation = $hasCredit ? round(($balance / $limit) * 100, 1) : 0.0;

            $cards[] = [
                'id' => $customer->id,
                'name' => $customer->name,
                'email' => $customer->email,
                'phone' => $customer->phone,
                'address' => $customer->address,
                'sex' => $customer->sex,
                'company' => $customer->company,
                'account_code' => $this->accountCode($customer->id),
                'tier' => $customer->tier ?: $this->tier($spend, $limit),
                'credit_limit' => $limit,
                'outstanding_balance' => round($balance, 2),
                'overall_credit' => round((float) ($ledgerTotals->get($customer->id)?->total_credit ?? 0), 2),
                'overall_debit' => round((float) ($ledgerTotals->get($customer->id)?->total_debit ?? 0), 2),
                'net_balance' => round((float) ($ledgerBalances->get($customer->id)?->balance_after ?? 0), 2),
                'deposit_balance' => round((float) \App\Models\CustomerDeposit::query()->where('customer_id', $customer->id)->when(TenantContext::hasBranch(), fn ($q) => $q->where('branch_id', TenantContext::branchId()))->sum('available_balance'), 2),
                'credit_remaining' => $limit === null ? null : round(max(0, $limit - $balance), 2),
                'utilisation_pct' => $utilisation,
                'over_limit' => $hasCredit && $balance > $limit,
                'lifetime_spend' => round($spend, 2),
                'orders_total' => $orders,
                'orders_30d' => (int) ($recentRow->orders ?? 0),
                'spend_30d' => round((float) ($recentRow->value ?? 0), 2),
                'last_purchase_at' => isset($row->last_at) && $row->last_at ? \Illuminate\Support\Carbon::parse($row->last_at)->toIso8601String() : null,
                'is_walkin' => $isWalkin,
                'created_at' => $customer->created_at?->toIso8601String(),
            ];
        }

        $total = $customers->count();
        $bookHealth = $creditAccounts > 0 ? round(($currentAccounts / $creditAccounts) * 100, 1) : 100.0;
        $retention = $total > 0 ? round(($repeatBuyers / $total) * 100, 1) : 0.0;
        $utilisation = $limitTotal > 0 ? round(($arTotal / $limitTotal) * 100, 1) : 0.0;

        return ApiResponse::success([
            'business_id' => $businessId,
            'currency' => $currency,
            'profiles' => [
                'total' => $total,
                'new_this_week' => $newThisWeek,
                'walkin' => $walkin,
            ],
            'ar' => [
                'total' => round($arTotal, 2),
                'accounts' => $arAccounts,
                'due_high' => $dueHigh,
                'credit_accounts' => $creditAccounts,
                'current_accounts' => $currentAccounts,
                'book_health_pct' => $bookHealth,
                'available' => round($available, 2),
                'utilisation_pct' => $utilisation,
            ],
            'loyalty' => [
                'repeat_buyers' => $repeatBuyers,
                'retention_pct' => $retention,
                'lifetime_orders' => $lifetimeOrders,
            ],
            'gmv_30d' => [
                'value' => round($gmv30, 2),
                'orders' => $orders30,
                'average' => $orders30 > 0 ? round($gmv30 / $orders30, 2) : 0.0,
                'prev_value' => round($gmvPrev, 2),
                'mom_pct' => $gmvPrev > 0 ? round((($gmv30 - $gmvPrev) / $gmvPrev) * 100, 1) : 0.0,
            ],
            'filters' => [
                'all' => $total,
                'credit_due' => $dueHigh,
                'walkin' => $walkin,
            ],
            'pipeline' => [
                'outstanding' => round($arTotal, 2),
                'accounts' => $arAccounts,
                'available' => round($available, 2),
            ],
            'customers' => $cards,
        ]);
    }

    /** Premium customer dashboard: stats, charts and sales/transaction performance. */
    public function dashboard(Request $request)
    {
        $this->authorize($request, ['customers.view', 'sales.create']);

        $businessId = TenantContext::businessId();
        $to = $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : now()->endOfDay();
        $from = $request->filled('from')
            ? Carbon::parse($request->query('from'))->startOfDay()
            : $to->copy()->subMonths(5)->startOfMonth();
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : TenantContext::branchId();
        $customerId = $request->filled('customer_id') ? (int) $request->query('customer_id') : null;

        $customers = Customer::query()->with('account')
            ->when($customerId !== null, fn ($q) => $q->where('id', $customerId))
            ->orderBy('name')->get();
        $totalCustomers = $customers->count();
        $totalReceivable = round((float) $customers->sum(fn (Customer $c) => max(0, (float) ($c->account->balance ?? 0))), 2);
        $openSessions = (int) CustomerSession::query()
            ->where('business_id', $businessId)
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->where('status', 'open')
            ->count();
        $activeCustomers = (int) CustomerTransaction::query()
            ->where('business_id', $businessId)
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->when($branchId !== null, fn ($q) => $q->whereHas('session', fn ($s) => $s->where('branch_id', $branchId)))
            ->where('created_at', '>=', now()->subDays(30))
            ->distinct()
            ->count('customer_id');

        $sales = Sale::query()
            ->where('business_id', $businessId)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->whereNotNull('customer_id')
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->whereBetween('created_at', [$from, $to])
            ->get(['id', 'customer_id', 'total', 'created_at']);

        // Ledger entries are the single source of truth for money received from
        // customers (deposits + invoice payments) and other activity (charges,
        // refunds, debits). Without these, customers with deposits but no
        // customer-linked sales show an empty performance card.
        $ledgerQuery = CustomerTransaction::query()
            ->where('business_id', $businessId)
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->when($branchId !== null, fn ($q) => $q->whereHas('session', fn ($s) => $s->where('branch_id', $branchId)))
            ->whereBetween('created_at', [$from, $to]);
        $ledger = (clone $ledgerQuery)->get(['id', 'customer_id', 'type', 'sale_id', 'payment_id', 'debit', 'credit', 'created_at']);
        $ledgerSaleIds = $ledger->pluck('sale_id')->filter()->all();

        $payments = CustomerPayment::query()
            ->where('business_id', $businessId)
            ->where('status', 'confirmed')
            ->when($branchId !== null, fn ($q) => $q->whereHas('invoice', fn ($i) => $i->where('branch_id', $branchId)))
            ->when($customerId !== null, fn ($q) => $q->where('customer_id', $customerId))
            ->whereBetween('created_at', [$from, $to])
            ->get(['id', 'customer_id', 'amount', 'created_at']);

        $byCustomer = [];
        foreach ($customers as $customer) {
            $balance = max(0, (float) ($customer->account->balance ?? 0));
            $byCustomer[$customer->id] = [
                'customer_id' => (int) $customer->id,
                'customer_name' => $customer->name,
                'phone' => $customer->phone,
                'tier' => $customer->tier,
                'sales_value' => 0.0,
                'sales_count' => 0,
                'overall_credit' => 0.0,
                'overall_debit' => 0.0,
                'total_receivable' => 0.0,
                'total_deposit_balance' => 0.0,
                'payments_value' => 0.0,
                'deposits_value' => 0.0,
                'collections_value' => 0.0,
                'transactions' => 0,
                'outstanding_balance' => $balance,
                'credit_limit' => $customer->credit_limit === null ? null : (float) $customer->credit_limit,
                'utilisation_pct' => $customer->credit_limit > 0 ? round(($balance / (float) $customer->credit_limit) * 100, 1) : 0.0,
                'last_activity_at' => null,
            ];
        }

        foreach ($sales as $sale) {
            if (! isset($byCustomer[$sale->customer_id])) {
                continue;
            }
            $row = &$byCustomer[$sale->customer_id];
            $row['sales_value'] += (float) $sale->total;
            $row['sales_count'] += 1;
            if (! in_array((int) $sale->id, $ledgerSaleIds, true)) {
                $row['transactions'] += 1;
            }
            $row['last_activity_at'] = $sale->created_at?->toIso8601String();
            unset($row);
        }
        foreach ($payments as $payment) {
            if (! isset($byCustomer[$payment->customer_id])) {
                continue;
            }
            $row = &$byCustomer[$payment->customer_id];
            // Only count invoice payments that have no matching ledger credit.
            $hasLedgerCredit = $ledger->contains(fn (CustomerTransaction $t) => (int) $t->payment_id === (int) $payment->id);
            if (! $hasLedgerCredit) {
                $row['payments_value'] += (float) $payment->amount;
                $row['collections_value'] += (float) $payment->amount;
                $row['overall_credit'] += (float) $payment->amount;
                $row['transactions'] += 1;
            }
            unset($row);
        }
        foreach ($ledger as $entry) {
            if (! isset($byCustomer[$entry->customer_id])) {
                continue;
            }
            $row = &$byCustomer[$entry->customer_id];
            $credit = (float) $entry->credit;
            $debit = (float) $entry->debit;
            $row['overall_credit'] += $credit;
            $row['overall_debit'] += $debit;
            if ($entry->type === 'deposit' || $entry->type === 'deposit_refund') {
                $row['deposits_value'] += $credit - $debit;
            } elseif ($credit > 0) {
                $row['payments_value'] += $credit;
            }
            $row['collections_value'] += $credit - ($entry->type === 'deposit_refund' ? $debit : 0);
            if ($entry->sale_id === null) {
                $row['transactions'] += 1;
            }
            $at = $entry->created_at?->toIso8601String();
            if ($at !== null && ($row['last_activity_at'] === null || $at > $row['last_activity_at'])) {
                $row['last_activity_at'] = $at;
            }
            unset($row);
        }

        $performance = [];
        foreach ($byCustomer as $row) {
            $net = round($row['overall_credit'] - $row['overall_debit'], 2);
            $row['overall_credit'] = round($row['overall_credit'], 2);
            $row['overall_debit'] = round($row['overall_debit'], 2);
            $row['total_receivable'] = $net < 0 ? abs($net) : 0.0;
            $row['total_deposit_balance'] = $net > 0 ? $net : 0.0;
            $row['sales_value'] = round($row['sales_value'], 2);
            $row['payments_value'] = round($row['payments_value'], 2);
            $row['deposits_value'] = round($row['deposits_value'], 2);
            $row['collections_value'] = round($row['collections_value'], 2);
            $row['average_order_value'] = $row['sales_count'] > 0 ? round($row['sales_value'] / $row['sales_count'], 2) : 0.0;
            $row['repeat_rate_pct'] = $row['sales_count'] >= 2 ? 100.0 : 0.0;
            $performance[] = $row;
        }
        usort($performance, fn ($a, $b) => ($b['collections_value'] <=> $a['collections_value']) ?: ($b['sales_value'] <=> $a['sales_value']));

        $months = [];
        $cursor = $from->copy()->startOfMonth();
        while ($cursor <= $to->copy()->startOfMonth()) {
            $months[$cursor->format('M Y')] = [
                'start' => $cursor->copy()->startOfMonth(),
                'end' => $cursor->copy()->endOfMonth(),
            ];
            $cursor->addMonth();
        }

        $barSales = [];
        $barCollections = [];
        $lineTransactions = [];
        $monthlyPerformance = [];
        foreach ($months as $label => $range) {
            $monthSales = $sales->filter(fn (Sale $s) => $s->created_at->between($range['start'], $range['end']));
            $monthPayments = $payments->filter(fn (CustomerPayment $p) => $p->created_at->between($range['start'], $range['end']));
            $monthLedger = $ledger->filter(fn (CustomerTransaction $t) => $t->created_at->between($range['start'], $range['end']));
            $salesValue = round((float) $monthSales->sum('total'), 2);
            $ledgerInflow = (float) $monthLedger->sum('credit');
            $refundOutflow = (float) $monthLedger->where('type', 'deposit_refund')->sum('debit');
            $unlinkedPayments = (float) $monthPayments
                ->filter(fn (CustomerPayment $p) => ! $ledger->contains(fn (CustomerTransaction $t) => (int) $t->payment_id === (int) $p->id))
                ->sum('amount');
            $collectionsValue = round($ledgerInflow + $unlinkedPayments - $refundOutflow, 2);
            $count = $monthSales->filter(fn (Sale $s) => ! in_array((int) $s->id, $ledgerSaleIds, true))->count()
                + $monthLedger->filter(fn (CustomerTransaction $t) => $t->sale_id === null)->count()
                + $monthPayments
                    ->filter(fn (CustomerPayment $p) => ! $ledger->contains(fn (CustomerTransaction $t) => (int) $t->payment_id === (int) $p->id))
                    ->count();

            $barSales[] = ['label' => $label, 'value' => $salesValue, 'color' => 'hsl(var(--primary))'];
            $barCollections[] = ['label' => $label, 'value' => $collectionsValue, 'color' => 'hsl(var(--success))'];
            $lineTransactions[] = ['label' => $label, 'value' => $count];
            $monthlyPerformance[] = [
                'month' => $label,
                'sales_value' => $salesValue,
                'collections_value' => $collectionsValue,
                'transactions' => $count,
                'sales_count' => $monthSales->count(),
                'average_order_value' => $monthSales->count() > 0 ? round($salesValue / $monthSales->count(), 2) : 0.0,
                'active_customers' => $monthSales->pluck('customer_id')
                    ->merge($monthPayments->pluck('customer_id'))
                    ->merge($monthLedger->pluck('customer_id'))
                    ->filter()
                    ->unique()
                    ->count(),
            ];
        }

        $topCustomers = array_slice($performance, 0, 5);
        $topSpend = round(array_sum(array_column($topCustomers, 'sales_value')), 2);
        $others = round((float) $sales->sum('total') - $topSpend, 2);
        $spendShare = array_map(fn (array $row) => [
            'label' => $row['customer_name'],
            'value' => $row['sales_value'],
        ], $topCustomers);
        if ($others > 0) {
            $spendShare[] = ['label' => 'Others', 'value' => $others];
        }

        $ledgerStats = app(\App\Services\CustomerLedgerStatsService::class)->stats($customerId, $branchId);

        return ApiResponse::success([
            'stats' => [
                'total_customers' => $totalCustomers,
                'total_receivable' => $totalReceivable,
                'total_deposits' => round((float) \App\Models\CustomerDeposit::query()->where('business_id', $businessId)->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))->sum('available_balance'), 2),
                'total_open_sessions' => $openSessions,
                'total_active_customers' => $activeCustomers,
                'ledger' => $ledgerStats,
            ],
            'charts' => [
                'spend_share' => $spendShare,
                'monthly_sales' => $barSales,
                'monthly_collections' => $barCollections,
                'transaction_trend' => $lineTransactions,
            ],
            'performance' => [
                'by_customer' => $performance,
                'monthly' => $monthlyPerformance,
                'total_sales' => round((float) $sales->sum('total'), 2),
                'total_collections' => round(array_sum(array_column($monthlyPerformance, 'collections_value')), 2),
                'total_deposits' => round(array_sum(array_column($performance, 'deposits_value')), 2),
                'total_credit' => round(array_sum(array_column($performance, 'overall_credit')), 2),
                'total_debit' => round(array_sum(array_column($performance, 'overall_debit')), 2),
                'total_receivable' => round(array_sum(array_column($performance, 'total_receivable')), 2),
                'total_deposit_balance' => round(array_sum(array_column($performance, 'total_deposit_balance')), 2),
                'total_transactions' => array_sum(array_column($monthlyPerformance, 'transactions')),
            ],
            'filters' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'branch_id' => $branchId,
            ],
        ]);
    }

    public function show(Request $request, int $customer)
    {
        $this->authorize($request, ['customers.view', 'sales.create']);

        return ApiResponse::success($this->present($this->find($customer)));
    }

    /**
     * @param  array<int, string>  $statuses
     * @return \Illuminate\Support\Collection<int, object>
     */
    private function salesByCustomer(int $businessId, array $statuses, ?\DateTimeInterface $from = null, ?\DateTimeInterface $to = null)
    {
        return DB::table('sales')
            ->where('business_id', $businessId)
            ->whereIn('status', $statuses)
            ->whereNotNull('customer_id')
            ->when(TenantContext::hasBranch(), fn ($q) => $q->where('branch_id', TenantContext::branchId()))
            ->when($from !== null, fn ($q) => $q->where('created_at', '>=', $from))
            ->when($to !== null, fn ($q) => $q->where('created_at', '<', $to))
            ->groupBy('customer_id')
            ->selectRaw('customer_id, COUNT(*) AS orders, COALESCE(SUM(total), 0) AS value, MAX(created_at) AS last_at')
            ->get()
            ->keyBy('customer_id');
    }

    private function accountCode(int $id): string
    {
        return 'CUST-'.str_pad((string) $id, 4, '0', STR_PAD_LEFT);
    }

    private function tier(float $spend, ?float $limit): string
    {
        if ($limit !== null && $limit >= 1_000_000) {
            return 'Platinum B2B';
        }
        if ($spend >= 3_000_000) {
            return 'Black Card VIP';
        }
        if ($spend >= 1_000_000) {
            return 'Gold';
        }
        if ($spend >= 200_000) {
            return 'Silver';
        }

        return 'Standard';
    }

    public function store(Request $request)
    {
        $this->authorize($request, ['customers.create']);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:150'],
            'email' => ['nullable', 'email', 'max:191'],
            'phone' => ['nullable', 'string', 'max:30'],
            'address' => ['nullable', 'string', 'max:255'],
            'credit_limit' => ['nullable', 'numeric', 'min:0'],
            'default_invoice_due_days' => ['nullable', 'integer', 'min:0', 'max:365'],
            'sex' => ['nullable', 'string', 'max:30'],
            'company' => ['nullable', 'string', 'max:255'],
            'tier' => ['nullable', 'string', Rule::in(self::TIERS)],
        ]);

        $creditLimit = $data['credit_limit'] ?? null;
        if ($creditLimit === null && isset($data['tier'])) {
            $creditLimit = self::TIER_DEFAULT_CREDIT_LIMITS[$data['tier']] ?? null;
        }

        $customer = Customer::create([
            'business_id' => TenantContext::businessId(),
            'name' => $data['name'],
            'email' => $data['email'] ?? null,
            'phone' => $data['phone'] ?? null,
            'address' => $data['address'] ?? null,
            'credit_limit' => $creditLimit,
            'default_invoice_due_days' => $data['default_invoice_due_days'] ?? null,
            'tier' => $data['tier'] ?? null,
            'sex' => $data['sex'] ?? null,
            'company' => $data['company'] ?? null,
            'created_by' => $request->user()->id,
        ]);

        $this->ledger->account($customer);

        AuditLog::record('customer.created', 'customer', $customer->id, $customer->only(['name']));

        return ApiResponse::success($this->present($customer->fresh()), 'Customer created.');
    }

    public function update(Request $request, int $customer)
    {
        $this->authorize($request, ['customers.edit']);

        $customer = $this->find($customer);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:150'],
            'email' => ['nullable', 'email', 'max:191'],
            'phone' => ['nullable', 'string', 'max:30'],
            'address' => ['nullable', 'string', 'max:255'],
            'credit_limit' => ['nullable', 'numeric', 'min:0'],
            'default_invoice_due_days' => ['nullable', 'integer', 'min:0', 'max:365'],
            'sex' => ['nullable', 'string', 'max:30'],
            'company' => ['nullable', 'string', 'max:255'],
            'tier' => ['nullable', 'string', Rule::in(self::TIERS)],
        ]);

        $customer->fill(array_intersect_key($data, array_flip(['name', 'email', 'phone', 'address', 'credit_limit', 'default_invoice_due_days', 'tier', 'sex', 'company'])));
        $customer->save();

        AuditLog::record('customer.updated', 'customer', $customer->id, $customer->only(['name']));

        return ApiResponse::success($this->present($customer->fresh()), 'Customer updated.');
    }

    public function statement(Request $request, int $customer)
    {
        $this->authorize($request, ['customer_ledger.view', 'customers.view', 'finance.view']);

        $customer = $this->find($customer);
        $dates = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);

        return ApiResponse::success(
            $this->ledger->statement($customer, $dates['from'] ?? null, $dates['to'] ?? null),
        );
    }

    public function purchases(Request $request, int $customer)
    {
        $this->authorize($request, ['customers.view', 'sales.create']);

        $customer = $this->find($customer);

        $query = Sale::query()
            ->where('customer_id', $customer->id)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded', 'refunded'])
            ->where(function ($q) {
                $q->where('requires_approval', false)
                    ->orWhereIn('verification_status', ['verified', 'approved']);
            });
        TenantContext::scopeToBranch($query);
        $paginator = $query->orderByDesc('id')->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (Sale $sale) => [
            'id' => $sale->id,
            'reference' => $sale->reference,
            'total' => (float) $sale->total,
            'status' => $sale->status,
            'payment_status' => $sale->payment_status,
            'created_at' => $sale->created_at?->toIso8601String(),
        ]);
    }

    public function payments(Request $request, int $customer)
    {
        $this->authorize($request, ['customers.view', 'customers.credit']);

        $customer = $this->find($customer);

        $paginator = CustomerPayment::query()
            ->where('customer_id', $customer->id)
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (CustomerPayment $payment) => [
            'id' => $payment->id,
            'amount' => (float) $payment->amount,
            'method' => $payment->method,
            'reference' => $payment->reference,
            'notes' => $payment->notes,
            'status' => $payment->status,
            'created_at' => $payment->created_at?->toIso8601String(),
        ]);
    }

    private function find(int $id): Customer
    {
        return Customer::query()->with('account')->findOrFail($id);
    }

    private function present(Customer $customer): array
    {
        $balance = max(0, (float) ($customer->account->balance ?? 0));
        $creditLimit = $customer->credit_limit === null ? null : (float) $customer->credit_limit;

        return [
            'id' => $customer->id,
            'name' => $customer->name,
            'email' => $customer->email,
            'phone' => $customer->phone,
            'address' => $customer->address,
            'credit_limit' => $creditLimit,
            'tier' => $customer->tier,
            'sex' => $customer->sex,
            'company' => $customer->company,
            'outstanding_balance' => round($balance, 2),
            'credit_remaining' => $creditLimit === null ? null : round(max(0, $creditLimit - $balance), 2),
            'total_purchases' => (float) ($customer->total_purchases ?? 0),
            'created_at' => $customer->created_at?->toIso8601String(),
        ];
    }

    public function ledger(Request $request, int $customer)
    {
        abort_unless($request->user()->canAny(['customer_ledger.view', 'customers.view']), 403);

        $model = Customer::query()->findOrFail($customer);
        $paginator = $this->ledger->ledger(
            $model,
            $request->only(['type', 'from', 'to', 'customer_session_id', 'invoice_id']),
            (int) $request->query('per_page', 15),
        );

        return ApiResponse::paginator($paginator, map: fn ($entry) => [
            'id' => (int) $entry->id,
            'date' => $entry->created_at?->toIso8601String(),
            'type' => $entry->type,
            'description' => $entry->description,
            'reference' => $entry->reference,
            'debit' => (float) $entry->debit,
            'credit' => (float) $entry->credit,
            'balance' => (float) $entry->balance_after,
            'customer_session_id' => $entry->customer_session_id,
            'invoice_id' => $entry->invoice_id,
            'payment_id' => $entry->payment_id,
            'sale_id' => $entry->sale_id,
            'created_by' => $entry->createdBy?->name,
        ]);
    }

    public function sessions(Request $request, int $customer)
    {
        abort_unless($request->user()->canAny(['customer_session.view', 'customers.view']), 403);

        $model = Customer::query()->findOrFail($customer);
        $paginator = app(\App\Services\CustomerSessionService::class)->list(
            ['customer_id' => $model->id],
            (int) $request->query('per_page', 15),
        );

        return ApiResponse::paginator($paginator, map: fn ($session) => $session->present());
    }

    private function authorize(Request $request, array $permissions): void
    {
        $user = $request->user();
        foreach ($permissions as $permission) {
            if ($user->can($permission)) {
                return;
            }
        }
        abort(403);
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->query('per_page', 20), 1), 100);
    }
}