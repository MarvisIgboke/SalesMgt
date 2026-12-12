# Financial Audit — Design

## 1. Purpose

A structured review of **every sale payment** over a chosen period. A Financial Auditor works through sales one by one, compares each payment against a bank/statement record, records a status and comment, and attaches evidence. The result is a signed-off audit report with an auditable trail per sale.

Unlike the **stock audit** (which adjusts quantities), this audit never mutates sales or payments. It records findings only.

## 2. New role: Financial Auditor

Add a built-in role `Financial Auditor` in `PermissionCatalog` and `RoleAndPermissionSeeder`.

New permissions:

| Permission | Meaning |
|---|---|
| `finance_audit.view` | View audit runs and line details |
| `finance_audit.record` | Create runs and record per-sale findings |
| `finance_audit.finalize` | Close/sign off a submitted audit run |

| Role | View | Record / comment | Finalize |
|---|---|---|---|
| Financial Auditor | ✓ | ✓ | — |
| Finance Officer | ✓ | — | ✓ |
| Business Admin | ✓ | — | ✓ |
| Store Manager | — | — | — |
| Auditor (stock) | — | — | — |
| Sales Rep | — | — | — |

Server-side gates on every endpoint; client uses `usePermissions()`.

## 3. Data model

**`financial_audits`**
- `id`, `business_id`, `branch_id` (nullable = all branches), `reference` (FIN-audit), `title`, `period_from`, `period_to`, `auditor_id`, `status` (`draft` | `submitted` | `finalized` | `cancelled`), `summary` JSON, `submitted_at`, `finalized_by`, `finalized_at`, `notes`, timestamps.

**`financial_audit_lines`**
- `id`, `financial_audit_id`, `sale_id`, `payment_id` (nullable), snapshot fields: `sale_reference`, `sale_date`, `customer_name`, `sales_rep`, `branch`, `amount`, `payment_method`, `sale_status`, `payment_status`.
- Review fields: `review_status` (`pending` | `confirmed` | `mismatch` | `missing_evidence` | `disputed` | `not_applicable`), `bank_reference`, `bank_statement_date`, `bank_amount`, `comment`, `evidence_path`, `reviewed_by`, `reviewed_at`.
- Unique `(financial_audit_id, sale_id)`; one line per sale per run.

**`financial_audit_reviews`** (optional history)
- `id`, `line_id`, `actor_id`, `previous_status`, `new_status`, `comment`, `created_at` — append-only history of status changes so finalization cannot erase earlier findings.

## 4. Workflow

### 4.1 Create a run (Financial Auditor)
1. Choose title, date range and branch scope.
2. System snapshots all sales in range with status `completed`/`verified`/`partially_refunded` and their confirmed payments. Cancelled/refunded sales are included with a `not_applicable` default so nothing is silently skipped.
3. Lines are created with `review_status = pending`.
4. Summary starts with counts per status and total value.

### 4.2 Review each sale (Financial Auditor)
For each line the auditor can:
- set a **review status** (confirmed, mismatch, missing evidence, disputed, not applicable);
- enter the **bank reference / statement line** and statement date;
- enter the **amount found on the bank statement** (auto-compared to sale amount; variance shown);
- write a **comment**;
- upload optional **evidence** (bank statement screenshot/PDF);
- click **Next sale** — keyboard shortcuts (Enter = save & next) make long review sessions practical.

Each save writes a review-history row and recomputes the run summary.

### 4.3 Submit (Financial Auditor)
- Requires every line to have a non-pending status (or explicit "not applicable") and at least one comment for every `mismatch`/`disputed` line.
- Status → `submitted`; Finance Officer and Business Admin are notified.

### 4.4 Finalize (Finance Officer / Business Admin)
- Read-only view of all lines with filters by status and variance.
- **Finalize** marks the run `finalized`, records `finalized_by/at`, and adds a sign-off note.
- Findings with `mismatch`/`disputed` remain visible; finalization does not resolve them automatically — resolution is a separate manual step outside this audit.

### 4.5 Cancellation
- Auditor may cancel a draft; Finance Officer/Business Admin may cancel a submitted run with a reason. Cancelled runs stay readable.

## 5. Calculations

Per line:
```
bank_variance = bank_amount - amount   (when bank_amount is present)
```
Run summary:
- total sales, total value, reviewed count, pending count,
- counts and value by review status,
- mismatch value total, disputed value total,
- evidence coverage % = lines with evidence / lines reviewed.

## 6. API

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/financial-audits` | view | List runs with status/date/branch filters |
| POST | `/financial-audits` | record | Create run with snapshot |
| GET | `/financial-audits/{id}` | view | Full run with lines and summary |
| PUT | `/financial-audits/{id}/lines/{line}` | record | Save one line's review |
| POST | `/financial-audits/{id}/submit` | record | Submit run |
| POST | `/financial-audits/{id}/finalize` | finalize | Sign off run |
| POST | `/financial-audits/{id}/cancel` | view/record | Cancel run |
| GET | `/financial-audits/{id}/export?format=csv|pdf` | view | Export with audit hash |

## 7. Frontend

- **Sidebar**: **Finance → Financial Audits** (`finance_audit.view`).
- **List page**: status pills, date/branch filters, "New audit" for Financial Auditor.
- **Run page**:
  - header: reference, period, branch, auditor, status, audit hash;
  - summary strip: reviewed/total, confirmed, mismatches, disputed, mismatch value, evidence coverage;
  - review workspace: one sale at a time with sale/payment details, bank fields, status buttons, comment box, evidence upload, **Save & Next**;
  - table view of all lines for final review (Finance Officer/Admin);
  - **Submit** (auditor), **Finalize** (officer/admin), **Export**.
- Sale detail page shows the latest financial-audit status for that sale.

## 8. Notifications

- `finance_audit.submitted` → Finance Officer + Business Admin.
- `finance_audit.finalized` → Financial Auditor.
- Classified as `finance` category in the notification centre.

## 9. Audit trail & safety

- Every line save writes `financial_audit_reviews` and an `AuditLog` entry.
- Sales/payments are snapshots; historical runs remain verifiable even if the sale is later refunded.
- No mutation of sales, payments or ledger from this feature.
- Report includes SHA-256 hash of reference, period, summary and lines.

## 10. Implementation sequence

1. Permission catalog + role seeder + migration.
2. Models, `FinancialAuditService` (snapshot, review, submit, finalize), controller, routes.
3. Notifications and audit logging.
4. Frontend API client, list/review pages, role-gated actions, sale-detail status badge.
5. Tests: snapshot completeness, review/history, gating, submit/finalize, export, idempotency.

## 11. Limitations / decisions

- Bank record matching is manual entry; CSV statement import is a future enhancement.
- Finalization does not auto-resolve mismatches; it certifies that the review happened.
- Audit runs are scoped by branch; "all branches" is allowed for business-wide review.
