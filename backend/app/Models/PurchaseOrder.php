<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PurchaseOrder extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'reference', 'supplier_id', 'status', 'destination',
        'expected_at', 'total', 'notes', 'decision_notes', 'created_by', 'approved_by',
        'approved_at', 'store_approved_by', 'store_approved_at',
    ];

    protected function casts(): array
    {
        return [
            'expected_at' => 'date',
            'approved_at' => 'datetime',
            'store_approved_at' => 'datetime',
            'total' => 'float',
        ];
    }

    public function items(): HasMany
    {
        return $this->hasMany(PurchaseItem::class);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function storeApprover(): BelongsTo
    {
        return $this->belongsTo(User::class, 'store_approved_by');
    }

    public function evidences(): HasMany
    {
        return $this->hasMany(PurchaseOrderEvidence::class);
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(SupplierInvoice::class);
    }
}