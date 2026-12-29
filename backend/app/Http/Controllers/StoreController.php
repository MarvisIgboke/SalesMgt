<?php

namespace App\Http\Controllers;

use App\Models\Store;
use App\Models\StoreReceipt;
use App\Models\StoreRequisition;
use App\Services\StoreService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class StoreController extends Controller
{
    public function __construct(private readonly StoreService $store)
    {
    }

    private function authorize(Request $request, string $permission): void
    {
        abort_unless($request->user()->can($permission), 403);
    }

    public function show(Request $request)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::success($this->store->overview($this->store->ensureStore()));
    }

    public function stock(Request $request)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::paginator(
            $this->store->stock($this->store->ensureStore(), $request->only(['search', 'low_only']), (int) $request->query('per_page', 15)),
            map: fn ($row) => $row->present(),
        );
    }

    public function receive(Request $request)
    {
        $this->authorize($request, 'store.manage');

        $data = $request->validate([
            'store_id' => ['nullable', 'integer', 'exists:stores,id'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'purchase_order_id' => ['nullable', 'integer', 'exists:purchase_orders,id'],
            'supplier_id' => ['nullable', 'integer', 'exists:suppliers,id'],
            'receipt_date' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['nullable', 'array'],
            'items.*.product_id' => ['required_with:items', 'integer', 'exists:products,id'],
            'items.*.variant_id' => ['nullable', 'integer'],
            'items.*.quantity' => ['required_with:items', 'numeric', 'min:0.01'],
            'items.*.unit_cost' => ['nullable', 'numeric', 'min:0'],
            'items.*.batch_number' => ['nullable', 'string', 'max:80'],
            'items.*.manufacturing_date' => ['nullable', 'date'],
            'items.*.expiry_date' => ['nullable', 'date'],
            'items.*.freshness_date' => ['nullable', 'date'],
        ]);

        if (isset($data['branch_id']) && ! $request->user()->hasBranchAccess((int) $data['branch_id'])) {
            abort(403, 'You do not have access to this branch.');
        }

        return ApiResponse::success(
            $this->store->receive($request->user(), $data)->present(true),
            'Goods received into the store.',
        );
    }

    public function receipts(Request $request)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::paginator(
            $this->store->receipts($this->store->ensureStore(), $request->only(['from', 'to']), (int) $request->query('per_page', 15)),
            map: fn (StoreReceipt $receipt) => $receipt->present(),
        );
    }

    public function requestStock(Request $request)
    {
        $this->authorize($request, 'store.request');

        $data = $request->validate([
            'store_id' => ['nullable', 'integer', 'exists:stores,id'],
            'branch_id' => ['nullable', 'integer', 'exists:branches,id'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.product_id' => ['required', 'integer', 'exists:products,id'],
            'items.*.variant_id' => ['nullable', 'integer'],
            'items.*.requested_qty' => ['required', 'numeric', 'min:0.01'],
            'items.*.notes' => ['nullable', 'string', 'max:255'],
        ]);

        return ApiResponse::success(
            $this->store->createRequisition($request->user(), $data)->present(true),
            'Stock request submitted.',
        );
    }

    public function requisitions(Request $request)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::paginator(
            $this->store->requisitions(
                $this->store->ensureStore(),
                $request->only(['status', 'branch_id', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn (StoreRequisition $requisition) => $requisition->present(),
        );
    }

    public function requisition(Request $request, int $requisition)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::success(
            StoreRequisition::query()->with(['branch', 'requester', 'approver', 'items'])->findOrFail($requisition)->present(true)
        );
    }

    public function approve(Request $request, int $requisition)
    {
        $this->authorize($request, 'store.approve');

        $data = $request->validate([
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.item_id' => ['required', 'integer'],
            'lines.*.approved_qty' => ['required', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->store->approveRequisition(
                $request->user(),
                StoreRequisition::query()->findOrFail($requisition),
                $data['lines'],
            )->present(true),
            'Request approved and stock issued to the branch.',
        );
    }

    public function reject(Request $request, int $requisition)
    {
        $this->authorize($request, 'store.approve');

        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);

        return ApiResponse::success(
            $this->store->rejectRequisition(
                $request->user(),
                StoreRequisition::query()->findOrFail($requisition),
                $data['reason'],
            )->present(),
            'Request rejected.',
        );
    }

    public function ledger(Request $request)
    {
        $this->authorize($request, 'store.view');

        return ApiResponse::paginator(
            $this->store->ledger(
                $this->store->ensureStore(),
                $request->only(['type', 'from', 'to']),
                (int) $request->query('per_page', 15),
            ),
            map: fn ($entry) => $entry->present(),
        );
    }

    public function eod(Request $request)
    {
        $this->authorize($request, 'store.view');

        $date = $request->filled('date') ? (string) $request->query('date') : now()->toDateString();

        return ApiResponse::success($this->store->eod($this->store->ensureStore(), $date));
    }
}
