<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\ReportRun;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReportRunsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        $this->setFinanceMode('verification_only');
    }

    public function test_catalogue_lists_report_types(): void
    {
        [$admin, $branch, $headers] = $this->boot();

        $catalogue = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/reports/catalogue')
            ->assertOk()->json('data');

        $this->assertNotEmpty($catalogue);
        $this->assertContains('end_of_day', array_column($catalogue, 'key'));
        $this->assertContains('sales', array_column($catalogue, 'key'));
    }

    public function test_report_run_is_frozen_with_header_information_and_hash(): void
    {
        [$admin, $branch, $headers] = $this->boot();

        $run = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/reports/runs', [
                'report_type' => 'end_of_day',
                'branch_id' => $branch->id,
                'from' => now()->toDateString(),
                'to' => now()->toDateString(),
            ])->assertOk()->json('data');

        $this->assertSame('generated', $run['status']);
        $this->assertSame(1, $run['revision']);
        $this->assertNotEmpty($run['audit_hash']);
        $this->assertSame($admin->name, $run['generated_by_name']);

        $document = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/reports/runs/{$run['id']}")
            ->assertOk()->json('data.payload');

        $this->assertSame('End of Day Report', $document['report_name']);
        $this->assertNotEmpty($document['business_name']);
        $this->assertNotNull($document['business_address']);
        $this->assertSame($admin->name, $document['user_name']);
        $this->assertSame('Business Admin', $document['user_position']);
        $this->assertSame(now()->toDateString(), $document['report_date']);
        $this->assertNotEmpty($document['sections']);
        $this->assertSame('Headline', $document['sections'][0]['title']);
    }

    public function test_full_submission_workflow(): void
    {
        [$admin, $branch, $headers] = $this->boot();
        $manager = User::query()->where('email', 'manager@demo.local')->first();
        if ($manager === null) {
            $manager = User::create([
                'name' => 'Workflow Manager', 'email' => 'workflow-manager@demo.local',
                'password' => 'password', 'business_id' => $branch->business_id,
                'branch_ids' => [$branch->id], 'salary' => 0, 'is_active' => true,
            ]);
            $manager->assignRole('Store Manager');
        }

        $runId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/reports/runs', [
                'report_type' => 'end_of_day', 'branch_id' => $branch->id,
            ])->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/verify")
            ->assertOk()->assertJsonPath('data.status', 'verified');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/submit", ['recipients' => [$admin->id]])
            ->assertOk()->assertJsonPath('data.status', 'submitted');

        $inbox = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/reports/runs/inbox')
            ->assertOk()->json('data');
        $this->assertNotEmpty($inbox);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/acknowledge", ['notes' => 'Reviewed'])
            ->assertOk()->assertJsonPath('data.status', 'final');

        $this->assertSame('final', ReportRun::query()->findOrFail($runId)->status);
    }

    public function test_rejection_returns_report_for_revision(): void
    {
        [$admin, $branch, $headers] = $this->boot();

        $runId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/reports/runs', ['report_type' => 'end_of_day', 'branch_id' => $branch->id])
            ->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/verify")->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/submit", ['recipients' => [$admin->id]])->assertOk();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/reports/runs/{$runId}/reject", ['reason' => 'Missing power section'])
            ->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->assertSame('Missing power section', ReportRun::query()->findOrFail($runId)->notes);

        $revision = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/reports/runs', [
                'report_type' => 'end_of_day', 'branch_id' => $branch->id, 'revision_of' => $runId,
            ])->assertOk()->json('data');

        $this->assertSame(2, $revision['revision']);
        $this->assertSame($runId, $revision['previous_run_id'] ?? ReportRun::query()->find($revision['id'])->previous_run_id);
    }

    public function test_export_contains_business_name_and_audit_hash(): void
    {
        [$admin, $branch, $headers] = $this->boot();

        $runId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/reports/runs', ['report_type' => 'end_of_day', 'branch_id' => $branch->id])
            ->assertOk()->json('data.id');

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->get("/api/v1/reports/runs/{$runId}/export")
            ->assertOk();

        $this->assertStringContainsString('End of Day Report', $response->getContent());
        $this->assertStringContainsString('Audit hash', $response->getContent());
        $this->assertStringContainsString(ReportRun::query()->findOrFail($runId)->audit_hash, $response->getContent());
    }

    /** @return array{0: User, 1: Branch, 2: array<string, string>} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();

        return [$admin, $branch, ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id]];
    }
}
