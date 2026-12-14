<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ReportSubmission extends Model
{
    use BelongsToBusiness;

    protected $fillable = [
        'business_id', 'report_run_id', 'recipient_id', 'status', 'notes', 'acted_at',
    ];

    protected function casts(): array
    {
        return ['acted_at' => 'datetime'];
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(ReportRun::class, 'report_run_id');
    }

    public function recipient(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recipient_id');
    }

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'report_run_id' => (int) $this->report_run_id,
            'recipient_id' => (int) $this->recipient_id,
            'recipient_name' => $this->recipient?->name,
            'recipient_position' => $this->recipient?->roles->first()?->name,
            'status' => $this->status,
            'notes' => $this->notes,
            'acted_at' => $this->acted_at?->toIso8601String(),
        ];
    }
}
