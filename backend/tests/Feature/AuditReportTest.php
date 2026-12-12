<?php

namespace Tests\Feature;

use App\Models\Audit;
use App\Models\AuditExecution;
use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\StockBatch;
use App\Models\StockAdjustment;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuditReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_full_audit_lifecycle_with_role_gates(): void
    {
        [$branch, $product, $auditor, $manager, $admin] = $this->scene();

        $created = $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/audits', [
                'branch_id' => $branch->id,
                'audit_date' => now()->toDateString(),
            ])->assertOk()->json('data');

        $this->assertSame('draft', $created['status']);
        $this->assertCount(1, $created['lines']);
        $this->assertEquals(10, $created['lines'][0]['system_qty']);

        $auditId = $created['id'];
        $lineId = $created['lines'][0]['id'];

        $updated = $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->putJson("/api/v1/audits/{$auditId}", [
                'general_findings' => 'Two units missing on shelf.',
                'recommendations' => 'Investigate and adjust stock.',
                'lines' => [[
                    'id' => $lineId,
                    'counted_qty' => 8,
                    'note' => 'Short count',
                ]],
            ])->assertOk()->json('data');

        $this->assertEquals(-2, $updated['summary']['variance_qty']);
        $this->assertSame(1, $updated['summary']['discrepancy_count']);

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson("/api/v1/audits/{$auditId}")->assertOk();

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->putJson("/api/v1/audits/{$auditId}", ['general_findings' => 'Hacked'])
            ->assertStatus(403);

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/audits/{$auditId}/execute")
            ->assertStatus(403);

        $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/audits/{$auditId}/submit")
            ->assertOk()->assertJsonPath('data.status', 'submitted');

        $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/audits/{$auditId}/execute")
            ->assertStatus(403);

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/audits/{$auditId}/execute")
            ->assertOk()
            ->assertJsonPath('data.status', 'executed');

        $this->assertEquals(8, (float) InventoryBalance::query()
            ->where('product_id', $product->id)->value('quantity'));
        $this->assertSame(1, AuditExecution::query()->where('audit_id', $auditId)->count());
        $this->assertSame(1, StockAdjustment::query()->where('product_id', $product->id)->count());
        $this->assertNotNull(Audit::query()->findOrFail($auditId)->executed_at);

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/audits/{$auditId}/execute")
            ->assertStatus(422)
            ->assertJsonPath('code', 'AUDIT_ALREADY_EXECUTED');
    }

    public function test_auditor_cannot_execute_and_manager_is_read_only(): void
    {
        [$branch, $product, $auditor, $manager, $admin] = $this->scene();

        $this->assertFalse($auditor->can('audit.execute'));
        $this->assertTrue($auditor->can('audit.record'));
        $this->assertFalse($manager->can('audit.record'));
        $this->assertTrue($manager->can('audit.view'));
        $this->assertFalse($manager->can('audit.execute'));
        $this->assertTrue($admin->can('audit.execute'));
    }

    /**
     * @return array{0: Branch, 1: Product, 2: User, 3: User, 4: User}
     */
    private function scene(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();

        StockBatch::create([
            'business_id' => $product->business_id,
            'branch_id' => $branch->id,
            'product_id' => $product->id,
            'variant_id' => null,
            'batch_number' => 'AUD-TEST',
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
            'low_stock_threshold' => 0,
        ]);

        $makeUser = function (string $email, string $name, string $role) use ($branch) {
            $user = User::create([
                'name' => $name,
                'email' => $email,
                'password' => 'password',
                'business_id' => $branch->business_id,
                'branch_ids' => [$branch->id],
                'salary' => 0,
                'is_active' => true,
            ]);
            $user->assignRole($role);

            return $user;
        };

        return [
            $branch,
            $product,
            $makeUser('auditor@demo.local', 'Auditor One', 'Auditor'),
            $makeUser('audit-manager@demo.local', 'Audit Manager', 'Store Manager'),
            $makeUser('audit-admin@demo.local', 'Audit Admin', 'Business Admin'),
        ];
    }

    /**
     * @return array<string, string>
     */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
