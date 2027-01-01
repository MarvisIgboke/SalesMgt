<?php
require __DIR__.'/vendor/autoload.php';
$app = require_once __DIR__.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

use App\Models\Branch;
use App\Models\Business;
use App\Models\Customer;
use App\Models\Department;
use App\Models\FinanceApproval;
use App\Models\InventoryBalance;
use App\Models\Payment;
use App\Models\PosCart;
use App\Models\PosInvoice;
use App\Models\Product;
use App\Models\ProductUnit;
use App\Models\Sale;
use App\Models\SaleSession;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\User;
use App\Services\FinanceApprovalService;
use App\Services\PosInvoiceService;
use App\Support\TenantContext;
use Illuminate\Support\Facades\DB;

$created = [];
try {
    $user = User::first();
    $business = Business::first();
    $branch = Branch::first();
    TenantContext::setBusinessId($business->id);
    TenantContext::setBranchId($branch->id);

    $customer = Customer::create(['business_id' => $business->id, 'name' => 'Smoke Customer']);
    $created[] = [$customer, 'delete'];
    $department = Department::create(['business_id' => $business->id, 'name' => 'Smoke Dept', 'code' => 'SMK', 'is_active' => true]);
    $created[] = [$department, 'delete'];
    $product = Product::create([
        'business_id' => $business->id, 'department_id' => $department->id,
        'name' => 'Smoke Product', 'sku' => 'SMOKE-INV-1',
        'cost_price' => 100, 'selling_price' => 250, 'is_active' => true,
    ]);
    $created[] = [$product, 'delete'];
    $unit = ProductUnit::create([
        'business_id' => $business->id, 'product_id' => $product->id, 'name' => 'Piece',
        'conversion_factor' => 1, 'is_base' => true, 'selling_price' => 250, 'is_active' => true,
    ]);
    $created[] = [$unit, 'delete'];
    $batch = StockBatch::create([
        'business_id' => $business->id, 'branch_id' => $branch->id, 'vault' => 'pos_sale',
        'product_id' => $product->id, 'batch_number' => 'SMOKE-B1',
        'quantity_received' => 10, 'quantity_available' => 10, 'cost_price' => 100, 'status' => 'active',
    ]);
    $created[] = [$batch, 'delete'];
    $balance = InventoryBalance::create([
        'business_id' => $business->id, 'branch_id' => $branch->id,
        'product_id' => $product->id, 'variant_id' => null, 'quantity' => 10,
    ]);
    $created[] = [$balance, 'delete'];
    $shift = Shift::create([
        'business_id' => $business->id, 'branch_id' => $branch->id, 'reference' => 'SMOKE-SHIFT',
        'user_id' => $user->id, 'status' => 'open', 'opened_at' => now(), 'opening_cash' => 0,
    ]);
    $created[] = [$shift, 'delete'];
    $session = SaleSession::create([
        'business_id' => $business->id, 'branch_id' => $branch->id, 'reference' => 'SMOKE-SESS',
        'shift_id' => $shift->id, 'user_id' => $user->id, 'status' => 'open',
        'opened_at' => now(), 'opening_balance' => 0, 'expected_cash' => 0,
        'opening_stock_qty' => 10, 'opening_stock_value' => 1000,
    ]);
    $created[] = [$session, 'delete'];

    $cart = PosCart::create([
        'business_id' => $business->id, 'branch_id' => $branch->id, 'user_id' => $user->id,
        'reference' => 'SMOKE-CART', 'customer_id' => $customer->id, 'state' => 'open',
        'currency' => 'NGN', 'subtotal' => 500, 'discount_total' => 0, 'tax_total' => 0, 'total' => 500,
        'items' => [[
            'id' => 1, 'product_id' => $product->id, 'variant_id' => null, 'product_unit_id' => $unit->id,
            'product_name' => $product->name, 'sku' => $product->sku, 'unit_name' => 'Piece',
            'quantity' => 2, 'base_quantity' => 2, 'conversion_factor' => 1,
            'base_unit_price' => 250, 'unit_price' => 250, 'discount' => 0, 'tax' => 0, 'line_total' => 500,
        ]],
    ]);
    $created[] = [$cart, 'delete'];

    $salesBefore = Sale::count();
    $paymentsBefore = Payment::count();

    $invoice = app(PosInvoiceService::class)->issue($user, $cart, ['customer_id' => $customer->id]);
    $created[] = [$invoice, 'delete'];
    $approval = FinanceApproval::where('subject_type', 'pos_invoice')->where('subject_id', $invoice->id)->firstOrFail();
    $created[] = [$approval, 'delete'];

    echo 'ISSUED: '.$invoice->reference.' status='.$invoice->status
        .' items='.$invoice->items()->count()
        .' cart_items='.count($cart->fresh()->items ?? [])
        .' stock='.$batch->fresh()->quantity_available
        .' sales='.(Sale::count() - $salesBefore)
        .' payments='.(Payment::count() - $paymentsBefore).PHP_EOL;

    $approval->forceFill(['new_values' => ['payment_method' => 'cash']])->save();
    app(FinanceApprovalService::class)->decide($approval, 'approved', $user, 'Payment confirmed');

    $invoice->refresh();
    $sale = $invoice->sale;
    if ($sale) $created[] = [$sale, 'delete'];
    echo 'APPROVED: status='.$invoice->status
        .' payment='.$invoice->payment_method
        .' sale='.($sale?->reference ?? 'NULL')
        .' sale_items='.($sale?->items()->count() ?? 0)
        .' payments='.(Payment::count() - $paymentsBefore)
        .' stock='.$batch->fresh()->quantity_available.PHP_EOL;
} catch (Throwable $e) {
    echo 'ERR: '.$e->getMessage().' @ '.$e->getFile().':'.$e->getLine().PHP_EOL;
} finally {
    foreach (array_reverse($created) as [$model, $action]) {
        try { $model->delete(); } catch (Throwable $ignored) {}
    }
    echo 'CLEANED'.PHP_EOL;
}
