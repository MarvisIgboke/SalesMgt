<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\Product;
use App\Models\Refund;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\User;
use App\Support\TenantContext;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class PerformanceService
{
    public function build(array $params): array
    {
        [$from, $to, $label] = $this->range($params);
        $branchId = $this->nullableInt($params['branch_id'] ?? null);
        $departmentId = $this->nullableInt($params['department_id'] ?? null);
        $userId = $this->nullableInt($params['user_id'] ?? null);

        $salesQuery = Sale::query()
            ->whereBetween('created_at', [$from, $to])
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->when($userId !== null, fn ($q) => $q->where('user_id', $userId))
            ->when($departmentId !== null, fn ($q) => $q->whereHas(
                'items.product',
                fn ($q) => $q->where('department_id', $departmentId),
            ));

        $sales = $salesQuery->get(['id', 'user_id', 'branch_id', 'total', 'discount_total', 'payment_status', 'created_at']);
        $saleIds = $sales->pluck('id')->all();
        $saleUserById = $sales->pluck('user_id', 'id');

        $items = $saleIds === []
            ? collect()
            : SaleItem::query()
                ->whereIn('sale_id', $saleIds)
                ->with('product')
                ->get(['sale_id', 'product_id', 'variant_id', 'name', 'sku', 'quantity', 'line_total', 'discount', 'cost_price']);

        $refunds = $saleIds === []
            ? collect()
            : Refund::query()
                ->whereIn('sale_id', $saleIds)
                ->where('status', 'approved')
                ->get(['sale_id', 'total']);

        $grossSales = (float) $sales->sum('total');
        $units = (float) $items->sum('quantity');
        $orders = $sales->count();

        $summary = [
            'gross_sales' => round($grossSales, 2),
            'orders' => $orders,
            'units_sold' => round($units, 3),
            'average_basket' => $orders > 0 ? round($grossSales / $orders, 2) : 0,
            'discounts' => round((float) $sales->sum('discount_total'), 2),
            'refunds' => round((float) $refunds->sum('total'), 2),
        ];

        $products = $this->rankProducts($items, $grossSales);
        $departments = $this->rankDepartments($items, $grossSales);
        $staff = $this->rankStaff($sales, $items, $saleUserById, $from, $to, $grossSales);
        $branches = $this->rankBranches($sales, $grossSales);

        $trend = $sales->groupBy(fn (Sale $sale) => $sale->created_at->toDateString())
            ->map(fn (Collection $rows, string $date) => [
                'date' => $date,
                'value' => round((float) $rows->sum('total'), 2),
                'orders' => $rows->count(),
            ])
            ->sortBy('date')
            ->values()
            ->all();

        return [
            'period' => [
                'from' => $from->toDateString(),
                'to' => $to->toDateString(),
                'label' => $label,
            ],
            'scope' => [
                'branch' => $branchId === null ? 'All branches' : (Branch::query()->whereKey($branchId)->value('name') ?? 'Branch'),
                'department' => $departmentId === null
                    ? 'All departments'
                    : (Product::query()->find($departmentId)?->department?->name ?? \App\Models\Department::query()->whereKey($departmentId)->value('name') ?? 'Department'),
                'staff' => $userId === null ? 'All staff' : (User::query()->whereKey($userId)->value('name') ?? 'Staff'),
            ],
            'summary' => $summary,
            'products' => $products,
            'departments' => $departments,
            'staff' => $staff,
            'branches' => $branches,
            'trend' => $trend,
            'generated_at' => now()->toIso8601String(),
        ];
    }

    private function rankProducts(Collection $items, float $grossSales): array
    {
        $rows = $items->groupBy(fn (SaleItem $item) => $item->product_id.':'.($item->variant_id ?? 0))
            ->map(function (Collection $group, $key) use ($grossSales) {
                $first = $group->first();
                $revenue = (float) $group->sum('line_total');
                $cost = (float) $group->sum(fn ($row) => (float) $row->cost_price * (float) $row->quantity);

                return [
                    'id' => (int) $first->product_id,
                    'name' => $first->name,
                    'sku' => $first->sku,
                    'department' => $first->product?->department?->name ?? 'Unassigned',
                    'quantity' => round((float) $group->sum('quantity'), 3),
                    'revenue' => round($revenue, 2),
                    'discount' => round((float) $group->sum('discount'), 2),
                    'cost' => round($cost, 2),
                    'margin' => round($revenue - $cost, 2),
                    'margin_pct' => $revenue > 0 ? round(($revenue - $cost) / $revenue * 100, 1) : 0,
                    'share_pct' => $grossSales > 0 ? round($revenue / $grossSales * 100, 1) : 0,
                    'orders' => $group->pluck('sale_id')->unique()->count(),
                ];
            })
            ->sortByDesc('revenue')
            ->values()
            ->all();

        return $this->withRanks($rows);
    }

    private function rankDepartments(Collection $items, float $grossSales): array
    {
        $rows = $items->groupBy(fn (SaleItem $item) => $item->product?->department_id ?? 'unassigned')
            ->map(function (Collection $group, $key) use ($grossSales) {
                $revenue = (float) $group->sum('line_total');
                $cost = (float) $group->sum(fn ($row) => (float) $row->cost_price * (float) $row->quantity);
                $top = $group->groupBy('product_id')
                    ->map(fn (Collection $rows) => (float) $rows->sum('line_total'))
                    ->sortDesc()
                    ->keys()
                    ->first();
                $topProduct = Product::query()->find($top);

                return [
                    'id' => is_numeric($key) ? (int) $key : null,
                    'name' => $group->first()?->product?->department?->name ?? 'Unassigned',
                    'revenue' => round($revenue, 2),
                    'quantity' => round((float) $group->sum('quantity'), 3),
                    'orders' => $group->pluck('sale_id')->unique()->count(),
                    'margin' => round($revenue - $cost, 2),
                    'share_pct' => $grossSales > 0 ? round($revenue / $grossSales * 100, 1) : 0,
                    'top_product' => $topProduct?->name ?? '—',
                ];
            })
            ->sortByDesc('revenue')
            ->values()
            ->all();

        return $this->withRanks($rows);
    }

    private function rankStaff(
        Collection $sales,
        Collection $items,
        Collection $saleUserById,
        Carbon $from,
        Carbon $to,
        float $grossSales,
    ): array {
        $unitsByUser = $items->groupBy(fn (SaleItem $item) => $saleUserById[$item->sale_id] ?? 0)
            ->map(fn (Collection $rows) => (float) $rows->sum('quantity'));

        $sessionsByUser = SaleSession::query()
            ->whereBetween('opened_at', [$from, $to])
            ->selectRaw('user_id, COUNT(*) AS sessions')
            ->groupBy('user_id')
            ->pluck('sessions', 'user_id');

        $rows = $sales->groupBy('user_id')->map(function (Collection $group, $userId) use ($unitsByUser, $sessionsByUser, $grossSales) {
            $user = User::query()->find($userId);
            $revenue = (float) $group->sum('total');

            return [
                'id' => (int) $userId,
                'name' => $user?->name ?? 'Unknown',
                'role' => $user?->getRoleNames()->first() ?? 'Staff',
                'orders' => $group->count(),
                'revenue' => round($revenue, 2),
                'units' => round((float) ($unitsByUser[$userId] ?? 0), 3),
                'average_basket' => $group->count() > 0 ? round($revenue / $group->count(), 2) : 0,
                'discounts' => round((float) $group->sum('discount_total'), 2),
                'credit' => round((float) $group->where('payment_status', 'credit')->sum('total'), 2),
                'sessions' => (int) ($sessionsByUser[$userId] ?? 0),
                'share_pct' => $grossSales > 0 ? round($revenue / $grossSales * 100, 1) : 0,
            ];
        })->sortByDesc('revenue')->values()->all();

        return $this->withRanks($rows);
    }

    private function rankBranches(Collection $sales, float $grossSales): array
    {
        $rows = $sales->groupBy('branch_id')->map(function (Collection $group, $branchId) use ($grossSales) {
            $branch = Branch::query()->find($branchId);
            $revenue = (float) $group->sum('total');
            $openTills = Shift::query()->where('branch_id', $branchId)->where('status', 'open')->count();

            return [
                'id' => (int) $branchId,
                'name' => $branch?->name ?? 'Branch',
                'code' => $branch?->code,
                'revenue' => round($revenue, 2),
                'orders' => $group->count(),
                'units' => round((float) $group->sum('total') / max($group->count(), 1), 2),
                'average_basket' => $group->count() > 0 ? round($revenue / $group->count(), 2) : 0,
                'open_tills' => $openTills,
                'share_pct' => $grossSales > 0 ? round($revenue / $grossSales * 100, 1) : 0,
            ];
        })->sortByDesc('revenue')->values()->all();

        return $this->withRanks($rows);
    }

    private function withRanks(array $rows): array
    {
        foreach ($rows as $index => &$row) {
            $row['rank'] = $index + 1;
        }

        return $rows;
    }

    private function range(array $params): array
    {
        $period = $params['period'] ?? 'month';
        $today = now();

        return match ($period) {
            'today' => [$today->copy()->startOfDay(), $today->copy()->endOfDay(), 'Today'],
            'yesterday' => [$today->copy()->subDay()->startOfDay(), $today->copy()->subDay()->endOfDay(), 'Yesterday'],
            'week' => [$today->copy()->startOfWeek(), $today->copy()->endOfWeek(), 'This Week'],
            'custom' => [
                Carbon::parse($params['from'] ?? $today->toDateString())->startOfDay(),
                Carbon::parse($params['to'] ?? $today->toDateString())->endOfDay(),
                'Custom',
            ],
            default => [$today->copy()->startOfMonth(), $today->copy()->endOfMonth(), 'This Month'],
        };
    }

    private function nullableInt(mixed $value): ?int
    {
        return $value === null || $value === '' ? null : (int) $value;
    }
}
