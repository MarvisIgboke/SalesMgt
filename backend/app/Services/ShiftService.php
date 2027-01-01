<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Branch;
use App\Models\BusinessSetting;
use App\Models\Payment;
use App\Models\Refund;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\ShiftCashMovement;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class ShiftService
{
    public const SETTING_ENABLED = 'shifts_enabled';

    public const SETTING_REQUIRE_RECONCILIATION = 'require_cash_reconciliation';

    public const SETTING_REQUIRE_SALE_SESSION = 'require_sale_session';

    public const SETTING_REQUIRE_STOCK_CONFIRMATION = 'require_stock_confirmation';

    /** @var array<int, Collection<int, int>> */
    private array $saleIdCache = [];

    public function __construct(
        private readonly SaleSessionService $saleSessions,
        private readonly InventoryService $inventory,
    ) {
    }

    /**
     * All sales rung up on a shift â€” regardless of which sales representative
     * (or the manager) took them. The shift total is the sum of every rep's
     * sales, so grouping is by shift_id rather than the shift opener's user_id.
     *
     * @return Collection<int, int>
     */
    private function shiftSaleIds(Shift $shift): Collection
    {
        return $this->saleIdCache[(int) $shift->id] ??= Sale::query()
            ->where('shift_id', $shift->id)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->pluck('id');
    }

    /**
     * Other policies stay business-wide. Shift enablement may be overridden per
     * branch: a branch without an explicit override inherits the business default.
     */
    public function config(?int $branchId = null): array
    {
        return [
            'shifts_enabled' => $this->enabled($branchId),
            'shifts_enabled_default' => BusinessSetting::bool(self::SETTING_ENABLED, true, null),
            'shifts_enabled_branch_override' => $branchId !== null
                && BusinessSetting::locate(self::SETTING_ENABLED, $branchId) !== null,
            'require_cash_reconciliation' => BusinessSetting::bool(self::SETTING_REQUIRE_RECONCILIATION, true, null),
            'require_sale_session' => BusinessSetting::bool(self::SETTING_REQUIRE_SALE_SESSION, true, null),
            'require_stock_confirmation' => self::stockConfirmationRequired(),
        ];
    }

    public static function stockConfirmationRequired(): bool
    {
        return BusinessSetting::bool(self::SETTING_REQUIRE_STOCK_CONFIRMATION, true, null);
    }

    public function setConfig(
        bool $shiftsEnabled = null,
        bool $requireReconciliation = null,
        bool $requireSaleSession = null,
        bool $requireStockConfirmation = null,
    ): array
    {
        $businessId = TenantContext::businessId();

        if ($shiftsEnabled !== null) {
            $this->store($businessId, null, self::SETTING_ENABLED, $shiftsEnabled);
        }

        if ($requireReconciliation !== null) {
            $this->store($businessId, null, self::SETTING_REQUIRE_RECONCILIATION, $requireReconciliation);
        }

        if ($requireSaleSession !== null) {
            $this->store($businessId, null, self::SETTING_REQUIRE_SALE_SESSION, $requireSaleSession);
        }

        if ($requireStockConfirmation !== null) {
            $this->store($businessId, null, self::SETTING_REQUIRE_STOCK_CONFIRMATION, $requireStockConfirmation);
        }

        return $this->config();
    }

    /**
     * Whether shifts are required at a branch. The business-wide value is the
     * default; a branch-specific row (when present) takes precedence.
     */
    public function enabled(?int $branchId = null): bool
    {
        $default = BusinessSetting::bool(self::SETTING_ENABLED, true, null);

        if ($branchId === null) {
            return $default;
        }

        return BusinessSetting::bool(self::SETTING_ENABLED, $default, $branchId);
    }

    /**
     * Per-branch shift switches for the business admin page.
     *
     * @return array<int, array<string, mixed>>
     */
    public function branchSettings(): array
    {
        return Branch::query()
            ->orderBy('name')
            ->get()
            ->map(fn (Branch $branch) => [
                'branch_id' => (int) $branch->id,
                'branch_name' => $branch->name,
                'shifts_enabled' => $this->enabled((int) $branch->id),
                'has_override' => BusinessSetting::locate(self::SETTING_ENABLED, (int) $branch->id) !== null,
            ])->all();
    }

    public function setBranchEnabled(int $branchId, bool $enabled): array
    {
        $branch = Branch::query()->findOrFail($branchId);
        $this->store((int) $branch->business_id, (int) $branch->id, self::SETTING_ENABLED, $enabled);

        return [
            'branch_id' => (int) $branch->id,
            'branch_name' => $branch->name,
            'shifts_enabled' => $enabled,
            'has_override' => true,
        ];
    }

    /**
     * Enforce the business-wide "require cash reconciliation" rule. Both shift
     * closes and sale-session closes go through here so the setting cannot be
     * bypassed by calling one service directly.
     */
    public static function assertCashCount(?float $actual, float $expected, ?string $notes): void
    {
        if (! BusinessSetting::bool(self::SETTING_REQUIRE_RECONCILIATION, true, null)) {
            return;
        }

        if ($actual === null) {
            throw new ApiException(
                'CASH_COUNT_REQUIRED',
                'A physical cash count is required to close this shift or sale.',
                422,
            );
        }

        if (round($actual - $expected, 2) !== 0.0 && trim((string) $notes) === '') {
            throw new ApiException(
                'CASH_VARIANCE_NOTE_REQUIRED',
                'A note explaining the cash variance is required.',
                422,
            );
        }
    }

    /**
     * The open shift currently running at a branch (opened by any manager).
     */
    public function currentForBranch(?int $branchId): ?Shift
    {
        if ($branchId === null) {
            return null;
        }

        return Shift::query()
            ->where('branch_id', $branchId)
            ->where('status', 'open')
            ->latest('opened_at')
            ->first();
    }

    public function current(int $userId, ?int $branchId): ?Shift
    {
        return Shift::query()
            ->where('user_id', $userId)
            ->where('status', 'open')
            ->when($branchId, fn ($q) => $q->where('branch_id', $branchId))
            ->latest('opened_at')
            ->first();
    }

    /**
     * @param  array<int, int>  $assignedUserIds
     */
    public function open(int $userId, int $branchId, float $openingCash = 0, array $assignedUserIds = []): Shift
    {
        // Only one trading window may be open per branch, regardless of which
        // manager opened it. The DB unique index backs this check against races.
        if ($this->currentForBranch($branchId) !== null) {
            throw new ApiException('SHIFT_ALREADY_OPEN', 'This branch already has an open shift.', 422);
        }

        $snapshot = $this->inventory->branchSnapshot($branchId);

        try {
            return Shift::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => $branchId,
                'reference' => ReferenceGenerator::make('SHF'),
                'user_id' => $userId,
                'status' => 'open',
                'assigned_user_ids' => array_values(array_map('intval', $assignedUserIds)),
                'opened_at' => now(),
                'opening_cash' => round($openingCash, 2),
                'expected_cash' => round($openingCash, 2),
                'opening_stock_qty' => $snapshot['quantity'],
                'opening_stock_value' => $snapshot['value'],
            ]);
        } catch (QueryException $exception) {
            if (str_starts_with((string) $exception->getCode(), '23')) {
                throw new ApiException('SHIFT_ALREADY_OPEN', 'This branch already has an open shift.', 422);
            }

            throw $exception;
        }
    }

    public function close(Shift $shift, ?float $actualCash, ?string $notes, int $userId): array
    {
        if ($shift->status !== 'open') {
            throw new ApiException('SHIFT_CLOSED', 'This shift is already closed.', 422);
        }

        $openSales = SaleSession::query()
            ->where('shift_id', $shift->id)
            ->where('status', 'open')
            ->count();

        if ($openSales > 0) {
            throw new ApiException(
                'SHIFT_HAS_OPEN_SALES',
                'This shift cannot be closed while sales representatives still have open sales.',
                422,
            );
        }

        $reconciliation = $this->reconciliation($shift);
        self::assertCashCount($actualCash, $reconciliation['expected_cash'], $notes);

        // Shift-level stock figures are a roll-up of the branch at open and at
        // close. Individual sale sessions keep their own snapshots for COGS.
        $snapshot = $this->inventory->branchSnapshot((int) $shift->branch_id);
        $cogs = (float) SaleItem::query()
            ->whereIn('sale_id', $this->shiftSaleIds($shift))
            ->selectRaw('COALESCE(SUM(cost_price * quantity), 0) AS cogs')
            ->value('cogs');

        $shift->forceFill([
            'status' => 'closed',
            'closed_at' => now(),
            'closed_by' => $userId,
            'expected_cash' => $reconciliation['expected_cash'],
            'actual_cash' => $actualCash,
            'variance' => $actualCash === null ? null : round($actualCash - $reconciliation['expected_cash'], 2),
            'closing_stock_qty' => $snapshot['quantity'],
            'closing_stock_value' => $snapshot['value'],
            'stock_variance' => round((float) $shift->opening_stock_value - $cogs - $snapshot['value'], 2),
            'notes' => $notes ?? $shift->notes,
        ])->save();

        $reconciliation['actual_cash'] = (float) ($shift->actual_cash ?? 0);
        $reconciliation['variance'] = (float) ($shift->variance ?? 0);

        return [$shift->fresh(), $reconciliation];
    }

    public function reconciliation(Shift $shift): array
    {
        $payments = $this->payments($shift);

        $cash = (float) $payments->get('cash');
        $digital = (float) $payments->get('digital');

        $refundsTotal = $this->refunds($shift)['total'];
        $dropsTotal = ShiftCashMovement::query()->where('shift_id', $shift->id)->where('type', 'drop')->sum('amount');
        $payoutsTotal = ShiftCashMovement::query()->where('shift_id', $shift->id)->where('type', 'payout')->sum('amount');

        $expected = round((float) $shift->opening_cash + $cash - $refundsTotal - (float) $dropsTotal - (float) $payoutsTotal, 2);

        $salesQuery = fn () => Sale::query()
            ->where('shift_id', $shift->id)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded']);

        $salesTotal = (float) $salesQuery()->sum('total');
        $transactionCount = (int) $salesQuery()->count();

        return [
            'expected_cash' => $expected,
            'actual_cash' => (float) ($shift->actual_cash ?? 0),
            'variance' => round((float) ($shift->actual_cash ?? 0) - $expected, 2),
            'sales_total' => round($salesTotal, 2),
            'transaction_count' => $transactionCount,
            'refunds_total' => round($refundsTotal, 2),
            'drops_total' => round((float) $dropsTotal, 2),
            'payouts_total' => round((float) $payoutsTotal, 2),
            'expected_drawer' => $expected,
            'payment_breakdown' => $this->paymentBreakdown($shift),
        ];
    }

    /**
     * Bulk per-shift reconciliation summaries keyed by shift id (avoids N+1 queries).
     *
     * @param  Collection<int, Shift>  $shifts
     * @return array<int, array<string, mixed>>
     */
    public function present(Shift $shift): array
    {
        return [
            'id' => (int) $shift->id,
            'reference' => $shift->reference,
            'branch_id' => (int) $shift->branch_id,
            'branch_name' => $shift->branch?->name ?? '',
            'branch_code' => $shift->branch?->code ?? '',
            'user_id' => (int) $shift->user_id,
            'user_name' => $shift->user?->name ?? '',
            'user_role' => $shift->user?->getRoleNames()->first() ?? 'Staff',
            'closed_by_name' => $shift->closedBy?->name,
            'assigned_user_ids' => $shift->assignedUserIds(),
            'status' => $shift->status,
            'opened_at' => $shift->opened_at?->toIso8601String() ?? $shift->created_at?->toIso8601String(),
            'closed_at' => $shift->closed_at?->toIso8601String(),
            'expected_cash' => (float) $shift->expected_cash,
            'opening_cash' => (float) $shift->opening_cash,
            'actual_cash' => $shift->actual_cash === null ? null : (float) $shift->actual_cash,
            'variance' => $shift->variance === null ? null : (float) $shift->variance,
            'notes' => $shift->notes,
        ];
    }

    public function summariesFor(Collection $shifts): array
    {
        if ($shifts->isEmpty()) {
            return [];
        }

        $shiftIds = $shifts->pluck('id')->all();

        $sales = Sale::query()
            ->whereIn('shift_id', $shiftIds)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->get(['id', 'shift_id', 'total']);

        $salesByShift = $sales->groupBy('shift_id');
        $saleShift = $sales->pluck('shift_id', 'id');
        $saleIds = $sales->pluck('id')->all();

        $payments = $saleIds === [] ? collect() : Payment::query()
            ->whereIn('sale_id', $saleIds)
            ->whereIn('status', ['confirmed', 'completed'])
            ->get(['sale_id', 'method', 'amount']);

        $paymentsByShift = $payments->groupBy(fn (Payment $payment) => $saleShift[$payment->sale_id] ?? null);

        $refunds = $saleIds === [] ? collect() : Refund::query()
            ->whereIn('sale_id', $saleIds)
            ->where('status', 'approved')
            ->get(['sale_id', 'total']);

        $refundsByShift = $refunds->groupBy(fn (Refund $refund) => $saleShift[$refund->sale_id] ?? null);

        $movementsByShift = ShiftCashMovement::query()
            ->whereIn('shift_id', $shiftIds)
            ->get(['shift_id', 'type', 'amount'])
            ->groupBy('shift_id');

        $summaries = [];

        foreach ($shifts as $shift) {
            $shiftSales = $salesByShift->get($shift->id, collect());
            $shiftPayments = $paymentsByShift->get($shift->id, collect());
            $shiftRefunds = $refundsByShift->get($shift->id, collect());
            $shiftMovements = $movementsByShift->get($shift->id, collect());

            $cashSales = (float) $shiftPayments->where('method', 'cash')->sum('amount');
            $digitalSales = (float) $shiftPayments->where('method', '!=', 'cash')->sum('amount');
            $refundsTotal = (float) $shiftRefunds->sum('total');
            $dropsTotal = (float) $shiftMovements->where('type', 'drop')->sum('amount');
            $payoutsTotal = (float) $shiftMovements->where('type', 'payout')->sum('amount');
            $openingCash = (float) $shift->opening_cash;
            $expected = round($openingCash + $cashSales - $refundsTotal - $dropsTotal - $payoutsTotal, 2);
            $actual = $shift->actual_cash === null ? null : (float) $shift->actual_cash;
            $variance = $actual === null ? null : round($actual - $expected, 2);

            $summaries[(int) $shift->id] = [
                'shift_id' => (int) $shift->id,
                'status' => $shift->status,
                'opening_cash' => round($openingCash, 2),
                'cash_sales' => round($cashSales, 2),
                'digital_sales' => round($digitalSales, 2),
                'refunds_total' => round($refundsTotal, 2),
                'drops_total' => round($dropsTotal, 2),
                'payouts_total' => round($payoutsTotal, 2),
                'sales_total' => round((float) $shiftSales->sum('total'), 2),
                'sales_count' => $shiftSales->count(),
                'expected_cash' => $expected,
                'actual_cash' => $actual,
                'variance' => $variance,
                'payment_breakdown' => $shiftPayments
                    ->groupBy('method')
                    ->map(fn (Collection $rows, string $method) => [
                        'method' => $method,
                        'amount' => round((float) $rows->sum('amount'), 2),
                        'count' => $rows->count(),
                    ])
                    ->values()
                    ->all(),
            ];
        }

        return $summaries;
    }

    /**
     * Full drawer detail for a till session: KPIs, live drawer journal and movement ledger.
     */
    public function detail(Shift $shift): array
    {
        [$from] = $this->window($shift);

        $cashPayments = $this->cashPayments($shift);
        $cashSum = (float) $cashPayments->sum('amount');
        $cashCount = $cashPayments->count();

        $digitalPayments = $this->digitalPayments($shift);
        $digitalSum = (float) $digitalPayments->sum('amount');
        $digitalCount = $digitalPayments->count();

        $refunds = $this->refunds($shift);
        $refundsTotal = (float) $refunds['total'];

        $movements = ShiftCashMovement::query()
            ->with('creator')
            ->where('shift_id', $shift->id)
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();

        $drops = $movements->where('type', 'drop')->values();
        $payouts = $movements->where('type', 'payout')->values();
        $dropsTotal = (float) $drops->sum('amount');
        $payoutsTotal = (float) $payouts->sum('amount');

        $expected = round((float) $shift->opening_cash + $cashSum - $refundsTotal - $dropsTotal - $payoutsTotal, 2);

        $reconciliation = $this->reconciliation($shift);

        return [
            'business_id' => (int) $shift->business_id,
            'business_name' => $shift->branch?->business?->name ?? '',
            'id' => (int) $shift->id,
            'branch_id' => (int) $shift->branch_id,
            'branch_name' => $shift->branch?->name ?? '',
            'branch_code' => $shift->branch?->code ?? '',
            'terminal' => $this->terminalFor($shift),
            'user_id' => (int) $shift->user_id,
            'user_name' => $shift->user?->name ?? '',
            'user_role' => $this->roleFor($shift->user),
            'closed_by_name' => $shift->closedBy?->name,
            'assigned_reps' => User::query()
                ->whereIn('id', $shift->assignedUserIds())
                ->get(['id', 'name'])
                ->map(fn (User $rep) => [
                    'id' => (int) $rep->id,
                    'name' => $rep->name,
                    'role' => $this->roleFor($rep),
                ])
                ->values()
                ->all(),
            'status' => $shift->status,
            'opened_at' => $shift->opened_at?->toIso8601String() ?? $shift->created_at?->toIso8601String(),
            'closed_at' => $shift->closed_at?->toIso8601String(),
            'opening_cash' => (float) $shift->opening_cash,
            'expected_cash' => (float) $shift->expected_cash,
            'actual_cash' => $shift->actual_cash === null ? null : (float) $shift->actual_cash,
            'variance' => $shift->variance === null ? null : (float) $shift->variance,
            'notes' => $shift->notes,
            'supervisor' => $this->supervisorFor($shift->branch_id),
            'kpis' => [
                'opening_float' => (float) $shift->opening_cash,
                'gross_cash_sales' => round($cashSum, 2),
                'cash_transactions' => $cashCount,
                'net_cash_sales' => round($cashSum - $refundsTotal, 2),
                'digital_pos' => round($digitalSum, 2),
                'digital_transactions' => $digitalCount,
                'refunds_total' => round($refundsTotal, 2),
                'drops_total' => round($dropsTotal, 2),
                'payouts_total' => round($payoutsTotal, 2),
                'gross_sales' => round($reconciliation['sales_total'], 2),
                'sales_transactions' => $reconciliation['transaction_count'],
                'expected_drawer' => $expected,
            ],
            'reconciliation' => $reconciliation,
            'journal' => $this->journal(
                $from,
                (float) $shift->opening_cash,
                $cashSum,
                $cashCount,
                $cashPayments->pluck('created_at')->sort()->values(),
                $refunds,
                $drops,
                $payouts,
                $expected,
            ),
            'movements' => $movements->map(fn (ShiftCashMovement $movement) => $this->presentMovement($movement))->values()->all(),
            'sale_sessions' => SaleSession::query()
                ->with(['shift', 'branch.business', 'user', 'closedBy'])
                ->where('shift_id', $shift->id)
                ->orderByDesc('id')
                ->get()
                ->map(fn (SaleSession $session) => $this->saleSessions->present($session))
                ->values()
                ->all(),
        ];
    }

    public function recordMovement(Shift $shift, string $type, float $amount, ?string $reason, int $userId): ShiftCashMovement
    {
        if ($shift->status !== 'open') {
            throw new ApiException('SHIFT_CLOSED', 'Cash movements can only be recorded on an open shift.', 422);
        }

        $movement = ShiftCashMovement::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $shift->branch_id,
            'shift_id' => $shift->id,
            'type' => $type,
            'amount' => round($amount, 2),
            'reason' => $reason,
            'created_by' => $userId,
        ]);

        $code = $type === 'drop' ? 'DRP' : 'PAY';
        $movement->forceFill(['reference' => $code.'-'.str_pad((string) $movement->id, 6, '0', STR_PAD_LEFT)])->save();

        return $movement;
    }

    private function window(Shift $shift): array
    {
        $from = $shift->opened_at ?? $shift->created_at ?? now()->startOfDay();
        $to = $shift->closed_at ?? now();

        return [$from, $to];
    }

    private function payments(Shift $shift): Collection
    {
        $rows = $this->confirmedPayments($shift)->get();

        return collect([
            'cash' => (float) $rows->where('method', 'cash')->sum('amount'),
            'digital' => (float) $rows->where('method', '!=', 'cash')->sum('amount'),
        ]);
    }

    private function cashPayments(Shift $shift): Collection
    {
        return $this->confirmedPayments($shift)
            ->where('method', 'cash')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();
    }

    private function digitalPayments(Shift $shift): Collection
    {
        return $this->confirmedPayments($shift)
            ->where('method', '!=', 'cash')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();
    }

    private function confirmedPayments(Shift $shift)
    {
        $saleIds = $this->shiftSaleIds($shift);

        return Payment::query()
            ->whereIn('sale_id', $saleIds)
            ->whereIn('status', ['confirmed', 'completed'])
            ->select('id', 'method', 'amount', 'reference', 'created_at');
    }

    private function paymentBreakdown(Shift $shift): array
    {
        $saleIds = $this->shiftSaleIds($shift);

        $rows = Payment::query()
            ->whereIn('sale_id', $saleIds)
            ->whereIn('status', ['confirmed', 'completed'])
            ->groupBy('method')
            ->selectRaw('method, COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count')
            ->get();

        return $rows->map(fn ($row) => [
            'method' => $row->method,
            'amount' => (float) $row->amount,
            'count' => (int) $row->count,
        ])->values()->all();
    }

    private function refunds(Shift $shift): array
    {
        $saleIds = $this->shiftSaleIds($shift);

        $rows = Refund::query()
            ->whereIn('sale_id', $saleIds)
            ->where('status', 'approved')
            ->orderBy('created_at')
            ->orderBy('id')
            ->get();

        return [
            'total' => (float) $rows->sum('total'),
            'count' => $rows->count(),
            'rows' => $rows,
        ];
    }

    private function journal(
        Carbon $from,
        float $opening,
        float $cashSum,
        int $cashCount,
        Collection $cashTimes,
        array $refunds,
        Collection $drops,
        Collection $payouts,
        float $expected,
    ): array {
        $events = [];

        $events[] = [
            'id' => 'open',
            'kind' => 'opening',
            'label' => 'Shift Opening Float',
            'signed_amount' => round($opening, 2),
            'happened_at' => $from->toIso8601String(),
            'reference' => null,
            'note' => null,
        ];

        if ($cashSum > 0) {
            $first = $cashTimes->first() ?? $from;
            $events[] = [
                'id' => 'cash-sales',
                'kind' => 'cash_sales',
                'label' => 'Cash Sales',
                'signed_amount' => round($cashSum, 2),
                'happened_at' => Carbon::parse($first)->toIso8601String(),
                'reference' => null,
                'note' => $cashCount.' txn',
            ];
        }

        if ($refunds['total'] > 0) {
            $lastRefund = $refunds['rows']->last();
            $events[] = [
                'id' => 'refunds',
                'kind' => 'refund',
                'label' => 'Counter Cash Refund',
                'signed_amount' => -round((float) $refunds['total'], 2),
                'happened_at' => $lastRefund ? $lastRefund->created_at?->toIso8601String() : $from->toIso8601String(),
                'reference' => $lastRefund?->reference,
                'note' => $refunds['count'].' refund'.($refunds['count'] === 1 ? '' : 's'),
            ];
        }

        foreach ($drops as $drop) {
            $events[] = $this->movementEvent($drop, 'drop');
        }

        foreach ($payouts as $payout) {
            $events[] = $this->movementEvent($payout, 'payout');
        }

        $balance = 0.0;

        foreach ($events as $index => $event) {
            $balance = round($balance + (float) $event['signed_amount'], 2);
            $events[$index]['balance'] = $balance;
        }

        return $events;
    }

    private function movementEvent(ShiftCashMovement $movement, string $kind): array
    {
        return [
            'id' => 'mov-'.$movement->id,
            'kind' => $kind,
            'label' => $movement->type === 'drop' ? 'Vault Safe Drop' : 'Paid Out / Petty',
            'signed_amount' => -round((float) $movement->amount, 2),
            'happened_at' => $movement->created_at?->toIso8601String(),
            'reference' => $movement->reference,
            'note' => $movement->reason ?? ($movement->creator?->name ?? null),
        ];
    }

    private function presentMovement(ShiftCashMovement $movement): array
    {
        return [
            'id' => (int) $movement->id,
            'type' => $movement->type,
            'amount' => (float) $movement->amount,
            'reference' => $movement->reference,
            'reason' => $movement->reason,
            'user_name' => $movement->creator?->name,
            'created_at' => $movement->created_at?->toIso8601String(),
        ];
    }

    private function supervisorFor(int $branchId): ?array
    {
        $supervisor = User::query()
            ->role('Store Manager')
            ->where('is_active', true)
            ->get()
            ->first(fn (User $user) => in_array($branchId, $user->branch_ids ?? [], true));

        if ($supervisor === null) {
            return null;
        }

        return [
            'id' => (int) $supervisor->id,
            'name' => $supervisor->name,
            'role' => $this->roleFor($supervisor),
            'email' => $supervisor->email,
        ];
    }

    private function roleFor(?User $user): string
    {
        return $user?->getRoleNames()->first() ?? 'Staff';
    }

    private function terminalFor(Shift $shift): string
    {
        $code = strtoupper((string) ($shift->branch?->code ?: (string) $shift->branch_id));
        $pad = str_pad((string) $shift->branch_id, 2, '0', STR_PAD_LEFT);

        return 'TERM-'.$code.'-'.$pad;
    }

    private function store(int $businessId, ?int $branchId, string $key, bool $value): void
    {
        BusinessSetting::query()->updateOrCreate(
            ['business_id' => $businessId, 'branch_id' => $branchId, 'setting_key' => $key],
            ['value' => $value],
        );
    }
}
