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

    public function test_worked_example_part_payment_overpayment_and_credit_note(): void
    {
        [$admin, $supplier, $headers] = $this->boot();

        // Invoice 120,000 → approved.
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 120000);
        $this->submitAndApprove($admin, $headers, $invoiceId);

        $invoice = SupplierInvoice::query()->findOrFail($invoiceId);
        $this->assertEquals(120000, $invoice->balance_due);
        $this->assertEquals(120000, (float) SupplierAccount::query()->where('supplier_id', $supplier->id)->value('balance'));
        $this->assertEquals(120000, (float) SupplierLedgerEntry::query()->where('supplier_id', $supplier->id)->sum('debit'));

        // Pay 50,000 → balance 70,000, receipt #1.
        $this->pay($admin, $headers, $supplier, 50000, [[$invoiceId, 50000]]);
        $invoice->refresh();
        $this->assertEquals(50000, $invoice->amount_allocated);
        $this->assertEquals(70000, $invoice->balance_due);
        $this->assertSame('partially_paid', $invoice->status);
        $this->assertSame(1, SupplierReceipt::query()->count());

        // Pay 80,000 → 70,000 to invoice, 10,000 unapplied credit, receipt #2.
        $this->pay($admin, $headers, $supplier, 80000, [[$invoiceId, 70000]]);
        $invoice->refresh();
        $this->assertEquals(0, $invoice->balance_due);
        $this->assertSame('paid', $invoice->status);
        $this->assertSame(2, SupplierReceipt::query()->count());

        $account = SupplierAccount::query()->where('supplier_id', $supplier->id)->firstOrFail();
        $this->assertEquals(-10000, (float) $account->balance);
        $this->assertEquals(10000, (float) $account->credit_balance);

        // New invoice 40,000; credit note 10,000 applied to it.
        $invoice2Id = $this->createInvoice($admin, $headers, $supplier, 40000);
        $this->submitAndApprove($admin, $headers, $invoice2Id);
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

        $invoice2 = SupplierInvoice::query()->findOrFail($invoice2Id);
        $this->assertEquals(10000, $invoice2->amount_allocated);
        $this->assertEquals(30000, $invoice2->balance_due);
        $account->refresh();
        $this->assertEquals(20000, (float) $account->balance);
        $this->assertEquals(0, (float) $account->credit_balance);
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
            ])->assertOk()->assertJsonPath('data.status', 'draft')->json('data.id');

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
            ])->assertStatus(422)->assertJsonPath('code', 'NO_ITEMS');
    }

    public function test_over_allocation_is_rejected(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 50000);
        $this->submitAndApprove($admin, $headers, $invoiceId);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-payments', [
                'supplier_id' => $supplier->id,
                'amount' => 60000,
                'method' => 'cash',
                'allocations' => [['supplier_invoice_id' => $invoiceId, 'amount' => 60000]],
            ])->assertStatus(422)->assertJsonPath('code', 'OVER_ALLOCATION');
    }

    public function test_payment_history_per_invoice_and_receipt_document(): void
    {
        [$admin, $supplier, $headers] = $this->boot();
        $invoiceId = $this->createInvoice($admin, $headers, $supplier, 90000);
        $this->submitAndApprove($admin, $headers, $invoiceId);
        $this->pay($admin, $headers, $supplier, 40000, [[$invoiceId, 40000]]);

        $history = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/supplier-invoices/{$invoiceId}/payments")
            ->assertOk()->json('data');
        $this->assertCount(1, $history);
        $this->assertEquals(40000, $history[0]['amount']);

        $receipt = SupplierReceipt::query()->firstOrFail();
        $document = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/supplier-receipts/{$receipt->id}/document")
            ->assertOk()->json('data');

        $this->assertSame('Supplier Payment Receipt', $document['document_name']);
        $this->assertSame($supplier->name, $document['supplier']['name']);
        $this->assertCount(1, $document['allocations']);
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
        return (int) $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-invoices', [
                'supplier_id' => $supplier->id,
                'invoice_number' => 'SUP-'.random_int(1000, 9999),
                'issue_date' => now()->toDateString(),
                'due_date' => now()->addDays(30)->toDateString(),
                'items' => [
                    ['description' => 'Goods', 'quantity' => 1, 'unit_price' => $amount, 'tax_rate' => 0],
                ],
            ])->assertOk()->json('data.id');
    }

    private function submitAndApprove(User $admin, array $headers, int $invoiceId): void
    {
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/supplier-invoices/{$invoiceId}/submit")->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/supplier-invoices/{$invoiceId}/approve")->assertOk();
    }

    private function pay(User $admin, array $headers, Supplier $supplier, float $amount, array $allocations): void
    {
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/supplier-payments', [
                'supplier_id' => $supplier->id,
                'amount' => $amount,
                'method' => 'bank_transfer',
                'allocations' => array_map(fn ($row) => [
                    'supplier_invoice_id' => $row[0], 'amount' => $row[1],
                ], $allocations),
            ])->assertOk();
    }
}
