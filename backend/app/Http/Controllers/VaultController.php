<?php

namespace App\Http\Controllers;

use App\Models\VaultTransfer;
use App\Services\VaultService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class VaultController extends Controller
{
    public function __construct(private readonly VaultService $vaults)
    {
    }

    public function dashboard(Request $request)
    {
        $this->authorize($request, 'vault.view', 'inventory.view');
        $data = $request->validate([
            'branch_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
        ]);

        return ApiResponse::success(
            $this->vaults->dashboard($data, $this->branchScope($request)),
        );
    }

    public function transfers(Request $request)
    {
        $this->authorize($request, 'vault.view', 'inventory.view');

        $filters = $request->only(['status', 'branch_id', 'from', 'to']);
        $filters['branch_id'] ??= $this->branchScope($request);

        return ApiResponse::paginator(
            $this->vaults->transfers($filters, (int) $request->query('per_page', 15)),
            map: fn (VaultTransfer $row) => $this->vaults->presentTransfer($row),
        );
    }

    public function requestTransfer(Request $request)
    {
        $this->authorize($request, 'vault.transfer.request', 'inventory.transfer');
        $data = $request->validate([
            'branch_id' => ['nullable', 'integer'],
            'from_vault' => ['required', 'string'],
            'to_vault' => ['required', 'string'],
            'reason' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.product_id' => ['required', 'integer'],
            'items.*.variant_id' => ['nullable', 'integer'],
            'items.*.batch_id' => ['nullable', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'min:0.001'],
        ]);

        if (! empty($data['branch_id']) && ! $request->user()->hasBranchAccess((int) $data['branch_id'])) {
            abort(403);
        }

        return ApiResponse::success(
            $this->vaults->presentTransfer($this->vaults->requestTransfer($request->user(), $data)),
            'Transfer request submitted for approval.',
        );
    }

    public function decideTransfer(Request $request, int $transfer)
    {
        $this->authorize($request, 'vault.approve');
        $data = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'notes' => ['nullable', 'string', 'max:500'],
        ]);

        $record = VaultTransfer::query()->where('business_id', \App\Support\TenantContext::businessId())->findOrFail($transfer);
        if (! $request->user()->hasBranchAccess((int) $record->branch_id)) {
            abort(403);
        }

        return ApiResponse::success(
            $this->vaults->presentTransfer($this->vaults->decideTransfer($request->user(), $record, $data['decision'], $data['notes'] ?? null)),
            $data['decision'] === 'approved' ? 'Transfer approved and stock moved.' : 'Transfer rejected.',
        );
    }

    /** @param string ...$permissions */
    private function authorize(Request $request, string ...$permissions): void
    {
        $user = $request->user();
        abort_unless(collect($permissions)->contains(fn (string $permission) => $user->can($permission)), 403);
    }

    private function branchScope(Request $request): ?int
    {
        $user = $request->user();
        $requested = $request->query('branch_id');
        if ($requested !== null && $requested !== '') {
            $branchId = (int) $requested;
            abort_unless($user->hasBranchAccess($branchId), 403);

            return $branchId;
        }

        if (\App\Support\TenantContext::hasBranch()) {
            $branchId = \App\Support\TenantContext::branchId();
            abort_unless($user->hasBranchAccess($branchId), 403);

            return $branchId;
        }

        return null;
    }
}
