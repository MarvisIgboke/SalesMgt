<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\HrLeaveBalance;
use App\Models\HrLeaveRequest;
use App\Models\HrLeaveType;
use App\Models\HrPayrollRun;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class HrModuleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(\Database\Seeders\DatabaseSeeder::class);
    }

    public function test_hr_officer_and_admin_can_add_staff_but_manager_cannot(): void
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $admin = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $hr = $this->makeUser('hr@demo.local', 'HR Officer', 'HR Officer', $branch);
        $manager = User::query()->where('email', 'cashier@demo.local')->firstOrFail();

        $payload = [
            'name' => 'New Hire', 'email' => 'newhire@demo.local', 'password' => 'password',
            'salary' => 100000, 'department_id' => 1, 'branch_ids' => [$branch->id],
            'roles' => ['Sales Representative'],
        ];

        $this->actingAs($manager, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/staff', $payload)->assertStatus(403);

        $this->actingAs($hr, 'sanctum')->withHeaders($this->headers($branch))
            ->postJson('/api/v1/staff', $payload)->assertOk();

        $this->assertSame(1, User::query()->where('email', 'newhire@demo.local')->count());
    }

    public function test_employee_profile_stores_detailed_information(): void
    {
        [$hr, $branch, $employee, $headers] = $this->boot();

        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->putJson("/api/v1/hr/employees/{$employee->id}/profile", [
                'job_title' => 'Senior Cashier',
                'date_of_birth' => '1994-05-12',
                'sex' => 'Female',
                'marital_status' => 'Single',
                'address' => '12 Market Road',
                'city' => 'Lagos',
                'state' => 'Lagos',
                'emergency_contact_name' => 'Ada Okafor',
                'emergency_contact_phone' => '08012345678',
            ])->assertOk()
            ->assertJsonPath('data.job_title', 'Senior Cashier')
            ->assertJsonPath('data.sex', 'Female')
            ->assertJsonPath('data.marital_status', 'Single')
            ->assertJsonPath('data.address', '12 Market Road');

        $detail = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/employees/{$employee->id}")
            ->assertOk()->json('data');

        $this->assertSame(1994, (int) substr($detail['date_of_birth'], 0, 4));
        $this->assertNotEmpty($detail['employee_code']);
    }

    public function test_attendance_check_in_and_out_computes_hours(): void
    {
        [$hr, $branch, $employee, $headers] = $this->boot();
        $headers['X-Branch-Id'] = (string) $branch->id;

        $this->actingAs($employee, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'date' => now()->toDateString(), 'time' => now()->setTime(8, 0)->toIso8601String(),
            ])->assertOk();

        $this->actingAs($employee, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-out', [
                'date' => now()->toDateString(), 'time' => now()->setTime(17, 0)->toIso8601String(),
            ])->assertOk()->assertJsonPath('data.hours', 9);
    }

    public function test_manager_can_log_attendance_for_staff_with_gps_and_photo(): void
    {
        [$hr, $branch, $employee, $headers] = $this->boot();
        $manager = $this->makeUser('attendance-manager@demo.local', 'Attendance Manager', 'Branch Manager', $branch);
        $otherEmployee = $this->makeUser('other-attendance@demo.local', 'Other Employee', 'Sales Representative', $branch);

        $this->actingAs($otherEmployee, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/attendance/check-in', [
                'user_id' => $employee->id, 'date' => now()->toDateString(),
            ])->assertStatus(403);

        $response = $this->actingAs($manager, 'sanctum')->withHeaders($headers)
            ->post('/api/v1/hr/attendance/check-in', [
                'user_id' => $employee->id,
                'date' => now()->toDateString(),
                'time' => now()->setTime(8, 30)->toIso8601String(),
                'latitude' => 6.5244,
                'longitude' => 3.3792,
                'note' => 'Logged at store',
                'photo' => \Illuminate\Http\UploadedFile::fake()->image('checkin.jpg'),
            ])->assertOk()->json('data');

        $this->assertEquals($employee->id, $response['user_id']);
        $this->assertEquals($manager->id, $response['recorded_by']);
        $this->assertEquals(6.5244, $response['check_in_location']['lat']);
        $this->assertStringStartsWith('/storage/', $response['check_in_photo']);
        $this->assertTrue($response['is_late']);
    }

    public function test_leave_request_and_approval_updates_balance(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-14 12:00:00'));

        [$hr, $branch, $employee, $headers] = $this->boot();
        $type = HrLeaveType::query()->where('code', 'ANNUAL')->firstOrFail();
        HrLeaveBalance::create([
            'business_id' => $branch->business_id, 'user_id' => $employee->id,
            'hr_leave_type_id' => $type->id, 'year' => now()->year, 'opening' => 20, 'used' => 0,
        ]);

        $requestId = $this->actingAs($employee, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/leave-requests', [
                'hr_leave_type_id' => $type->id,
                'from_date' => now()->addDays(2)->toDateString(),
                'to_date' => now()->addDays(2)->toDateString(),
                'reason' => 'Personal',
            ])->assertOk()->json('data.id');

        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/leave-requests/{$requestId}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $this->assertEquals(1, (float) HrLeaveBalance::query()
            ->where('user_id', $employee->id)->where('hr_leave_type_id', $type->id)->value('used'));

        Carbon::setTestNow();
    }

    public function test_payroll_with_overtime_bonus_deductions_and_payslip(): void
    {
        [$hr, $branch, $employee, $headers] = $this->boot();
        $month = now()->format('Y-m');

        $run = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson('/api/v1/hr/payroll/runs', [
                'month' => $month,
                'lines' => [[
                    'user_id' => $employee->id,
                    'overtime_hours' => 10,
                    'bonus' => 5000,
                    'deductions' => [['label' => 'Advance', 'amount' => 2000]],
                ]],
            ])->assertOk()->json('data');

        $line = collect($run['lines'])->firstWhere('user_id', $employee->id);
        $this->assertEquals(5000, (float) $line['bonus']);
        $this->assertGreaterThan(0, (float) $line['overtime_amount']);
        $this->assertEquals(2000, (float) $line['total_deductions']);
        $this->assertEquals(
            (float) $line['basic'] + (float) $line['overtime_amount'] + 5000 - 2000,
            (float) $line['net'],
        );

        $finance = User::query()->where('email', 'owner@demo.local')->firstOrFail();
        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/verify")->assertOk();
        // HR officer cannot approve payroll; finance approval is required before accounting postings.
        $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/approve")->assertStatus(403);
        $this->actingAs($finance, 'sanctum')->withHeaders($headers)
            ->postJson("/api/v1/hr/payroll/runs/{$run['id']}/approve")
            ->assertOk()->assertJsonPath('data.status', 'approved');

        $payslip = $this->actingAs($hr, 'sanctum')->withHeaders($headers)
            ->getJson("/api/v1/hr/payroll/payslips/{$line['id']}")
            ->assertOk()->json('data');

        $this->assertSame('Employee Payslip', $payslip['document_name']);
        $this->assertSame($employee->name, $payslip['employee']['name']);
        $this->assertCount(3, $payslip['earnings']);
        $this->assertCount(1, $payslip['deductions']);
        $this->assertEquals($line['net'], $payslip['net']);
    }

    /** @return array{0: User, 1: Branch, 2: User, 3: array<string, string>} */
    private function boot(): array
    {
        $branch = Branch::query()->where('code', 'HQ')->firstOrFail();
        $hr = $this->makeUser('hr-test@demo.local', 'HR Tester', 'HR Officer', $branch);
        $employee = $this->makeUser('employee-test@demo.local', 'Test Employee', 'Sales Representative', $branch);

        return [$hr, $branch, $employee, $this->headers($branch)];
    }

    private function makeUser(string $email, string $name, string $role, Branch $branch): User
    {
        $user = User::create([
            'name' => $name, 'email' => $email, 'password' => 'password',
            'business_id' => $branch->business_id, 'branch_ids' => [$branch->id],
            'department_id' => 1, 'salary' => 120000, 'is_active' => true,
        ]);
        $user->assignRole($role);

        return $user;
    }

    /** @return array<string, string> */
    private function headers(Branch $branch): array
    {
        return ['Accept' => 'application/json', 'X-Branch-Id' => (string) $branch->id];
    }
}
