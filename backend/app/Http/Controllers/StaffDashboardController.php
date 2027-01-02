<?php

namespace App\Http\Controllers;

use App\Models\Department;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleItem;
use App\Models\Shift;
use App\Models\User;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class StaffDashboardController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->canAny(['staff.view', 'staff.edit', 'dashboard.view']), 403);

        $businessId = TenantContext::businessId();
        $staff = User::query()
            ->where('business_id', $businessId);
        \App\Support\TenantContext::scopeUsersToBranch($staff);
        $staff = $staff
            ->whereDoesntHave('roles', fn ($q) => $q->where('name', 'Super Admin'))
            ->with(['roles', 'department'])
            ->get();

        $openShifts = Shift::query();
        \App\Support\TenantContext::scopeToBranch($openShifts);
        $openShifts = $openShifts
            ->where('business_id', $businessId)
            ->where('status', 'open')
            ->get(['id', 'user_id']);
        $onDutyIds = $openShifts->pluck('user_id')->unique()->all();
        $openShiftIds = $openShifts->pluck('id')->all();
        $activeShiftSales = round((float) Sale::query()
            ->where('business_id', $businessId)
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->when($openShiftIds !== [], fn ($q) => $q->whereIn('shift_id', $openShiftIds))
            ->sum('total'), 2);

        $departments = Department::query()->where('business_id', $businessId)->get();
        $from = $request->filled('from') ? Carbon::parse($request->query('from'))->startOfDay() : now()->startOfMonth();
        $to = $request->filled('to') ? Carbon::parse($request->query('to'))->endOfDay() : now()->endOfDay();

        $salesByStaff = Sale::query()
            ->where('business_id', $businessId)
            ->whereBetween('created_at', [$from, $to])
            ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
            ->selectRaw('user_id, COUNT(*) as orders, COALESCE(SUM(total), 0) as value')
            ->groupBy('user_id')
            ->get()
            ->keyBy('user_id');

        $shiftsByStaff = Shift::query()
            ->where('business_id', $businessId)
            ->whereBetween('created_at', [$from, $to])
            ->selectRaw('user_id, COUNT(*) as shifts')
            ->groupBy('user_id')
            ->get()
            ->keyBy('user_id');

        $departmentMix = $staff->groupBy(fn (User $user) => $user->department?->name ?? 'Unassigned')
            ->map(fn ($group, $name) => ['label' => $name, 'value' => $group->count()])
            ->values()
            ->all();

        $salesBars = $staff->map(fn (User $user) => [
            'label' => $user->name,
            'value' => round((float) ($salesByStaff->get($user->id)?->value ?? 0), 2),
        ])->sortByDesc('value')->take(8)->values()->all();

        $trend = [];
        $cursor = now()->subMonths(5)->startOfMonth();
        while ($cursor->lte(now()->startOfMonth())) {
            $monthSales = Sale::query()
                ->where('business_id', $businessId)
                ->whereBetween('created_at', [$cursor->toDateString(), $cursor->copy()->endOfMonth()->toDateString()])
                ->whereIn('status', ['completed', 'verified', 'partially_refunded'])
                ->selectRaw('COALESCE(SUM(total), 0) as value, COUNT(*) as orders')
                ->first();
            $trend[] = [
                'month' => $cursor->format('M Y'),
                'value' => round((float) ($monthSales->value ?? 0), 2),
                'orders' => (int) ($monthSales->orders ?? 0),
            ];
            $cursor->addMonth();
        }

        $performance = $staff->map(function (User $user) use ($salesByStaff, $shiftsByStaff, $onDutyIds) {
            $sale = $salesByStaff->get($user->id);

            return [
                'id' => (int) $user->id,
                'name' => $user->name,
                'roles' => $user->getRoleNames()->values()->all(),
                'department' => $user->department?->name ?? 'Unassigned',
                'is_active' => (bool) $user->is_active,
                'on_duty' => in_array($user->id, $onDutyIds, true),
                'sales' => round((float) ($sale?->value ?? 0), 2),
                'orders' => (int) ($sale?->orders ?? 0),
                'shifts' => (int) ($shiftsByStaff->get($user->id)?->shifts ?? 0),
            ];
        })->sortByDesc('sales')->values()->all();

        $departmentPerformance = $departments->map(function (Department $department) use ($businessId, $from, $to) {
            $productIds = Product::query()->where('business_id', $businessId)
                ->where('department_id', $department->id)
                ->pluck('id');
            $items = SaleItem::query()
                ->whereIn('product_id', $productIds)
                ->whereHas('sale', fn ($q) => $q->where('business_id', $businessId)
                    ->whereBetween('created_at', [$from, $to])
                    ->whereIn('status', ['completed', 'verified', 'partially_refunded']))
                ->selectRaw('COALESCE(SUM(quantity), 0) as qty, COALESCE(SUM(line_total), 0) as value')
                ->first();

            return [
                'id' => (int) $department->id,
                'name' => $department->name,
                'is_active' => (bool) $department->is_active,
                'staff_count' => (int) $department->staff()->count(),
                'product_count' => $productIds->count(),
                'items_sold' => round((float) ($items->qty ?? 0), 3),
                'sales' => round((float) ($items->value ?? 0), 2),
            ];
        })->sortByDesc('sales')->values()->all();

        return ApiResponse::success([
            'filters' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'active_shift_sales' => $activeShiftSales,
            'stats' => [
                'total_staff' => $staff->count(),
                'active_staff' => $staff->where('is_active', true)->count(),
                'on_duty' => count($onDutyIds),
                'total_departments' => $departments->count(),
            ],
            'department_mix' => $departmentMix,
            'sales_by_staff' => $salesBars,
            'sales_trend' => $trend,
            'performance' => $performance,
            'department_performance' => $departmentPerformance,
        ]);
    }
}
