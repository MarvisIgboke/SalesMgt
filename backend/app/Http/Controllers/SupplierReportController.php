<?php

namespace App\Http\Controllers;

use App\Models\Branch;
use App\Models\Business;
use App\Models\Product;
use App\Models\PurchaseItem;
use App\Models\PurchaseOrder;
use App\Models\Supplier;
use App\Models\SupplierInvoice;
use App\Models\SupplierPayment;
use App\Support\ApiResponse;
use App\Support\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

class SupplierReportController extends Controller
{
    public function index(Request $request)
    {
        abort_unless($request->user()->canAny(['purchases.create', 'purchases.approve', 'audit.view']), 403);

        $from = $request->filled('from')
            ? Carbon::parse($request->query('from'))->startOfDay()->toDateString()
            : now()->subMonth()->startOfMonth()->toDateString();
        $to = $request->filled('to')
            ? Carbon::parse($request->query('to'))->endOfDay()->toDateString()
            : now()->toDateString();
        $branchId = $request->filled('branch_id') ? (int) $request->query('branch_id') : \App\Support\TenantContext::branchId();

        $business = Business::query()->findOrFail(TenantContext::businessId());
        $branch = $branchId !== null ? Branch::query()->find($branchId) : null;

        $orders = PurchaseOrder::query()
            ->with(['supplier', 'items.product'])
            ->whereBetween('created_at', [$from, $to])
            ->when($branchId !== null, fn ($q) => $q->where('branch_id', $branchId))
            ->get();

        $invoices = SupplierInvoice::query()
            ->whereBetween('created_at', [$from, $to])
            ->get();

        $payments = SupplierPayment::query()
            ->whereBetween('created_at', [$from, $to])
            ->when($branchId !== null, fn ($q) => $q->whereHas('supplier.purchaseOrders', fn ($s) => $s->where('branch_id', $branchId)))
            ->get();

        $suppliers = Supplier::query()
            ->with('account')
            ->whereHas('purchaseOrders', fn ($q) => $q->whereBetween('created_at', [$from, $to])
                ->when($branchId !== null, fn ($b) => $b->where('branch_id', $branchId)))
            ->get();

        $totalSpend = round((float) $orders->sum('total'), 2);
        $paymentValue = round((float) $payments->sum('amount'), 2);
        $payable = round((float) Supplier::query()
            ->with('account')
            ->get()
            ->sum(fn (Supplier $supplier) => (float) ($supplier->account->balance ?? 0)), 2);
        $unpaidInvoices = $invoices->where('status', '!=', 'paid');

        $supplierRows = $suppliers->map(function (Supplier $supplier) use ($orders, $payments) {
            $supplierOrders = $orders->where('supplier_id', $supplier->id);
            $supplierPayments = $payments->where('supplier_id', $supplier->id);

            return [
                'id' => (int) $supplier->id,
                'name' => $supplier->name,
                'description' => $supplier->description,
                'po_count' => $supplierOrders->count(),
                'spend' => round((float) $supplierOrders->sum('total'), 2),
                'payments_count' => $supplierPayments->count(),
                'paid' => round((float) $supplierPayments->sum('amount'), 2),
                'outstanding' => round((float) ($supplier->account->balance ?? 0), 2),
            ];
        })->sortByDesc('spend')->values()->all();

        $itemRows = PurchaseItem::query()
            ->whereIn('purchase_order_id', $orders->pluck('id')->all())
            ->get()
            ->groupBy('product_id')
            ->map(function ($lines) {
                $product = Product::query()->find((int) $lines->first()->product_id);

                return [
                    'product' => $product?->name ?? ('Product #'.$lines->first()->product_id),
                    'sku' => $product?->sku,
                    'quantity' => round((float) $lines->sum('quantity'), 3),
                    'value' => round((float) $lines->sum(fn (PurchaseItem $item) => (float) $item->quantity * (float) $item->unit_cost), 2),
                ];
            })
            ->sortByDesc('value')
            ->values()
            ->all();

        $paymentMethods = $payments->groupBy('method')
            ->map(fn ($rows, $method) => [
                'method' => $method ?: 'unspecified',
                'count' => $rows->count(),
                'value' => round((float) $rows->sum('amount'), 2),
            ])
            ->values()
            ->all();

        return ApiResponse::success([
            'title' => 'Suppliers & Purchase Orders Report',
            'business_name' => $business->name,
            'branch_name' => $branch?->name ?? 'All branches',
            'generated_at' => now()->toIso8601String(),
            'from' => $from,
            'to' => $to,
            'stats' => [
                'total_suppliers' => $suppliers->count(),
                'total_po' => $orders->count(),
                'total_spend' => $totalSpend,
                'payments_count' => $payments->count(),
                'payments_value' => $paymentValue,
                'payable' => $payable,
                'unpaid_invoices' => $unpaidInvoices->count(),
                'unpaid_invoice_value' => round((float) $unpaidInvoices->sum('amount'), 2),
            ],
            'suppliers' => $supplierRows,
            'items' => $itemRows,
            'payment_methods' => $paymentMethods,
            'orders' => $orders->map(fn (PurchaseOrder $order) => [
                'reference' => $order->reference,
                'supplier' => $order->supplier?->name,
                'date' => $order->created_at?->toDateString(),
                'status' => $order->status,
                'total' => (float) $order->total,
            ])->values()->all(),
        ]);
    }
}
