<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Branch;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\StockAdjustment;
use App\Models\SaleSession;
use App\Models\SaleSessionStockCount;
use App\Models\Shift;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StockConfirmationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_template_includes_only_products_in_the_rep_department(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $otherDepartment = Department::query()->firstOrCreate(
            ['business_id' => $branch->business_id, 'name' => 'Test Pharmacy'],
            ['code' => 'TESTP', 'is_active' => true],
        );
        $excluded = Product::query()->where('id', '!=', $product->id)->firstOrFail();
        $excluded->forceFill(['department_id' => $otherDepartment->id])->save();

        $inScope = Product::query()
            ->where('id', '!=', $product->id)
            ->where('id', '!=', $excluded->id)
            ->firstOrFail();
        $inScope->forceFill(['department_id' => $product->department_id])->save();

        $response = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/sale-sessions/stock-count-template?shift_id={$shiftId}&phase=open")
            ->assertOk();

        $productIds = collect($response->json('data.lines'))->pluck('product_id')->all();

        $this->assertContains($product->id, $productIds);
        $this->assertContains($inScope->id, $productIds);
        $this->assertNotContains($excluded->id, $productIds);
        $this->assertSame($rep->department_id, $response->json('data.department_id'));
        $this->assertTrue($response->json('data.required'));
    }

    public function test_opening_a_sale_requires_a_stock_confirmation(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
            ])->assertStatus(422)->assertJsonPath('code', 'STOCK_CONFIRMATION_REQUIRED');

        $this->assertSame(0, SaleSession::query()->count());
    }

    public function test_open_records_count_variance_and_report(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $payload = $this->payload($template, (int) $product->id, 5);

        $response = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $payload,
            ])->assertOk();

        $sessionId = $response->json('data.id');
        $count = SaleSessionStockCount::query()->where('sale_session_id', $sessionId)->firstOrFail();

        $this->assertSame('open', $count->phase);
        $this->assertEquals(5, (float) $count->variance_qty_total);
        $this->assertSame(1, (int) $count->discrepancy_count);
        $this->assertEquals(5, (float) $response->json('data.opening_variance_qty'));

        $report = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/sale-sessions/{$sessionId}/stock-report?phase=open")
            ->assertOk();

        $this->assertNotEmpty($report->json('data.audit_hash'));
        $this->assertEquals(5, collect($report->json('data.lines'))->firstWhere('product_id', $product->id)['variance_qty']);
    }

    public function test_close_requires_confirmation_and_builds_reconciliation(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $openTemplate = $this->template($rep, $headers, $shiftId, 'open');
        $sessionId = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $this->payload($openTemplate, (int) $product->id, 0),
            ])->assertOk()->json('data.id');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/close", ['closing_amount' => 0])
            ->assertStatus(422)
            ->assertJsonPath('code', 'STOCK_CONFIRMATION_REQUIRED');

        $closeTemplate = $this->template($rep, $headers, $shiftId, 'close');
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/close", [
                'closing_amount' => 0,
                'stock_confirmation' => $this->payload($closeTemplate, (int) $product->id, 2),
            ])->assertOk();

        $count = SaleSessionStockCount::query()
            ->where('sale_session_id', $sessionId)
            ->where('phase', 'close')
            ->firstOrFail();

        $this->assertNotNull($count->expected_closing_qty);
        $this->assertNotNull($count->variance_vs_expected_qty);
        $this->assertNotNull($count->system_drift_qty);

        $csv = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->get("/api/v1/sale-sessions/{$sessionId}/stock-report?phase=close&format=csv")
            ->assertOk();

        $this->assertStringContainsString('Variance vs expected', $csv->getContent());
    }

    public function test_template_excludes_inactive_products_without_stock(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $inactive = Product::query()->where('id', '!=', $product->id)->firstOrFail();
        InventoryBalance::query()->where('product_id', $inactive->id)->delete();
        $inactive->forceFill(['is_active' => false])->save();

        $template = $this->template($rep, $headers, $shiftId, 'open');

        $this->assertNotContains($inactive->id, collect($template['lines'])->pluck('product_id')->all());
    }

    public function test_out_of_scope_and_duplicate_lines_are_rejected(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $otherDepartment = Department::query()->firstOrCreate(
            ['business_id' => $branch->business_id, 'name' => 'Out of Scope Dept'],
            ['code' => 'OUTS', 'is_active' => true],
        );
        $otherProduct = Product::query()->where('id', '!=', $product->id)->firstOrFail();
        $otherProduct->forceFill(['department_id' => $otherDepartment->id, 'is_active' => true])->save();

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $payload = $this->payload($template, (int) $product->id, 0);
        $payload['lines'][] = [
            'product_id' => $otherProduct->id,
            'variant_id' => null,
            'counted_qty' => 0,
        ];

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $payload,
            ])->assertStatus(422)->assertJsonPath('code', 'STOCK_LINE_OUT_OF_SCOPE');

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $payload = $this->payload($template, (int) $product->id, 0);
        $payload['lines'][] = $payload['lines'][0];

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $payload,
            ])->assertStatus(422)->assertJsonPath('code', 'STOCK_LINE_DUPLICATE');
    }

    public function test_negative_counted_quantity_is_rejected(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $payload = $this->payload($template, (int) $product->id, 0);
        $payload['lines'][0]['counted_qty'] = -1;

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $payload,
            ])->assertStatus(422);

        $this->assertSame(0, SaleSession::query()->count());
    }

    public function test_stale_snapshot_is_flagged_on_the_report(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $payload = $this->payload($template, (int) $product->id, 1);
        $payload['snapshot_at'] = now()->subMinutes(20)->toIso8601String();

        $sessionId = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $payload,
            ])->assertOk()->json('data.id');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/sale-sessions/{$sessionId}/stock-report?phase=open")
            ->assertOk()
            ->assertJsonPath('data.stale_snapshot', true);
    }

    public function test_confirmation_writes_an_audit_entry(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $this->payload($template, (int) $product->id, 3),
            ])->assertOk();

        $this->assertSame(1, AuditLog::query()->where('action', 'sale.stock_confirmed')->count());
        $this->assertEquals(
            3,
            AuditLog::query()->where('action', 'sale.stock_confirmed')->first()->new_values['variance_qty_total'],
        );
    }

    public function test_manager_can_post_discrepancies_as_stock_adjustments(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'COUNT-VAR-TEST',
            'quantity_received' => 10,
            'quantity_available' => 10,
            'cost_price' => (float) $product->cost_price,
            'status' => 'available',
        ]);
        InventoryBalance::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'quantity' => 10,
            'low_stock_threshold' => (float) $product->low_stock_threshold,
        ]);

        $template = $this->template($rep, $headers, $shiftId, 'open');
        $response = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
                'stock_confirmation' => $this->payload($template, (int) $product->id, -4),
            ])->assertOk();

        $sessionId = $response->json('data.id');
        $count = SaleSessionStockCount::query()->where('sale_session_id', $sessionId)->firstOrFail();

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/stock-counts/{$count->id}/post-adjustments")
            ->assertStatus(403);

        $manager = User::create([
            'name' => 'Adjustment Manager',
            'email' => 'adjust-manager@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $posted = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/stock-counts/{$count->id}/post-adjustments")
            ->assertOk();

        $this->assertCount(1, $posted->json('data.adjustments'));
        $this->assertSame(1, StockAdjustment::query()->count());
        $this->assertEquals(-4, (float) StockAdjustment::query()->first()->quantity);
        $this->assertSame('pending', StockAdjustment::query()->first()->status);
        $this->assertNotNull($count->fresh()->adjustments_posted_at);

        $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/stock-counts/{$count->id}/post-adjustments")
            ->assertStatus(422)
            ->assertJsonPath('code', 'ADJUSTMENTS_ALREADY_POSTED');

        $this->assertSame(1, AuditLog::query()->where('action', 'sale.stock_adjustments_posted')->count());
    }

    public function test_confirmation_can_be_disabled_for_the_business(): void
    {
        [$branch, $product, $rep, $headers, $shiftId] = $this->boot();

        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($admin, 'sanctum')
            ->withHeaders(['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id])
            ->putJson('/api/v1/shifts/config', ['require_stock_confirmation' => false])
            ->assertOk()
            ->assertJsonPath('data.require_stock_confirmation', false);

        $sessionId = $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/sale-sessions/open', [
                'shift_id' => $shiftId,
                'opening_balance' => 0,
            ])->assertOk()->json('data.id');

        $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/sale-sessions/{$sessionId}/close", ['closing_amount' => 0])
            ->assertOk();

        $this->assertSame(0, SaleSessionStockCount::query()->where('sale_session_id', $sessionId)->count());
    }

    /**
     * @return array{0: Branch, 1: Product, 2: User, 3: array<string, string>, 4: int}
     */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        $headers = ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];

        $this->actingAs($admin, 'sanctum')->withHeaders($headers);

        $manager = User::create([
            'name' => 'Shift Manager',
            'email' => 'stock-manager@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'department_id' => $product->department_id,
            'is_active' => true,
        ]);
        $manager->assignRole('Store Manager');

        $rep = User::create([
            'name' => 'Stock Rep',
            'email' => 'stock-rep@demo.local',
            'password' => 'password',
            'business_id' => $branch->business_id,
            'department_id' => $product->department_id,
            'branch_ids' => [$branch->id],
            'is_active' => true,
        ]);
        $rep->assignRole('Sales Representative');

        $shiftId = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/shifts/open', [
                'branch_id' => $branch->id,
                'opening_cash' => 0,
                'assigned_user_ids' => [$rep->id],
            ])->assertOk()->json('data.id');

        return [$branch, $product, $rep, $headers, $shiftId];
    }

    private function template(User $rep, array $headers, int $shiftId, string $phase): array
    {
        return $this->actingAs($rep, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/sale-sessions/stock-count-template?shift_id={$shiftId}&phase={$phase}")
            ->assertOk()
            ->json('data');
    }

    private function payload(array $template, int $productId, float $delta): array
    {
        $lines = collect($template['lines'])->map(fn (array $line) => [
            'product_id' => $line['product_id'],
            'variant_id' => $line['variant_id'],
            'counted_qty' => $line['product_id'] === $productId
                ? (float) $line['system_qty'] + $delta
                : (float) $line['system_qty'],
        ])->values()->all();

        return [
            'snapshot_at' => $template['snapshot_at'],
            'lines' => $lines,
        ];
    }
}
