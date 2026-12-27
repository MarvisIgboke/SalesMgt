<?php

namespace Tests\Feature;

use App\Models\AccountingEntry;
use App\Models\Branch;
use App\Models\Customer;
use App\Models\CustomerDeposit;
use App\Models\CustomerTransaction;
use App\Models\FinanceApproval;
use App\Models\InventoryBalance;
use App\Models\JournalEntry;
use App\Models\JournalLine;
use App\Models\Payment;
use App\Models\PaymentAllocation;
use App\Models\Product;
use App\Models\Sale;
use App\Models\SaleReceipt;
use App\Models\Shift;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosPaymentReceiptTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_cash_charge_creates_one_payment_record_and_one_referenced_receipt(): void
    {
        [$user, $branch, $product] = $this->scene();
        $reference = $this->cart($product, 2);

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference,
            'method' => 'cash',
            'cash_received' => 1000,
        ])->assertOk()->assertJsonPath('data.status', 'completed');

        $sale = Sale::query()->findOrFail($charge->json('data.sale.id'));
        $this->assertEquals(400, (float) $sale->total);
        $this->assertSame(600.0, (float) $sale->change_due);

        $this->assertSame(1, Payment::query()->where('sale_id', $sale->id)->count());
        $payment = Payment::query()->where('sale_id', $sale->id)->firstOrFail();
        $this->assertSame('confirmed', $payment->status);
        $this->assertSame('cash', $payment->method);
        $this->assertSame('pos_sale', $payment->source);
        $this->assertEquals(400, (float) $payment->amount);

        $receipt = SaleReceipt::query()->where('payment_id', $payment->id)->firstOrFail();
        $this->assertSame('issued', $receipt->status);
        $this->assertSame($sale->id, $receipt->sale_id);
        $this->assertStringStartsWith('RCP-', $receipt->reference);
        $this->assertNotSame('RCP-'.str_pad((string) $sale->id, 6, '0', STR_PAD_LEFT), $receipt->reference);
        $this->assertSame($payment->reference, $receipt->snapshot['payment_reference']);
        $this->assertSame($receipt->reference, $charge->json('data.sale.receipt.receipt_number'));
        $this->assertSame(1, PaymentAllocation::query()->where('payment_id', $payment->id)->count());

        $journal = JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->firstOrFail();
        $this->assertSame(2, JournalLine::query()->where('journal_entry_id', $journal->id)->count());
        $this->assertSame(1, AccountingEntry::query()->where('source_type', 'sale')->where('source_id', $sale->id)->count());
        $this->assertSame(0, JournalEntry::query()->where('source_type', 'sale')->where('source_id', $sale->id)->count());

        $this->getJson('/api/v1/pos/payments')->assertOk()->assertJsonPath('data.0.id', $payment->id);
        $this->getJson('/api/v1/pos/payments/'.$payment->id)->assertOk()
            ->assertJsonPath('data.receipt_reference', $receipt->reference);
        $this->getJson('/api/v1/pos/sales/'.$sale->id.'/payments')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/pos/sales/'.$sale->id.'/receipts')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/pos/sale-receipts/'.$receipt->id)->assertOk()->assertJsonPath('data.payment_id', $payment->id);
        $this->getJson('/api/v1/pos/receipts/'.$receipt->reference)->assertOk()
            ->assertJsonPath('data.receipt_number', $receipt->reference);
    }

    public function test_split_tender_creates_one_payment_and_receipt_per_tender(): void
    {
        [$user, $branch, $product] = $this->scene();
        $reference = $this->cart($product, 2);

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference,
            'method' => 'split',
            'split' => [
                ['method' => 'cash', 'amount' => 150],
                ['method' => 'card', 'amount' => 250],
            ],
        ])->assertOk()->assertJsonPath('data.status', 'completed');

        $sale = Sale::query()->findOrFail($charge->json('data.sale.id'));
        $payments = Payment::query()->where('sale_id', $sale->id)->orderBy('id')->get();
        $this->assertCount(2, $payments);
        $this->assertSame('cash', $payments[0]->method);
        $this->assertSame('card', $payments[1]->method);
        $this->assertEquals($payments[0]->payment_group_id, $payments[1]->payment_group_id);
        $this->assertEquals(400, (float) $sale->paid_amount);

        foreach ($payments as $payment) {
            $receipt = SaleReceipt::query()->where('payment_id', $payment->id)->firstOrFail();
            $this->assertSame($sale->id, $receipt->sale_id);
            $this->assertSame($receipt->reference, $receipt->snapshot['receipt_number']);
            $this->assertSame(1, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());
        }
        $this->assertSame(2, SaleReceipt::query()->where('sale_id', $sale->id)->count());
    }

    public function test_deposit_sale_creates_payment_record_without_double_posting(): void
    {
        [$user, $branch, $product] = $this->scene();
        $customer = $this->customer($branch);
        $deposit = CustomerDeposit::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'customer_id' => $customer->id,
            'reference' => 'CDEP-PAY-TEST',
            'amount' => 5000,
            'available_balance' => 5000,
            'method' => 'cash',
            'status' => 'active',
            'opened_by' => $user->id,
        ]);

        $cartRef = $this->postJson('/api/v1/pos/cart/items', [
            'product_id' => $product->id, 'quantity' => 1,
        ])->assertOk()->json('data.reference');

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $cartRef,
            'customer_id' => $customer->id,
            'method' => 'deposit',
            'customer_deposit_id' => $deposit->id,
        ])->assertOk()->assertJsonPath('data.status', 'completed');

        $sale = Sale::query()->findOrFail($charge->json('data.sale.id'));
        $payment = Payment::query()->where('sale_id', $sale->id)->firstOrFail();
        $this->assertSame('deposit_deduction', $payment->source);
        $this->assertSame('deposit', $payment->method);
        $this->assertSame($deposit->id, $payment->customer_deposit_id);
        $this->assertNotNull(SaleReceipt::query()->where('payment_id', $payment->id)->first());
        $this->assertEquals(4800, (float) $deposit->fresh()->available_balance);
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());
        $this->assertSame(0, AccountingEntry::query()->where('source_type', 'customer_deposit_deduction')->count());
        $this->assertEquals(0.0, (float) CustomerTransaction::query()->where('sale_id', $sale->id)->sum('debit'));
    }

    public function test_credit_sale_creates_payment_record_and_customer_ledger_charge(): void
    {
        [$user, $branch, $product] = $this->scene();
        $customer = $this->customer($branch);
        $cartRef = $this->postJson('/api/v1/pos/cart/items', [
            'product_id' => $product->id, 'quantity' => 1,
        ])->assertOk()->json('data.reference');

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $cartRef,
            'customer_id' => $customer->id,
            'method' => 'credit',
        ])->assertOk()->assertJsonPath('data.status', 'completed');

        $sale = Sale::query()->findOrFail($charge->json('data.sale.id'));
        $payment = Payment::query()->where('sale_id', $sale->id)->firstOrFail();
        $this->assertSame('credit_settlement', $payment->source);
        $this->assertSame('credit', $sale->payment_status);
        $this->assertNotNull(SaleReceipt::query()->where('payment_id', $payment->id)->first());

        $tx = CustomerTransaction::query()->where('sale_id', $sale->id)->firstOrFail();
        $this->assertSame($payment->id, $tx->pos_payment_id);
        $this->assertEquals(200, (float) $tx->debit);
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());
    }

    public function test_full_gate_keeps_payments_pending_and_posts_once_on_finance_approval(): void
    {
        $this->setFinanceMode('full_gate');
        [$user, $branch, $product] = $this->scene();
        $reference = $this->cart($product, 1);

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference,
            'method' => 'cash',
            'cash_received' => 500,
        ])->assertOk()->assertJsonPath('data.status', 'awaiting_verification');

        $sale = Sale::query()->findOrFail($charge->json('data.sale.id'));
        $payment = Payment::query()->where('sale_id', $sale->id)->firstOrFail();
        $this->assertSame('pending', $payment->status);
        $this->assertSame(0, SaleReceipt::query()->where('payment_id', $payment->id)->count());
        $this->assertSame(0, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());

        $approval = FinanceApproval::query()->where('subject_type', 'sale')->where('subject_id', $sale->id)->firstOrFail();
        $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/finance/requests/'.$approval->id.'/decide', ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('confirmed', $payment->fresh()->status);
        $this->assertSame(1, SaleReceipt::query()->where('payment_id', $payment->id)->count());
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());
        $this->assertSame('paid', $sale->fresh()->payment_status);

        // Idempotent second confirmation posts nothing new.
        app(\App\Services\SalePaymentService::class)->confirm($payment, $user);
        $this->assertSame(1, SaleReceipt::query()->where('payment_id', $payment->id)->count());
        $this->assertSame(1, JournalEntry::query()->where('source_type', 'payment')->where('source_id', $payment->id)->count());
    }

    public function test_finance_rejection_voids_pending_payment_records(): void
    {
        $this->setFinanceMode('full_gate');
        [$user, $branch, $product] = $this->scene();
        $reference = $this->cart($product, 1);

        $charge = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference, 'method' => 'cash',
        ])->assertOk();
        $saleId = $charge->json('data.sale.id');
        $approval = FinanceApproval::query()->where('subject_type', 'sale')->where('subject_id', $saleId)->firstOrFail();

        $this->actingAs($user, 'sanctum')
            ->postJson('/api/v1/finance/requests/'.$approval->id.'/decide', ['decision' => 'rejected'])
            ->assertOk();

        $this->assertSame('voided', Payment::query()->where('sale_id', $saleId)->firstOrFail()->status);
        $this->assertSame(0, SaleReceipt::query()->where('sale_id', $saleId)->count());
    }

    public function test_legacy_backfill_is_idempotent_and_links_receipts_by_payment(): void
    {
        [$user, $branch, $product] = $this->scene();
        $reference = $this->cart($product, 1);
        $saleId = $this->postJson('/api/v1/pos/sales/charge', [
            'reference' => $reference, 'method' => 'cash',
        ])->assertOk()->json('data.sale.id');

        $migration = require database_path('migrations/2026_12_27_000001_remodel_pos_sale_payments.php');
        $migration->up();

        $this->assertSame(1, Payment::query()->where('sale_id', $saleId)->count());
        $this->assertSame(1, SaleReceipt::query()->where('sale_id', $saleId)->count());
        $this->assertSame(1, PaymentAllocation::query()->where('sale_id', $saleId)->count());
    }

    /** @return array{0: User, 1: Branch, 2: Product} */
    private function scene(): array
    {
        $user = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $user->assignRole('Sales Representative');
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        $this->actingAs($user, 'sanctum')
            ->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]);

        $shift = Shift::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SHF-PPR-'.$branch->id,
            'user_id' => $user->id,
            'status' => 'open',
            'assigned_user_ids' => [],
            'opened_at' => now(),
            'opening_cash' => 0,
            'expected_cash' => 0,
        ]);

        $this->postJson('/api/v1/sale-sessions/open', [
            'shift_id' => $shift->id,
            'opening_balance' => 0,
            'stock_confirmation' => $this->stockConfirmation(),
        ])->assertOk();

        StockBatch::query()->create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'batch_number' => 'PPR-'.$product->id,
            'quantity_received' => 50,
            'quantity_available' => 50,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
        ]);
        InventoryBalance::query()->create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'quantity' => 50,
            'low_stock_threshold' => 0,
        ]);

        return [$user, $branch, $product];
    }

    private function cart(Product $product, float $quantity): string
    {
        return $this->postJson('/api/v1/pos/cart/items', [
            'product_id' => $product->id,
            'quantity' => $quantity,
        ])->assertOk()->json('data.reference');
    }

    private function customer(Branch $branch): Customer
    {
        return Customer::query()->create([
            'business_id' => $branch->business_id,
            'name' => 'POS Pay Customer',
            'phone' => '+2348000000001',
            'segment_tier' => 'standard',
            'is_active' => true,
        ]);
    }
}
