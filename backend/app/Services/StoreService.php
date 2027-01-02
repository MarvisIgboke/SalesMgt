<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Notification;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Store;
use App\Models\StoreLedgerEntry;
use App\Models\StoreReceipt;
use App\Models\StoreReceiptItem;
use App\Models\StoreRequisition;
use App\Models\StoreRequisitionItem;
use App\Models\StoreStock;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class StoreService
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly VaultService $vaults,
    ) {
    }

    public function ensureStore(): Store
    {
        $store = Store::query()->where('is_active', true)->orderBy('id')->first();

        if ($store === null) {
            $store = Store::create([
                'business_id' => TenantContext::businessId(),
                'name' => 'Central Store',
                'code' => 'MAIN',
                'is_active' => true,
            ]);
        }

        return $store;
    }

    public function overview(Store $store): array
    {
        $stocks = StoreStock::query()->where('store_id', $store->id)->get();
        $pending = StoreRequisition::query()->where('store_id', $store->id)->where('status', 'pending')->count();

        return [
            'store' => [
                'id' => (int) $store->id,
                'name' => $store->name,
                'code' => $store->code,
            ],
            'skus' => $stocks->count(),
            'units' => round((float) $stocks->sum('quantity'), 2),
            'stock_value' => round((float) $stocks->sum(fn (StoreStock $row) => (float) $row->quantity * (float) $row->avg_cost), 2),
            'low_stock' => $stocks->filter(fn (StoreStock $row) => $row->present()['is_low'])->count(),
            'pending_requests' => $pending,
            'receipts_today' => (int) StoreReceipt::query()->where('store_id', $store->id)->whereDate('receipt_date', today())->count(),
            'issues_today' => (int) StoreRequisition::query()
                ->where('store_id', $store->id)
                ->whereDate('approved_at', today())
                ->whereIn('status', ['approved', 'partially_issued'])
                ->count(),
        ];
    }

    public function stock(Store $store, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return StoreStock::query()
            ->with(['product', 'variant'])
            ->where('store_id', $store->id)
            ->when(! empty($filters['search']), function ($q) use ($filters) {
                $term = '%'.$filters['search'].'%';
                $q->whereHas('product', fn ($q2) => $q2->where('name', 'like', $term)->orWhere('sku', 'like', $term));
            })
            ->when(! empty($filters['low_only']), fn ($q) => $q->where('quantity', '<=', 0))
            ->orderBy('product_id')
            ->paginate($perPage);
    }

    public function receive(User $user, array $data): StoreReceipt
    {
        $store = Store::query()->findOrFail((int) ($data['store_id'] ?? $this->ensureStore()->id));
        $items = $data['items'] ?? [];
        $supplierId = isset($data['supplier_id']) ? (int) $data['supplier_id'] : null;
        $orderId = isset($data['purchase_order_id']) ? (int) $data['purchase_order_id'] : null;
        $branchId = isset($data['branch_id']) ? (int) $data['branch_id']
            : (int) (TenantContext::branchId() ?? DB::table('branches')->where('business_id', TenantContext::businessId())->orderBy('id')->value('id') ?? 0);

        if ($orderId !== null) {
            $order = PurchaseOrder::query()->findOrFail($orderId);
            abort_unless(in_array($order->status, ['approved', 'completed', 'received', 'awaiting_store'], true), 422, 'Only an approved purchase order can be received.');
            if (StoreReceipt::query()->where('purchase_order_id', $orderId)->exists()) {
                throw new ApiException('ALREADY_RECEIVED', 'This purchase order has already been received into the store.', 422);
            }
            if ($order->supplier_id !== null) {
                $supplierId = (int) $order->supplier_id;
            }
            $branchId = (int) $order->branch_id;
            if ($items === []) {
                $items = $order->items->map(fn ($item) => [
                    'product_id' => $item->product_id,
                    'variant_id' => $item->variant_id,
                    'quantity' => (float) ($item->base_quantity ?? $item->quantity),
                    'unit_cost' => round((float) $item->unit_cost / max((float) ($item->conversion_factor ?? 1), 0.001), 2),
                    'batch_number' => $item->batch_number,
                    'manufacturing_date' => $item->manufacturing_date?->toDateString(),
                    'expiry_date' => $item->expiry_date?->toDateString(),
                    'freshness_date' => $item->freshness_date?->toDateString(),
                ])->all();
            }
        }

        if ($items === []) {
            throw new ApiException('NO_ITEMS', 'Add at least one received item.', 422);
        }

        return DB::transaction(function () use ($user, $store, $data, $items, $supplierId, $orderId, $branchId) {
            $receipt = StoreReceipt::create([
                'business_id' => TenantContext::businessId(),
                'store_id' => $store->id,
                'purchase_order_id' => $orderId,
                'supplier_id' => $supplierId,
                'reference' => ReferenceGenerator::make('GRN'),
                'receipt_date' => $data['receipt_date'] ?? now()->toDateString(),
                'notes' => $data['notes'] ?? null,
                'created_by' => $user->id,
            ]);

            foreach ($items as $item) {
                $productId = (int) $item['product_id'];
                $variantId = isset($item['variant_id']) && $item['variant_id'] !== null ? (int) $item['variant_id'] : null;
                $quantity = round((float) $item['quantity'], 2);
                $unitCost = round((float) ($item['unit_cost'] ?? 0), 2);

                if ($quantity <= 0) {
                    throw new ApiException('INVALID_QUANTITY', 'Received quantities must be greater than zero.', 422);
                }

                $expiry = ! empty($item['expiry_date']) ? Carbon::parse($item['expiry_date']) : null;
                $freshness = ! empty($item['freshness_date']) ? Carbon::parse($item['freshness_date']) : null;
                $manufacturing = ! empty($item['manufacturing_date']) ? Carbon::parse($item['manufacturing_date']) : null;

                $batch = $this->inventory->receive(
                    $branchId,
                    $productId,
                    $variantId,
                    $quantity,
                    $unitCost,
                    ! empty($item['batch_number']) ? (string) $item['batch_number'] : null,
                    $expiry,
                    $supplierId,
                    $receipt->reference,
                    $user->id,
                    'store',
                    $freshness,
                    $manufacturing,
                    false,
                );

                StoreReceiptItem::create([
                    'business_id' => TenantContext::businessId(),
                    'store_receipt_id' => $receipt->id,
                    'product_id' => $productId,
                    'variant_id' => $variantId,
                    'quantity' => $quantity,
                    'unit_cost' => $unitCost,
                    'line_total' => round($quantity * $unitCost, 2),
                    'batch_number' => $batch->batch_number,
                    'expiry_date' => $expiry,
                ]);

                $row = $this->stockRow($store, $productId, $variantId);
                $oldQty = (float) $row->quantity;
                $oldValue = $oldQty * (float) $row->avg_cost;
                $newQty = $oldQty + $quantity;
                $row->quantity = round($newQty, 2);
                $row->avg_cost = $newQty > 0 ? round(($oldValue + $quantity * $unitCost) / $newQty, 2) : $unitCost;
                $row->save();

                $this->postLedger($store, 'receipt_in', $quantity, $newQty, $receipt->reference,
                    'Goods received', ['product_id' => $productId, 'variant_id' => $variantId, 'store_receipt_id' => $receipt->id], $user);
            }

            AuditLog::record('store.receipt_created', 'store_receipt', $receipt->id, [
                'reference' => $receipt->reference,
            ]);
            $this->notifyRole('store.approve', 'store.goods_received', 'Goods received into store',
                sprintf('%s received goods into %s.', $user->name, $store->name),
                ['store_receipt_id' => $receipt->id], $user->id);

            return $receipt->load('items');
        });
    }

    public function createRequisition(User $user, array $data): StoreRequisition
    {
        $store = Store::query()->findOrFail((int) ($data['store_id'] ?? $this->ensureStore()->id));
        $branchId = (int) ($data['branch_id'] ?? ($user->branch_ids[0] ?? 0));
        if ($branchId === 0) {
            throw new ApiException('BRANCH_REQUIRED', 'Select a branch for this request.', 422);
        }
        Branch::query()->findOrFail($branchId);

        $items = $data['items'] ?? [];
        if ($items === []) {
            throw new ApiException('NO_ITEMS', 'Add at least one requested item.', 422);
        }

        return DB::transaction(function () use ($user, $store, $branchId, $data, $items) {
            $requisition = StoreRequisition::create([
                'business_id' => TenantContext::businessId(),
                'store_id' => $store->id,
                'branch_id' => $branchId,
                'reference' => ReferenceGenerator::make('REQ'),
                'status' => 'pending',
                'requested_by' => $user->id,
                'notes' => $data['notes'] ?? null,
            ]);

            foreach ($items as $item) {
                $productId = (int) $item['product_id'];
                Product::query()->findOrFail($productId);
                $quantity = round((float) $item['requested_qty'], 2);
                if ($quantity <= 0) {
                    throw new ApiException('INVALID_QUANTITY', 'Requested quantities must be greater than zero.', 422);
                }

                $stock = $this->stockRow($store, $productId, isset($item['variant_id']) ? (int) $item['variant_id'] : null);

                StoreRequisitionItem::create([
                    'business_id' => TenantContext::businessId(),
                    'store_requisition_id' => $requisition->id,
                    'product_id' => $productId,
                    'variant_id' => isset($item['variant_id']) && $item['variant_id'] !== null ? (int) $item['variant_id'] : null,
                    'requested_qty' => $quantity,
                    'approved_qty' => 0,
                    'issued_qty' => 0,
                    'unit_cost' => (float) $stock->avg_cost,
                    'notes' => $item['notes'] ?? null,
                ]);
            }

            AuditLog::record('store.requisition_created', 'store_requisition', $requisition->id, [
                'reference' => $requisition->reference,
            ]);
            $this->notifyRole('store.approve', 'store.request_pending', 'Stock request pending',
                sprintf('%s requested stock for %s.', $user->name, $requisition->branch?->name ?? 'a branch'),
                ['store_requisition_id' => $requisition->id], $user->id);

            return $requisition->load('items');
        });
    }

    /** Approve (and immediately issue) a request. Partial quantities create a backorder. */
    public function approveRequisition(User $user, StoreRequisition $requisition, array $lines): StoreRequisition
    {
        if ($requisition->status !== 'pending') {
            throw new ApiException('REQUEST_NOT_PENDING', 'Only a pending request can be approved.', 422);
        }

        return DB::transaction(function () use ($user, $requisition, $lines) {
            $requisition = StoreRequisition::query()->whereKey($requisition->id)->lockForUpdate()->firstOrFail();
            $byItemId = collect($lines)->keyBy('item_id');
            $any = false;
            $all = true;

            foreach ($requisition->items as $item) {
                $approved = round((float) ($byItemId->get($item->id)['approved_qty'] ?? 0), 2);
                if ($approved < 0) {
                    throw new ApiException('INVALID_QUANTITY', 'Approved quantities cannot be negative.', 422);
                }
                if ($approved > (float) $item->requested_qty + 0.001) {
                    throw new ApiException('OVER_APPROVAL', 'Approved quantity exceeds the requested quantity.', 422);
                }

                $stock = $this->stockRow($requisition->store, (int) $item->product_id, $item->variant_id === null ? null : (int) $item->variant_id);
                if ($approved > (float) $stock->quantity + 0.001) {
                    throw new ApiException('INSUFFICIENT_STORE_STOCK', 'Not enough stock in the store to approve this request.', 422);
                }

                $item->approved_qty = $approved;
                $item->issued_qty = $approved;
                $item->save();

                if ($approved > 0) {
                    $any = true;
                    $newQty = round((float) $stock->quantity - $approved, 2);
                    $stock->quantity = $newQty;
                    $stock->save();

                    $this->postLedger($requisition->store, 'issue_out', -$approved, $newQty, $requisition->reference,
                        'Issued to '.$requisition->branch?->name,
                        [
                            'product_id' => (int) $item->product_id,
                            'variant_id' => $item->variant_id === null ? null : (int) $item->variant_id,
                            'branch_id' => (int) $requisition->branch_id,
                            'store_requisition_id' => $requisition->id,
                        ], $user);

                    // Move the exact batches from the Store vault into the POS/SALE vault.
                    $this->vaults->issueStoreToPos(
                        (int) $requisition->branch_id,
                        (int) $item->product_id,
                        $item->variant_id === null ? null : (int) $item->variant_id,
                        $approved,
                        $requisition->reference,
                        (int) $user->id,
                    );

                    // Keep the branch-level POS balance in sync (vault transactions already recorded).
                    $this->inventory->move(
                        (int) $requisition->branch_id,
                        (int) $item->product_id,
                        $item->variant_id === null ? null : (int) $item->variant_id,
                        $approved,
                        'store_issue',
                        'Store issue '.$requisition->reference,
                        $requisition->reference,
                        null,
                        $user->id,
                        'pos_sale',
                        false,
                    );
                }
                if ($approved < (float) $item->requested_qty - 0.001) {
                    $all = false;
                }
            }

            if (! $any) {
                throw new ApiException('NOTHING_APPROVED', 'Approve at least one item.', 422);
            }

            $requisition->forceFill([
                'status' => $all ? 'issued' : 'partially_issued',
                'approved_by' => $user->id,
                'approved_at' => now(),
            ])->save();

            AuditLog::record('store.requisition_approved', 'store_requisition', $requisition->id, [
                'reference' => $requisition->reference, 'status' => $requisition->status,
            ]);
            if ($requisition->requested_by !== null) {
                Notification::notify(
                    (int) $requisition->requested_by,
                    'store.request_approved',
                    'Stock request approved',
                    sprintf('Your request %s was %s.', $requisition->reference, $requisition->status),
                    ['store_requisition_id' => $requisition->id],
                    (int) $requisition->branch_id,
                );
            }

            return $requisition->fresh('items');
        });
    }

    public function rejectRequisition(User $user, StoreRequisition $requisition, string $reason): StoreRequisition
    {
        if ($requisition->status !== 'pending') {
            throw new ApiException('REQUEST_NOT_PENDING', 'Only a pending request can be rejected.', 422);
        }

        $requisition->forceFill([
            'status' => 'rejected',
            'approved_by' => $user->id,
            'approved_at' => now(),
            'notes' => trim(($requisition->notes ?? '').' [Rejected: '.$reason.']'),
        ])->save();

        AuditLog::record('store.requisition_rejected', 'store_requisition', $requisition->id, ['reason' => $reason]);

        return $requisition->fresh();
    }

    public function requisitions(Store $store, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = StoreRequisition::query()
            ->with(['branch', 'requester', 'items'])
            ->where('store_id', $store->id)
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['branch_id']), fn ($q) => $q->where('branch_id', (int) $filters['branch_id']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('created_at', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('created_at', '<=', $filters['to']));

        \App\Support\TenantContext::scopeToBranch($query);

        return $query->orderByDesc('id')->paginate($perPage);
    }

    public function receipts(Store $store, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        return StoreReceipt::query()
            ->with(['supplier', 'purchaseOrder'])
            ->where('store_id', $store->id)
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('receipt_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('receipt_date', '<=', $filters['to']))
            ->orderByDesc('receipt_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    public function ledger(Store $store, array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = StoreLedgerEntry::query()
            ->with('product')
            ->where('store_id', $store->id)
            ->when(! empty($filters['type']), fn ($q) => $q->where('type', $filters['type']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('entry_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('entry_date', '<=', $filters['to']));

        \App\Support\TenantContext::scopeToBranch($query);

        return $query->orderByDesc('entry_date')->orderByDesc('id')->paginate($perPage);
    }

    public function eod(Store $store, string $date): array
    {
        $day = Carbon::parse($date)->startOfDay();
        $entriesQuery = StoreLedgerEntry::query()->where('store_id', $store->id)->whereDate('entry_date', $date);
        \App\Support\TenantContext::scopeToBranch($entriesQuery);
        $entries = $entriesQuery->orderBy('id')->get();

        $receipts = StoreReceipt::query()->where('store_id', $store->id)->whereDate('receipt_date', $date)->get();
        $requestsQuery = StoreRequisition::query()->where('store_id', $store->id)->whereDate('created_at', $date);
        \App\Support\TenantContext::scopeToBranch($requestsQuery);
        $requests = $requestsQuery->get();
        $issuedQuery = StoreRequisition::query()->where('store_id', $store->id)->whereDate('approved_at', $date);
        \App\Support\TenantContext::scopeToBranch($issuedQuery);
        $issued = $issuedQuery->get();
        $stocks = StoreStock::query()->where('store_id', $store->id)->get();

        return [
            'document_name' => 'Store End of Day Report',
            'reference' => 'SEOD-'.$date.'-'.$store->id,
            'business_name' => $store->business?->name,
            'business_address' => $store->business?->address,
            'branch_name' => $store->name,
            'report_date' => $date,
            'sections' => [
                [
                    'title' => 'Headline',
                    'kpis' => [
                        ['label' => 'Goods received', 'value' => round((float) $entries->where('type', 'receipt_in')->sum('quantity'), 2)],
                        ['label' => 'Units issued', 'value' => round(abs((float) $entries->where('type', 'issue_out')->sum('quantity')), 2)],
                        ['label' => 'Receipts', 'value' => $receipts->count()],
                        ['label' => 'Requests raised', 'value' => $requests->count()],
                        ['label' => 'Requests issued', 'value' => $issued->count()],
                        ['label' => 'Stock value', 'value' => round((float) $stocks->sum(fn (StoreStock $row) => (float) $row->quantity * (float) $row->avg_cost), 2)],
                    ],
                    'columns' => [], 'rows' => [],
                ],
                [
                    'title' => 'Stock Movements',
                    'kpis' => [],
                    'columns' => ['Reference', 'Type', 'Product', 'Quantity', 'Balance', 'Branch'],
                    'rows' => $entries->map(fn (StoreLedgerEntry $entry) => [
                        'Reference' => $entry->reference ?? '—',
                        'Type' => $entry->type,
                        'Product' => $entry->product?->name ?? '—',
                        'Quantity' => (float) $entry->quantity,
                        'Balance' => (float) $entry->balance_after,
                        'Branch' => $entry->branch?->name ?? '—',
                    ])->all(),
                ],
                [
                    'title' => 'Requests',
                    'kpis' => [],
                    'columns' => ['Reference', 'Branch', 'Status', 'Requested', 'Issued'],
                    'rows' => $requests->map(fn (StoreRequisition $row) => [
                        'Reference' => $row->reference,
                        'Branch' => $row->branch?->name ?? '—',
                        'Status' => $row->status,
                        'Requested' => round((float) $row->items()->sum('requested_qty'), 2),
                        'Issued' => round((float) $row->items()->sum('issued_qty'), 2),
                    ])->all(),
                ],
            ],
        ];
    }

    private function stockRow(Store $store, int $productId, ?int $variantId): StoreStock
    {
        $query = StoreStock::query()->where('store_id', $store->id)->where('product_id', $productId);
        if ($variantId === null) {
            $query->whereNull('variant_id');
        } else {
            $query->where('variant_id', $variantId);
        }

        return $query->first() ?? StoreStock::create([
            'business_id' => TenantContext::businessId(),
            'store_id' => $store->id,
            'product_id' => $productId,
            'variant_id' => $variantId,
            'quantity' => 0,
            'avg_cost' => 0,
        ]);
    }

    private function postLedger(
        Store $store,
        string $type,
        float $quantity,
        float $balanceAfter,
        string $reference,
        string $description,
        array $links,
        User $user,
    ): StoreLedgerEntry {
        return StoreLedgerEntry::create(array_merge([
            'business_id' => TenantContext::businessId(),
            'store_id' => $store->id,
            'entry_date' => now()->toDateString(),
            'type' => $type,
            'quantity' => round($quantity, 2),
            'balance_after' => round($balanceAfter, 2),
            'reference' => $reference,
            'description' => $description,
            'created_by' => $user->id,
        ], $links));
    }

    private function notifyRole(string $permission, string $type, string $title, string $body, array $data, int $excludeUserId): void
    {
        User::query()->where('is_active', true)->where('business_id', \App\Support\TenantContext::businessId())->whereKeyNot($excludeUserId)->get()
            ->filter(fn (User $user) => $user->can($permission))
            ->each(fn (User $user) => Notification::notify((int) $user->id, $type, $title, $body, $data));
    }
}
