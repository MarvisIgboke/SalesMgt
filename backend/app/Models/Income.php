<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Income extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'branch_id', 'reference', 'income_category_id', 'source',
        'source_reference', 'description', 'receipt_path', 'amount', 'income_date', 'status',
        'recorded_by', 'approved_by', 'approved_at',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'float',
            'income_date' => 'date',
            'approved_at' => 'datetime',
        ];
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(IncomeCategory::class, 'income_category_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'reference' => $this->reference,
            'branch_id' => $this->branch_id === null ? null : (int) $this->branch_id,
            'branch_name' => $this->branch?->name,
            'category_id' => $this->income_category_id === null ? null : (int) $this->income_category_id,
            'category' => $this->category?->name,
            'source' => $this->source,
            'source_reference' => $this->source_reference,
            'description' => $this->description,
            'receipt_path' => $this->receipt_path,
            'amount' => (float) $this->amount,
            'income_date' => $this->income_date?->toDateString(),
            'status' => $this->status,
            'recorded_by' => $this->recorded_by === null ? null : (int) $this->recorded_by,
            'recorded_by_name' => $this->recorder?->name,
            'approved_by' => $this->approved_by === null ? null : (int) $this->approved_by,
            'approved_by_name' => $this->approver?->name,
            'approved_at' => $this->approved_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
