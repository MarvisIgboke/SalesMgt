# Management Reporting Suite — Design

## 1. Objective

Turn the app's current collection of ad-hoc reports into a **single, governed reporting suite** that:

1. Covers every operational unit (branch/outlet) and every business function.
2. Produces a **daily End-of-Day (EOD) report per unit** that can be printed and submitted to management.
3. Consolidates unit reports into a business-level management pack.
4. Freezes every report as a **signed snapshot** with an audit hash, a preparer, and a submission/acknowledgement trail.
5. Gives management a single place to review, approve, reject and archive submissions.

This design reuses existing report engines (`ReportService`, `EndOfDayReportService`, `FinancialReportService`, `PerformanceService`, `CustomerLedgerService`, `PowerService`) and does **not** duplicate their calculations. It adds the document/workflow layer around them.

## 2. Guiding principles

- **One calculation, many presentations.** A report type has one canonical builder; PDF/CSV/print/screen all render the same frozen payload.
- **Snapshot, not live view.** Once generated, a report run never changes. Corrections create a new revision.
- **Unit-first, consolidated second.** Every branch produces its own EOD; head office gets a aggregated view, never a re-computation with different rules.
- **Submission is a controlled hand-off.** Generate → verify → submit → acknowledge/reject. Rejection requires a reason and returns the run to the preparer.
- **Print-ready by default.** Every report has a standard A4 layout with business/branch header, period, signature blocks, page numbers and audit hash.
- **Tenant and permission scoped.** All runs carry `business_id`, `branch_id`, `generated_by`; access is permission-gated.
- **No silent overwrites.** Unique references (`RPT-yymmdd-UNIT-TYPE-XXXX`) and revisions keep history intact.

## 3. Report taxonomy

| Domain | Report | Owner | Cadence | Primary audience |
|---|---|---|---|---|
| Operations | End of Day — per unit | Store Manager | Daily, on close | Business Admin / Management |
| Operations | Shift close & cash variance | Store Manager | Per shift | Business Admin |
| Operations | Sale-session stock reconciliation | Sales Rep / Manager | Per sale session | Inventory / Audit |
| Operations | Power & utility log (ON/OFF, cost) | Store Manager | Daily | Business Admin |
| Operations | Staff roster & attendance | Store Manager | Daily / weekly | Admin / HR |
| Commercial | Sales ledger (by rep, product, department, branch) | Sales Rep / Manager | Daily / weekly | Management |
| Commercial | Revenue & discount analysis | Finance | Weekly / monthly | Management |
| Commercial | Profit & margin by product/department | Finance | Monthly | Management |
| Commercial | Credit sales & approvals | Finance | Daily | Management |
| Customer | Customer aging / receivables | Finance | Weekly | Management |
| Customer | Customer ledger & statement | Finance | On demand | Management / customer |
| Customer | Customer session report | Manager / Rep | Per session | Management |
| Customer | Credit invoice register | Finance | Weekly | Management |
| Inventory | Stock valuation | Inventory Officer | Daily / weekly | Management / Finance |
| Inventory | Stock movement & transfers | Inventory Officer | Daily | Management |
| Inventory | Low stock, expiry, damaged | Inventory Officer | Daily | Management |
| Inventory | Stock audit findings | Auditor | Per audit | Management |
| Financial | Profit & Loss | Finance Officer | Monthly | Management |
| Financial | Cash position (tills + wallet + bank) | Finance Officer | Daily | Management |
| Financial | Income & expense register | Finance Officer | Weekly | Management |
| Financial | General ledger | Finance Officer | Monthly | Auditor / Management |
| Financial | Reconciliation summary | Finance Officer | Daily | Management |
| Compliance | Financial audit findings | Financial Auditor | Per audit | Management |
| Compliance | Approval queue / finance gate log | Finance Officer | Daily | Auditor |
| Compliance | Audit trail extract | Auditor | On demand | Management |
| Platform | Subscription & billing | Super Admin | Monthly | Platform owner |

Tenant reports are the app's scope; platform subscription/billing stays super-admin-only and is listed for completeness.

## 4. The End-of-Day report, per unit

### 4.1 Unit definition
A **unit** is a branch/outlet (`branches.id`). The business-level report is the aggregation of all active units for the same date. A unit with no activity still produces a report ("No activity" with zeroed KPIs) so management can tell "no trading" from "not submitted".

### 4.2 Sections (all units, same schema)
The EOD payload already contains most of these; the suite formalises them and adds the missing operational ones:

1. **Header** — business, unit, date, generated at, preparer, report reference, status.
2. **Headline KPIs** — gross sales, cash, credit, POS/digital, discounts, expenses, net position, transactions.
3. **Shifts** — opened/closed shifts, operators, opening float, expected vs counted cash, variance, approval state.
4. **Sale sessions** — reps, opened/closed, expected vs closing cash, stock variance, assigned rep count.
5. **Attendants** — per-rep sales count, total, discount, credit, average basket.
6. **Items sold** — product, SKU, department, qty, revenue, discount, cost, margin.
7. **Stock at close** — session, product, system qty, counted qty, variance qty/value.
8. **Variance report** — till, cash, stock, count, total.
9. **Stock added on date** — batches received, product, qty, cost, value, supplier.
10. **Expenses** — reference, description, category, amount, status, submitter, approver.
11. **Incomes** — manual and sale-derived income, category, amount, approval state.
12. **Power sources** — per-source ON/OFF minutes, sessions, estimated cost, gaps.
13. **Credit & receivables** — credit sales, payments received, customer balances, overdue invoices.
14. **Audit & approvals** — pending finance approvals, verification status, audit findings count.
15. **Balances** — wallet, pending, tills, receivables, payables, net.
16. **Sign-off block** — prepared by, verified by, submitted to management, acknowledged by, timestamps.
17. **Footer** — audit hash, page x of y, report revision.

### 4.3 Workflow
1. **Generate** — Store Manager (or Business Admin) runs EOD for a unit/date. `POST /reports/runs` freezes the payload and computes the hash.
2. **Verify** — Business Admin / Finance Officer reviews; can `verify` or `return` with reason. Returned runs are `needs_revision`; a new revision is generated, old kept.
3. **Submit to management** — verified run is submitted; assigned management recipients are notified.
4. **Acknowledge / reject** — management acknowledges or rejects with reason. Rejected runs return to preparer as `needs_revision`.
5. **Lock** — acknowledged runs become `final`; no further edits. Re-issue creates a new revision.

### 4.4 Printing
A4 portrait, header with logo/address, KPI strip, one section per page break, signature lines at the end, audit hash footer. Same print CSS approach used by the End of Day page. "Print pack" prints the unit EOD plus its attached shift/session/power annexes.

## 5. Report run document model

**`report_runs`**
- `id`, `business_id`, `branch_id` (nullable = consolidated/all units), `report_type`, `reference` (unique)
- `period_from`, `period_to`, `revision` (default 1), `previous_run_id` (nullable)
- `status` (`draft` | `generated` | `verified` | `submitted` | `acknowledged` | `rejected` | `final`)
- `payload` (JSON snapshot of the full report), `audit_hash` (sha256 of canonical payload subset)
- `generated_by`, `verified_by`, `submitted_by`, `acknowledged_by`, `rejected_by`
- `submitted_at`, `acknowledged_at`, `rejected_at`, `notes`, timestamps
- Indexes `(business_id, branch_id, report_type, period_from)`, `(status)`

**`report_submissions`**
- `id`, `report_run_id`, `recipient_id` (user), `status` (`pending` | `acknowledged` | `rejected`), `notes`, `acted_at`, timestamps
- Multiple recipients per run (Business Admin, Finance, Management).

**`report_schedules`** (optional phase 2)
- `id`, `business_id`, `branch_id`, `report_type`, `cron` (e.g. `0 23 * * *`), `recipients` (JSON), `is_active`, `last_run_at`.

Existing report tables/endpoints stay intact; the new tables only wrap them.

## 6. Report catalogue & registry

A server-side registry (`app/Support/ReportCatalog.php`) lists every report type with: key, label, group, required permission, builder service, available exports, default period, and whether it is unit-scoped. The frontend "Reports" hub renders this catalogue as cards (15 per page), so adding a report is a single registry entry plus a builder method.

Initial catalogue: the 25 reports in Section 3, each mapped to an existing builder (`EndOfDayReportService`, `ReportService` datasets, `FinancialReportService`, `PerformanceService`, `CustomerLedgerService`, `PowerService`, `StockAuditService`, `FinancialAuditService`).

## 7. Permissions & roles

New permission group in `PermissionCatalog`: `report.view`, `report.generate`, `report.verify`, `report.submit`, `report.acknowledge`, `report.export`.

| Role | generate (own unit) | verify | submit | acknowledge | export |
|---|---|---|---|---|---|
| Sales Rep | EOD annexes, session stock | — | — | — | own datasets |
| Store Manager | EOD, shift, session, power, stock | — | — | — | yes |
| Business Admin | any report | ✓ | ✓ | — | yes |
| Finance Officer | financial datasets | ✓ | ✓ | — | yes |
| Auditor | audit extracts | — | — | — | yes |
| Financial Auditor | audit findings | — | — | — | yes |
| Super Admin | read-only platform reports | — | — | — | yes |

## 8. Notifications & audit

| Type | Recipient | Trigger |
|---|---|---|
| `report.generated` | preparer | Run frozen |
| `report.verification_requested` | Finance / Admin | Manager generates EOD |
| `report.submitted` | Management recipients | Run submitted |
| `report.returned` | preparer | Verifier returns with reason |
| `report.acknowledged` | preparer + submitter | Management acknowledges |
| `report.rejected` | preparer + submitter | Management rejects with reason |
| `report.schedule_failed` | Business Admin | Scheduled run fails |

`AuditLog` entries: `report.generated`, `.verified`, `.returned`, `.submitted`, `.acknowledged`, `.rejected`, `.exported`, each with reference, unit, period and actor.

## 9. API sketch

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/reports/catalogue` | Available report types with permissions/exports |
| POST | `/reports/runs` | Generate a frozen run `{report_type, branch_id?, from, to}` |
| GET | `/reports/runs` | Paginated runs (filters: type, unit, status, date, preparer) |
| GET | `/reports/runs/{id}` | Run detail with payload + submission trail |
| POST | `/reports/runs/{id}/verify` | Verify a generated run |
| POST | `/reports/runs/{id}/return` | Return with reason |
| POST | `/reports/runs/{id}/submit` | Submit to management recipients |
| POST | `/reports/runs/{id}/acknowledge` | Acknowledge (management) |
| POST | `/reports/runs/{id}/reject` | Reject with reason (management) |
| GET | `/reports/runs/{id}/print` | Print-ready HTML document |
| GET | `/reports/runs/{id}/export?format=pdf\|csv\|png` | Export |
| GET | `/reports/consolidated?date=&report_type=end_of_day` | Business-level aggregation of unit runs |
| GET | `/reports/submissions/inbox` | Management inbox of pending submissions |

Existing endpoints `/reports`, `/reports/end-of-day`, `/reports/financial`, `/reports/export/{format}` remain and delegate to the same builders.

## 10. Frontend

- **Reports hub** (`/reports`) — catalogue cards grouped by domain, with describe/launch actions; 15 per page.
- **Report runner** — period/unit filters, live preview of the report, "Generate & freeze" action.
- **Run detail** (`/reports/runs/{id}`) — status timeline, KPIs, card-list sections, print preview, PDF/CSV/PNG export, approve/submit/acknowledge actions with reason dialogs.
- **Submission inbox** (`/reports/submissions`) — management queue of submitted runs; acknowledge/reject.
- **EOD page** — gains "Generate EOD run", "Submit to management", "Print pack" buttons and submission status.
- All lists use the established `CardList`/`ListCard` primitive and 15-item pagination.

## 11. Implementation sequence

1. Migration: `report_runs`, `report_submissions`, `report_schedules`.
2. Models + `ReportRunService` (freeze, hash, revision, workflow transitions) + `ReportCatalog`.
3. Wire existing builders into the catalogue; add missing EOD sections (incomes, power, credit, audit).
4. Controllers, routes, permissions, notification types, seeders.
5. Frontend hub, runner, run detail, submission inbox, print layouts and exports.
6. Tests: run freezing/hash stability, revision history, unit→consolidated totals, workflow gates, rejection returns to draft, permission matrix, export parity, print layout presence.

## 12. Risks & decisions

- **Freeze vs live**: management must review what the unit actually saw at close time; snapshots prevent later data edits from changing a submitted report.
- **Hash scope**: hash the canonical scalar KPI set + period + unit, not the entire row payload (row ordering can vary).
- **Consolidation**: sum unit KPIs only; do not re-run row-level builders — avoids double counting and keeps unit reports authoritative.
- **Backfill**: reports generated before this suite stay in legacy endpoints; no migration of old data required.
- **Signatures**: digital signature is represented by named actor + timestamp + audit hash, not a cryptographic signature.

## 13. Discussion points / open questions

1. **Management recipients** — fixed role group (Business Admin + a "Management" role), or configurable per business? This design assumes configurable recipients stored per run.
2. **EOD cut-off** — should a unit be blocked from generating EOD until all shifts are closed? This design allows generation with an "open shifts" warning.
3. **Cadence** — daily EOD for all units plus weekly/monthly consolidated packs? This design covers daily EOD and on-demand everything else; schedules are phase 2.
4. **External delivery** — email/WhatsApp submission, or in-app only? This design is in-app with notification; external delivery can be added later.

## 14. Scope note

This document is a specification only. No code has been changed for this feature yet. Implementation follows Section 11 once the open questions in Section 13 are settled.
