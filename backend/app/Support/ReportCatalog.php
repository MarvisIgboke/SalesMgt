<?php

namespace App\Support;

final class ReportCatalog
{
    /**
     * key => [label, group, builder, dataset, unit_scoped, permission]
     * builder: end_of_day | dataset | power | customer_ledger
     */
    public const TYPES = [
        'end_of_day' => ['End of Day Report', 'Operations', 'end_of_day', null, true, 'report.generate'],
        'shift_close' => ['Shift Close Summary', 'Operations', 'dataset', 'cash-variance', true, 'report.generate'],
        'sale_session_stock' => ['Sale Session Stock Reconciliation', 'Operations', 'dataset', 'stock-variance', true, 'report.generate'],
        'power_log' => ['Power & Utility Log', 'Operations', 'power', null, true, 'report.generate'],
        'staff_roster' => ['Staff Roster & Attendance', 'People', 'dataset', 'sales', true, 'report.generate'],

        'sales' => ['Sales Ledger', 'Commercial', 'dataset', 'sales', true, 'report.view'],
        'revenue' => ['Revenue Analysis', 'Commercial', 'dataset', 'revenue', true, 'report.view'],
        'profit' => ['Profit & Margin Analysis', 'Commercial', 'dataset', 'profit', true, 'report.view'],
        'discount' => ['Discount Analysis', 'Commercial', 'dataset', 'revenue', true, 'report.view'],
        'credit_sales' => ['Credit Sales & Approvals', 'Commercial', 'dataset', 'reconciliation', true, 'report.view'],

        'customer_aging' => ['Customer Aging', 'Customer', 'dataset', 'receivables', false, 'report.view'],
        'customer_ledger' => ['Customer Ledger', 'Customer', 'customer_ledger', null, false, 'report.view'],
        'customer_session' => ['Customer Session Report', 'Customer', 'dataset', 'sales', false, 'report.view'],
        'credit_invoice_register' => ['Credit Invoice Register', 'Customer', 'dataset', 'receivables', false, 'report.view'],

        'inventory_valuation' => ['Stock Valuation', 'Inventory', 'dataset', 'inventory-valuation', true, 'report.view'],
        'inventory_movement' => ['Stock Movement', 'Inventory', 'dataset', 'inventory-movement', true, 'report.view'],
        'low_stock' => ['Low Stock Alert', 'Inventory', 'dataset', 'low-stock', true, 'report.view'],
        'expired' => ['Expired Stock', 'Inventory', 'dataset', 'expired', true, 'report.view'],
        'expiring' => ['Expiring Stock', 'Inventory', 'dataset', 'expiring', true, 'report.view'],
        'damaged' => ['Damaged Stock', 'Inventory', 'dataset', 'damaged', true, 'report.view'],
        'transfers' => ['Stock Transfers', 'Inventory', 'dataset', 'transfers', false, 'report.view'],
        'stock_audit' => ['Stock Audit Findings', 'Inventory', 'dataset', 'stock-variance', true, 'report.view'],

        'profit_loss' => ['Profit & Loss', 'Financial', 'dataset', 'profit', false, 'report.view'],
        'cash_position' => ['Cash Position', 'Financial', 'dataset', 'reconciliation', false, 'report.view'],
        'income_expense' => ['Income & Expense Register', 'Financial', 'dataset', 'expenses', true, 'report.view'],
        'general_ledger' => ['General Ledger', 'Financial', 'dataset', 'reconciliation', false, 'report.view'],
        'reconciliation' => ['Reconciliation Summary', 'Financial', 'dataset', 'reconciliation', true, 'report.view'],

        'financial_audit' => ['Financial Audit Findings', 'Compliance', 'dataset', 'sales', false, 'report.view'],
        'audit_trail' => ['Audit Trail Extract', 'Compliance', 'dataset', 'sales', false, 'report.view'],
    ];

    public static function all(): array
    {
        $out = [];
        foreach (self::TYPES as $key => $meta) {
            $out[] = [
                'key' => $key,
                'label' => $meta[0],
                'group' => $meta[1],
                'builder' => $meta[2],
                'dataset' => $meta[3],
                'unit_scoped' => $meta[4],
                'permission' => $meta[5],
            ];
        }

        return $out;
    }

    public static function find(string $key): ?array
    {
        if (! isset(self::TYPES[$key])) {
            return null;
        }
        $meta = self::TYPES[$key];

        return [
            'key' => $key,
            'label' => $meta[0],
            'group' => $meta[1],
            'builder' => $meta[2],
            'dataset' => $meta[3],
            'unit_scoped' => $meta[4],
            'permission' => $meta[5],
        ];
    }

    public static function groups(): array
    {
        return array_values(array_unique(array_column(self::all(), 'group')));
    }
}
