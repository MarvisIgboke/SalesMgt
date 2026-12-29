<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\GoodsReceipt;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderEvidence;
use App\Models\Supplier;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class PurchaseOrderWorkflowService
{
    public function __construct(
        private readonly InventoryService $inventory,
        private readonly StoreService $store,
        private readonly BatchNumberGenerator $batchNumbers,
    ) {
    }

    public function submit(User $user, array $data, array $files = []): PurchaseOrder
    {
        return DB::transaction(function () use ($user, $data, $files) {
            $products = Product::query()
                ->whereIn('id', collect($data['items'])->pluck('product_id')->unique()->all())
                ->get()
                ->keyBy('id');

            $total = 0.0;
            $lines = [];
            foreach ($data['items'] as $item) {
                $product = $products->get((int) $item['product_id']);
                if ($product === null) {
                    continue;
                }
                $productUnit = $this->resolveProductUnit($product, $item['product_unit_id'] ?? $item['unit_name'] ?? null);
                $factor = $productUnit === null ? 1.0 : (float) $productUnit->conversion_factor;
                $unitName = $productUnit?->name ?? $product->unit?->name ?? 'Piece';
                $defaultUnitCost = $productUnit?->cost_price !== null
                    ? (float) $productUnit->cost_price
                    : round((float) $product->cost_price * $factor, 2);
                $unitCost = isset($item['unit_cost']) ? (float) $item['unit_cost'] : $defaultUnitCost;
                $quantity = (float) $item['quantity'];
                $baseQuantity = round($quantity * $factor, 3);
                $total += round($unitCost * $quantity, 2);
                $manufacturing = ! empty($item['manufacturing_date']) ? Carbon::parse($item['manufacturing_date']) : null;
                $expiry = ! empty($item['expiry_date'])
                    ? Carbon::parse($item['expiry_date'])
                    : ($product?->requires_expiry && $product->expiry_date !== null ? $product->expiry_date : null);
                $freshness = ! empty($item['freshness_date'])
                    ? Carbon::parse($item['freshness_date'])
                    : ($product !== null && $product->freshness_days !== null
                        ? ($manufacturing ?? now())->copy()->addDays((int) $product->freshness_days)
                        : null);
                $lines[] = [
                    'product_id' => (int) $item['product_id'],
                    'variant_id' => isset($item['variant_id']) ? (int) $item['variant_id'] : null,
                    'quantity' => $quantity,
                    'unit_cost' => $unitCost,
                    'unit_name' => $unitName,
                    'conversion_factor' => $factor,
                    'base_quantity' => $baseQuantity,
                    'batch_number' => $this->batchNumbers->next(),
                    'manufacturing_date' => $manufacturing,
                    'expiry_date' => $expiry,
                    'freshness_date' => $freshness,
                ];
            }

            if ($lines === []) {
                throw new ApiException('NO_VALID_ITEMS', 'No valid products were supplied.', 422);
            }

            $order = PurchaseOrder::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => (int) $data['branch_id'],
                'reference' => $data['reference'] ?? \App\Support\ReferenceGenerator::make('PO'),
                'supplier_id' => isset($data['supplier_id']) ? (int) $data['supplier_id'] : null,
                'status' => 'pending_approval',
                'destination' => $this->normalizeDestination($data['destination'] ?? null),
                'expected_at' => $data['expected_at'] ?? null,
                'total' => round($total, 2),
                'notes' => $data['notes'] ?? null,
                'created_by' => $user->id,
            ]);

            foreach ($lines as $line) {
                $order->items()->create($line);
            }

            $this->attachEvidences($user, $order, $files);

            AuditLog::record('purchasing.order_submitted', 'purchase_order', (int) $order->id, [
                'reference' => $order->reference,
                'total' => (float) $order->total,
            ]);

            return $order->load(['supplier', 'branch', 'creator', 'items.product', 'evidences']);
        });
    }

    /** Map the three-vault destination choice to the persisted PO destination. */
    private function normalizeDestination(mixed $destination): ?string
    {
        if ($destination === 'pos_sale') {
            return 'direct';
        }

        return in_array($destination, ['direct', 'store'], true) ? (string) $destination : null;
    }

    /** Approve a PO and immediately apply the chosen destination. */
    public function approve(User $user, PurchaseOrder $order, string $destination, ?string $notes = null): PurchaseOrder
    {
        if (! in_array($order->status, ['pending_approval', 'draft'], true)) {
            throw new ApiException('ORDER_NOT_APPROVABLE', 'Only a pending purchase order can be approved.', 422);
        }
        $destination = $this->normalizeDestination($destination);
        if ($destination === null) {
            throw new ApiException('INVALID_DESTINATION', 'Choose the POS / SALE Vault or Store Vault.', 422);
        }

        return DB::transaction(function () use ($user, $order, $destination, $notes) {
            $order = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            if (! in_array($order->status, ['pending_approval', 'draft'], true)) {
                throw new ApiException('ORDER_NOT_APPROVABLE', 'Only a pending purchase order can be approved.', 422);
            }
            $order->loadMissing('items');

            if ($destination === 'direct') {
                $this->receiveDirect($order, $user->id);
                $status = 'completed';
            } else {
                $status = 'awaiting_store';
            }

            $order->forceFill([
                'status' => $status,
                'destination' => $destination,
                'approved_by' => $user->id,
                'approved_at' => now(),
                'decision_notes' => $notes,
            ])->save();

            AuditLog::record('purchasing.order_approved', 'purchase_order', (int) $order->id, [
                'reference' => $order->reference,
                'destination' => $destination,
            ]);

            return $order->fresh(['supplier', 'branch', 'creator', 'approver', 'items.product', 'evidences']);
        });
    }

    /** Central store approval of a store-bound PO. */
    public function approveStore(User $user, PurchaseOrder $order, ?string $notes = null): PurchaseOrder
    {
        if ($order->status !== 'awaiting_store' || $order->destination !== 'store') {
            throw new ApiException('ORDER_NOT_AWAITING_STORE', 'This order is not awaiting store approval.', 422);
        }

        return DB::transaction(function () use ($user, $order, $notes) {
            $order = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->status !== 'awaiting_store' || $order->destination !== 'store') {
                throw new ApiException('ORDER_NOT_AWAITING_STORE', 'This order is not awaiting store approval.', 422);
            }
            $this->store->receive($user, [
                'purchase_order_id' => (int) $order->id,
                'notes' => $notes ?? ' store receipt for '.$order->reference,
            ]);

            $order->forceFill([
                'status' => 'store_received',
                'store_approved_by' => $user->id,
                'store_approved_at' => now(),
                'decision_notes' => $notes,
            ])->save();

            AuditLog::record('purchasing.order_store_received', 'purchase_order', (int) $order->id, [
                'reference' => $order->reference,
            ]);

            return $order->fresh(['supplier', 'branch', 'creator', 'approver', 'storeApprover', 'items.product', 'evidences']);
        });
    }

    /** @param array<int, UploadedFile> $files */
    public function attachEvidences(User $user, PurchaseOrder $order, array $files): PurchaseOrder
    {
        $existing = $order->evidences()->count();
        if ($existing + count($files) > 5) {
            throw new ApiException('TOO_MANY_EVIDENCES', 'A purchase order can have at most 5 evidence images.', 422);
        }

        foreach ($files as $file) {
            $path = '/storage/'.$file->store('purchase-evidence', 'public');
            $order->evidences()->create([
                'business_id' => TenantContext::businessId(),
                'path' => $path,
                'original_name' => $file->getClientOriginalName(),
                'created_by' => $user->id,
            ]);
        }

        return $order->load('evidences');
    }

    /** @return array{imported: int, failed: int, errors: array<int, string>} */
    public function import(User $user, UploadedFile $file, ?int $defaultBranchId = null): array
    {
        $rows = $this->readRows($file);
        if ($rows === []) {
            throw new ApiException('EMPTY_IMPORT_FILE', 'The file contains no rows.', 422);
        }

        $headers = array_shift($rows);
        $keys = array_map(fn ($header) => $this->normalizeHeader((string) $header), $headers);
        if (! in_array('product', $keys, true)) {
            throw new ApiException('IMPORT_HEADER_MISSING', 'The file must have a "product" column.', 422);
        }

        $groups = [];
        $line = 1;
        foreach ($rows as $row) {
            $line += 1;
            $values = array_values($row);
            if (array_filter($values) === []) {
                continue;
            }
            $record = [];
            foreach ($keys as $index => $key) {
                if ($key !== '') {
                    $record[$key] = trim((string) ($values[$index] ?? ''));
                }
            }
            $record['__line'] = $line;
            $groupKey = $record['reference'] ?? ('row-'.$line);
            $groups[$groupKey][] = $record;
        }

        $imported = 0;
        $failed = 0;
        $errors = [];

        foreach ($groups as $groupKey => $records) {
            try {
                $first = $records[0];
                $items = [];
                foreach ($records as $record) {
                    $rawQuantity = trim((string) ($record['quantity'] ?? ''));
                    // Pre-filled templates include every product; blank or zero quantity means "do not order".
                    $quantity = (float) str_replace(',', '', $rawQuantity);
                    if ($quantity <= 0) {
                        continue;
                    }
                    $product = $this->resolveProduct($record['product'] ?? '');
                    $items[] = [
                        'product_id' => (int) $product->id,
                        'quantity' => $quantity,
                        'unit_name' => $record['unit'] ?? null,
                        'unit_cost' => isset($record['unit_cost'])
                            ? (float) str_replace(',', '', $record['unit_cost'])
                            : null,
                        'manufacturing_date' => $record['manufacturing_date'] ?? null,
                        'expiry_date' => $record['expiry_date'] ?? null,
                        'freshness_date' => $record['freshness_date'] ?? null,
                    ];
                }

                if ($items === []) {
                    continue;
                }

                $branchId = $this->resolveBranch($first['branch'] ?? '', $defaultBranchId);
                $supplierId = $this->resolveSupplier($first['supplier'] ?? '');

                $this->submit($user, [
                    'branch_id' => $branchId,
                    'supplier_id' => $supplierId,
                    'reference' => null,
                    'expected_at' => isset($first['expected_at']) && $first['expected_at'] !== ''
                        ? Carbon::parse($first['expected_at'])->toDateString()
                        : null,
                    'notes' => $first['notes'] ?? null,
                    'items' => $items,
                ], []);

                $imported += 1;
            } catch (\Throwable $exception) {
                $failed += 1;
                $errors[] = sprintf('PO %s: %s', $groupKey, $exception->getMessage());
            }
        }

        if ($imported === 0 && $failed === 0) {
            throw new ApiException('NO_QUANTITIES', 'Enter a quantity for at least one product.', 422);
        }

        return ['imported' => $imported, 'failed' => $failed, 'errors' => array_slice($errors, 0, 20)];
    }

    private function receiveDirect(PurchaseOrder $order, int $userId): void
    {
        $receipt = GoodsReceipt::create([
            'business_id' => TenantContext::businessId(),
            'branch_id' => $order->branch_id,
            'reference' => \App\Support\ReferenceGenerator::make('GRN'),
            'purchase_order_id' => (int) $order->id,
            'supplier_id' => $order->supplier_id,
            'notes' => 'Immediate receipt from '.$order->reference,
            'created_by' => $userId,
        ]);

        foreach ($order->items as $item) {
            $baseQty = (float) ($item->base_quantity ?? $item->quantity);
            $baseCost = round((float) $item->unit_cost / max((float) ($item->conversion_factor ?? 1), 0.001), 2);
            $receipt->items()->create([
                'product_id' => $item->product_id,
                'variant_id' => $item->variant_id,
                'quantity' => $baseQty,
                'cost_price' => $baseCost,
                'batch_number' => $item->batch_number,
                'expiry_date' => $item->expiry_date,
            ]);

            $this->inventory->receive(
                (int) $order->branch_id,
                (int) $item->product_id,
                $item->variant_id,
                $baseQty,
                $baseCost,
                $item->batch_number,
                $item->expiry_date,
                $order->supplier_id,
                $receipt->reference,
                $userId,
                'pos_sale',
                $item->freshness_date,
                $item->manufacturing_date,
            );
        }
    }

    private function resolveProductUnit(Product $product, mixed $selector): ?\App\Models\ProductUnit
    {
        if ($selector === null || $selector === '') {
            return null;
        }

        $query = \App\Models\ProductUnit::query()->where('product_id', $product->id)->where('is_active', true);
        if (is_numeric($selector)) {
            return $query->whereKey((int) $selector)->first();
        }

        return $query->whereRaw('LOWER(name) = ?', [strtolower(trim((string) $selector))])->first();
    }

    /** @return array<int, array<int, string>> */
    private function readRows(UploadedFile $file): array
    {
        $extension = strtolower($file->getClientOriginalExtension());
        if (in_array($extension, ['xlsx', 'xlsm'], true)) {
            return app(ProductImportService::class)->parseXlsxPublic($file);
        }

        $handle = fopen($file->getRealPath(), 'r');
        if ($handle === false) {
            throw new ApiException('CSV_READ_FAILED', 'Could not read the CSV file.', 422);
        }
        $delimiter = str_contains((string) fgets($handle), ';') ? ';' : ',';
        rewind($handle);
        $rows = [];
        while (($row = fgetcsv($handle, 4096, $delimiter)) !== false) {
            $rows[] = array_map(fn ($cell) => is_string($cell) ? trim($cell) : '', $row);
        }
        fclose($handle);

        return $rows;
    }

    private function normalizeHeader(string $header): string
    {
        $key = str_replace(['_', '-', '  '], ' ', strtolower(trim($header)));
        $key = preg_replace('/\s+/', ' ', $key) ?? $key;

        return [
            'product name' => 'product', 'item' => 'product', 'sku' => 'product',
            'qty' => 'quantity', 'unit cost' => 'unit_cost', 'cost' => 'unit_cost',
            'branch name' => 'branch', 'supplier name' => 'supplier',
            'expected date' => 'expected_at', 'po reference' => 'reference',
        ][$key] ?? str_replace(' ', '_', $key);
    }

    private function resolveProduct(string $value): Product
    {
        $product = Product::query()
            ->where('sku', $value)
            ->orWhere('name', $value)
            ->first();
        if ($product === null) {
            throw new ApiException('PRODUCT_NOT_FOUND', sprintf('Product "%s" was not found.', $value));
        }

        return $product;
    }

    private function resolveBranch(string $value, ?int $default): int
    {
        if ($value === '' && $default !== null) {
            return $default;
        }
        if ($value === '') {
            throw new ApiException('BRANCH_REQUIRED', 'A branch is required.');
        }
        if (ctype_digit($value) && Branch::query()->whereKey((int) $value)->exists()) {
            return (int) $value;
        }
        $branch = Branch::query()->where('name', $value)->first();
        if ($branch === null) {
            throw new ApiException('BRANCH_NOT_FOUND', sprintf('Branch "%s" was not found.', $value));
        }

        return (int) $branch->id;
    }

    private function resolveSupplier(string $value): ?int
    {
        if ($value === '') {
            return null;
        }
        if (ctype_digit($value)) {
            return (int) $value;
        }
        $supplier = Supplier::query()->where('name', $value)->first();

        return $supplier?->id;
    }
}
