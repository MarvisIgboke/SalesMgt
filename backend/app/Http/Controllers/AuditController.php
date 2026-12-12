<?php

namespace App\Http\Controllers;

use App\Models\AuditLog;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class AuditController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $query = AuditLog::query()
            ->when($request->filled('action'), fn ($q) => $q->where('action', $request->query('action')))
            ->when($request->filled('entity_type'), fn ($q) => $q->where('entity_type', $request->query('entity_type')))
            ->when($request->filled('from'), fn ($q) => $q->where('created_at', '>=', $request->query('from')))
            ->when($request->filled('to'), fn ($q) => $q->where('created_at', '<=', $request->query('to')))
            ->orderByDesc('id');

        $paginator = $query->paginate(min(max((int) $request->query('per_page', 20), 1), 100));

        return ApiResponse::paginator($paginator, map: fn (AuditLog $log) => $this->present($log));
    }

    public function show(Request $request, int $audit)
    {
        abort_unless($request->user()->can('audit.view'), 403);

        $log = AuditLog::query()->findOrFail($audit);

        return ApiResponse::success($this->present($log));
    }

    private function present(AuditLog $log): array
    {
        return [
            'id' => (int) $log->id,
            'business_id' => $log->business_id === null ? null : (int) $log->business_id,
            'branch_id' => $log->branch_id === null ? null : (int) $log->branch_id,
            'user_id' => $log->user_id === null ? null : (int) $log->user_id,
            'user_name' => $log->user?->name,
            'action' => $log->action,
            'entity_type' => $log->entity_type,
            'entity_id' => $log->entity_id === null ? null : (int) $log->entity_id,
            'old_values' => $log->old_values ?? [],
            'new_values' => $log->new_values ?? [],
            'reason' => $log->reason,
            'created_at' => $log->created_at?->toIso8601String(),
        ];
    }
}
