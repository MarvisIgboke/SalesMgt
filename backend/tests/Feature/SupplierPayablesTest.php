<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Supplier;
use App\Models\SupplierAccount;
use App\Models\SupplierInvoice;
use App\Models\SupplierLedgerEntry;
use App\Models\SupplierReceipt;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SupplierPayablesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_balance_sheet_payments_and_credit_note_without_invoice_allocations(): void
    {
        [$admin, $supplier, $headers] = $this->boot();

        // Invoice 120,000 generated from PO -> 1 approved invoice, Dr 120,000.
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 120000);
        $this->assertEquals(120000, (float) SupplierAccount::query()->where('supplier_id', $supplier->id)->value('balance'));
        $this->assertEquals(120000, (float) SupplierLedgerEntry::query()->where('supplier_id', $supplier->id)->sum('debit'));

        // Pay 50,000 -> payable 70,000, receipt #1.
        $this->pay($admin, $headers, $supplier, 50000);
        $this->assertEquals(70000, (float) SupplierAccount::query()->where('supplier_id', $supplier->id)->value('balance'));
        $this->assertSame(1, SupplierReceipt::query()->count());

        // Pay 80,000 -> payable -10,000, receipt #2.
        $this->pay($admin, $headers, $supplier, 80000);
        $this->assertSame(2, SupplierReceipt::query()->count());

        // New PO/Invoice 40,000 -> payable 30,000; credit note 10,000 -> payable 20,000.
        $invoice2Id = $this->createInvoice($admin, $headers, $supplier, 40000);
        $this->assertEquals(30000, (float) SupplierAccount::query()->where('supplier_id', $supplier->id)->value('balance'));

        $noteId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-credit-notes', [
                'supplier_id' => $supplier->id,
                'supplier_invoice_id' => $invoice2Id,
                'amount' => 10000,
                'reason' => 'Damaged goods',
            ])->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/supplier-credit-notes/{$noteId}/approve")
            ->assertOk();

        $account = SupplierAccount::query()->where('supplier_id', $supplier->id)->firstOrFail();
        $this->assertEquals(20000, (float) $account->balance);
        $this->assertEquals(
            (float) $account->balance,
            (float) SupplierLedgerEntry::query()->where('supplier_id', $supplier->id)->orderByDesc('id')->value('balance_after'),
        );
    }

    public function test_invoice_can_be_built_from_purchased_items(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $product = \App\Models\Product::query()->firstOrFail();

        $order = \App\Models\PurchaseOrder::create([
            'business_id' => $supplier->business_id,
            'branch_id' => \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            'reference' => 'PO-ITEM-TEST',
            'supplier_id' => $supplier->id,
            'status' => 'received',
            'total' => 15000,
            'created_by' => $admin->id,
        ]);
        \App\Models\PurchaseItem::create([
            'purchase_order_id' => $order->id,
            'product_id' => $product->id,
            'quantity' => 3,
            'unit_cost' => 5000,
        ]);

        $items = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/supplier-invoices/purchase-items?supplier_id='.$supplier->id.'&purchase_order_id='.$order->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $items);
        $this->assertSame('purchase_item', $items[0]['source_type']);
        $this->assertSame($product->name, $items[0]['product_name']);

        $invoiceId = (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $order->id,
                'invoice_number' => 'PO-INV-1',
            ])->assertOk()->json('data.id');

        $invoice = SupplierInvoice::query()->with('items')->findOrFail($invoiceId);
        $this->assertCount(1, $invoice->items);
        $this->assertEquals(15000, $invoice->amount);
        $this->assertSame('purchase_item', $invoice->items[0]->source_type);
        $this->assertEquals(3, $invoice->items[0]->quantity);
    }

    public function test_supplier_invoice_can_be_generated_from_po_without_supplier(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = \App\Models\Product::query()->firstOrFail();
        $order = \App\Models\PurchaseOrder::create([
            'business_id' => $branch->business_id, 'branch_id' => $branch->id,
            'reference' => 'SINV-PO-NO-SUP', 'supplier_id' => null, 'status' => 'completed',
            'total' => 4800, 'created_by' => $admin->id,
        ]);
        \App\Models\PurchaseItem::create([
            'purchase_order_id' => $order->id, 'product_id' => $product->id,
            'quantity' => 2, 'unit_cost' => 2400, 'line_total' => 4800,
        ]);

        $invoiceId = (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $order->id,
                'source' => 'purchase_order',
                'source_reference' => $order->reference,
            ])->assertOk()->assertJsonPath('data.status', 'approved')->json('data.id');

        $invoice = SupplierInvoice::query()->with('items')->findOrFail($invoiceId);
        $this->assertSame($order->id, (int) $invoice->purchase_order_id);
        $this->assertEquals(4800, $invoice->amount);
        $this->assertCount(1, $invoice->items);
        $this->assertSame('purchase_item', $invoice->items[0]->source_type);

        // Already-invoiced PO items are not pulled a second time.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $order->id,
            ])->assertStatus(422)->assertJsonPath('code', 'INVOICE_ALREADY_EXISTS');
    }

    public function test_payment_allocations_are_disabled(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 50000);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-payments', [
                'supplier_id' => $supplier->id,
                'amount' => 60000,
                'method' => 'cash',
                'allocations' => [['supplier_invoice_id' => $invoiceId, 'amount' => 60000]],
            ])->assertStatus(422)->assertJsonPath('code', 'ALLOCATIONS_DISABLED');
    }

    public function test_payment_history_per_invoice_and_receipt_document(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 90000);
        $this->submitAndApprove($admin, $headers, $invoiceId);
        $this->pay($admin, $headers, $supplier, 40000);

        $history = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/supplier-invoices/{$invoiceId}/payments")
            ->assertOk()->json('data');
        $this->assertCount(0, $history);

        $receipt = SupplierReceipt::query()->firstOrFail();
        $document = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/supplier-receipts/{$receipt->id}/document")
            ->assertOk()->json('data');

        $this->assertSame('Supplier Payment Receipt', $document['document_name']);
        $this->assertSame($supplier->name, $document['supplier']['name']);
        $this->assertCount(0, $document['allocations']);
        $this->assertEquals(40000, $document['amount']);
    }

    public function test_invoice_document_carries_required_fields(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 15000);
        $this->submitAndApprove($admin, $headers, $invoiceId);

        $document = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/supplier-invoices/{$invoiceId}/document")
            ->assertOk()->json('data');

        $this->assertSame('Supplier Invoice', $document['document_name']);
        $this->assertNotEmpty($document['reference']);
        $this->assertSame($supplier->name, $document['supplier']['name']);
        $this->assertNotEmpty($document['items']);
        $this->assertEquals(15000, $document['total']);
        $this->assertSame($admin->name, $document['approved_by']);
    }

    public function test_supplier_ledger_and_statement(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 25000);
        $this->submitAndApprove($admin, $headers, $invoiceId);

        $entries = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/suppliers/{$supplier->id}/ledger")
            ->assertOk()->json('data');
        $this->assertCount(1, $entries);
        $this->assertEquals(25000, $entries[0]['debit']);

        $statement = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/suppliers/{$supplier->id}/statement")
            ->assertOk()->json('data');
        $this->assertEquals(25000, $statement['closing_balance']);
        $this->assertCount(1, $statement['invoices']);
    }

    public function test_one_po_to_one_invoice_one_payment_to_one_receipt_and_payable_sheet(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 50000);
        $invoice = SupplierInvoice::query()->findOrFail($invoiceId);

        // A second invoice for the same PO is blocked.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $invoice->purchase_order_id,
            ])->assertStatus(422)->assertJsonPath('code', 'INVOICE_ALREADY_EXISTS');

        // Payment with an attached document produces exactly one receipt.
        $payment = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-payments', [
                'supplier_id' => $supplier->id,
                'amount' => 20000,
                'method' => 'bank_transfer',
                'attachment_path' => '/storage/payment-documents/proof.pdf',
            ])->assertOk()->json('data');
        $this->assertSame('/storage/payment-documents/proof.pdf', $payment['attachment_path']);
        $this->assertNotEmpty($payment['receipt_id']);
        $this->assertSame(1, SupplierReceipt::query()->count());

        $sheet = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/suppliers/{$supplier->id}/payable-sheet")
            ->assertOk()->json('data');
        $this->assertEquals(50000, $sheet['totals']['po_total']);
        $this->assertEquals(50000, $sheet['totals']['invoiced']);
        $this->assertEquals(20000, $sheet['totals']['paid']);
        $this->assertEquals(30000, $sheet['totals']['balance_due']);
        $this->assertSame(1, $sheet['totals']['invoice_count']);
        $this->assertSame(0, $sheet['totals']['po_without_invoice']);
        $this->assertSame(1, $sheet['totals']['receipt_count']);
        $this->assertCount(2, $sheet['rows']);
        $this->assertNotEmpty($sheet['rows'][0]['po_reference']);
        $this->assertNotEmpty($sheet['rows'][1]['receipt_reference']);
    }

    public function test_payable_sheet_filters_by_date_range(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $this->createInvoice($admin, $headers, $supplier, 50000);
        $this->pay($admin, $headers, $supplier, 20000);

        $all = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/suppliers/{$supplier->id}/payable-sheet")
            ->assertOk()->json('data');
        $this->assertCount(2, $all['rows']);
        $this->assertEquals(30000, $all['totals']['balance_due']);

        $tomorrow = now()->addDay()->toDateString();
        $empty = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/suppliers/{$supplier->id}/payable-sheet?from={$tomorrow}")
            ->assertOk()->json('data');
        $this->assertCount(0, $empty['rows']);
        // Future window has no entries, but carries forward the opening payable balance.
        $this->assertEquals(30000, $empty['totals']['opening_balance']);
        $this->assertEquals(30000, $empty['totals']['balance_due']);
    }

    /** @return array{0: User, 1: Supplier, 2: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();

        $supplier = Supplier::create([
            'business_id' => $branch->business_id,
            'name' => 'Test Supplier',
            'contact_name' => 'Vendor Rep',
            'email' => 'vendor@example.local',
            'phone' => '08000000000',
            'address' => '1 Vendor Road',
            'created_by' => $admin->id,
        ]);

        return [$admin, $supplier, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }

    private function createInvoice(User $admin, array $headers, Supplier $supplier, float $amount): int
    {
        $order = \App\Models\PurchaseOrder::create([
            'business_id' => $supplier->business_id,
            'branch_id' => Branch::query()->where('code', 'HQ')->firstOrFail()->id,
            'reference' => 'PO-INV-'.strtoupper(substr(bin2hex(random_bytes(3)), 0, 6)),
            'supplier_id' => $supplier->id,
            'status' => 'completed',
            'destination' => 'pos_sale',
            'total' => $amount,
            'created_by' => $admin->id,
        ]);
        \App\Models\PurchaseItem::create([
            'purchase_order_id' => $order->id,
            'product_id' => \App\Models\Product::query()->firstOrFail()->id,
            'quantity' => 1,
            'unit_cost' => $amount,
            'line_total' => $amount,
        ]);

        return (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $order->id,
                'invoice_number' => 'SUP-'.random_int(1000, 9999),
                'issue_date' => now()->toDateString(),
                'due_date' => now()->addDays(30)->toDateString(),
            ])->assertOk()->assertJsonPath('data.status', 'approved')->json('data.id');
    }

    private function submitAndApprove(User $admin, array $headers, int $invoiceId): void
    {
        // Invoices are approved and posted to the ledger on generation from a PO.
    }

    private function pay(User $admin, array $headers, Supplier $supplier, float $amount): void
    {
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-payments', [
                'supplier_id' => $supplier->id,
                'amount' => $amount,
                'method' => 'bank_transfer',
            ])->assertOk();
    }
}
