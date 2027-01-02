<?php

namespace App\Http\Controllers;

use App\Models\Department;
use App\Models\Product;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class ProductProfitAnalysisController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        abort_unless($user->canAny(['sales.view', 'reports.view', 'accounting.view']), 403);

        $to = $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : now()->endOfDay();
        $from = $request->filled('from')
            ? Carbon::parse($request->query('from'))->startOfDay()
            : $to->copy()->subMonths(5)->startOfMonth();
        $productId = $request->filled('product_id') ? (int) $request->query('product_id') : null;
        $departmentId = $request->filled('department_id') ? (int) $request->query('department_id') : null;
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : TenantContext::branchId();

        $query = DB::table('sale_items')
            ->join('sales', 'sales.id', '=', 'sale_items.sale_id')
            ->leftJoin('products', 'products.id', '=', 'sale_items.product_id')
            ->leftJoin('departments', 'departments.id', '=', 'products.department_id')
            ->where('sales.business_id', TenantContext::businessId())
            ->whereIn('sales.status', ['completed', 'verified', 'partially_refunded'])
            ->whereBetween('sales.created_at', [$from, $to])
            ->select([
                'sale_items.product_id',
                'sale_items.name as item_name',
                'sale_items.sku as item_sku',
                'sale_items.quantity',
                'sale_items.unit_price',
                'sale_items.cost_price',
                'sale_items.line_total',
                'sales.created_at as sold_at',
                'products.cost_price as current_cost_price',
                'products.selling_price as current_selling_price',
                'departments.id as department_id',
                'departments.name as department_name',
            ]);

        if ($productId !== null) {
            $query->where('sale_items.product_id', $productId);
        }
        if ($departmentId !== null) {
            $query->where('products.department_id', $departmentId);
        }
        if ($branchId !== null) {
            $query->where('sales.branch_id', $branchId);
        }

        $lines = $query->get();

        $byProduct = [];
        $byDepartment = [];
        $months = [];
        $cursor = $from->copy()->startOfMonth();
        while ($cursor <= $to->copy()->startOfMonth()) {
            $months[$cursor->format('M Y')] = ['revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0, 'units' => 0.0];
            $cursor->addMonth();
        }

        $totalRevenue = 0.0;
        $totalCost = 0.0;
        $totalUnits = 0.0;

        foreach ($lines as $line) {
            $revenue = round((float) $line->line_total, 2);
            $unitCost = (float) $line->cost_price > 0
                ? (float) $line->cost_price
                : (float) ($line->current_cost_price ?? 0);
            $cost = round((float) $line->quantity * $unitCost, 2);
            $profit = round($revenue - $cost, 2);
            $qty = (float) $line->quantity;
            $deptName = $line->department_name ?? 'Uncategorised';
            $deptKey = $line->department_id ?? 'none';

            $totalRevenue += $revenue;
            $totalCost += $cost;
            $totalUnits += $qty;

            $key = (int) ($line->product_id ?? 0).'-'.($line->item_sku ?? $line->item_name);
            if (! isset($byProduct[$key])) {
                $byProduct[$key] = [
                    'product_id' => $line->product_id === null ? null : (int) $line->product_id,
                    'product_name' => $line->item_name,
                    'sku' => $line->item_sku,
                    'department_id' => $line->department_id === null ? null : (int) $line->department_id,
                    'department_name' => $deptName,
                    'current_cost_price' => (float) ($line->current_cost_price ?? 0),
                    'current_selling_price' => (float) ($line->current_selling_price ?? 0),
                    'units_sold' => 0.0,
                    'sales_count' => 0,
                    'revenue' => 0.0,
                    'cost' => 0.0,
                    'profit' => 0.0,
                    'margin_pct' => 0.0,
                    'last_sold_at' => null,
                ];
            }
            $row = &$byProduct[$key];
            $row['units_sold'] += $qty;
            $row['sales_count'] += 1;
            $row['revenue'] += $revenue;
            $row['cost'] += $cost;
            $row['profit'] += $profit;
            if ($line->sold_at !== null && ($row['last_sold_at'] === null || $line->sold_at > $row['last_sold_at'])) {
                $row['last_sold_at'] = Carbon::parse($line->sold_at)->toIso8601String();
            }
            unset($row);

            if (! isset($byDepartment[$deptKey])) {
                $byDepartment[$deptKey] = ['label' => $deptName, 'revenue' => 0.0, 'cost' => 0.0, 'profit' => 0.0, 'units' => 0.0];
            }
            $byDepartment[$deptKey]['revenue'] += $revenue;
            $byDepartment[$deptKey]['cost'] += $cost;
            $byDepartment[$deptKey]['profit'] += $profit;
            $byDepartment[$deptKey]['units'] += $qty;

            $monthKey = Carbon::parse($line->sold_at)->format('M Y');
            if (isset($months[$monthKey])) {
                $months[$monthKey]['revenue'] += $revenue;
                $months[$monthKey]['cost'] += $cost;
                $months[$monthKey]['profit'] += $profit;
                $months[$monthKey]['units'] += $qty;
            }
        }

        $products = array_values($byProduct);
        foreach ($products as &$row) {
            $row['units_sold'] = round($row['units_sold'], 3);
            $row['revenue'] = round($row['revenue'], 2);
            $row['cost'] = round($row['cost'], 2);
            $row['profit'] = round($row['profit'], 2);
            $row['margin_pct'] = $row['revenue'] > 0 ? round(($row['profit'] / $row['revenue']) * 100, 1) : 0.0;
        }
        unset($row);
        usort($products, fn ($a, $b) => $b['profit'] <=> $a['profit']);

        $departments = array_values($byDepartment);
        foreach ($departments as &$row) {
            $row['revenue'] = round($row['revenue'], 2);
            $row['cost'] = round($row['cost'], 2);
            $row['profit'] = round($row['profit'], 2);
            $row['units'] = round($row['units'], 3);
        }
        unset($row);
        usort($departments, fn ($a, $b) => $b['profit'] <=> $a['profit']);

        $palette = ['hsl(var(--primary))', 'hsl(var(--success))', 'hsl(var(--warning))', 'hsl(var(--info))', 'hsl(var(--destructive))'];
        $pie = array_map(fn ($row, $index) => [
            'label' => $row['label'], 'value' => $row['profit'], 'color' => $palette[$index % count($palette)],
        ], array_values($departments), array_keys($departments));

        $monthlyRevenue = [];
        $monthlyProfit = [];
        $marginTrend = [];
        foreach ($months as $label => $row) {
            $monthlyRevenue[] = ['label' => $label, 'value' => round($row['revenue'], 2), 'color' => 'hsl(var(--primary))'];
            $monthlyProfit[] = ['label' => $label, 'value' => round($row['profit'], 2), 'color' => 'hsl(var(--success))'];
            $marginTrend[] = ['label' => $label, 'value' => $row['revenue'] > 0 ? round(($row['profit'] / $row['revenue']) * 100, 1) : 0.0];
        }

        $topProducts = array_slice($products, 0, 8);
        $topProductBars = array_map(fn ($row) => [
            'label' => $row['sku'] ?: $row['product_name'],
            'value' => $row['profit'],
            'color' => 'hsl(var(--primary))',
        ], $topProducts);

        $totalRevenue = round($totalRevenue, 2);
        $totalCost = round($totalCost, 2);
        $totalProfit = round($totalRevenue - $totalCost, 2);

        return ApiResponse::success([
            'stats' => [
                'total_revenue' => $totalRevenue,
                'total_cost' => $totalCost,
                'total_profit' => $totalProfit,
                'profit_margin_pct' => $totalRevenue > 0 ? round(($totalProfit / $totalRevenue) * 100, 1) : 0.0,
                'units_sold' => round($totalUnits, 3),
                'products_sold' => count($products),
                'avg_profit_per_unit' => $totalUnits > 0 ? round($totalProfit / $totalUnits, 2) : 0.0,
                'top_product' => $products[0] ?? null,
            ],
            'charts' => [
                'profit_share' => $pie,
                'monthly_revenue' => $monthlyRevenue,
                'monthly_profit' => $monthlyProfit,
                'margin_trend' => $marginTrend,
                'top_products' => $topProductBars,
            ],
            'products' => $products,
            'departments' => $departments,
            'departments_list' => Department::query()->orderBy('name')->get(['id', 'name'])->all(),
            'products_list' => Product::query()->orderBy('name')->get(['id', 'name', 'sku', 'department_id'])->all(),
            'filters' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'product_id' => $productId,
                'department_id' => $departmentId,
                'branch_id' => $branchId,
            ],
        ]);
    }
}
