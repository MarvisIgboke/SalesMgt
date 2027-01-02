<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Department;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class DepartmentController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->can('departments.view'), 403);

        $includeCounts = $request->boolean('with_counts');

        $query = Department::query()->orderBy('name');
        if (\App\Support\TenantContext::hasBranch()) {
            $bid = \App\Support\TenantContext::branchId();
            $query->where(fn ($q) => $q->whereJsonContains('branch_ids', $bid)
                ->orWhereNull('branch_ids')
                ->orWhere('branch_ids', '[]'));
        }
        $departments = $query->get()
            ->map(fn (Department $department) => $department->toApi($includeCounts));

        return ApiResponse::success($departments);
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('departments.manage'), 403);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'code' => ['nullable', 'string', 'max:20'],
            'description' => ['nullable', 'string', 'max:255'],
            'is_active' => ['nullable', 'boolean'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer', 'exists:branches,id'],
        ]);

        $department = Department::query()->create([
            'business_id' => $request->user()->business_id,
            'branch_ids' => $data['branch_ids'] ?? (\App\Support\TenantContext::hasBranch() ? [\App\Support\TenantContext::branchId()] : []),
            'name' => trim($data['name']),
            'code' => $data['code'] ?? null,
            'description' => $data['description'] ?? null,
            'is_active' => (bool) ($data['is_active'] ?? true),
        ]);

        AuditLog::record('department.created', 'department', $department->id, ['name' => $department->name]);

        return ApiResponse::success($department->toApi(true), 'Department created.');
    }

    public function update(Request $request, Department $department)
    {
        abort_unless($request->user()->can('departments.manage'), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'code' => ['nullable', 'string', 'max:20'],
            'description' => ['nullable', 'string', 'max:255'],
            'is_active' => ['nullable', 'boolean'],
            'branch_ids' => ['nullable', 'array'],
            'branch_ids.*' => ['integer', 'exists:branches,id'],
        ]);

        $department->fill([
            'branch_ids' => array_key_exists('branch_ids', $data) ? ($data['branch_ids'] ?? []) : $department->branch_ids,
            'name' => isset($data['name']) ? trim($data['name']) : $department->name,
            'code' => array_key_exists('code', $data) ? $data['code'] : $department->code,
            'description' => array_key_exists('description', $data) ? $data['description'] : $department->description,
            'is_active' => isset($data['is_active']) ? (bool) $data['is_active'] : $department->is_active,
        ])->save();

        AuditLog::record('department.updated', 'department', $department->id, ['name' => $department->name]);

        return ApiResponse::success($department->toApi(true), 'Department updated.');
    }

    public function toggle(Request $request, Department $department)
    {
        abort_unless($request->user()->can('departments.manage'), 403);
        $department->forceFill(['is_active' => ! $department->is_active])->save();
        AuditLog::record('department.toggled', 'department', $department->id, ['is_active' => (bool) $department->is_active]);

        return ApiResponse::success($department->toApi(true), $department->is_active ? 'Department enabled.' : 'Department disabled.');
    }

    public function products(Request $request, Department $department)
    {
        abort_unless($request->user()->can('departments.view'), 403);

        return ApiResponse::success(
            \App\Models\Product::query()
                ->where('department_id', $department->id)
                ->orderBy('name')
                ->get()
                ->map(fn ($product) => [
                    'id' => (int) $product->id,
                    'name' => $product->name,
                    'sku' => $product->sku,
                    'cost_price' => (float) $product->cost_price,
                    'selling_price' => (float) $product->selling_price,
                    'is_active' => (bool) $product->is_active,
                ])
                ->all()
        );
    }

    public function transactions(Request $request, Department $department)
    {
        abort_unless($request->user()->canAny(['departments.view', 'sales.view', 'audit.view']), 403);

        $productIds = \App\Models\Product::query()
            ->where('department_id', $department->id)
            ->pluck('id');

        $rows = \App\Models\SaleItem::query()
            ->with(['sale'])
            ->whereIn('product_id', $productIds)
            ->whereDate('created_at', '>=', $request->query('from') ?? now()->subDays(30)->toDateString())
            ->whereDate('created_at', '<=', $request->query('to') ?? now()->toDateString())
            ->orderByDesc('id')
            ->limit(100)
            ->get()
            ->map(fn ($item) => [
                'id' => (int) $item->id,
                'sale_reference' => $item->sale?->reference,
                'date' => $item->created_at?->toIso8601String(),
                'product' => \App\Models\Product::query()->whereKey($item->product_id)->value('name'),
                'quantity' => (float) $item->quantity,
                'total' => (float) $item->line_total,
            ])
            ->all();

        return ApiResponse::success($rows);
    }

    public function destroy(Request $request, Department $department)
    {
        abort_unless($request->user()->can('departments.manage'), 403);

        $staffCount = $department->staff()->count();
        $productCount = $department->products()->count();

        if ($staffCount > 0 || $productCount > 0) {
            throw new ApiException(
                'DEPARTMENT_IN_USE',
                "This department is used by {$staffCount} staff and {$productCount} products.",
                422,
            );
        }

        $name = $department->name;
        $department->delete();

        AuditLog::record('department.deleted', 'department', null, ['name' => $name]);

        return ApiResponse::success(null, 'Department deleted.');
    }
}