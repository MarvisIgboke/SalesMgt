<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\CustomerInvoice;
use App\Models\CustomerInvoiceItem;
use App\Models\CustomerReceipt;
use App\Models\Notification;
use App\Models\Sale;
use App\Models\User;
use App\Support\ReferenceGenerator;
use App\Support\TenantContext;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

class CustomerInvoiceService
{
    public function list(array $filters, int $perPage = 15): LengthAwarePaginator
    {
        $query = CustomerInvoice::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->with(['customer', 'session', 'items'])
            ->when(! empty($filters['customer_id']), fn ($q) => $q->where('customer_id', (int) $filters['customer_id']))
            ->when(! empty($filters['status']), fn ($q) => $q->where('status', $filters['status']))
            ->when(! empty($filters['from']), fn ($q) => $q->whereDate('issue_date', '>=', $filters['from']))
            ->when(! empty($filters['to']), fn ($q) => $q->whereDate('issue_date', '<=', $filters['to']))
            ->orderByDesc('issue_date')
            ->orderByDesc('id')
            ->paginate($perPage);
    }

    /** Credit sales that can still be placed on a new invoice. */
    public function eligibleCredits(Customer $customer): array
    {
        $invoicedIds = CustomerInvoiceItem::query()
            ->where('source_type', 'sale')
            ->whereHas('invoice', fn ($q) => $q->whereNotIn('status', ['voided']))
            ->pluck('source_id')
            ->all();

        $query = Sale::query();
        TenantContext::scopeToBranch($query);

        return $query
            ->where('customer_id', $customer->id)
            ->where('payment_status', 'credit')
            ->whereIn('status', ['completed', 'verified'])
            ->where(function ($q) {
                $q->where('requires_approval', false)
                    ->orWhereIn('verification_status', ['verified', 'approved']);
            })
            ->whereNotIn('id', $invoicedIds)
            ->orderByDesc('created_at')
            ->get()
            ->map(fn (Sale $sale) => [
                'id' => (int) $sale->id,
                'reference' => $sale->reference,
                'date' => $sale->created_at?->toDateString(),
                'description' => 'Credit sale · '.$sale->reference,
                'amount' => (float) $sale->total,
                'currency' => $sale->currency,
                'payment_status' => $sale->payment_status,
            ])->all();
    }

    public function issue(User $user, array $data): CustomerInvoice
    {
        $customer = Customer::query()->findOrFail((int) $data['customer_id']);
        $items = $data['items'] ?? [];
        if ($items === []) {
            throw new ApiException('NO_ITEMS', 'Select at least one credit item.', 422);
        }

        $sessionId = isset($data['customer_session_id']) ? (int) $data['customer_session_id'] : null;

        return DB::transaction(function () use ($user, $customer, $data, $items, $sessionId) {
            $eligible = collect($this->eligibleCredits($customer))->keyBy('id');
            $total = 0.0;
            $lines = [];

            foreach ($items as $item) {
                $saleId = (int) ($item['source_id'] ?? 0);
                if (! $eligible->has($saleId) && (($item['source_type'] ?? 'sale') !== 'manual_charge')) {
                    throw new ApiException('ITEM_NOT_ELIGIBLE', 'A selected credit item is not available for invoicing.', 422);
                }

                if (($item['source_type'] ?? 'sale') === 'manual_charge') {
                    $lines[] = [
                        'source_type' => 'manual_charge',
                        'source_id' => (int) $item['source_id'],
                        'description' => (string) ($item['description'] ?? 'Manual charge'),
                        'quantity' => 1,
                        'unit_price' => (float) $item['amount'],
                        'line_total' => (float) $item['amount'],
                        'currency' => $data['currency'] ?? null,
                    ];
                    $total += (float) $item['amount'];
                    continue;
                }

                $credit = $eligible->get($saleId);
                $lines[] = [
                    'source_type' => 'sale',
                    'source_id' => $saleId,
                    'description' => $credit['description'],
                    'quantity' => 1,
                    'unit_price' => (float) $credit['amount'],
                    'line_total' => (float) $credit['amount'],
                    'currency' => $credit['currency'] ?? null,
                ];
                $total += (float) $credit['amount'];
            }

            $dueDate = isset($data['due_date']) && $data['due_date'] !== ''
                ? $data['due_date']
                : ($customer->default_invoice_due_days > 0
                    ? now()->addDays((int) $customer->default_invoice_due_days)->toDateString()
                    : null);

            $invoice = CustomerInvoice::create([
                'business_id' => TenantContext::businessId(),
                'branch_id' => TenantContext::branchId(),
                'customer_id' => $customer->id,
                'customer_session_id' => $sessionId,
                'reference' => ReferenceGenerator::make('INV'),
                'type' => 'credit',
                'status' => ($data['draft'] ?? false) ? 'draft' : 'issued',
                'issue_date' => now()->toDateString(),
                'due_date' => $dueDate,
                'subtotal' => round($total, 2),
                'discount_total' => 0,
                'tax_total' => 0,
                'total' => round($total, 2),
                'amount_paid' => 0,
                'balance_due' => round($total, 2),
                'currency' => $data['currency'] ?? $lines[0]['currency'] ?? null,
                'notes' => $data['notes'] ?? null,
                'issued_by' => $user->id,
            ]);

            foreach ($lines as $lineNo => $line) {
                CustomerInvoiceItem::create(array_merge($line, [
                    'business_id' => TenantContext::businessId(),
                    'customer_invoice_id' => $invoice->id,
                    'line_no' => $lineNo + 1,
                ]));
            }

            AuditLog::record('customer_invoice.issued', 'customer_invoice', $invoice->id, [
                'reference' => $invoice->reference, 'total' => $invoice->total,
            ]);
            if ($invoice->status === 'issued') {
                $this->notifyAdmins(
                    'customer.invoice_issued',
                    'Customer invoice issued',
                    sprintf('%s issued invoice %s for %s.', $user->name, $invoice->reference, $customer->name),
                    ['customer_invoice_id' => $invoice->id, 'reference' => $invoice->reference],
                    $invoice->branch_id,
                );
            }

            return $invoice->load(['customer', 'items']);
        });
    }

    public function void(User $user, CustomerInvoice $invoice, string $reason): CustomerInvoice
    {
        if (! in_array($invoice->status, ['draft', 'issued', 'partially_paid'], true)) {
            throw new ApiException('INVOICE_NOT_VOIDABLE', 'This invoice cannot be voided.', 422);
        }
        if ((float) $invoice->amount_paid > 0 || \App\Models\CustomerPayment::query()
            ->where('customer_invoice_id', $invoice->id)
            ->where('status', 'pending')
            ->exists()) {
            throw new ApiException('INVOICE_HAS_PAYMENTS', 'Voiding an invoice with confirmed or pending payments is not allowed.', 422);
        }

        $invoice->forceFill([
            'status' => 'voided',
            'voided_by' => $user->id,
            'void_reason' => $reason,
        ])->save();

        AuditLog::record('customer_invoice.voided', 'customer_invoice', $invoice->id, ['reason' => $reason]);

        return $invoice->fresh();
    }

    public function applyPayment(CustomerInvoice $invoice, float $amount): CustomerInvoice
    {
        return DB::transaction(function () use ($invoice, $amount) {
            $locked = CustomerInvoice::query()->whereKey($invoice->id)->lockForUpdate()->firstOrFail();
            abort_unless($locked->status !== 'voided', 422, 'Cannot apply payment to a voided invoice.');
            $paid = min(round((float) $locked->total, 2), round((float) $locked->amount_paid + $amount, 2));
            $status = $paid >= (float) $locked->total - 0.001
                ? 'paid'
                : ($paid > 0 ? 'partially_paid' : ($locked->status === 'draft' ? 'draft' : 'issued'));

            $locked->forceFill([
                'amount_paid' => $paid,
                'balance_due' => round(max(0, (float) $locked->total - $paid), 2),
                'status' => $status,
            ])->save();

            return $locked->fresh();
        });
    }

    public function document(CustomerInvoice $invoice): array
    {
        $invoice->loadMissing(['customer', 'items', 'receipts', 'business', 'branch']);

        return [
            'reference' => $invoice->reference,
            'issue_date' => $invoice->issue_date?->toDateString(),
            'due_date' => $invoice->due_date?->toDateString(),
            'status' => $invoice->status,
            'business' => [
                'name' => $invoice->business?->name,
                'address' => $invoice->business?->address,
                'email' => $invoice->business?->email,
                'phone' => $invoice->business?->phone,
            ],
            'branch' => $invoice->branch?->name,
            'customer' => [
                'name' => $invoice->customer?->name,
                'account_code' => $invoice->customer?->account_code,
                'address' => $invoice->customer?->address,
                'email' => $invoice->customer?->email,
                'phone' => $invoice->customer?->phone,
                'outstanding' => (float) ($invoice->customer?->account?->balance ?? 0),
            ],
            'items' => $invoice->items->map(fn (CustomerInvoiceItem $item) => $item->present())->all(),
            'subtotal' => (float) $invoice->subtotal,
            'discount_total' => (float) $invoice->discount_total,
            'tax_total' => (float) $invoice->tax_total,
            'total' => (float) $invoice->total,
            'amount_paid' => (float) $invoice->amount_paid,
            'balance_due' => (float) $invoice->balance_due,
            'notes' => $invoice->notes,
            'receipts' => $invoice->receipts->map(fn (CustomerReceipt $receipt) => $receipt->present())->all(),
        ];
    }

    private function notifyAdmins(string $type, string $title, string $body, array $data, ?int $branchId): void
    {
        User::query()
            ->where('is_active', true)
            ->get()
            ->filter(fn (User $user) => $user->can('customer_invoice.view'))
            ->filter(fn (User $user) => $branchId === null || $user->hasBranchAccess($branchId))
            ->each(fn (User $user) => Notification::notify((int) $user->id, $type, $title, $body, $data, $branchId));
    }
}
