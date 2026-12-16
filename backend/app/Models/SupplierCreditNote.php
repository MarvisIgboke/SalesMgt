<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierCreditNote extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'supplier_id', 'supplier_invoice_id', 'reference', 'issue_date',
        'amount', 'reason', 'status', 'approved_by', 'approved_at',
    ];

    protected function casts(): array
    {
        return ['issue_date' => 'date', 'amount' => 'float', 'approved_at' => 'datetime'];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'supplier_id' => (int) $this->supplier_id,
            'supplier_name' => $this->supplier?->name,
            'supplier_invoice_id' => $this->supplier_invoice_id === null ? null : (int) $this->supplier_invoice_id,
            'issue_date' => $this->issue_date?->toDateString(),
            'amount' => (float) $this->amount,
            'reason' => $this->reason,
            'status' => $this->status,
        ];
    }
}
