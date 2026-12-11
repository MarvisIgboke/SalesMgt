# Accounting Feature — Design

## 1. Objective

Turn the current expense-only bookkeeping into a complete, finance-controlled accounting module:

1. **Incomes** recorded like expenses, with finance approval.
2. **Sales are automatic income** for the day they are finalized/verified.
3. **Salary** is a seeded expense category, and every staff member has a compulsory salary amount.
4. A small **ledger + reporting layer** produces P&L, cash position and category/staff breakdowns.

## 2. Guiding principles

- Every non-sale money movement is **requested → finance approved → posted**.
- Sales income is posted automatically when finance verification completes; no second approval.
- Money events are **append-only**: corrections are separate reversal entries, never edits.
- All amounts are in the business currency and scoped by business + branch.
- The unified `finance_approvals` table already introduced for the finance scheme is reused.

## 3. Data model

### 3.1 New tables

**`incomes`**
- `id`, `business_id`, `branch_id`, `reference` (INC-yymmdd-XXXXXX), `income_category_id`, `source` (`manual` | `sale`), `source_reference` (sale reference), `description`, `amount`, `income_date`, `status` (`pending` | `approved` | `rejected` | `posted`), `recorded_by`, `approved_by`, `approved_at`, `created_at`, `updated_at`.
- Indexes: `(business_id, status)`, `(income_date)`, `(source, source_reference)` unique when source = sale.

**`income_categories`**
- `id`, `business_id`, `name`, `code`, `description`, `is_active`, timestamps. Unique `(business_id, name)`.
- Seeded: `Sales`, `Refund Recovered`, `Supplier Rebate`, `Interest`, `Grant`, `Other Income`.

**`income_approvals`**
- `id`, `income_id`, `approver_id`, `decision`, `notes`, timestamps (mirrors `expense_approvals`).

**`salary_expenses`** (or extend `expenses` with `staff_id`)
- Add `staff_id` nullable FK to `users` on `expenses`, plus `salary_month` date. Salary rows use category `Salaries`.

**`accounting_entries`** (ledger)
- `id`, `business_id`, `branch_id`, `entry_date`, `direction` (`debit` | `credit`), `account_type` (`income` | `expense` | `asset` | `liability`), `category`, `reference`, `amount`, `source_type`, `source_id`, `balance_after`, `created_by`, timestamps.
- Every posted income/expense writes exactly one ledger row; income = credit, expense = debit.

### 3.2 Modified tables

- `users.salary` — `decimal(16,2) NOT NULL DEFAULT 0` (compulsory in the staff form; validation `required|numeric|min:0` on create, required on update).
- `expense_categories` — seed `Salaries` and `Reimbursements` categories.
- `sale_approvals` / `finance_approvals` — new kinds `income` and `salary_expense`.
- End of Day report payload — add `incomes` and `income_total` sections.

## 4. Workflows

### 4.1 Manual income
1. User with `income.create` submits amount, category, date, description, optional branch.
2. Income row created `status = pending`; finance approval row created with kind `income`; finance officers notified.
3. Finance approve → status `approved`, ledger credit posted, approver recorded.
4. Finance reject → status `rejected`, no ledger entry.
5. Only one pending approval per income; edits after submission are blocked.

### 4.2 Sales as automatic income
- In **full gate** mode: when finance approves a sale (`FinanceApprovalService::finalizeSale`), create an `incomes` row with `source = sale`, `source_reference = sale.reference`, category `Sales`, amount = sale total, `status = posted`, `income_date = sale.created_at date`, and write the ledger credit. No finance approval row is created — finance verification **is** the approval.
- In **verification-only** mode: the income row is created at charge time as `status = pending` with a finance approval kind `sale_income`; when finance sets `verification_status = verified`, the income is marked posted and ledger is written. This avoids double counting.
- Refunds create a reversal income row with a negative amount (or an expense `Refund` row) so totals stay correct.
- Idempotency: unique `(source, source_reference)` prevents duplicate income for the same sale.

### 4.3 Salary expense
1. Staff form requires a salary amount.
2. Business Admin / Finance Officer creates a salary expense for a month: pick staff (prefilled from `users.salary`), category `Salaries`, `staff_id`, `salary_month`, amount.
3. The expense goes through the existing finance approval flow (kind `salary_expense`) and only posts to the ledger after approval.
4. A **Salary Register** lists staff, monthly salary, paid/unpaid months and total YTD salary expense.

### 4.4 Expenses (existing, extended)
- Existing expense creation/approval stays, but on finance approval it also writes an `accounting_entries` debit row.
- Salary expenses use the same path with `staff_id` and `salary_month`.

## 5. Permissions

New keys in `PermissionCatalog`:
- `income.view`, `income.create`, `income.approve`, `accounting.view`, `salary.manage`.

| Role | income.view | income.create | income.approve | accounting.view | salary.manage |
|---|---|---|---|---|---|
| Business Admin | ✓ | ✓ | — | ✓ | ✓ |
| Finance Officer | ✓ | ✓ | ✓ | ✓ | ✓ |
| Store Manager | ✓ | ✓ | — | — | — |
| Auditor | ✓ | — | — | ✓ | — |
| Sales Rep | — | — | — | — | — |

## 6. Reports & pages

- **Incomes page** (`/incomes`) — mirror of Expenses: KPI tiles (MTD Income, Pending Approval, Cleared This Month, Top Income Category), status pills, income cards, create/edit dialog, finance approval buttons.
- **Accounting Overview** (`/accounting`) — P&L for a period: total income, total expense, net profit, margin; monthly trend; category breakdown; cash position (wallet + tills).
- **Salary Register** (`/accounting/salaries`) — staff, monthly salary, months paid, YTD total, pending salary expenses.
- **Ledger** (`/accounting/ledger`) — append-only entries with filters by date/category/type/source and running balance.
- End of Day report gains income totals and salary expense lines.

## 7. Notifications

- `finance.income_pending` → finance officers on manual income/salary submission.
- `finance.income_decided` → requester on approval/rejection.
- `accounting.salary_due` → Finance Officer and Business Admin when a salary month is still unpaid after month end.
- Types classify as `finance` category automatically.

## 8. API sketch

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/incomes` | Paginated incomes with filters |
| POST | `/incomes` | Request income (pending) |
| POST | `/incomes/{id}/decide` | Finance approve/reject |
| GET | `/income-categories` | List/create categories |
| GET | `/accounting/summary?from=&to=&branch_id=` | P&L summary |
| GET | `/accounting/ledger` | Ledger entries |
| GET | `/accounting/salaries?month=` | Salary register |
| POST | `/accounting/salaries` | Create salary expense |
| PUT | `/staff/{id}` | Salary now required |

## 9. Implementation sequence

1. Migrations: incomes, income_categories, income_approvals, salary columns, accounting_entries, ledger on approval.
2. Models + services: `IncomeService`, `AccountingService`, `SalaryService`; extend `FinanceApprovalService` for income/salary kinds.
3. Sale finalization hooks in `FinanceApprovalService` and verification-only path in `PosService`.
4. Controllers + routes + permission catalog + seeders.
5. Frontend pages, sidebar entries, API client, finance queue kinds, End of Day integration.
6. Tests: income approval, automatic sale income (no double count), salary expense approval, P&L totals, ledger append-only behavior, permission gates.

## 10. Risks / decisions

- Sales income is created at **verification**, not at charge, in full-gate mode — otherwise pending sales would inflate income.
- Refund reversals must reference the original sale to avoid double counting.
- Salary is stored on the staff record as the **monthly** amount; historical changes are captured in the expense row amount, not by overwriting staff salary.
- Ledger rows are informational single-entry records, not full double-entry; sufficient for management reporting, not statutory financial statements.
