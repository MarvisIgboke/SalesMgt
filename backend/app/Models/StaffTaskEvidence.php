<?php

namespace App\Models;

use App\Support\BelongsToBusiness;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\URL;

class StaffTaskEvidence extends Model
{
    use BelongsToBusiness;

    protected $table = 'staff_task_evidences';

    protected $fillable = ['business_id', 'staff_task_id', 'path', 'original_name'];

    public function present(): array
    {
        return [
            'id' => (int) $this->id,
            'path' => $this->path,
            'url' => URL::temporarySignedRoute('v1.engagement-evidence.preview', now()->addHours(2), [
                'evidence' => (int) $this->id,
                'business_id' => (int) $this->business_id,
            ]),
            'original_name' => $this->original_name,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
