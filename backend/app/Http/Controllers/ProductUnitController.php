<?php

namespace App\Http\Controllers;

use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Unit;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;

class ProductUnitController extends Controller
{
    public function index(Request $request, int $product)
    {
        abort_unless($request->user()->canAny(['products.view', 'sales.create']), 403);
        $model = Product::query()->findOrFail($product);
        $this->ensureBaseUnit($model);

        return ApiResponse::success(
            ProductUnit::query()->where('product_id', $model->id)
                ->orderByDesc('is_base')->orderBy('conversion_factor')->orderBy('id')
                ->get()->map(fn (ProductUnit $row) => $row->present())->all(),
        );
    }

    public function store(Request $request, int $product)
    {
        abort_unless($request->user()->canAny(['products.create', 'products.edit']), 403);
        $model = Product::query()->findOrFail($product);
        $this->ensureBaseUnit($model);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            'conversion_factor' => ['required', 'numeric', 'min:0.001'],
            'cost_price' => ['nullable', 'numeric', 'min:0'],
            'selling_price' => ['nullable', 'numeric', 'min:0'],
            'barcode' => ['nullable', 'string', 'max:80'],
        ]);

        $name = trim($data['name']);
        if (ProductUnit::query()->where('product_id', $model->id)->where('name', $name)->exists()) {
            throw new ApiException('UNIT_EXISTS', 'This unit already exists for the product.', 422);
        }

        $unit = Unit::query()->firstOrCreate(
            ['business_id' => TenantContext::businessId(), 'name' => $name],
            ['code' => strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $name) ?: 'UNIT', 0, 3))],
        );

        $row = ProductUnit::create([
            'business_id' => TenantContext::businessId() ?? (int) $model->business_id,
            'product_id' => $model->id,
            'unit_id' => $unit->id,
            'name' => $name,
            'conversion_factor' => round((float) $data['conversion_factor'], 3),
            'is_base' => false,
            'cost_price' => isset($data['cost_price']) ? (float) $data['cost_price'] : null,
            'selling_price' => isset($data['selling_price']) ? (float) $data['selling_price'] : null,
            'barcode' => $data['barcode'] ?? null,
            'is_active' => true,
        ]);

        AuditLog::record('product.unit_created', 'product_unit', (int) $row->id, [
            'product' => $model->name, 'unit' => $name, 'factor' => $row->conversion_factor,
        ]);

        return ApiResponse::success($row->present(), 'Product unit added.');
    }

    public function update(Request $request, int $product, int $unit)
    {
        abort_unless($request->user()->canAny(['products.create', 'products.edit']), 403);
        $model = Product::query()->findOrFail($product);
        $row = ProductUnit::query()->where('product_id', $model->id)->findOrFail($unit);
        if ($row->is_base) {
            throw new ApiException('BASE_UNIT_LOCKED', 'The base unit cannot be modified.', 422);
        }

        $data = $request->validate([
            'conversion_factor' => ['nullable', 'numeric', 'min:0.001'],
            'cost_price' => ['nullable', 'numeric', 'min:0'],
            'selling_price' => ['nullable', 'numeric', 'min:0'],
            'barcode' => ['nullable', 'string', 'max:80'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $row->forceFill(array_filter([
            'conversion_factor' => isset($data['conversion_factor']) ? round((float) $data['conversion_factor'], 3) : null,
            'cost_price' => array_key_exists('cost_price', $data) ? $data['cost_price'] : null,
            'selling_price' => array_key_exists('selling_price', $data) ? $data['selling_price'] : null,
            'barcode' => array_key_exists('barcode', $data) ? $data['barcode'] : null,
            'is_active' => array_key_exists('is_active', $data) ? (bool) $data['is_active'] : null,
        ], fn ($value) => $value !== null))->save();

        AuditLog::record('product.unit_updated', 'product_unit', (int) $row->id, [
            'product' => $model->name, 'unit' => $row->name, 'factor' => $row->conversion_factor,
        ]);

        return ApiResponse::success($row->present(), 'Product unit updated.');
    }

    public function destroy(Request $request, int $product, int $unit)
    {
        abort_unless($request->user()->canAny(['products.create', 'products.edit']), 403);
        $model = Product::query()->findOrFail($product);
        $row = ProductUnit::query()->where('product_id', $model->id)->findOrFail($unit);
        if ($row->is_base) {
            throw new ApiException('BASE_UNIT_LOCKED', 'The base unit cannot be removed.', 422);
        }
        $row->forceFill(['is_active' => false])->save();

        AuditLog::record('product.unit_deactivated', 'product_unit', (int) $row->id, [
            'product' => $model->name, 'unit' => $row->name,
        ]);

        return ApiResponse::success(null, 'Product unit deactivated.');
    }

    private function ensureBaseUnit(Product $product): ProductUnit
    {
        $baseName = $product->unit?->name ?? 'Piece';
        $unitId = $product->unit_id;

        if ($unitId === null) {
            $shared = Unit::query()->firstOrCreate(
                ['business_id' => TenantContext::businessId(), 'name' => $baseName],
                ['code' => strtoupper(substr($baseName, 0, 3))],
            );
            $unitId = (int) $shared->id;
        }

        return ProductUnit::query()->firstOrCreate(
            ['product_id' => $product->id, 'is_base' => true],
            [
                'business_id' => TenantContext::businessId() ?? (int) $product->business_id,
                'unit_id' => $unitId,
                'name' => $baseName,
                'conversion_factor' => 1,
                'cost_price' => (float) $product->cost_price,
                'selling_price' => (float) $product->selling_price,
                'is_active' => true,
            ],
        );
    }
}
