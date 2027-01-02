<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StaffBankAccount extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'user_id', 'account_name', 'account_number', 'bank_name',
        'bank_code', 'branch_name', 'swift_code', 'is_primary', 'status',
        'verified_by', 'verified_at', 'verification_note', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'is_primary' => 'boolean',
            'verified_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function verifier(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function maskedNumber(): string
    {
        $number = (string) $this->account_number;
        if (strlen($number) <= 4) {
            return str_repeat('•', max(0, strlen($number) - 2)).substr($number, -2);
        }

        return str_repeat('•', strlen($number) - 4).substr($number, -4);
    }

    public function present(bool $fullNumber = false): array
    {
        return [
            'id' => (int) $this->id,
            'user_id' => (int) $this->user_id,
            'staff_name' => $this->user?->name,
            'account_name' => $this->account_name,
            'account_number' => $fullNumber ? $this->account_number : $this->maskedNumber(),
            'bank_name' => $this->bank_name,
            'bank_code' => $this->bank_code,
            'branch_name' => $this->branch_name,
            'swift_code' => $this->swift_code,
            'is_primary' => (bool) $this->is_primary,
            'status' => $this->status,
            'verified_by' => $this->verified_by === null ? null : (int) $this->verified_by,
            'verified_by_name' => $this->verifier?->name,
            'verified_at' => $this->verified_at?->toIso8601String(),
            'verification_note' => $this->verification_note,
            'created_by_name' => $this->creator?->name,
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }
}
