<?php

namespace Database\Seeders;

use App\Models\Account;
use App\Models\Business;
use Illuminate\Database\Seeder;

class AccountSeeder extends Seeder
{
    private const ACCOUNTS = [
        ['code' => '1000', 'name' => 'Assets', 'type' => 'asset', 'parent' => null],
        ['code' => '1100', 'name' => 'Cash', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1150', 'name' => 'Petty Cash', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1200', 'name' => 'Bank', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1300', 'name' => 'Accounts Receivable', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1400', 'name' => 'Inventory', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1500', 'name' => 'Fixed Assets', 'type' => 'asset', 'parent' => '1000'],
        ['code' => '1510', 'name' => 'Accumulated Depreciation', 'type' => 'asset', 'parent' => '1500'],
        ['code' => '2000', 'name' => 'Liabilities', 'type' => 'liability', 'parent' => null],
        ['code' => '2100', 'name' => 'Accounts Payable', 'type' => 'liability', 'parent' => '2000'],
        ['code' => '2200', 'name' => 'Accrued Expenses', 'type' => 'liability', 'parent' => '2000'],
        ['code' => '2300', 'name' => 'Customer Deposits', 'type' => 'liability', 'parent' => '2000'],
        ['code' => '3000', 'name' => 'Equity', 'type' => 'equity', 'parent' => null],
        ['code' => '3100', 'name' => "Owner's Capital", 'type' => 'equity', 'parent' => '3000'],
        ['code' => '3200', 'name' => 'Retained Earnings', 'type' => 'equity', 'parent' => '3000'],
        ['code' => '4000', 'name' => 'Income', 'type' => 'income', 'parent' => null],
        ['code' => '4100', 'name' => 'Sales', 'type' => 'income', 'parent' => '4000'],
        ['code' => '4200', 'name' => 'Other Income', 'type' => 'income', 'parent' => '4000'],
        ['code' => '5000', 'name' => 'Expenses', 'type' => 'expense', 'parent' => null],
        ['code' => '5100', 'name' => 'Cost of Goods Sold', 'type' => 'expense', 'parent' => '5000'],
        ['code' => '5200', 'name' => 'Salaries', 'type' => 'expense', 'parent' => '5000'],
        ['code' => '5300', 'name' => 'Rent', 'type' => 'expense', 'parent' => '5000'],
        ['code' => '5400', 'name' => 'Utilities', 'type' => 'expense', 'parent' => '5000'],
        ['code' => '5600', 'name' => 'Depreciation Expense', 'type' => 'expense', 'parent' => '5000'],
        ['code' => '5500', 'name' => 'Other Expenses', 'type' => 'expense', 'parent' => '5000'],
    ];

    public function run(): void
    {
        $businesses = Business::query()->pluck('id');
        if ($businesses->isEmpty()) {
            $businesses = collect([1]);
        }

        foreach ($businesses as $businessId) {
            $codes = [];
            foreach (self::ACCOUNTS as $account) {
                $parentId = $account['parent'] !== null ? ($codes[$account['parent']] ?? null) : null;
                $model = Account::query()->firstOrCreate(
                    ['business_id' => (int) $businessId, 'code' => $account['code']],
                    [
                        'name' => $account['name'],
                        'type' => $account['type'],
                        'parent_id' => $parentId,
                        'is_active' => true,
                        'is_system' => true,
                    ],
                );
                $codes[$account['code']] = (int) $model->id;
            }
        }
    }
}
