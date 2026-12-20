<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PurchaseOrderEvidence extends Model
{
    use BelongsToBusiness;

    protected $table = 'purchase_order_evidences';

    protected $fillable = [
        'business_id', 'purchase_order_id', 'path', 'original_name', 'created_by',
    ];

    public function order(): BelongsTo
    {
        return $this->belongsTo(PurchaseOrder::class, 'purchase_order_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'path' => $this->path,
            'original_name' => $this->original_name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
