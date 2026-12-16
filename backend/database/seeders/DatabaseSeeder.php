<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            RoleAndPermissionSeeder::class,
            PlanSeeder::class,
            DemoSeeder::class,
            DepartmentSeeder::class,
            AccountingSeeder::class,
            PowerSeeder::class,
            HrSeeder::class,
            AccountSeeder::class,
        ]);
    }
}