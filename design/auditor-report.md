# Auditor Report — Design

## 1. Purpose

A dedicated workspace for physical stock audits. An **Auditor** records counted quantities for products, computes variances against the system snapshot, and writes a general audit report. **Business Admin** and **Store Manager** can view the report; only **Business Admin** can **Execute** it, which applies the variances to stock.

## 2. Roles and permissions

> Note: the system already has a built-in `Auditor` role (read-only). It will be extended rather than duplicated. If a business needs a custom role named "Auditor", the same permission bundle can be attached to it via Staff → Roles.

New permissions in `PermissionCatalog`:

| Permission | Meaning |
|---|---|
| `audit.view` (exists) | Read audit reports |
| `audit.record` | Create/edit audit reports and counted lines |
| `audit.execute` | Apply an approved audit report to stock |

| Role | View | Record / write | Execute |
|---|---|---|---|
| Auditor | ✓ | ✓ | — |
| Business Admin | ✓ | — | ✓ |
| Store Manager | ✓ | — | — |
| Finance Officer | — | — | — |
| Sales Rep | — | — | — |

Server-side gates on every endpoint and client-side UI gating via `usePermissions()`.

## 3. Data model

**`audits`**
- `id`, `business_id`, `branch_id`, `reference` (AUD-yymmdd-XXXXXX), `auditor_id`, `audit_date`, `status` (`draft` | `submitted` | `executed` | `cancelled`), `system_snapshot_at`, `general_findings`, `recommendations`, `summary` (JSON: lines, discrepancies, qty/value variance), `submitted_at`, `executed_by`, `executed_at`, timestamps.

**`audit_lines`**
- `id`, `audit_id`, `product_id`, `variant_id`, `system_qty`, `counted_qty`, `variance_qty`, `unit_cost`, `system_value`, `counted_value`, `variance_value`, `note`, timestamps.
- Unique `(audit_id, product_id, variant_id)`; product name/SKU/category snapshot fields so historical reports survive catalogue edits or deletion.

**`audit_executions`**
- `id`, `audit_id`, `stock_adjustment_id`, `quantity`, `created_by`, timestamps.
- One row per applied line; links the audit to the resulting stock adjustment for traceability.

## 4. Workflow

### 4.1 Create / draft (Auditor only)
1. Auditor opens **Auditor Reports → New Audit**, picks branch and date.
2. System captures a **system stock snapshot** for all products with stock at that branch (or all products in a selected department), including product/variant, available qty and unit cost. Snapshot is immutable for the audit.
3. Auditor enters **counted quantity** per row (blank = not counted), adds a note per discrepancy, and writes `general_findings` / `recommendations`.
4. Save as `draft`; can be edited repeatedly.

### 4.2 Submit (Auditor only)
- Requires at least one counted line and non-empty `general_findings`.
- Status → `submitted`; `submitted_at` set; report becomes read-only for everyone except admin execution.
- Business Admin and Auditor are notified.

### 4.3 Review (Business Admin / Store Manager, read-only)
- Full report: summary, variance table, findings, recommendations, auditor identity, snapshot timestamp, SHA-256 audit hash.
- Store Manager sees but cannot change or execute.

### 4.4 Execute (Business Admin only)
- Button **Execute** shown only when `status = submitted` and actor has `audit.execute`.
- Confirmation dialog warns: "This will adjust stock for N products. Variance: −X units / ₦Y."
- On confirm, in one DB transaction:
  - For each line with `variance_qty != 0`, create a `StockAdjustment` via `InventoryService::adjust()` (with direction and quantity that corrects the system to the counted figure) and record the resulting balance.
  - Since `InventoryService::adjust()` only allows reductions and requires Business Admin approval, execution uses a dedicated internal approval path: the audit itself is the authorization, so the generated adjustments are marked `approved` by the executing admin, with `reason = 'Audit AUD-... line N'`.
  - Write `audit_executions` rows linking audit lines to adjustments.
  - Post an `accounting_entries` debit/credit for the stock value variance via `AccountingService`.
  - Set audit status `executed`, `executed_by`, `executed_at`.
- Execution is **idempotent**: a second attempt returns `AUDIT_ALREADY_EXECUTED`.
- Auditor and Store Manager are notified.

### 4.5 Cancellation
- Auditor may cancel a draft; Business Admin may cancel a submitted audit with a reason. Cancelled reports remain readable.

## 5. Calculations

Per line:
```
variance_qty    = counted_qty - system_qty
system_value    = system_qty × unit_cost
counted_value   = counted_qty × unit_cost
variance_value  = counted_value - system_value
```
Header summary: total lines counted, discrepancy count, net qty variance, absolute qty variance, net value variance, and absolute value impact. Tolerance 0.001 units; below tolerance treated as balanced.

## 6. API

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/audits` | `audit.view` | Paginated list with filters (status, date, branch, auditor) |
| POST | `/audits` | `audit.record` | Create draft with system snapshot |
| GET | `/audits/{id}` | `audit.view` | Full report with lines and summary |
| PUT | `/audits/{id}` | `audit.record` | Update counted lines / findings (draft only) |
| POST | `/audits/{id}/submit` | `audit.record` | Submit for execution |
| POST | `/audits/{id}/execute` | `audit.execute` | Apply variances to stock |
| POST | `/audits/{id}/cancel` | `audit.view` | Cancel draft/submitted report |
| GET | `/audits/{id}/export?format=csv|pdf` | `audit.view` | Export report with audit hash |

## 7. Frontend

- **Sidebar**: **Operations → Auditor Reports** (`audit.view`).
- **List page**: status pills (Draft, Submitted, Executed, Cancelled), branch/date filters, "New audit" button for auditors.
- **Report page**:
  - Header: reference, branch, auditor, date, status badge, audit hash.
  - Editable product table (auditor + draft only): product, SKU, system qty, counted qty, variance, value variance, note.
  - General findings and recommendations textareas (auditor + draft only).
  - Read-only banner for Store Manager / Business Admin.
  - **Submit** button for auditor on draft.
  - **Execute** button for Business Admin on submitted (with confirmation dialog).
  - Execution results panel listing generated stock adjustments.
- Exports: CSV/PDF/print.

## 8. Notifications

- `audit.submitted` → Business Admin (and Store Manager) with audit reference and variance summary.
- `audit.executed` → Auditor and Store Manager with execution reference and applied counts.
- Types classify as `inventory`/`finance` in the notification centre.

## 9. Audit trail & safety

- Every state change writes `AuditLog` (`audit.created`, `audit.updated`, `audit.submitted`, `audit.executed`, `audit.cancelled`).
- Counted quantities are server-validated; system quantities are recomputed from the snapshot, not trusted from the client.
- Negative resulting stock is rejected by `InventoryService::move()`; execution rolls back entirely if any line fails.
- Reports retain product snapshots and an audit hash, so historical audits remain verifiable.

## 10. Implementation sequence

1. Permissions catalog additions + role sync + migration for audits/lines/executions.
2. Models, `AuditService` (snapshot, validation, submit, execute), `AuditController`, routes.
3. Notifications and audit logging.
4. Frontend API client, list/report pages, role-gated actions.
5. Tests: draft/submit/execute flow, permission matrix, idempotency, negative stock, exports.

## 11. Limitations / decisions

- Execution posts stock adjustments directly under audit authority rather than routing through the normal finance approval queue; this is intentional because Business Admin is the executor. If finance dual-control is required, make execution create *pending* adjustments instead.
- Department-scoped audits are supported at snapshot time; mixed-department branches can still audit all products.
- Valuation uses cost price at audit time, not replacement cost.
