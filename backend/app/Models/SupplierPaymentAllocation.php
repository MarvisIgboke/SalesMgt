<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierPaymentAllocation extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'supplier_payment_id', 'supplier_invoice_id', 'amount',
        'allocated_by', 'allocated_at',
    ];

    protected function casts(): array
    {
        return ['amount' => 'float', 'allocated_at' => 'datetime'];
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(SupplierPayment::class, 'supplier_payment_id');
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(SupplierInvoice::class, 'supplier_invoice_id');
    }

    public function allocator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'allocated_by');
    }
}
