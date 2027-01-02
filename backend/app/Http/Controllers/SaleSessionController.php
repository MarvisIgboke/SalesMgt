<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\FinanceApproval;
use App\Models\SaleSession;
use App\Models\SaleSessionStockCount;
use App\Services\BranchGeofenceService;
use App\Services\FinanceApprovalService;
use App\Services\SaleSessionService;
use App\Services\StockConfirmationService;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;

class SaleSessionController extends Controller
{
    public function __construct(
        private readonly SaleSessionService $sessions,
        private readonly StockConfirmationService $stocks,
        private readonly FinanceApprovalService $finance,
        private readonly BranchGeofenceService $geofence,
    ) {
    }

    public function current(Request $request)
    {
        abort_unless($request->user()->can('sales.session') || $request->user()->can('shifts.view') || $request->user()->can('shifts.operate'), 403);

        $userId = $request->integer('user_id') ?: $request->user()->id;
        $branchId = $request->integer('branch_id') ?: TenantContext::branchId();

        $session = $this->sessions->currentForUser($userId, $branchId);

        return ApiResponse::success($session ? $this->sessions->present($session->load(['shift', 'branch', 'user', 'stockCounts'])) : null);
    }

    public function open(Request $request)
    {
        abort_unless($request->user()->can('sales.session') || $request->user()->can('shifts.operate'), 403);

        $data = $request->validate($this->stockRules([
            'shift_id' => ['nullable', 'integer'],
            'opening_balance' => ['nullable', 'numeric', 'min:0'],
            'latitude' => ['nullable', 'numeric', 'between:-90,90'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180'],
        ]));

        $shiftId = isset($data['shift_id']) ? (int) $data['shift_id'] : null;
        $shiftBranchId = $shiftId !== null
            ? \App\Models\Shift::query()->whereKey($shiftId)->value('branch_id')
            : null;
        $geo = $this->geofence->verify(
            $request->user(),
            isset($data['latitude']) ? (float) $data['latitude'] : null,
            isset($data['longitude']) ? (float) $data['longitude'] : null,
            $shiftBranchId !== null ? (int) $shiftBranchId : null,
        );

        $session = $this->sessions->open(
            $request->user(),
            $shiftId,
            (float) ($data['opening_balance'] ?? 0),
            $data['stock_confirmation'] ?? [],
        );
        if ($geo !== null) {
            $session->forceFill([
                'gps_lat' => $geo['latitude'], 'gps_lng' => $geo['longitude'],
                'gps_source' => $geo['source'], 'gps_distance_m' => $geo['distance_m'],
            ])->save();
        }

        AuditLog::record('sale.opened', 'sale_session', $session->id, [
            'reference' => $session->reference,
            'shift_id' => $session->shift_id,
            'opening_balance' => $session->opening_balance,
            'opening_stock_value' => $session->opening_stock_value,
        ]);

        return ApiResponse::success($this->sessions->present($session->load(['shift', 'branch', 'user'])), 'Sale opened.');
    }

    public function close(Request $request, SaleSession $saleSession)
    {
        abort_unless($request->user()->can('sales.session') || $request->user()->can('shifts.operate'), 403);

        if ($saleSession->user_id !== $request->user()->id && ! $request->user()->can('shifts.operate')) {
            throw new ApiException('FORBIDDEN', 'Only the owning sales representative can close this sale.', 403);
        }

        $data = $request->validate($this->stockRules([
            'closing_amount' => ['required', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]));

        if (\App\Services\ShiftService::stockConfirmationRequired() && empty($data['stock_confirmation'])) {
            throw new ApiException('STOCK_CONFIRMATION_REQUIRED', 'Confirm your physical stock before closing a sale.', 422);
        }

        if (FinanceApprovalService::isFullGate()) {
            $pending = FinanceApproval::query()
                ->where('subject_type', 'sale_session')
                ->where('subject_id', $saleSession->id)
                ->where('status', 'pending')
                ->exists();

            if ($pending) {
                throw new ApiException('APPROVAL_PENDING', 'This sale close is already awaiting finance approval.', 422);
            }

            $this->finance->request(
                $request->user(),
                'sale_session',
                (int) $saleSession->id,
                FinanceApprovalService::SESSION_CLOSE,
                [
                    'closing_amount' => (float) $data['closing_amount'],
                    'notes' => $data['notes'] ?? null,
                    'stock_confirmation' => $data['stock_confirmation'] ?? [],
                ],
                [],
                'Sale session close requires finance approval.',
            );

            $saleSession->forceFill(['approval_status' => 'pending'])->save();

            return ApiResponse::success(
                $this->sessions->present($saleSession->fresh(['shift', 'branch', 'user'])),
                'Sale close submitted for finance approval.',
            );
        }

        [$closed, $reconciliation] = $this->sessions->close(
            $saleSession,
            (float) $data['closing_amount'],
            $data['notes'] ?? null,
            $request->user(),
            $data['stock_confirmation'] ?? [],
        );

        AuditLog::record('sale.closed', 'sale_session', $closed->id, [
            'reference' => $closed->reference,
            'closing_amount' => $closed->closing_amount,
            'variance' => $closed->variance,
            'stock_variance' => $closed->stock_variance,
        ]);

        return ApiResponse::success(
            [...$this->sessions->present($closed->load(['shift', 'branch', 'user', 'closedBy'])), 'reconciliation' => $reconciliation],
            'Sale closed.',
        );
    }

    public function show(Request $request, SaleSession $saleSession)
    {
        $actor = $request->user();
        abort_unless($actor->can('sales.session') || $actor->can('sales.view') || $actor->can('shifts.view') || $actor->can('shifts.operate'), 403);
        $manager = $actor->canAny(['staff.view', 'sales.view', 'shifts.view', 'store.manage']);
        if (! $manager && (int) $saleSession->user_id !== (int) $actor->id) {
            abort(403, 'You may only view your own records.');
        }

        return ApiResponse::success($this->sessions->detail($saleSession));
    }

    public function index(Request $request)
    {
        $actor = $request->user();
        abort_unless($actor->can('sales.session') || $actor->can('sales.view') || $actor->can('shifts.view') || $actor->can('shifts.operate'), 403);
        $manager = $actor->canAny(['staff.view', 'sales.view', 'shifts.view', 'store.manage']);
        $userId = $request->filled('user_id') ? (int) $request->integer('user_id') : null;
        if (! $manager) {
            if ($userId !== null && $userId !== (int) $actor->id) {
                abort(403, 'You may only view your own records.');
            }
            $userId = (int) $actor->id;
        }

        $query = SaleSession::query()
            ->with(['shift', 'branch', 'user', 'stockCounts'])
            ->when($request->filled('branch_id'), fn ($q) => $q->where('branch_id', $request->integer('branch_id')))
            ->when($request->filled('shift_id'), fn ($q) => $q->where('shift_id', $request->integer('shift_id')))
            ->when($userId !== null, fn ($q) => $q->where('user_id', $userId))
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->string('status')));

        \App\Support\TenantContext::scopeToBranch($query);

        $paginator = $query->orderByDesc('id')->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (SaleSession $session) => $this->sessions->present($session));
    }

    public function stockTemplate(Request $request)
    {
        abort_unless(
            $request->user()->can('sales.session') || $request->user()->can('shifts.view') || $request->user()->can('shifts.operate'),
            403,
        );

        $data = $request->validate([
            'shift_id' => ['nullable', 'integer'],
            'sale_session_id' => ['nullable', 'integer'],
            'phase' => ['required', 'in:open,close'],
        ]);

        $session = isset($data['sale_session_id'])
            ? SaleSession::query()->findOrFail((int) $data['sale_session_id'])
            : null;

        return ApiResponse::success($this->stocks->template(
            $request->user(),
            isset($data['shift_id']) ? (int) $data['shift_id'] : null,
            $data['phase'],
            $session,
        ));
    }

    public function stockReport(Request $request, SaleSession $saleSession)
    {
        abort_unless(
            $request->user()->can('sales.session') || $request->user()->can('shifts.view') || $request->user()->can('shifts.operate') || $request->user()->can('reports.view'),
            403,
        );

        $data = $request->validate([
            'phase' => ['required', 'in:open,close'],
            'format' => ['nullable', 'in:json,csv'],
        ]);

        $count = $saleSession->stockCounts()
            ->where('phase', $data['phase'])
            ->firstOrFail();

        $report = $this->stocks->report($count);

        if (($data['format'] ?? 'json') !== 'csv') {
            return ApiResponse::success($report);
        }

        $handle = fopen('php://temp', 'w+');
        fwrite($handle, "\xEF\xBB\xBF");
        fputcsv($handle, ['Reference', $report['reference']]);
        fputcsv($handle, ['Phase', ucfirst($report['phase'])]);
        fputcsv($handle, ['Shift', $report['shift_reference'] ?? '']);
        fputcsv($handle, ['Sale session', $report['sale_session_reference'] ?? '']);
        fputcsv($handle, ['Branch', $report['branch_name']]);
        fputcsv($handle, ['Department', $report['department_name'] ?? 'Shared']);
        fputcsv($handle, ['Confirmed by', $report['confirmed_by_name'] ?? '']);
        fputcsv($handle, ['Confirmed at', $report['confirmed_at'] ?? '']);
        fputcsv($handle, ['Audit hash', $report['audit_hash']]);
        fputcsv($handle, []);
        fputcsv($handle, ['Product', 'SKU', 'Unit', 'System qty', 'Counted qty', 'Variance qty', 'Unit cost', 'System value', 'Counted value', 'Variance value', 'Auto accepted', 'Note']);

        foreach ($report['lines'] as $line) {
            fputcsv($handle, [
                $line['product_name'],
                $line['sku'],
                $line['unit'],
                $line['system_qty'],
                $line['counted_qty'],
                $line['variance_qty'],
                $line['unit_cost'],
                $line['system_value'],
                $line['counted_value'],
                $line['variance_value'],
                $line['auto_accepted'] ? 'yes' : 'no',
                $line['note'],
            ]);
        }

        fputcsv($handle, []);
        fputcsv($handle, ['Totals', 'System qty', $report['totals']['system_qty'], 'Counted qty', $report['totals']['counted_qty']]);
        fputcsv($handle, ['Variance qty', $report['totals']['variance_qty'], 'Variance value', $report['totals']['variance_value']]);
        fputcsv($handle, ['Discrepancies', $report['totals']['discrepancy_count'], 'Lines', $report['totals']['line_count']]);

        if ($report['phase'] === 'close') {
            fputcsv($handle, ['Expected closing qty', $report['totals']['expected_closing_qty']]);
            fputcsv($handle, ['Variance vs expected', $report['totals']['variance_vs_expected_qty']]);
            fputcsv($handle, ['System drift', $report['totals']['system_drift_qty']]);
        }

        rewind($handle);
        $content = stream_get_contents($handle);
        fclose($handle);

        $filename = 'stock-variance-'.$report['reference'].'.csv';

        return response($content, 200, [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="'.$filename.'"',
        ]);
    }

    public function postStockAdjustments(Request $request, SaleSession $saleSession, SaleSessionStockCount $stockCount)
    {
        abort_unless($request->user()->can('inventory.adjust'), 403);

        if ((int) $stockCount->sale_session_id !== (int) $saleSession->id) {
            abort(404);
        }

        $result = $this->stocks->postAdjustments($stockCount, $request->user());

        return ApiResponse::success(
            [
                'adjustments' => $result['adjustments'],
                'skipped_increases' => $result['skipped_increases'],
                'count' => $this->stocks->present($stockCount->fresh()),
            ],
            'Stock reductions submitted for business admin approval.',
        );
    }

    /**
     * @param  array<string, array<int, string>>  $rules
     * @return array<string, array<int, string>>
     */
    private function stockRules(array $rules): array
    {
        return $rules + [
            'stock_confirmation' => ['nullable', 'array'],
            'stock_confirmation.snapshot_at' => ['nullable', 'string'],
            'stock_confirmation.notes' => ['nullable', 'string', 'max:255'],
            'stock_confirmation.lines' => ['nullable', 'array'],
            'stock_confirmation.lines.*.product_id' => ['required', 'integer'],
            'stock_confirmation.lines.*.variant_id' => ['nullable', 'integer'],
            'stock_confirmation.lines.*.counted_qty' => ['nullable', 'numeric', 'min:0'],
            'stock_confirmation.lines.*.note' => ['nullable', 'string', 'max:255'],
        ];
    }

    private function perPage(Request $request): int
    {
        return min(max((int) $request->query('per_page', 20), 1), 100);
    }
}
