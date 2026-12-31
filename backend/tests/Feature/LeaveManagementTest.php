<?php

namespace Tests\Feature;

use App\Models\HrLeaveRequest;
use App\Models\HrLeaveType;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class LeaveManagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
        \Illuminate\Support\Facades\Storage::fake('public');
    }

    /** @return array{0: User, 1: array<string, string>, 2: User} */
    private function boot(): array
    {
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $staff = User::query()->where('email', 'cashier@demo.local')->firstOrFail();
        $headers = ['X-Business-Id' => (string) $admin->business_id, 'X-Requested-With' => 'XMLHttpRequest'];

        return [$admin, $headers, $staff];
    }

    public function test_leave_types_can_be_created_edited_and_deleted_with_permission_gate(): void
    {
        [$admin, $headers, $staff] = $this->boot();

        $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/leave-types', ['name' => 'Study Leave', 'code' => 'STUDY', 'annual_days' => 5])
            ->assertStatus(403);

        $created = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/leave-types', [
                'name' => 'Study Leave', 'code' => 'STUDY', 'annual_days' => 5,
                'allowance_amount' => 1500, 'is_paid' => false, 'is_active' => true,
            ])->assertOk()->assertJsonPath('data.code', 'STUDY')
            ->assertJsonPath('data.allowance_amount', 1500)->json('data');

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/hr/leave-types/{$created['id']}", [
                'name' => 'Study Leave', 'code' => 'STUDY', 'annual_days' => 7,
                'allowance_amount' => 2500, 'is_paid' => true, 'is_active' => true,
            ])->assertOk()->assertJsonPath('data.annual_days', 7)
            ->assertJsonPath('data.allowance_amount', 2500);

        $all = $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-types?all=true')->assertOk()->json('data');
        $this->assertGreaterThanOrEqual(4, count($all));

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/hr/leave-types/{$created['id']}")
            ->assertOk();
        $this->assertNull(HrLeaveType::query()->find($created['id']));
    }

    public function test_leave_type_with_requests_cannot_be_deleted(): void
    {
        [$admin, $headers, $staff] = $this->boot();
        $type = HrLeaveType::query()->where('code', 'CASUAL')->firstOrFail();
        HrLeaveRequest::create([
            'business_id' => (int) $admin->business_id,
            'user_id' => $staff->id,
            'hr_leave_type_id' => $type->id,
            'from_date' => Carbon::now()->addDay()->toDateString(),
            'to_date' => Carbon::now()->addDay()->toDateString(),
            'days' => 1,
            'status' => 'pending',
        ]);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->deleteJson("/api/v1/hr/leave-types/{$type->id}")
            ->assertStatus(422);
    }

    public function test_leave_request_documents_and_summary_filters(): void
    {
        [$admin, $headers, $staff] = $this->boot();
        $type = HrLeaveType::query()->where('code', 'CASUAL')->firstOrFail();
        $type->forceFill(['allowance_amount' => 7500])->save();
        $today = Carbon::now()->startOfDay();
        $nextMonth = $today->copy()->addMonth()->startOfDay();

        $submitted = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/hr/leave-requests', [
                'hr_leave_type_id' => $type->id,
                'from_date' => $today->toDateString(),
                'to_date' => Carbon::now()->startOfWeek()->addWeek()->toDateString(),
                'reason' => 'Family errand',
                'documents' => [UploadedFile::fake()->image('note.png')],
            ])->assertOk()
            ->assertJsonCount(1, 'data.documents')
            ->assertJsonPath('data.allowance_amount', 7500)
            ->json('data');

        \Illuminate\Support\Facades\Auth::forgetGuards();
        $this->get($submitted['documents'][0]['url'])->assertOk()->assertHeader('Content-Type', 'image/png');

        // Pending request in range.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary?from='.$today->toDateString().'&to='.$today->toDateString())
            ->assertOk()
            ->assertJsonPath('data.total_active_leave', 0)
            ->assertJsonPath('data.total_pending_leave_requests', 1);

        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/leave-requests/{$submitted['id']}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved');

        // Approved and currently active (today falls within the leave period).
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary?from='.$today->toDateString().'&to='.$today->toDateString())
            ->assertOk()
            ->assertJsonPath('data.total_active_leave', 1)
            ->assertJsonPath('data.total_approved_leave', 1)
            ->assertJsonPath('data.total_pending_leave_requests', 0);

        // Date range outside the request → all zero; staff filter mismatch → zero.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary?from='.$nextMonth->toDateString().'&to='.$nextMonth->copy()->addDay()->toDateString())
            ->assertOk()->assertJsonPath('data.total_approved_leave', 0);
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary?user_id=99999')
            ->assertOk()->assertJsonPath('data.total_approved_leave', 0);

        // Rejected count.
        $workday = Carbon::now()->startOfWeek()->addWeek();
        $rejected = $this->actingAs($staff, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/leave-requests', [
                'hr_leave_type_id' => $type->id,
                'from_date' => $workday->toDateString(),
                'to_date' => $workday->toDateString(),
                'allowance_amount' => 12000,
            ])->assertOk()->assertJsonPath('data.allowance_amount', 12000)->json('data.id');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/leave-requests/{$rejected}/reject")
            ->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary')
            ->assertOk()->assertJsonPath('data.total_rejected_leave_request', 1);

        // Status filter applies to both list and summary.
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests?status=approved')
            ->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')->withHeaders($headers)
            ->getJson('/api/v1/hr/leave-requests/summary?status=approved')
            ->assertOk()
            ->assertJsonPath('data.total_approved_leave', 1)
            ->assertJsonPath('data.total_pending_leave_requests', 0)
            ->assertJsonPath('data.total_rejected_leave_request', 0);
    }
}
