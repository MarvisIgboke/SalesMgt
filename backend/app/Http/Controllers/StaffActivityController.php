<?php

namespace App\Http\Controllers;

use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Services\SaleSessionService;
use App\Services\SalesService;
use App\Services\ShiftService;
use App\Support\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;

class StaffActivityController extends Controller
{
    private const APPROVED_SALES = ['completed', 'verified', 'partially_refunded'];

    public function __construct(
        private readonly SalesService $sales,
        private readonly ShiftService $shifts,
        private readonly SaleSessionService $sessions,
    ) {
    }

    /** @return array{from: ?string, to: ?string, user_id: ?int} */
    private function filters(Request $request, bool $manager = false): array
    {
        $data = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'user_id' => ['nullable', 'integer'],
        ]);

        $userId = isset($data['user_id']) ? (int) $data['user_id'] : null;
        if (! $manager) {
            if ($userId !== null && $userId !== (int) $request->user()->id) {
                abort(403, 'You may only view your own records.');
            }
            $userId = (int) $request->user()->id;
        }

        return [
            'from' => $data['from'] ?? null,
            'to' => $data['to'] ?? null,
            'user_id' => $userId,
        ];
    }

    private function canViewAll(Request $request): bool
    {
        return $request->user()->canAny(['staff.view', 'store.manage']);
    }

    /** @param Builder<Sale> $query @param array{from: ?string, to: ?string, user_id: ?int} $filters */
    private function saleScope(array $filters): Builder
    {
        $query = Sale::query()
            ->whereIn('status', self::APPROVED_SALES);

        \App\Support\TenantContext::scopeToBranch($query);

        return $query
            ->when($filters['from'], fn ($q, $v) => $q->whereDate('created_at', '>=', $v))
            ->when($filters['to'], fn ($q, $v) => $q->whereDate('created_at', '<=', $v))
            ->when($filters['user_id'], fn ($q, $v) => $q->where('user_id', $v));
    }

    /** @param Builder<Shift> $query @param array{from: ?string, to: ?string, user_id: ?int} $filters */
    private function shiftScope(array $filters): Builder
    {
        $query = Shift::query()
            ->with(['branch', 'user', 'closedBy'])
            ->when($filters['from'], fn ($q, $v) => $q->whereDate('opened_at', '>=', $v))
            ->when($filters['to'], fn ($q, $v) => $q->whereDate('opened_at', '<=', $v))
            ->when($filters['user_id'], fn ($q, $v) => $q->where(fn ($inner) => $inner->where('user_id', $v)->orWhereJsonContains('assigned_user_ids', $v)));

        \App\Support\TenantContext::scopeToBranch($query);

        return $query;
    }

    /** @param Builder<SaleSession> $query @param array{from: ?string, to: ?string, user_id: ?int} $filters */
    private function sessionScope(array $filters): Builder
    {
        $query = SaleSession::query()
            ->with(['shift', 'branch.business', 'user', 'closedBy', 'stockCounts'])
            ->when($filters['from'], fn ($q, $v) => $q->whereDate('opened_at', '>=', $v))
            ->when($filters['to'], fn ($q, $v) => $q->whereDate('opened_at', '<=', $v))
            ->when($filters['user_id'], fn ($q, $v) => $q->where('user_id', $v));

        \App\Support\TenantContext::scopeToBranch($query);

        return $query;
    }

    public function sales(Request $request)
    {
        $manager = $this->canViewAll($request);
        abort_unless($manager || $request->user()->canAny(['sales.view', 'sales.create', 'sales.session']), 403);
        $rows = $this->saleScope($this->filters($request, $manager))->orderByDesc('id')->get();

        return ApiResponse::success($rows->map(fn (Sale $sale) => $this->sales->present($sale))->all());
    }

    public function shifts(Request $request)
    {
        $manager = $this->canViewAll($request);
        abort_unless($manager || $request->user()->canAny(['shifts.view', 'shifts.operate']), 403);
        $rows = $this->shiftScope($this->filters($request, $manager))->orderByDesc('id')->get();
        $summaries = $this->shifts->summariesFor($rows);

        return ApiResponse::success(
            $rows->map(fn (Shift $shift) => [...$this->shifts->present($shift), 'summary' => $summaries[(int) $shift->id] ?? null])->all()
        );
    }

    public function sessions(Request $request)
    {
        $manager = $this->canViewAll($request);
        abort_unless($manager || $request->user()->canAny(['sales.session', 'sales.view', 'shifts.view', 'shifts.operate']), 403);
        $rows = $this->sessionScope($this->filters($request, $manager))->orderByDesc('id')->get();

        return ApiResponse::success($rows->map(fn (SaleSession $session) => $this->sessions->present($session))->all());
    }

    public function summary(Request $request)
    {
        $manager = $this->canViewAll($request);
        abort_unless($manager || $request->user()->canAny(['sales.view', 'sales.create', 'sales.session', 'shifts.view', 'shifts.operate']), 403);
        $filters = $this->filters($request, $manager);
        $user = $request->user();

        $sales = ($manager || $user->canAny(['sales.view', 'sales.create', 'sales.session']))
            ? $this->saleScope($filters)->get()
            : collect();
        $shifts = ($manager || $user->canAny(['shifts.view', 'shifts.operate']))
            ? $this->shiftScope($filters)->get()
            : collect();
        $sessions = ($manager || $user->canAny(['sales.session', 'sales.view', 'shifts.view', 'shifts.operate']))
            ? $this->sessionScope($filters)->get()
            : collect();

        return ApiResponse::success([
            'total_sales_amount' => round((float) $sales->sum('total'), 2),
            'total_sales_count' => $sales->count(),
            'total_shifts' => $shifts->count(),
            'total_sale_sessions' => $sessions->count(),
        ]);
    }
}
