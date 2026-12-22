<?php

namespace App\Support;

final class PermissionCatalog
{
    public const GROUPS = [
        'Dashboard' => ['dashboard.view'],
        'Sales' => [
            'sales.view',
            'sales.create',
            'sales.edit',
            'sales.cancel',
            'sales.delete',
            'sales.refund',
            'sales.discount',
            'sales.price_override',
            'sales.credit',
            'sales.session',
        ],
        'Products' => [
            'products.view',
            'products.create',
            'products.edit',
            'products.delete',
        ],
        'Customers' => [
            'customers.view',
            'customers.create',
            'customers.edit',
            'customers.credit',
        ],
        'Inventory' => [
            'inventory.view',
            'inventory.adjust',
            'inventory.receive',
            'inventory.transfer',
            'inventory.approve',
        ],
        'Finance' => [
            'finance.view',
            'finance.payment_approve',
            'finance.payment_reject',
            'finance.reconcile',
        ],
        'Expenses' => [
            'expenses.create',
            'expenses.approve',
        ],
        'Accounting' => [
            'income.view',
            'income.create',
            'income.approve',
            'accounting.view',
            'salary.manage',
        ],
        'Suppliers' => [
            'suppliers.create', 'suppliers.toggle', 'suppliers.payment',
        ],
        'Purchasing' => [
            'purchases.create',
            'purchases.initiate',
            'purchases.approve',
            'purchases.store_approve',
            'purchases.receive',
        ],
        'Staff' => [
            'staff.view',
            'staff.create',
            'staff.edit',
            'staff.permissions',
        ],
        'Departments' => [
            'departments.view',
            'departments.manage',
        ],
        'Shifts' => [
            'shifts.view',
            'shifts.operate',
            'shifts.reconcile',
        ],
        'Wallet' => [
            'wallet.view',
            'wallet.transactions',
            'wallet.manage',
        ],
        'Subscription' => [
            'subscription.view',
            'subscription.manage',
        ],
        'Billing' => [
            'invoices.view',
            'invoices.manage',
        ],
        'Settings' => [
            'settings.receipt',
        ],
        'Hardware' => [
            'printers.view',
            'printers.manage',
        ],
        'Reports' => ['reports.view'],
        'Reporting' => [
            'report.view', 'report.generate', 'report.verify', 'report.submit',
            'report.acknowledge', 'report.export',
        ],
        'Staff EOD' => ['staff_eod.view', 'staff_eod.view_all'],
        'Store' => ['store.view', 'store.manage', 'store.request', 'store.approve'],
        'Vaults' => ['vault.view', 'vault.transfer.request', 'vault.approve'],
        'Journal' => ['journal.view', 'journal.post', 'journal.reverse', 'journal.close'],
        'Petty Cash' => ['petty_cash.view', 'petty_cash.manage'],
        'Bank Reconciliation' => ['bank_reconciliation.view', 'bank_reconciliation.manage'],
        'Budget' => ['budget.view', 'budget.manage'],
        'Fixed Assets' => ['fixed_assets.view', 'fixed_assets.manage'],
        'HR' => [
            'hr.view', 'hr.manage', 'hr.attendance', 'hr.attendance.manage',
            'hr.leave.request', 'hr.leave.approve', 'hr.payroll.run', 'hr.payroll.approve',
        ],
        'Audit' => ['audit.view', 'audit.record', 'audit.execute'],
        'Financial Audit' => ['finance_audit.view', 'finance_audit.record', 'finance_audit.finalize'],
        'Power Tracker' => ['power.view', 'power.record', 'power.manage'],
        'Customer Relations' => [
            'customer_session.open', 'customer_session.view', 'customer_session.operate', 'customer_session.close',
            'customer_session.reopen', 'customer_invoice.view', 'customer_invoice.issue',
            'customer_ledger.view',
        ],
        'Customer Deposits' => [
            'customer_deposit.view', 'customer_deposit.create', 'customer_deposit.deduct', 'customer_deposit.refund',
        ],
        'Search' => ['search.view'],
        'Notifications' => ['notifications.view'],
    ];

    /**
     * Flat list of all permission keys.
     *
     * @return list<string>
     */
    public static function all(): array
    {
        return array_values(array_merge(...array_values(self::GROUPS)));
    }

    /**
     * [{ key, label, group }]
     */
    public static function catalog(): array
    {
        $out = [];

        foreach (self::GROUPS as $group => $keys) {
            foreach ($keys as $key) {
                $out[] = [
                    'key' => $key,
                    'label' => ucwords(str_replace('_', ' ', $key)),
                    'group' => $group,
                ];
            }
        }

        return $out;
    }

    /**
     * Platform administrator: full control over platform billing/tenancy,
     * but read-only visibility into a business's operations. Write/operate
     * permissions across tenant modules are intentionally withheld.
     *
     * @return list<string>
     */
    public static function superAdmin(): array
    {
        return [
            // Platform administration.
            'subscription.view',
            'invoices.view', 'invoices.manage',
            // Read-only visibility into business operations.
            'dashboard.view',
            'sales.view',
            'products.view',
            'customers.view',
            'inventory.view',
            'vault.view',
            'finance.view',
            'staff.view',
            'departments.view',
            'shifts.view',
            'wallet.view',
            'printers.view',
            'reports.view',
            'report.view',
            'audit.view', 'audit.record',
            'journal.view',
            'petty_cash.view',
            'bank_reconciliation.view',
            'budget.view',
            'fixed_assets.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function businessAdmin(): array
    {
        return [
            'dashboard.view',
            'sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.discount', 'sales.credit', 'sales.refund', 'sales.price_override',
            'products.view', 'products.create', 'products.edit', 'products.delete',
            'customers.view', 'customers.create', 'customers.edit', 'customers.credit',
            'customer_session.open', 'customer_session.view', 'customer_session.operate', 'customer_session.close', 'customer_session.reopen',
            'customer_deposit.view', 'customer_deposit.create', 'customer_deposit.deduct', 'customer_deposit.refund',
            'customer_invoice.view', 'customer_invoice.issue', 'customer_ledger.view',
            'inventory.view', 'inventory.adjust', 'inventory.receive', 'inventory.transfer', 'inventory.approve',
            'vault.view', 'vault.transfer.request', 'vault.approve',
            'finance.view',
            'expenses.create', 'expenses.approve',
            'income.view', 'income.create', 'accounting.view', 'salary.manage',
            'journal.view', 'journal.post', 'journal.reverse', 'journal.close',
            'petty_cash.view', 'petty_cash.manage',
            'bank_reconciliation.view', 'bank_reconciliation.manage',
            'budget.view', 'budget.manage',
            'fixed_assets.view', 'fixed_assets.manage',
            'finance_audit.view', 'finance_audit.finalize',
            'power.view', 'power.manage',
            'suppliers.create', 'suppliers.toggle', 'suppliers.payment',
            'purchases.create', 'purchases.initiate', 'purchases.approve', 'purchases.store_approve', 'purchases.receive',
            'staff.view', 'staff.create', 'staff.edit', 'staff.permissions',
            'shifts.view', 'shifts.operate', 'shifts.reconcile',
            'departments.view', 'departments.manage',
            'wallet.view', 'wallet.transactions', 'wallet.manage',
            'subscription.view', 'subscription.manage',
            'settings.receipt',
            'printers.view', 'printers.manage',
            'reports.view',
            'report.view', 'report.generate', 'report.verify', 'report.submit', 'report.acknowledge', 'report.export',
            'staff_eod.view', 'staff_eod.view_all',
            'store.view', 'store.manage', 'store.request', 'store.approve',
            'hr.view', 'hr.manage', 'hr.attendance', 'hr.attendance.manage', 'hr.leave.request', 'hr.leave.approve',
            'hr.payroll.run', 'hr.payroll.approve',
            'audit.view', 'audit.execute',
            'search.view',
            'notifications.view',
        ];
    }

    /** Raises and approves purchase orders without needing full store administration. */
    public static function purchaseOfficer(): array
    {
        return [
            'dashboard.view',
            'suppliers.create', 'suppliers.toggle', 'suppliers.payment',
            'purchases.create', 'purchases.initiate', 'purchases.approve', 'purchases.receive',
            'products.view', 'inventory.view', 'inventory.receive',
            'vault.view', 'vault.transfer.request',
            'store.view',
            'reports.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function storeManager(): array
    {
        return [
            'dashboard.view',
            'sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.discount', 'sales.credit',
            'products.view', 'products.create', 'products.edit', 'products.delete',
            'customers.view', 'customers.create', 'customers.edit', 'customers.credit',
            'customer_session.open', 'customer_session.view', 'customer_session.operate', 'customer_session.close',
            'customer_deposit.view', 'customer_deposit.create', 'customer_deposit.deduct', 'customer_deposit.refund',
            'customer_invoice.view', 'customer_invoice.issue', 'customer_ledger.view',
            'inventory.view', 'inventory.adjust',
            'finance.view',
            'expenses.create',
            'income.view', 'income.create',
            'power.view', 'power.record',
            'suppliers.create', 'suppliers.toggle', 'suppliers.payment',
            'purchases.create', 'purchases.initiate', 'purchases.receive', 'purchases.store_approve',
            'staff.view',
            'hr.view', 'hr.leave.request', 'hr.attendance', 'hr.attendance.manage',
            'shifts.view', 'shifts.operate', 'shifts.reconcile',
            'departments.view', 'departments.manage',
            'settings.receipt',
            'printers.view', 'printers.manage',
            'reports.view',
            'report.view', 'report.generate', 'report.export',
            'staff_eod.view', 'staff_eod.view_all',
            'store.view', 'store.manage', 'store.request', 'store.approve',
            'vault.view', 'vault.transfer.request',
            'audit.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function branchManager(): array
    {
        return [
            'dashboard.view',
            'sales.view', 'sales.create',
            'products.view',
            'customers.view',
            'inventory.view',
            'store.view', 'store.request',
            'vault.view', 'vault.transfer.request',
            'hr.view', 'hr.leave.request', 'hr.attendance', 'hr.attendance.manage',
            'shifts.view', 'shifts.operate',
            'expenses.create',
            'reports.view',
            'report.view', 'report.export',
            'staff_eod.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function hrOfficer(): array
    {
        return [
            'dashboard.view',
            'staff.view', 'staff.create', 'staff.edit',
            'hr.view', 'hr.manage', 'hr.attendance', 'hr.attendance.manage',
            'hr.leave.request', 'hr.leave.approve', 'hr.payroll.run', 'hr.payroll.approve',
            'reports.view', 'report.view', 'report.export',
            'search.view', 'notifications.view',
        ];
    }

    public static function financeOfficer(): array
    {
        return [
            'dashboard.view',
            'sales.view', 'sales.refund',
            'customers.view', 'customers.credit',
            'customer_deposit.view', 'customer_deposit.create', 'customer_deposit.deduct', 'customer_deposit.refund',
            'customer_session.view', 'customer_invoice.view', 'customer_ledger.view',
            'finance.view', 'finance.payment_approve', 'finance.payment_reject', 'finance.reconcile',
            'expenses.create', 'expenses.approve',
            'income.view', 'income.create', 'income.approve', 'accounting.view', 'salary.manage',
            'journal.view', 'journal.post', 'journal.reverse', 'journal.close',
            'petty_cash.view', 'petty_cash.manage',
            'bank_reconciliation.view', 'bank_reconciliation.manage',
            'budget.view', 'budget.manage',
            'fixed_assets.view', 'fixed_assets.manage',
            'finance_audit.view', 'finance_audit.finalize',
            'power.view',
            'purchases.approve',
            'reports.view',
            'report.view', 'report.generate', 'report.verify', 'report.submit', 'report.export',
            'staff_eod.view', 'staff_eod.view_all',
            'store.view',
            'hr.view',
            'departments.view',
            'wallet.view', 'wallet.transactions',
            'subscription.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function inventoryOfficer(): array
    {
        return [
            'dashboard.view',
            'products.view', 'products.edit',
            'inventory.view', 'inventory.adjust', 'inventory.receive', 'inventory.transfer', 'inventory.approve',
            'vault.view', 'vault.transfer.request', 'vault.approve',
            'purchases.create', 'purchases.initiate', 'purchases.receive',
            'expenses.create',
            'departments.view',
            'reports.view',
            'report.view', 'report.generate', 'report.export',
            'store.view', 'store.request', 'store.manage',
            'hr.view', 'hr.leave.request', 'hr.attendance',
            'search.view',
            'notifications.view',
        ];
    }

    public static function salesRepresentative(): array
    {
        return [
            'dashboard.view',
            'sales.view', 'sales.create', 'sales.edit', 'sales.cancel', 'sales.discount', 'sales.session',
            'products.view',
            'customers.view', 'customers.create', 'customers.edit',
            'customer_session.open', 'customer_session.view', 'customer_session.close',
            'customer_deposit.view', 'customer_deposit.create', 'customer_deposit.deduct',
            'customer_invoice.view', 'customer_invoice.issue', 'customer_ledger.view',
            'departments.view',
            'report.view', 'report.export', 'staff_eod.view',
            'store.view', 'store.request',
            'vault.view', 'vault.transfer.request',
            'hr.view', 'hr.leave.request', 'hr.attendance',
            'search.view',
            'shifts.view',
            'notifications.view',
        ];
    }

    public static function financialAuditor(): array
    {
        return [
            'dashboard.view',
            'sales.view',
            'customers.view',
            'customer_session.view', 'customer_invoice.view', 'customer_ledger.view',
            'finance.view',
            'finance_audit.view', 'finance_audit.record',
            'reports.view',
            'report.view', 'report.export', 'staff_eod.view',
            'store.view',
            'search.view',
            'notifications.view',
        ];
    }

    public static function auditor(): array
    {
        return [
            'dashboard.view',
            'sales.view',
            'customers.view',
            'customer_session.view', 'customer_invoice.view', 'customer_ledger.view',
            'inventory.view',
            'finance.view',
            'income.view',
            'accounting.view',
            'staff.view',
            'departments.view',
            'reports.view',
            'report.view', 'report.export', 'staff_eod.view',
            'store.view',
            'audit.view', 'audit.record',
            'power.view',
            'journal.view',
            'petty_cash.view',
            'bank_reconciliation.view',
            'budget.view',
            'fixed_assets.view',
            'search.view',
            'notifications.view',
        ];
    }
}