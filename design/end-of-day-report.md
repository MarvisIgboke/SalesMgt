# End of Day (EOD) Report — Design

## 1. Purpose

A single, print-ready report that reconciles a trading day across sales, tills, stock movements and expenses. It answers: **what came in, what went out, who handled it, what was sold, what stock moved, and what variance remains**.

## 2. Access & route

- Route: `/reports/end-of-day` — inside `RequireAuth` (authenticated users only).
- Permission: `reports.view` (Finance Officer, Business Admin, Auditor, Super Admin). Store Manager can be added if desired.
- Sidebar: **System → End of Day Report**, next to Financial Report.
- Filters: `date` (default today), `branch_id` (default selected branch, "All branches" allowed).

## 3. Backend contract

`GET /api/v1/reports/end-of-day?date=YYYY-MM-DD&branch_id=`

Handler: `ReportController::endOfDay()` → `EndOfDayReportService::build($date, $branchId)`.

Response envelope:

```json
{
  "date": "2026-12-11",
  "branch": { "id": 1, "name": "Headquarters" },
  "generated_at": "...",
  "kpis": {
    "total_sales": 0,
    "total_cash": 0,
    "total_credit": 0,
    "total_pos": 0,
    "total_discount": 0,
    "expenses_total": 0,
    "net_position": 0
  },
  "shifts": [],
  "sale_sessions": [],
  "attendants": [],
  "items_sold": [],
  "stock_at_close": [],
  "variance": { "till": 0, "cash": 0, "stock": 0, "count": 0 },
  "stock_added": [],
  "expenses": [],
  "balances": {}
}
```

Exports: `?format=csv|pdf` using the existing client-side CSV/`buildPdf()` helpers, plus a browser print view. Report includes a SHA-256 audit hash computed from the payload.

## 4. Sections, calculations and sources

### 4.1 Headline KPIs

| Label | Calculation | Source |
|---|---|---|
| Total Sales | `SUM(sales.total)` for the date, status `completed`/`verified`/`partially_refunded` | `sales` |
| Total Cash | `SUM(payments.amount)` where method `cash`, status `confirmed`/`completed` | `payments` |
| Total Credit | `SUM(sales.total)` where `payment_status = credit` | `sales` / `customer_transactions` |
| Total POS | Non-cash payments: `card`, `bank_transfer`, `online`, `wallet`, `split` | `payments` |
| Total Discount | `SUM(sales.discount_total)` | `sales` |
| Expenses Total | `SUM(expenses.amount)` where status `approved`/`paid` for the date | `expenses` |
| Net Position | `wallet.balance + till cash + receivables - payables` (informational, not an accounting P&L) | `wallets`, open shifts, customer/supplier balances |

Refunds/cancelled sales are reported separately as a contra line, not silently dropped.

### 4.2 Shift details

Shifts whose `opened_at` or `closed_at` falls on the date:
- reference, branch, opening float, operator (`user.name`), supervisor, status, opened/closed times, elapsed time.
- expected drawer, physical counted (`actual_cash`), variance, variance note.
- gross sales, cash sales, digital sales, refunds, safe drops, paid outs (from `ShiftService::reconciliation()` / `kpis`).
- assigned reps.

### 4.3 Sale session details

Sessions opened/closed on the date:
- reference, shift reference, owner (`user.name`), status, opened/closed times.
- opening balance, closing amount, expected cash, cash variance.
- opening/closing stock qty & value, stock variance, COGS, sold qty.
- stock-confirmation references (open/close) for audit traceability.

### 4.4 Sales attendant details

Grouped by `sales.user_id`:
- name, role, employee code, sessions handled.
- sale count, gross sales, cash/credit/POS split, discount given, average basket.
- attendance signal: open/closed sessions and till handover status.

### 4.5 Items sold on the date

Grouped by product/variant from `sale_items` joined to eligible sales:
- product, SKU, department, category, quantity sold, gross revenue, discount, cost (COGS), margin.
- sorted by revenue descending; includes a "top 10" summary and a full table.

### 4.6 Stock report at end of sale

There is no historical balance ledger, so the report uses the **most recent per-session closing stock snapshot** (`sale_sessions.closing_stock_qty/value`) for sessions closed that date, falling back to current `inventory_balances` for branches without a closed session. Fields: product, SKU, opening qty/value, closing qty/value, units sold, stock variance, valuation.

### 4.7 Variance report

- Till variance per closed shift: `actual_cash - expected_drawer`.
- Cash variance per closed sale session: `closing_amount - expected_cash`.
- Stock variance per session: `opening stock value - COGS - closing stock value`.
- Stock-count variance from `sale_session_stock_count_lines` (explicitly counted discrepancies).
- Totals with tolerance 0.005; flag over/short.

### 4.8 Added stock on that date

From `stock_batches` where `DATE(created_at) = date`:
- reference/batch number, product, supplier, quantity received, cost price, total value, received by, branch.
- totals: units received and cost value.

### 4.9 Expenses

Expenses where `expense_date` (falling back to `created_at`) is the report date:
- reference, description, category, branch, amount, status, submitted by, approved by.
- totals by category; approved/paid and pending shown separately.

### 4.10 Balance

- Business wallet balance and pending amount.
- Till cash expected in still-open shifts.
- Receivables outstanding and payables outstanding.
- Net position as above, clearly labelled informational.

## 5. Frontend layout

1. **Header** — title `End of Day Report`, date picker, branch selector, refresh, `Print`, `CSV`, `PDF`, audit hash badge.
2. **KPI strip** — Total Sales, Cash, Credit, POS, Discount, Expenses, Net Position.
3. **Sections** as collapsible `Card`s with `Table`s: Shifts, Sale Sessions, Attendants, Items Sold, Stock at Close, Variance, Stock Added, Expenses, Balance.
4. **Status signalling** — `StatusBadge` for shift/session/expense states; warning tone for variance flags and freshness/expiry alerts.
5. **Empty states** — per section when no data for the selected date/branch.

## 6. Permissions & audit

- `reports.view` gate on both endpoint and route.
- Audit log `report.end_of_day_generated` with date, branch, actor and hash.
- Cash/stock figures are read-only; no mutations from this page.

## 7. Implementation sequence

1. Migration: none (all data exists).
2. `EndOfDayReportService` + controller endpoint + route + tests.
3. API client types and endpoint in `src/lib/api/endpoints/reports.ts`.
4. `src/pages/reports/end-of-day-page.tsx` + route + sidebar item.
5. Exports (CSV/PDF/print), audit hash, docs/KPI appendix entry.

## 8. Known limitations

- Stock-at-close is derived from session snapshots, not a point-in-time balance ledger.
- "Net position" mixes cash, receivables and payables and is a control figure, not a P&L.
- Payments with status `pending_confirmation` are excluded from cash/POS totals and listed under variance for review.
