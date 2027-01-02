<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\CustomerAccount;
use App\Models\CustomerTransaction;
use App\Models\Expense;
use App\Models\FinanceApproval;
use App\Models\Payment;
use App\Models\Product;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\Sale;
use App\Models\SaleApproval;
use App\Models\SaleItem;
use App\Models\SupplierAccount;
use App\Models\SupplierInvoice;
use App\Exceptions\ApiException;
use App\Services\CustomerLedgerService;
use App\Services\FinanceApprovalService;
use App\Services\InventoryService;
use App\Support\ApiResponse;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class FinanceController extends Controller
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly CustomerLedgerService $ledger,
        private readonly FinanceApprovalService $finance,
    ) {
    }

    public function requests(Request $request)
    {
        $this->authorize($request, ['finance.view', 'finance.payment_approve', 'finance.payment_reject']);

        $status = (string) $request->query('status', 'pending');
        $perPage = min(max((int) $request->query('per_page', 20), 1), 100);

        $query = FinanceApproval::query();
        \App\Support\TenantContext::scopeToBranch($query);
        $paginator = $query
            ->with(['requester', 'approver'])
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))
            ->orderByDesc('id')
            ->paginate($perPage);

        return ApiResponse::paginator(
            $paginator,
            map: fn (FinanceApproval $approval) => $this->presentRequest($approval),
            extra: [
                'mode' => FinanceApprovalService::mode(),
                'summary' => [
                    'pending_count' => FinanceApproval::query()->where('status', 'pending')->count(),
                    'pending_amount' => (float) Sale::query()
                        ->whereIn('id', FinanceApproval::query()->where('status', 'pending')->where('subject_type', 'sale')->pluck('subject_id'))
                        ->sum('total'),
                    'approved_count' => FinanceApproval::query()->where('status', 'approved')->count(),
                    'rejected_count' => FinanceApproval::query()->where('status', 'rejected')->count(),
                    'overdue_count' => FinanceApproval::query()
                        ->where('status', 'pending')
                        ->where('created_at', '<', now()->subDay())
                        ->count(),
                    'cleared_today_count' => FinanceApproval::query()
                        ->where('status', 'approved')
                        ->where('decided_at', '>=', now()->startOfDay())
                        ->count(),
                    'cleared_today_amount' => 0,
                    'rejected_today_count' => FinanceApproval::query()
                        ->where('status', 'rejected')
                        ->where('decided_at', '>=', now()->startOfDay())
                        ->count(),
                    'rejected_today_amount' => 0,
                    'oldest_pending_at' => FinanceApproval::query()
                        ->where('status', 'pending')
                        ->min('created_at'),
                ],
            ],
        );
    }

    public function decideRequest(Request $request, int $approval)
    {
        $data = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'notes' => ['nullable', 'string', 'max:255'],
            'payment_method' => ['nullable', 'in:'.implode(',', \App\Services\PosInvoiceService::PAYMENT_METHODS)],
        ]);

        if ($data['decision'] === 'approved') {
            abort_unless($request->user()->can('finance.payment_approve'), 403);
        } else {
            abort_unless($request->user()->can('finance.payment_reject'), 403);
        }

        $record = FinanceApproval::query()->findOrFail($approval);
        if ($record->subject_type === 'pos_invoice' && isset($data['payment_method'])) {
            $record->forceFill([
                'new_values' => array_merge($record->new_values ?? [], ['payment_method' => $data['payment_method']]),
            ])->save();
        }
        $decided = $this->finance->decide($record, $data['decision'], $request->user(), $data['notes'] ?? null);

        return ApiResponse::success($this->presentRequest($decided), 'Decision recorded.');
    }

    public function updateSettings(Request $request)
    {
        abort_unless($request->user()->can('finance.reconcile') || $request->user()->hasRole('Business Admin'), 403);

        $data = $request->validate([
            'mode' => ['required', 'in:full_gate,verification_only'],
        ]);

        return ApiResponse::success(
            ['mode' => $this->finance->setMode($data['mode'])],
            'Finance approval mode updated.',
        );
    }

    private function presentRequest(FinanceApproval $approval): array
    {
        $data = $approval->present();
        $data['subject'] = null;

        switch ($approval->subject_type) {
            case 'sale':
                $sale = Sale::query()->with(['customer', 'branch'])->find($approval->subject_id);
                if ($sale !== null) {
                    $data['subject'] = [
                        'reference' => $sale->reference,
                        'total' => (float) $sale->total,
                        'status' => $sale->status,
                        'verification_status' => $sale->verification_status,
                        'customer' => $sale->customer?->name,
                        'branch' => $sale->branch?->name,
                        'receipt_path' => $sale->receipt_path,
                    ];
                }
                break;
            case 'expense':
                $expense = Expense::query()->find($approval->subject_id);
                if ($expense !== null) {
                    $data['subject'] = [
                        'reference' => $expense->reference,
                        'description' => $expense->description,
                        'total' => (float) $expense->amount,
                        'status' => $expense->status,
                    ];
                }
                break;
            case 'product':
                $product = Product::query()->find($approval->subject_id);
                if ($product !== null) {
                    $data['subject'] = [
                        'reference' => $product->sku,
                        'description' => $product->name,
                        'status' => $product->is_active ? 'active' : 'inactive',
                    ];
                }
                break;
            case 'sale_session':
                $session = SaleSession::query()->find($approval->subject_id);
                if ($session !== null) {
                    $data['subject'] = [
                        'reference' => $session->reference,
                        'status' => $session->status,
                    ];
                }
                break;
            case 'shift':
                $shift = Shift::query()->find($approval->subject_id);
                if ($shift !== null) {
                    $data['subject'] = [
                        'reference' => $shift->reference,
                        'status' => $shift->status,
                    ];
                }
                break;
            case 'refund':
                $refund = \App\Models\Refund::query()->with(['sale.customer', 'customer'])->find($approval->subject_id);
                if ($refund !== null) {
                    $data['subject'] = [
                        'reference' => $refund->reference,
                        'description' => $refund->reason,
                        'type' => $refund->type,
                        'total' => (float) $refund->total,
                        'status' => $refund->status,
                        'sale_reference' => $refund->sale?->reference,
                        'customer' => $refund->customer?->name ?? $refund->sale?->customer?->name,
                    ];
                }
                break;
            case 'pos_invoice':
                $invoice = \App\Models\PosInvoice::query()->with(['customer', 'branch'])->find($approval->subject_id);
                if ($invoice !== null) {
                    $data['subject'] = [
                        'reference' => $invoice->reference,
                        'description' => 'POS invoice awaiting finance payment confirmation',
                        'total' => (float) $invoice->total,
                        'status' => $invoice->status,
                        'customer' => $invoice->customer?->name,
                        'branch' => $invoice->branch?->name,
                        'invoice_id' => (int) $invoice->id,
                        'items_count' => (int) $invoice->items()->count(),
                    ];
                }
                break;
        }

        // Aliases used by the existing finance desk UI.
        $data['sale_reference'] = $data['subject']['reference'] ?? '';
        $data['amount'] = $data['subject']['total'] ?? 0;
        $data['payment_method'] = $approval->new_values['method'] ?? '—';
        $data['branch_name'] = $approval->branch_id === null
            ? ''
            : (\App\Models\Branch::query()->whereKey($approval->branch_id)->value('name') ?? '');
        $data['sales_rep'] = $approval->requester?->name ?? 'System';
        $data['customer_name'] = $data['subject']['customer'] ?? null;

        return $data;
    }

    public function approvals(Request $request)
    {
        $this->authorize($request, ['finance.view', 'finance.payment_approve', 'finance.payment_reject']);

        $status = $request->query('status');

        $paginator = $this->approvalsQuery()
            ->when(in_array($status, ['pending', 'awaiting_approval'], true), fn ($q) => $q->where('status', 'pending'))
            ->when(in_array($status, ['approved', 'rejected'], true), fn ($q) => $q->where('status', $status))
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator(
            $paginator,
            map: fn (SaleApproval $approval) => $this->presentApproval($approval),
            extra: ['summary' => $this->approvalsSummary()],
        );
    }

    private function approvalsQuery(): Builder
    {
        $businessId = TenantContext::businessId();

        return SaleApproval::query()
            ->with(['sale.branch', 'sale.user', 'sale.customer'])
            ->when(
                $businessId !== null,
                fn ($q) => $q->whereHas('sale', fn ($sale) => $sale->where('business_id', $businessId)),
            );
    }

    private function approvalsSummary(): array
    {
        $businessId = TenantContext::businessId();

        $base = fn () => DB::table('sale_approvals')
            ->join('sales', 'sales.id', '=', 'sale_approvals.sale_id')
            ->when($businessId !== null, fn ($q) => $q->where('sales.business_id', $businessId));

        $byStatus = $base()
            ->groupBy('sale_approvals.status')
            ->selectRaw('sale_approvals.status as status, COUNT(*) as total, COALESCE(SUM(sales.total), 0) as amount')
            ->get()
            ->keyBy('status');

        $stat = function (string $status, ?string $column = null, ?string $operator = null, ?string $bound = null) use ($base): array {
            $query = $base()->where('sale_approvals.status', $status);
            if ($column !== null && $operator !== null && $bound !== null) {
                $query->where('sale_approvals.'.$column, $operator, $bound);
            }
            $row = $query->selectRaw('COUNT(*) as total, COALESCE(SUM(sales.total), 0) as amount')->first();

            return ['count' => (int) ($row->total ?? 0), 'amount' => round((float) ($row->amount ?? 0), 2)];
        };

        $startOfToday = now()->startOfDay()->toDateTimeString();
        $overdueBefore = now()->subDay()->toDateTimeString();

        $overdue = $stat('pending', 'created_at', '<', $overdueBefore);
        $cleared = $stat('approved', 'decided_at', '>=', $startOfToday);
        $rejected = $stat('rejected', 'decided_at', '>=', $startOfToday);

        $oldestPending = $base()
            ->where('sale_approvals.status', 'pending')
            ->min('sale_approvals.created_at');

        return [
            'pending_count' => (int) ($byStatus['pending']->total ?? 0),
            'pending_amount' => round((float) ($byStatus['pending']->amount ?? 0), 2),
            'approved_count' => (int) ($byStatus['approved']->total ?? 0),
            'rejected_count' => (int) ($byStatus['rejected']->total ?? 0),
            'overdue_count' => $overdue['count'],
            'oldest_pending_at' => $oldestPending !== null ? Carbon::parse($oldestPending)->toIso8601String() : null,
            'cleared_today_count' => $cleared['count'],
            'cleared_today_amount' => $cleared['amount'],
            'rejected_today_count' => $rejected['count'],
            'rejected_today_amount' => $rejected['amount'],
        ];
    }

    public function decide(Request $request, int $approval)
    {
        $data = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'notes' => ['nullable', 'string', 'max:255'],
        ]);

        $this->authorize($request, [
            $data['decision'] === 'approved' ? 'finance.payment_approve' : 'finance.payment_reject',
        ]);

        $record = SaleApproval::query()->with(['sale.items', 'sale.customer.account'])->findOrFail($approval);

        if ($record->status !== 'pending') {
            throw new ApiException('invalid_state', 'This approval has already been decided.', 422);
        }

        $sale = $record->sale;

        if ($sale === null) {
            abort(404);
        }

        DB::transaction(function () use ($record, $sale, $data, $request) {
            if ($data['decision'] === 'approved') {
                $this->completeSale($sale, $request->user()->id);
            } else {
                app(\App\Services\SalePaymentService::class)->voidForSale($sale);
                \App\Models\CustomerSessionItem::query()
                    ->where('source_type', 'sale')
                    ->where('source_id', $sale->id)
                    ->delete();
                $sale->forceFill([
                    'status' => 'cancelled',
                    'payment_status' => 'cancelled',
                    'verification_status' => 'rejected',
                    'customer_session_id' => null,
                    'approval_state' => array_merge((array) $sale->approval_state, ['status' => 'rejected']),
                ])->save();
            }

            $record->forceFill([
                'status' => $data['decision'],
                'approver_id' => $request->user()->id,
                'notes' => $data['notes'] ?? $record->notes,
                'decided_at' => now(),
            ])->save();
        });

        AuditLog::record('finance.sale_approval_decided', 'sale_approval', $record->id, [
            'sale_id' => $sale->id,
            'decision' => $data['decision'],
        ]);

        $record->load(['sale.branch', 'sale.user', 'sale.customer']);

        return ApiResponse::success($this->presentApproval($record), 'Decision recorded.');
    }

    public function reconciliation(Request $request)
    {
        $this->authorize($request, ['finance.view', 'finance.reconcile']);

        $query = Payment::query();
        \App\Support\TenantContext::scopeToBranch($query, 'payments.branch_id');
        $paginator = $query
            ->with(['sale'])
            ->when($request->filled('status'), fn ($q) => $q->where('status', $request->query('status')))
            ->orderByDesc('id')
            ->paginate($this->perPage($request));

        return ApiResponse::paginator($paginator, map: fn (Payment $payment) => [
            'id' => $payment->id,
            'date' => $payment->created_at?->toIso8601String(),
            'reference' => $payment->reference,
            'description' => trim(($payment->sale?->reference ? 'Sale '.$payment->sale->reference : 'Payment').' · '.$payment->method),
            'amount' => (float) $payment->amount,
            'status' => $payment->status,
            'bank_reference' => $payment->bank_reference,
        ]);
    }

    public function receivables(Request $request)
    {
        $this->authorize($request, ['finance.view']);

        $outstanding = (float) CustomerAccount::query()->where('balance', '>', 0)->sum('balance');

        $overdue = (float) CustomerTransaction::query()
            ->where('debit', '>', 0)
            ->where('created_at', '<', now()->subDays(30))
            ->whereIn('customer_id', CustomerAccount::query()->where('balance', '>', 0)->pluck('customer_id'))
            ->sum('debit');

        return ApiResponse::success([
            'total' => round($outstanding, 2),
            'outstanding' => round($outstanding, 2),
            'overdue' => round(min($overdue, $outstanding), 2),
        ]);
    }

    public function payables(Request $request)
    {
        $this->authorize($request, ['finance.view']);

        $outstanding = (float) SupplierAccount::query()->where('balance', '>', 0)->sum('balance');

        $overdue = (float) SupplierInvoice::query()
            ->where('status', '!=', 'paid')
            ->whereNotNull('due_date')
            ->whereDate('due_date', '<', now()->toDateString())
            ->sum('amount');

        return ApiResponse::success([
            'total' => round($outstanding, 2),
            'outstanding' => round($outstanding, 2),
            'overdue' => round($overdue, 2),
        ]);
    }

    private function completeSale(Sale $sale, int $userId): void
    {
        $state = (array) $sale->approval_state;
        $method = $state['method'] ?? 'cash';

        $sale->loadMissing(['items', 'customer.account']);

        foreach ($sale->items as $item) {
            $quantity = (float) $item->quantity;
            $cost = $this->inventory->consumeFefo(
                (int) $sale->branch_id,
                (int) $item->product_id,
                $item->variant_id,
                $quantity,
                'out',
                (string) $sale->reference,
                $userId,
            );

            if ($quantity > 0) {
                $item->forceFill(['cost_price' => round($cost / $quantity, 2)])->save();
            }
        }

        $actor = \App\Models\User::query()->findOrFail($userId);
        app(\App\Services\SalePaymentService::class)->confirmForSale($sale, $actor, $method);

        $sale->forceFill([
            'status' => \App\Services\FinanceApprovalService::isFullGate() ? 'verified' : 'completed',
            'verification_status' => 'verified',
            'approval_state' => array_merge($state, ['status' => 'approved']),
        ])->save();
    }

    private function presentApproval(SaleApproval $approval): array
    {
        $sale = $approval->sale;
        $state = (array) ($sale->approval_state ?? []);

        return [
            'id' => $approval->id,
            'sale_reference' => $sale?->reference,
            'customer_name' => $sale?->customer?->name,
            'amount' => (float) ($sale->total ?? 0),
            'payment_method' => $state['method'] ?? 'credit',
            'bank_reference' => null,
            'match_result' => null,
            'branch_name' => $sale?->branch?->name,
            'sales_rep' => $sale?->user?->name ?? 'Staff',
            'status' => $approval->status,
            'kind' => $approval->kind,
            'reason' => $approval->reason,
            'notes' => $approval->notes,
            'created_at' => $approval->created_at?->toIso8601String(),
            'decided_at' => $approval->decided_at?->toIso8601String(),
        ];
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
