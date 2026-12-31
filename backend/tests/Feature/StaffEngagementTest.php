<?php

namespace Tests\Feature;

use App\Models\Department;
use App\Models\Shift;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class StaffEngagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_dashboard_returns_stats_charts_and_performance(): void
    {
        [$admin, $headers, $department] = $this->boot();

        $data = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/dashboard')->assertOk()->json('data');

        $this->assertArrayHasKey('total_staff', $data['stats']);
        $this->assertArrayHasKey('active_staff', $data['stats']);
        $this->assertArrayHasKey('on_duty', $data['stats']);
        $this->assertArrayHasKey('total_departments', $data['stats']);
        $this->assertArrayHasKey('active_shift_sales', $data);
        $this->assertIsArray($data['department_mix']);
        $this->assertIsArray($data['sales_by_staff']);
        $this->assertIsArray($data['sales_trend']);
        $this->assertIsArray($data['performance']);
        $this->assertIsArray($data['department_performance']);
        $this->assertArrayHasKey('from', $data['filters']);
        $this->assertArrayHasKey('to', $data['filters']);

        $filtered = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/dashboard?from=2026-01-01&to=2026-01-31')
            ->assertOk()->json('data');
        $this->assertSame('2026-01-01', $filtered['filters']['from']);
        $this->assertSame('2026-01-31', $filtered['filters']['to']);
    }

    public function test_staff_list_can_be_filtered_and_toggled(): void
    {
        [$admin, $headers, $department] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $staff->forceFill(['sex' => 'female', 'department_id' => $department->id])->save();

        $filtered = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff?sex=female&department_id='.$department->id)
            ->assertOk()->json('data');
        $this->assertCount(1, $filtered);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/{$staff->id}/toggle")
            ->assertOk()->assertJsonPath('data.is_active', false);
        $this->assertFalse((bool) $staff->fresh()->is_active);
    }

    public function test_engagement_documents_can_be_uploaded_and_listed(): void
    {
        \Illuminate\Support\Facades\Storage::fake('public');
        [$admin, $headers] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        $data = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/staff/engagement/announcements', [
                'title' => 'Policy update', 'body' => 'See attached memo.', 'audience' => 'all',
                'documents' => [
                    UploadedFile::fake()->create('memo.pdf', 20, 'application/pdf'),
                    UploadedFile::fake()->create('sheet.xlsx', 20, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
                ],
            ])->assertOk()->json('data');

        $this->assertCount(2, $data['documents']);
        $this->assertSame('memo.pdf', $data['documents'][0]['original_name']);
        $this->assertStringStartsWith('/storage/staff-engagement/', $data['documents'][0]['path']);
        $this->assertStringContainsString('/api/v1/engagement-documents/', $data['documents'][0]['url']);

        // Signed preview URL opens without an Authorization header (new browser tab).
        \Illuminate\Support\Facades\Auth::forgetGuards();
        $this->get($data['documents'][0]['url'])
            ->assertOk()
            ->assertHeader('Content-Type', 'application/pdf');
        $this->get($data['documents'][0]['url'].'&tampered=1')->assertForbidden();

        $listed = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/announcements')
            ->assertOk()->json('data');
        $this->assertCount(2, $listed[0]['documents']);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/staff/engagement/queries', [
                'staff_id' => $staff->id, 'title' => 'Check sheet', 'message' => 'Review attached.',
                'documents' => [UploadedFile::fake()->image('proof.png')],
            ])->assertOk()->assertJsonCount(1, 'data.documents');
    }

    public function test_announcement_query_task_and_comment_flows(): void
    {
        [$admin, $headers] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/announcements', [
                'title' => 'Meeting', 'body' => 'Daily briefing at 9am.', 'audience' => 'all',
            ])->assertOk();
        $this->assertCount(1, $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/announcements')->assertOk()->json('data'));

        $queryId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/queries', [
                'staff_id' => $staff->id, 'title' => 'Till variance', 'message' => 'Explain yesterday variance.',
            ])->assertOk()->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/queries/{$queryId}/respond", ['response' => 'Resolved.'])
            ->assertOk()->assertJsonPath('data.status', 'resolved');

        $taskId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/tasks', [
                'staff_id' => $staff->id, 'title' => 'Count stock', 'description' => 'Count aisle A.',
            ])->assertOk()->json('data.id');

        // Business admin cannot complete a task before evidence is submitted.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/tasks/{$taskId}/review", ['decision' => 'completed'])
            ->assertStatus(422);

        // Assigned staff must provide a report and evidence documents.
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/staff/engagement/tasks/{$taskId}/submit", [])
            ->assertStatus(422);

        $submitted = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/staff/engagement/tasks/{$taskId}/submit", [
                'report' => 'Counted 120 units.',
                'documents' => [UploadedFile::fake()->image('count.png')],
                'evidences' => [UploadedFile::fake()->image('legacy.png')],
            ])->assertOk()
            ->assertJsonPath('data.status', 'submitted')
            ->assertJsonPath('data.report', 'Counted 120 units.')
            ->assertJsonCount(1, 'data.documents')
            ->json('data');

        \Illuminate\Support\Facades\Auth::forgetGuards();
        $this->get($submitted['documents'][0]['url'])->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->get($submitted['evidences'][0]['url'])->assertOk()->assertHeader('Content-Type', 'image/png');

        // Admin sees the submitted report and evidence before deciding.
        $tasks = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/tasks')->assertOk()->json('data');
        $this->assertSame('Counted 120 units.', $tasks[0]['report']);
        $this->assertCount(1, $tasks[0]['documents']);

        // Assigned staff cannot mark the task completed.
        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/tasks/{$taskId}/review", ['decision' => 'completed'])
            ->assertStatus(403);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/tasks/{$taskId}/review", [
                'decision' => 'completed', 'notes' => 'Well done.',
            ])->assertOk()->assertJsonPath('data.status', 'completed');

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/comments', [
                'type' => 'complaint', 'body' => 'Need more change float.',
            ])->assertOk();
        $this->assertCount(1, $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/comments')->assertOk()->json('data'));
    }

    public function test_tasks_can_be_filtered_by_staff_and_date_range(): void
    {
        [$admin, $headers] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $today = \Illuminate\Support\Carbon::now()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/tasks', [
                'staff_id' => $staff->id, 'title' => 'Filtered task',
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/tasks')
            ->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/tasks?user_id={$staff->id}&from={$today}&to={$today}")
            ->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/tasks?user_id=99999')
            ->assertOk()->assertJsonCount(0, 'data');

        $future = \Illuminate\Support\Carbon::now()->addMonth()->toDateString();
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/tasks?from={$future}")
            ->assertOk()->assertJsonCount(0, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/tasks?status=assigned')
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/tasks?status=completed')
            ->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_queries_and_comments_can_be_filtered(): void
    {
        [$admin, $headers] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $today = \Illuminate\Support\Carbon::now()->toDateString();
        $future = \Illuminate\Support\Carbon::now()->addMonth()->toDateString();

        $queryId = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/queries', [
                'staff_id' => $staff->id, 'title' => 'Till variance', 'message' => 'Please explain.',
            ])->assertOk()->json('data.id');

        $commentId = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/staff/engagement/comments', [
                'type' => 'complaint', 'body' => 'Need more float.',
            ])->assertOk()->json('data.id');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/queries?user_id={$staff->id}&status=open&from={$today}&to={$today}")
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/queries?from={$future}")
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/queries/{$queryId}/respond", ['response' => 'Resolved.'])
            ->assertOk()->assertJsonPath('data.status', 'resolved');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/queries?status=resolved')
            ->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/comments?user_id={$staff->id}&status=open&type=complaint&from={$today}&to={$today}")
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/comments?type=suggestion')
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/staff/engagement/comments/{$commentId}/respond", ['response' => 'Noted.'])
            ->assertOk()->assertJsonPath('data.status', 'acknowledged');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/comments?status=acknowledged')
            ->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_announcements_can_be_filtered_and_summarized(): void
    {
        [$admin, $headers] = $this->boot();
        $today = \Illuminate\Support\Carbon::now()->toDateString();
        $future = \Illuminate\Support\Carbon::now()->addMonth()->toDateString();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/staff/engagement/announcements', [
                'title' => 'Policy update', 'body' => 'See attached memo.', 'audience' => 'all',
                'documents' => [\Illuminate\Http\UploadedFile::fake()->create('memo.pdf', 20, 'application/pdf')],
            ])->assertOk();

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/announcements?audience=all&from={$today}&to={$today}")
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/engagement/announcements?from={$future}")
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/announcements?audience=branch')
            ->assertOk()->assertJsonCount(0, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/staff/engagement/announcements/summary')
            ->assertOk()
            ->assertJsonPath('data.total_announcements', 1)
            ->assertJsonPath('data.total_all_staff', 1)
            ->assertJsonPath('data.total_targeted', 0)
            ->assertJsonPath('data.total_documents', 1);
    }

    public function test_staff_details_and_documents_can_be_saved(): void
    {
        [$admin, $headers] = $this->boot();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        $response = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/staff/{$staff->id}", [
                'nin' => 'NIN-123456',
                'dob' => '1990-05-12',
                'marital_status' => 'single',
                'address' => '12 Example Street',
                'guarantor_name' => ' guarantor ',
                'guarantor_phone' => '+2348000000099',
                'guarantor_address' => '9 Guarantor Road',
            ])->assertOk();

        $this->assertSame('NIN-123456', $response->json('data.nin'));
        $this->assertSame('1990-05-12', substr((string) $response->json('data.dob'), 0, 10));
        $this->assertSame('single', $response->json('data.marital_status'));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->post("/api/v1/staff/{$staff->id}/documents", [
                'title' => 'National ID',
                'file' => UploadedFile::fake()->createWithContent('id.pdf', 'pdf content'),
            ])->assertOk();

        $documents = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/staff/{$staff->id}/documents")
            ->assertOk()->json('data');
        $this->assertCount(1, $documents);
        $this->assertSame('National ID', $documents[0]['title']);
    }

    /** @return array{0: User, 1: array<string, string>, 2: Department} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $department = Department::query()->firstOrFail();

        return [
            $admin,
            ['Accept' => 'application/json', 'X-Branch-Id' => (string) \App\Models\Branch::query()->where('code', 'HQ')->firstOrFail()->id],
            $department,
        ];
    }
}
