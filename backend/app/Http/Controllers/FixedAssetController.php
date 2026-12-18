<?php

namespace App\Http\Controllers;

use App\Models\FixedAsset;
use App\Services\FixedAssetService;
use App\Support\ApiResponse;
use Illuminate\Http\Request;

class FixedAssetController extends Controller
{
    public function __construct(private readonly FixedAssetService $assets)
    {
    }

    public function index(Request $request)
    {
        abort_unless($request->user()->can('fixed_assets.view'), 403);

        return ApiResponse::success($this->assets->assets());
    }

    public function store(Request $request)
    {
        abort_unless($request->user()->can('fixed_assets.manage'), 403);

        $data = $request->validate([
            'asset_code' => ['required', 'string', 'max:30'],
            'name' => ['required', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'branch_id' => ['nullable', 'integer'],
            'chart_account_id' => ['nullable', 'integer', 'exists:accounts,id'],
            'accumulated_account_id' => ['nullable', 'integer', 'exists:accounts,id'],
            'expense_account_id' => ['nullable', 'integer', 'exists:accounts,id'],
            'acquisition_date' => ['nullable', 'date'],
            'cost' => ['required', 'numeric', 'min:0.01'],
            'residual_value' => ['nullable', 'numeric', 'min:0'],
            'useful_life_months' => ['required', 'integer', 'min:1', 'max:1200'],
        ]);

        return ApiResponse::success(
            $this->assets->create($request->user(), $data)->present(),
            'Fixed asset registered.',
        );
    }

    public function update(Request $request, int $asset)
    {
        abort_unless($request->user()->can('fixed_assets.manage'), 403);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
        ]);

        return ApiResponse::success(
            $this->assets->update($request->user(), FixedAsset::query()->findOrFail($asset), $data)->present(),
            'Fixed asset updated.',
        );
    }

    public function dispose(Request $request, int $asset)
    {
        abort_unless($request->user()->can('fixed_assets.manage'), 403);

        $data = $request->validate([
            'date' => ['nullable', 'date'],
            'proceeds' => ['nullable', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success(
            $this->assets->dispose($request->user(), FixedAsset::query()->findOrFail($asset), $data)->present(),
            'Asset disposed.',
        );
    }

    public function preview(Request $request)
    {
        abort_unless($request->user()->can('fixed_assets.view'), 403);

        return ApiResponse::success($this->assets->preview(
            $request->filled('period') ? $request->query('period') : now()->toDateString(),
        ));
    }

    public function runs(Request $request)
    {
        abort_unless($request->user()->can('fixed_assets.view'), 403);

        return ApiResponse::paginator(
            $this->assets->runs((int) $request->query('per_page', 15)),
            map: fn (\App\Models\DepreciationRun $run) => $run->present(),
        );
    }

    public function run(Request $request)
    {
        abort_unless($request->user()->can('fixed_assets.manage'), 403);

        $data = $request->validate(['period' => ['required', 'date']]);

        return ApiResponse::success(
            $this->assets->run($request->user(), $data['period'])->present(),
            'Depreciation posted.',
        );
    }
}
