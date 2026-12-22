<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\InventoryTransaction;
use App\Models\Product;
use App\Models\StockAdjustment;
use App\Models\StockBatch;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class VaultAuditReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_auditor_report_is_scoped_to_selected_vault_and_batch(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $auditor = User::create([
            'name' => 'Vault Auditor', 'email' => 'vault-auditor@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $auditor->assignRole('Auditor');
        $admin = User::create([
            'name' => 'Vault Audit Admin', 'email' => 'vault-audit-admin@demo.local', 'password' => 'password',
            'business_id' => (int) $branch->business_id, 'branch_ids' => [$branch->id], 'is_active' => true,
        ]);
        $admin->assignRole('Business Admin');
        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $storeBatch = StockBatch::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'vault' => 'store',
            'product_id' => $product->id,
            'batch_number' => 'BAT-STORE-AUDIT',
            'expiry_date' => now()->addDays(40)->toDateString(),
            'quantity_received' => 20,
            'quantity_available' => 20,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
        ]);
        $posBatch = StockBatch::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'vault' => 'pos_sale',
            'product_id' => $product->id,
            'batch_number' => 'BAT-POS-AUDIT',
            'quantity_received' => 10,
            'quantity_available' => 10,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => (int) $branch->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'quantity' => 10,
        ]);

        $created = $this->actingAs($auditor, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/audits', [
                'branch_id' => $branch->id,
                'vault' => 'store',
                'audit_date' => now()->toDateString(),
            ])->assertOk()->json('data');

        $this->assertSame('store', $created['vault']);
        $this->assertCount(1, $created['lines']);
        $line = $created['lines'][0];
        $this->assertSame('store', $line['vault']);
        $this->assertEquals(20, $line['system_qty']);
        $this->assertSame('BAT-STORE-AUDIT', $line['batch_number']);
        $this->assertSame(now()->addDays(40)->toDateString(), $line['expiry_date']);

        $auditId = (int) $created['id'];
        $this->actingAs($auditor, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/audits/{$auditId}", [
                'general_findings' => 'Three units missing in store vault.',
                'lines' => [['id' => $line['id'], 'counted_qty' => 17]],
            ])->assertOk()->assertJsonPath('data.summary.variance_qty', -3);

        $this->actingAs($auditor, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/audits/{$auditId}/submit")->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/audits/{$auditId}/execute")
            ->assertOk()->assertJsonPath('data.status', 'executed');

        $this->assertEquals(17, (float) $storeBatch->fresh()->quantity_available);
        $this->assertEquals(10, (float) $posBatch->fresh()->quantity_available);
        $this->assertEquals(10, (float) InventoryBalance::query()
            ->where('branch_id', $branch->id)->where('product_id', $product->id)->value('quantity'));

        $adjustment = StockAdjustment::query()->where('reason', 'like', 'Audit%')->firstOrFail();
        $this->assertSame('store', $adjustment->vault);
        $this->assertEquals($storeBatch->id, $adjustment->batch_id);

        $tx = InventoryTransaction::query()->where('type', 'adjustment')->where('vault', 'store')->firstOrFail();
        $this->assertEquals(-3, (float) $tx->quantity);
        $this->assertEquals($storeBatch->id, $tx->batch_id);

        $csv = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->get("/api/v1/audits/{$auditId}/export")->assertOk()->getContent();
        $this->assertStringContainsString('Vault', (string) $csv);
        $this->assertStringContainsString('BAT-STORE-AUDIT', (string) $csv);
    }
}
