<?php

namespace Database\Seeders;

use App\Models\ExpenseCategory;
use App\Models\IncomeCategory;
use Illuminate\Database\Seeder;

class AccountingSeeder extends Seeder
{
    public function run(): void
    {
        $businessId = 1;

        foreach ([
            'Sales' => ['SAL', 'Revenue from completed and verified sales.'],
            'Refund Recovered' => ['REF', 'Amounts recovered from suppliers or reversed refunds.'],
            'Supplier Rebate' => ['REB', 'Rebates and discounts received from suppliers.'],
            'Interest' => ['INT', 'Interest earned on balances.'],
            'Grant' => ['GRT', 'Grants and subsidies received.'],
            'Other Income' => ['OTH', 'Miscellaneous income.'],
        ] as $name => [$code, $description]) {
            IncomeCategory::query()->firstOrCreate(
                ['business_id' => $businessId, 'name' => $name],
                ['code' => $code, 'description' => $description, 'is_active' => true],
            );
        }

        foreach (['Salaries', 'Reimbursements'] as $name) {
            ExpenseCategory::query()->firstOrCreate(
                ['business_id' => $businessId, 'name' => $name],
                [],
            );
        }
    }
}
