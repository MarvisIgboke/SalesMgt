<?php

namespace Database\Seeders;

use App\Models\PowerSource;
use Illuminate\Database\Seeder;

class PowerSeeder extends Seeder
{
    public function run(): void
    {
        foreach ([
            ['name' => 'MAINS', 'code' => 'MN', 'type' => 'mains', 'description' => 'Public electricity supply', 'sort' => 1],
            ['name' => 'GENERATOR', 'code' => 'GEN', 'type' => 'generator', 'description' => 'Diesel/petrol generator', 'sort' => 2],
            ['name' => 'INVERTER', 'code' => 'INV', 'type' => 'inverter', 'description' => 'Battery-backed inverter', 'sort' => 3],
        ] as $source) {
            PowerSource::query()->firstOrCreate(
                ['business_id' => 1, 'branch_id' => null, 'name' => $source['name']],
                [
                    'code' => $source['code'],
                    'type' => $source['type'],
                    'description' => $source['description'],
                    'sort_order' => $source['sort'],
                    'is_active' => true,
                ],
            );
        }
    }
}
