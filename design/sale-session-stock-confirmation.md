# Concept: Stock Confirmation & Variance Reporting on Sale Sessions

## 1. Purpose

Today a sale session only records an **automatic branch stock snapshot** (`inventory_balances`) at open and at close, and derives a single `stock_variance` number. Nobody physically verifies the shelves, and there is no line-level evidence of what was counted.

This concept adds a **rep-driven physical stock confirmation** at both ends of a sale session:

- **On open** — the rep sees every product in their department (available stock per branch/variant), enters a counted quantity wherever the system figure is wrong, and the system compiles a **Stock Variance Report — Open**.
- **On close** — the same list is shown again, with opening counted figures and units sold as context, and the system compiles a **Stock Variance Report — Close** including a movement reconciliation (opening counted − sold = expected closing vs. counted closing).

The confirmation is **evidence, not an inventory write**. It never changes `inventory_balances` or creates stock movements. Discrepancies are reported; a manager may separately post them through the existing Stock Adjustment workflow.

---

## 2. Scope rules

| Rule | Decision |
|---|---|
| Branch | Stock is always scoped to `shift.branch_id`. |
| Department | Products where `product.department_id = rep.department_id OR department_id IS NULL` — **decided: departmentless products are shared and included for every rep** (mirrors `PosService::departmentRestriction`). Rep with no department, or a manager with `shifts.operate`, sees all branch products. |
| Variants | One row per product variant; products without variants get one row with `variant_id = null`. |
| Zero stock | Included by default (absence must be confirmable); UI offers "Hide zero-stock". |
| Products | Active products, plus any product with stock on hand. |
| Permissions | Reps use existing `sales.session`. Managers/auditors view reports with `shifts.view` or `reports.view`. No new permission required. |
| Enforcement | New business-level setting `require_stock_confirmation` (default **true**). |

**Mandatory confirmation (decided):** when the setting is enabled, `stock_confirmation` is a required payload on both `POST /sale-sessions/open` and `POST /sale-sessions/{id}/close`. Missing, empty, or fully blank counts are rejected with `STOCK_CONFIRMATION_REQUIRED` (422) — no auto-generated or auto-accepted counts are written. The session must not open or close without a real rep confirmation. Turning the setting off skips count creation entirely. Existing API clients must be updated to send counts; there is no silent fallback.

---

## 3. User flow

### 3.1 Opening a sale session

1. Rep clicks **Open my sale** on `/shifts` (or the POS "Open sale" banner).
2. A stepper dialog opens:
   - **Step 1 — Confirm stock.** Header shows shift reference, branch, department, opening float input. Below: searchable, scrollable product table with columns `Product | SKU | Unit | System qty | Value | Counted qty | Note`.
   - Counted qty is blank by default = "matches system". Entering a number marks the row as a discrepancy. A note can be attached per row.
   - Live footer: SKUs confirmed, system units, counted units, variance units, variance value, mismatch count.
3. **Confirm stock & open sale** posts `opening_balance` + `stock_confirmation`.
4. On success the session opens and a **Stock Variance Report — Open** is available from the session page (view, print, CSV/PDF download).

### 3.2 Closing a sale session

1. Rep clicks **Close my sale**.
2. Step 1 shows the same table, now with columns `Product | SKU | Opening counted | Sold | System qty now | Counted qty | Variance | Note`.
3. Live footer adds the movement reconciliation:
   - `expected_closing = opening_counted − units_sold`
   - `variance_vs_expected = counted_closing − expected_closing`
   - `system_drift = system_now − system_at_open` (informational; sales happening during the count can move this)
4. **Confirm stock & close sale** posts `closing_amount`, `notes` + `stock_confirmation`.
5. Backend compiles **Stock Variance Report — Close** with the reconciliation, and updates the session's stock KPIs.
6. **Decided — drift is reported, charging is not blocked.** Counting never freezes POS. The report shows `system_drift = system_now − system_at_open` alongside the physical variance for supervisor review.

---

## 4. Variance math

Per line (computed **server-side**; client values are never trusted):

```
unit_cost       = variant.cost_price ?? product.cost_price ?? 0
variance_qty    = counted_qty - system_qty
system_value    = round(system_qty * unit_cost, 2)
counted_value   = round(counted_qty * unit_cost, 2)
variance_value  = counted_value - system_value
```

Header totals are the sum of lines. A line is a *discrepancy* when `abs(variance_qty) >= 0.001`.

At close, additionally:

```
expected_closing_qty = opening_counted_qty - sold_qty(session)
variance_vs_expected = counted_closing_qty - expected_closing_qty
```

`sold_qty` comes from `sale_items.quantity` for the session. The existing `SaleSession.stock_variance` is redefined as the **physical** variance (`opening counted value − COGS − closing counted value`); the system-based figure is retained separately for comparison.

---

## 5. Data model

### New: `sale_session_stock_counts` (one row per phase per session)

| Field | Purpose |
|---|---|
| `id, business_id, branch_id, sale_session_id` | Identity / tenancy |
| `reference` | `SST-######` |
| `phase` | `open` / `close` |
| `department_id, department_name` | Scope snapshot (proof of what was in scope) |
| `system_qty_total, counted_qty_total, variance_qty_total` | Unit totals |
| `system_value_total, counted_value_total, variance_value_total` | Value totals |
| `line_count, discrepancy_count` | Summary |
| `expected_closing_qty, variance_vs_expected_qty, system_drift_qty` | Close-phase reconciliation |
| `confirmed_by, confirmed_at, notes` | Audit |
| `snapshot_at` | When the template was generated (stale detection) |

### New: `sale_session_stock_count_lines`

`stock_count_id, product_id (nullable FK), variant_id (nullable FK), product_name, sku, unit, department_id, system_qty, counted_qty, variance_qty, unit_cost, system_value, counted_value, variance_value, note`.

Names/SKU/cost are **snapshots** so the report survives product edits or deletion.

### Extend `sale_sessions`

`opening_counted_qty/value`, `opening_variance_qty/value`, `closing_counted_qty/value`, `closing_variance_qty/value`. Existing `opening_stock_*`/`closing_stock_*` continue to hold the system snapshot.

### Extend `shift_config`

`require_stock_confirmation` boolean, stored at business scope like the other three policies.

---

## 6. API

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/sale-sessions/stock-count-template?shift_id=&phase=open\|close` | Server-computed department-scoped list with system qty, values, sold qty (close), totals and `snapshot_at`. |
| `POST` | `/sale-sessions/open` | Extended with `stock_confirmation: { snapshot_at, lines: [{ product_id, variant_id, counted_qty, note? }] }`. |
| `POST` | `/sale-sessions/{id}/close` | Same payload; phase inferred as `close`. |
| `GET` | `/sale-sessions/{id}/stock-report?phase=open\|close` | Report JSON (same shape as template + header + audit metadata). |
| `GET` | `/sale-sessions/{id}/stock-report?phase=open\|close&format=csv\|pdf` | Downloadable report using existing CSV/`src/lib/pdf.ts` patterns. |
| `PUT` | `/shifts/config` | Adds `require_stock_confirmation`. |

Validation rules:

- When `require_stock_confirmation` is on, a non-empty `stock_confirmation` with at least one counted line is mandatory on both open and close; otherwise `STOCK_CONFIRMATION_REQUIRED` (422) and no session state changes. The UI sends every row so the entire list is explicitly confirmed.
- Server recomputes every system quantity from `inventory_balances` at submission time.
- Lines outside the rep's scope, duplicate product/variant lines, and negative counts are rejected (`STOCK_LINE_OUT_OF_SCOPE`, `STOCK_LINE_DUPLICATE`, validation error).
- Templates older than 15 minutes are re-read against current balances and flagged `stale_snapshot` on the report.
- Inactive products are excluded unless stock is still on hand.
- Reject lines outside the rep's department scope (`STOCK_LINE_OUT_OF_SCOPE`, 422).
- Reject duplicate product+variant lines, negative counts, notes over 255 chars, and more than 500 lines.
- If `snapshot_at` is older than 15 minutes, re-read system qty and flag `stale_snapshot` in the report rather than silently using stale figures.
- Session open/close and count writes happen in **one `DB::transaction`** — a failed count write rolls back the session action.
- Counts are immutable once written; corrections go through Stock Adjustment.

---

## 7. Report layout

1. **Header** — reference, phase, shift/session reference, branch, department, operator, supervisor, timestamps, snapshot age.
2. **Totals band** — lines, mismatches, system units, counted units, variance units, variance value.
3. **Line table** — product, SKU, unit, system qty, counted qty, variance, unit cost, variance value, note, flag.
4. **Close-phase reconciliation block** — opening counted, units sold, expected closing, counted closing, variance vs expected, system drift.
5. **Attestation** — rep confirmation timestamp, supervisor co-sign field, SHA-256 audit hash (reusing the `shift-history-page.tsx` pattern).

Outputs: on-screen detail in the session page, browser print window (thermal/A4), CSV download, and PDF via the existing hand-rolled `buildPdf()` writer. A fleet-wide **Stock Variance** dataset is also available in the Reports module.

Confirmations are audited (`sale.stock_confirmed`), and managers with `inventory.adjust` can turn flagged **reductions** into ordinary `StockAdjustment` records through `POST /sale-sessions/{id}/stock-counts/{countId}/post-adjustments` (`sale.stock_adjustments_posted`). Increases are skipped — only Purchasing (goods received) may add stock. All adjustments are created as pending and take effect only after a **Business Admin** approves them; the admin is notified (`inventory.adjustment_pending`) and the requester is notified of the decision (`inventory.adjustment_decided`). Posting can only happen once per count.

---

## 8. UI components to add

- `src/features/sale-sessions/stock-confirmation-dialog.tsx` — shared by open and close; props `{ shift, phase, session?, openingBalance }`; renders `Table` + `Input` + `SearchInput` + sticky summary footer; supports "Accept all system values", "Only mismatches", "Hide zero stock", reset, and Enter-to-next-row.
- `src/features/sale-sessions/stock-variance-report.tsx` — report view used inline on the session page and in a printable window.
- `src/lib/api/endpoints/shifts.ts` — extend `SaleSessionSummary`, add `SaleSessionStockCount`, `StockCountTemplate`, and API methods.
- Wire into `src/pages/shifts/shifts-page.tsx` (`MySalePanel`), `src/pages/shifts/sale-session-page.tsx`, and the Settings toggles in `src/pages/shifts/shifts-page.tsx`.
- Add a docs section next to the existing "Shifts & reconciliation" content.

---

## 9. Implementation sequence

1. Migration + models + relationships.
2. `StockConfirmationService` (template, validation, persistence, report builder) and config extension.
3. Extend `SaleSessionService::open/close` with transactional count writes and new KPI fields.
4. Controller endpoints + routes + feature tests (`StockConfirmationTest.php`).
5. Frontend API types + shared dialog + report view.
6. Wire open/close flows, settings toggle, docs, and tests/typecheck/build.

---

## 10. Risks / decisions to confirm

- **Policy — decided:** mandatory. `require_stock_confirmation = true` by default and the payload is enforced server-side; all existing API clients and tests that open/close sessions must send explicit counts (or disable the setting explicitly).
- **Close-time drift — decided:** sales may occur while the rep counts; POS is never blocked. Drift is reported (`system_now − system_at_open`) for supervisor review.
- **Departmentless products — decided:** treated as shared and included for every rep.
- **Posting adjustments:** deliberately a separate manager action. A one-click "create adjustment for discrepancies" button can be added later with `inventory.adjust`.
