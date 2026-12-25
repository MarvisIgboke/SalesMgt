<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupplierPayment extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'supplier_id', 'business_id', 'purchase_order_id', 'invoice_id', 'reference',
        'payment_date', 'amount', 'currency', 'method', 'bank_reference', 'unapplied_amount',
        'status', 'notes', 'attachment_path', 'recorded_by', 'approved_by', 'approved_at', 'receipt_id',
    ];

    protected function casts(): array
    {
        return ['amount' => 'float', 'unapplied_amount' => 'float', 'payment_date' => 'date', 'approved_at' => 'datetime'];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function allocations(): HasMany
    {
        return $this->hasMany(SupplierPaymentAllocation::class, 'supplier_payment_id');
    }

    public function receipt(): BelongsTo
    {
        return $this->belongsTo(SupplierReceipt::class, 'receipt_id');
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function present(bool $withAllocations = false): array
    {
        $data = [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'supplier_id' => (int) $this->supplier_id,
            'supplier_name' => $this->supplier?->name,
            'payment_date' => $this->payment_date?->toDateString(),
            'amount' => (float) $this->amount,
            'unapplied_amount' => (float) $this->unapplied_amount,
            'method' => $this->method,
            'bank_reference' => $this->bank_reference,
            'status' => $this->status,
            'currency' => $this->currency,
            'notes' => $this->notes,
            'recorded_by_name' => $this->recorder?->name,
            'approved_by_name' => $this->approver?->name,
            'receipt_id' => $this->receipt_id === null ? null : (int) $this->receipt_id,
            'receipt_reference' => $this->receipt?->reference,
            'attachment_path' => $this->attachment_path,
            'created_at' => $this->created_at?->toIso8601String(),
        ];

        if ($withAllocations) {
            $data['allocations'] = $this->allocations()->with('invoice')->orderBy('id')->get()
                ->map(fn (SupplierPaymentAllocation $allocation) => [
                    'id' => (int) $allocation->id,
                    'supplier_invoice_id' => (int) $allocation->supplier_invoice_id,
                    'invoice_reference' => $allocation->invoice?->reference,
                    'invoice_number' => $allocation->invoice?->invoice_number,
                    'amount' => (float) $allocation->amount,
                ])->all();
        }

        return $data;
    }
}
