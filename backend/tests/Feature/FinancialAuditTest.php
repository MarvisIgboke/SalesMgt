<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\FinancialAudit;
use App\Models\Payment;
use App\Models\Product;
use App\Models\Sale;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FinancialAuditTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_financial_audit_lifecycle_and_permissions(): void
    {
        [$branch, $sale] = $this->scene();
        $auditor = $this->user('fa@demo.local', 'Financial Auditor', 'Financial Auditor');
        $officer = $this->user('fo@demo.local', 'Finance Officer', 'Finance Officer');
        $admin = $this->user('fab@demo.local', 'Finance Admin', 'Business Admin');

        $created = $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/financial-audits', [
                'title' => 'December sales',
                'period_from' => now()->toDateString(),
                'period_to' => now()->toDateString(),
                'branch_id' => $branch->id,
            ])->assertOk()->json('data');

        $this->assertSame('draft', $created['status']);
        $this->assertCount(1, $created['lines']);
        $this->assertSame('pending', $created['lines'][0]['review_status']);

        $auditId = $created['id'];
        $lineId = $created['lines'][0]['id'];

        $this->actingAs($officer, 'sanctum')->withHeaders($this->headers($branch))
            ->putJson("/api/v1/financial-audits/{$auditId}/lines/{$lineId}", [
                'review_status' => 'confirmed',
            ])->assertStatus(403);

        $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->putJson("/api/v1/financial-audits/{$auditId}/lines/{$lineId}", [
                'review_status' => 'confirmed',
                'bank_reference' => 'TRX-123',
                'bank_amount' => 500,
                'bank_statement_date' => now()->toDateString(),
                'comment' => 'Matched to bank statement.',
            ])->assertOk();

        $show = $this->actingAs($officer, 'sanctum')->withHeaders($this->headers($branch))
            ->getJson("/api/v1/financial-audits/{$auditId}")
            ->assertOk()->json('data');

        $this->assertSame('confirmed', $show['lines'][0]['review_status']);
        $this->assertEquals(0, $show['lines'][0]['bank_variance']);
        $this->assertSame(1, $show['summary']['by_status']['confirmed']);

        $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/financial-audits/{$auditId}/submit")
            ->assertOk()->assertJsonPath('data.status', 'submitted');

        $this->actingAs($auditor, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/financial-audits/{$auditId}/finalize")
            ->assertStatus(403);

        $this->actingAs($admin, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson("/api/v1/financial-audits/{$auditId}/finalize", ['notes' => 'Reviewed and signed off.'])
            ->assertOk()
            ->assertJsonPath('data.status', 'finalized');

        $this->assertNotNull(FinancialAudit::query()->findOrFail($auditId)->finalized_at);
    }

    /**
     * @return array{0: Branch, 1: Sale}
     */
    private function scene(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $product = Product::query()->where('sku', 'WTR-75')->firstOrFail();
        $rep = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $customer = Customer::query()->first();

        $sale = Sale::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'reference' => 'SAL-FA-TEST',
            'user_id' => $rep->id,
            'customer_id' => $customer?->id,
            'status' => 'verified',
            'verification_status' => 'verified',
            'subtotal' => 500,
            'total' => 500,
            'currency' => 'NGN',
            'payment_status' => 'paid',
            'paid_amount' => 500,
        ]);

        Payment::query()->create([
            'business_id' => $branch->business_id,
            'branch_id' => $branch->id,
            'sale_id' => $sale->id,
            'reference' => 'PAY-FA-TEST',
            'method' => 'cash',
            'amount' => 500,
            'status' => 'confirmed',
        ]);

        return [$branch, $sale];
    }

    private function user(string $email, string $name, string $role): User
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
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
    }

    /**
     * @return array<string, string>
     */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
