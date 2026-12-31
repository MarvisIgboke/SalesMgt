<?php

namespace Database\Seeders;

use App\Models\AttendanceTimePlan;
use App\Models\HrLeaveType;
use App\Services\AttendanceTimePlanService;
use Illuminate\Database\Seeder;

class HrSeeder extends Seeder
{
    public function run(): void
    {
        foreach ([
            ['name' => 'Annual Leave', 'code' => 'ANNUAL', 'annual_days' => 20, 'is_paid' => true],
            ['name' => 'Sick Leave', 'code' => 'SICK', 'annual_days' => 10, 'is_paid' => true],
            ['name' => 'Casual Leave', 'code' => 'CASUAL', 'annual_days' => 5, 'is_paid' => false],
        ] as $type) {
            HrLeaveType::query()->firstOrCreate(
                ['business_id' => 1, 'code' => $type['code']],
                $type + ['is_active' => true],
            );
        }

        AttendanceTimePlan::query()->firstOrCreate(
            ['business_id' => 1, 'name' => AttendanceTimePlanService::DEFAULT_PLAN['name']],
            array_merge(AttendanceTimePlanService::DEFAULT_PLAN, ['business_id' => 1]),
        );
    }
}
