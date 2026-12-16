# Staff Personal End-of-Day Report — Design

## 1. Objective

Let every staff member generate a **personal EOD** at the end of the working day: a printable record of everything that staff member did. Sales Representatives, Store Managers and Finance staff each get a role-aware report. It is printed as PDF or image and submitted manually to management — no approval workflow is required.

## 2. Principles

- **Self-service**: staff generate their own report; managers/finance can generate another member's with `staff_eod.view_all`.
- **Role-aware, not role-exclusive**: every report includes the universal activity log; role-specific sections are added on top.
- **Generated from real records**, never from a typed summary: sales, sessions, shifts, approvals, payments, adjustments, customer sessions and `AuditLog`.
- **Print-first**: business name, address, staff name, position, report name and date form the header; details follow; signature lines and audit hash close it.
- **Tenant scoped**: all queries inherit `BelongsToBusiness`; viewing another user requires explicit permission.

## 3. Report sections

| Section | Sales Rep | Store Manager | Finance |
|---|---|---|---|
| Shift & Sale Session Activity | ✓ | ✓ | ✓ |
| Sales Handled | ✓ | ✓ | ✓ |
| Finance Decisions | — | — | ✓ |
| Money Movements | ✓ | ✓ | ✓ |
| Stock, Customers & Approvals | ✓ | ✓ | ✓ |
| Activity Log (all actions) | ✓ | ✓ | ✓ |

KPIs include transactions, gross/cash/credit sales, discounts, shifts opened/closed, sessions, approvals decided, income/expense approved, and payments recorded.

## 4. Data sources

`Sale`, `SaleSession`, `Shift`, `FinanceApproval`, `Income`, `Expense`, `CustomerPayment`, `SupplierPayment`, `StockAdjustment`, `CustomerSession`, and `AuditLog` — each filtered by the staff member's actor field (`user_id`, `created_by`, `recorded_by`, `approver_id`, `opened_by`, etc.) and the selected date.

## 5. API

- `GET /staff/eod?date=&user_id=` — frozen document (defaults to current user)
- `GET /staff/eod/staff` — staff picker for `staff_eod.view_all`

## 6. Permissions

New group `Staff EOD`: `staff_eod.view`, `staff_eod.view_all`. Sales Rep/Auditors get `view`; Store Manager, Finance Officer and Business Admin get both.

## 7. Documents & exports

`StaffEodView` renders the header and sections in a print-ready layout; `src/features/staff/staff-eod-document.ts` produces PDF and PNG from the same canonical lines. Print CSS hides the app shell so only the report is printed.

## 8. Implementation

Implemented in `StaffEodService`, `StaffEodController`, the two routes above, permission catalog entries, the `/staff-eod` page and sidebar "My EOD" entry. Tests cover role-aware sections, self-service, manager-generated reports and the cross-user permission gate.
