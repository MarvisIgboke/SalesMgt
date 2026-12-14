# Customer Sessions, Credit Invoicing & Ledger — Design

## 1. Objective

Restructure the customer scheme from a flat "customer → list of sales" model into a **relationship timeline** with three new capabilities:

1. **Customer Sessions** — a Store Manager opens a session for a customer; every transaction made within that window is grouped under it. A Store Manager **or** a Sales Rep can close it.
2. **Session reports** — on close, the system freezes a summary (date range, transaction count, sales, credits, payments, net position) as an immutable report that can be viewed, printed and exported.
3. **Customer invoices & receipts** — a Sales Rep/Manager issues a **credit invoice** by selecting the customer's outstanding credit items; once payment is confirmed, a **receipt** is generated against that invoice.
4. **Customer ledger** — a dedicated, filterable, append-only ledger per customer with running balance and links to every originating document (sale, session, invoice, payment).

This builds on the existing **`CustomerAccount` / `CustomerTransaction` / `CustomerLedgerService`** machinery rather than replacing it, and on the existing finance-gate rules for credit sales.

## 2. Terminology — important distinction

| Term | Meaning | Existing/new |
|---|---|---|
| **Sale Session** | A Sales Rep's POS till session: opening float, stock confirmation, closing cash count. Operational, per rep, per shift. | Existing (`sale_sessions`) |
| **Customer Session** | A business window opened **for one customer** to group all of that customer's transactions (sales, credits, payments) for a visit, order cycle or settlement period. | **New** (`customer_sessions`) |
| **Credit Invoice** | A document listing selected outstanding credit items for a customer, with a total due. Does **not** move money. | **New** |
| **Receipt** | Proof that money was received (or that a credit was settled), generated after payment confirmation. | **New** (per-sale receipts already exist) |
| **Customer Ledger** | Append-only running-balance record of every charge, payment and refund for a customer. | Existing table, **new page + links** |

A Customer Session is **not** a Sale Session. A sale can belong to both: one `sale_session_id` (rep's till) and one `customer_session_id` (customer grouping).

## 3. Guiding principles

- **Ledger is append-only.** Corrections are reversal entries, never edits to posted rows — same rule as the accounting ledger.
- **One open session per customer per branch.** Prevents a transaction from being ambiguously attached.
- **Grouping is explicit and auditable.** Every attachment records who attached it and when.
- **Invoices do not move money; payments do.** Invoice issuance never touches `CustomerAccount.balance`. Only a confirmed payment (or refund) does.
- **Finance control is preserved.** Credit sales remain gated by the existing `sales.credit` permission, credit-limit check and `FinanceApprovalService` rules. Payment confirmation gains an optional finance gate (Section 7.3) but defaults to the current auto-confirm behaviour.
- **Tenant-scoped.** All new rows carry `business_id` and `branch_id` and use `BelongsToBusiness`.
- **Idempotent document numbers.** Unique reference numbers prevent duplicate invoices/receipts on retries.

## 4. Data model

### 4.1 New tables

**`customer_sessions`**
- `id`, `business_id`, `branch_id`, `customer_id`
- `reference` (`CSES-yymmdd-XXXXXX`, unique), `title` (nullable, e.g. "October restock")
- `status` (`open` | `closed` | `cancelled`)
- `opened_by` (users FK), `closed_by` (nullable users FK)
- `opened_at`, `closed_at`, `cancel_reason` (nullable)
- `notes` (nullable), timestamps
- Indexes: `(business_id, branch_id, status)`, `(customer_id, status)`, unique partial "one open per customer/branch" enforced in application + DB where supported.

**`customer_session_items`** (the grouping join)
- `id`, `business_id`, `branch_id`, `customer_session_id`
- `transaction_type` (`sale` | `payment` | `manual_charge` | `refund`)
- `source_type` + `source_id` (polymorphic: `Sale`, `CustomerPayment`, `CustomerTransaction`)
- `amount` (signed: debit positive, credit negative), `currency`
- `attached_by`, `attached_at`
- Unique `(customer_session_id, source_type, source_id)` — a document cannot be attached twice.
- A given `source_type/source_id` may belong to **at most one open or closed session**: unique `(source_type, source_id)` across the join (an item is never in two sessions).

**`customer_session_reports`**
- `id`, `business_id`, `branch_id`, `customer_session_id` (unique)
- `report_no` (`CSER-...`), `period_from`, `period_to`
- `total_transactions`, `total_sales`, `total_credit`, `total_payments`, `net_position`, `opening_balance`, `closing_balance`
- `snapshot` (JSON: line-by-line frozen view, customer snapshot, preparer, business/branch names)
- `generated_by`, `generated_at`, timestamps
- Immutable after creation. Regeneration creates a new report revision (`revision` integer).

**`customer_invoices`**
- `id`, `business_id`, `branch_id`, `customer_id`, `customer_session_id` (nullable)
- `reference` (`INV-yymmdd-XXXXXX`, unique), `type` (`credit` | `settlement`)
- `status` (`draft` | `issued` | `partially_paid` | `paid` | `voided`)
- `issue_date`, `due_date` (nullable)
- `subtotal`, `discount_total`, `tax_total`, `total`, `amount_paid`, `balance_due`
- `currency`, `notes`, `issued_by`, `voided_by`, `void_reason`, timestamps

**`customer_invoice_items`**
- `id`, `business_id`, `customer_invoice_id`, `line_no`
- `source_type` + `source_id` (the selected credit item — normally a `Sale` with `payment_status = credit`, or a `CustomerTransaction` of type `charge`)
- `description`, `quantity`, `unit_price`, `line_total`
- Unique `(customer_invoice_id, source_type, source_id)` — the same credit cannot be invoiced twice while an invoice is active.

**`customer_receipts`**
- `id`, `business_id`, `branch_id`, `customer_id`, `customer_invoice_id` (nullable), `customer_payment_id` (nullable), `sale_id` (nullable)
- `reference` (reuse `ReferenceGenerator::receipt()` format for sale receipts; `RCP-...` for payment receipts), `receipt_date`
- `amount`, `method`, `currency`, `payee_name`, `snapshot` (JSON of the printed layout), `issued_by`, timestamps
- Indexes `(customer_id, receipt_date)`, unique `reference`.

### 4.2 Modified tables

- **`customer_transactions`**: add nullable `customer_session_id`, `invoice_id`, `payment_id`, `sale_id` so ledger rows link back to documents. Existing `debit`/`credit`/`balance_after` stay unchanged.
- **`sales`**: add nullable `customer_session_id` — set automatically at charge time if the customer has an open session at that branch.
- **`customer_payments`**: add nullable `customer_invoice_id`, `confirmed_at`, `confirmed_by`; keep `status` but introduce `pending` as a valid state for the optional finance gate.
- **`customers`**: add nullable `default_invoice_due_days` (integer) for invoice due-date defaults. No change to credit_limit/segment/tier.

## 5. Customer Session workflow

### 5.1 Open
1. Actor with `customer_session.operate` (Store Manager or Business Admin) selects a customer and opens a session; optional `title`, `notes`.
2. Service checks: customer exists, branch access, no other `open` session for that customer/branch → otherwise `SESSION_ALREADY_OPEN` (422) with the existing session's reference and elapsed time.
3. Row created `status = open`, `opened_at = now()`, reference generated, `AuditLog` entry `customer_session.opened`.
4. Notification `customer.session_opened` to Business Admin and the customer's assigned sales reps.

### 5.2 Grouping transactions
- **Automatic**: at `PosService::charge()`, after the customer is resolved, find the open session for `(customer, branch)`; if found, set `sale.customer_session_id` and insert a `customer_session_items` row (`sale`, amount = sale total).
- **Payment**: `CustomerLedgerService::recordPayment()` inserts a `customer_session_items` row (`payment`, amount = −payment amount) when an open session exists.
- **Manual attachment**: Manager/Rep can attach an existing ungrouped credit sale or payment to an open session via `POST /customer-sessions/{id}/items`. Back-end validates: same customer, same business, not already attached, not older than the session's `opened_at` unless `force = true` (which writes an audit note).
- **Detach**: only while the session is open; writes audit with old/new values. Locked once closed.
- Running view (`GET /customer-sessions/{id}`) shows items in chronological order with a live "session net" figure: sales − payments.

### 5.3 Close
1. Actor with `customer_session.close` — **Store Manager or Sales Rep** — closes the session; optional closing note.
2. Service recomputes totals from `customer_session_items` (not from a cached counter), sets `status = closed`, `closed_at`, `closed_by`.
3. Builds the **session report snapshot** (Section 6) and stores `customer_session_reports`.
4. `AuditLog` entry `customer_session.closed`; notification `customer.session_closed` to Business Admin.
5. Subsequent attachments are rejected with `SESSION_CLOSED`. A closed session can be **reopened** only by Business Admin (`POST /customer-sessions/{id}/reopen`), which creates a new revision on the next close.
6. `cancel` is available while open; requires a reason and records `status = cancelled`, no report.

### 5.4 Concurrency & integrity
- Attachment and close run inside `DB::transaction` with `lockForUpdate()` on the session row.
- Unique indexes prevent double attachment and duplicate references.
- Closing while a `pending` finance approval exists on a sale in the session is allowed, but the report flags `pending_approvals` count; the report can be regenerated after finalization.

## 6. Session report (frozen summary)

Generated on close and stored as JSON + scalar columns:

| Field | Source |
|---|---|
| `period_from` / `period_to` | earliest / latest attachment timestamp (fallback: opened/closed at) |
| `total_transactions` | count of `customer_session_items` |
| `total_sales` | sum of positive amounts where type = `sale` |
| `total_credit` | sum of sales in the session with `payment_status = credit` |
| `total_payments` | sum of absolute negative amounts where type = `payment` |
| `opening_balance` | customer account balance at `opened_at` |
| `closing_balance` | customer account balance at `closed_at` |
| `net_position` | `total_sales − total_payments` |
| `items` | frozen line list: date, type, reference, description, amount, running balance |
| `customer` | name, account_code, segment, tier, credit limit at close |
| `prepared_by` / `generated_at` | actor and timestamp |

Outputs: on-screen report, printable HTML/PDF (reuse `src/lib/pdf.ts`), CSV export. Reports are never silently overwritten — a regenerate creates `revision + 1` and keeps history.

## 7. Invoice & receipt design

### 7.1 Credit invoice issuance
1. Actor with `customer_invoice.issue` (Sales Rep or Manager) opens "New credit invoice" for a customer.
2. UI lists **eligible credit items**: sales where `customer_id = X`, `payment_status = credit`, not voided, and not already on an active invoice. Columns: date, sale reference, description, amount, invoice status.
3. Rep selects one or more items (checkboxes); the system computes subtotal, optional discount, tax (from sale lines if present), total.
4. `POST /customer-invoices` with `items: [{source_type:'sale', source_id}]`, optional `session_id`, `due_date`, `notes`.
5. Service: re-validates eligibility server-side (never trust the client selection), creates invoice `status = issued` (or `draft` if "save draft"), creates invoice items, locks each source against re-invoicing, writes `AuditLog` `customer_invoice.issued`.
6. Notification `customer.invoice_issued` to Business Admin/Finance and `customer.invoice_available` (in-app) if a customer contact exists.
7. Invoice can be **printed/exported** immediately using the credit-invoice layout (Section 7.4).

### 7.2 Payment confirmation & receipt
1. Payment is recorded via the existing `POST /customer-payments` (customer, amount, method, reference, notes). If an invoice is specified, set `customer_payment.customer_invoice_id`.
2. **Default (auto-confirm)**: payment is created `status = confirmed` (current behaviour), `confirmed_at = now()`. `CustomerLedgerService::recordPayment()` writes the ledger credit and reduces `CustomerAccount.balance`.
3. **Optional finance gate**: when business setting `customer_payment_confirmation_mode = finance` (new setting, default `auto`), the payment is created `status = pending`, a `finance_approvals` row of kind `customer_payment` is created, and Finance Officers are notified. On approval → `confirmed`, ledger posted; on rejection → `rejected`, no ledger effect.
4. Confirmation triggers **receipt generation**:
   - `customer_receipts` row with `amount`, `method`, `payee_name`, snapshot.
   - Receipt reference: `RCP-...` (existing receipt generator convention), unique.
   - Invoice status recalculated: `partially_paid` if `amount_paid < total`, `paid` when fully settled.
   - `AuditLog` `customer.receipt_generated`.
5. A receipt can be re-printed any time (`GET /customer-receipts/{id}/pdf`), but reprints do not create new rows.

### 7.3 Credit-limit interaction
- Invoice issuance **does not** re-check the credit limit (the credit was already approved at sale time).
- A confirmed payment reduces the balance, which frees credit automatically via the existing `credit_remaining` calculation.
- Overdue invoices (`due_date < today` and `balance_due > 0`) raise a daily `customer.invoice_overdue` notification to Finance/Business Admin and appear in the customer's AR stats.

### 7.4 Document layouts
- **Credit invoice**: business header (logo/name/address from `ReceiptSettings`), invoice no/date/due date, customer block (name, account code, credit limit, outstanding), item table (sale date, reference, description, amount), totals, amount in words, notes, issuer, audit footer. A4 portrait.
- **Receipt**: compact thermal/A5 layout — business header, receipt no/date, customer, "Payment received", amount, method, invoice reference, running balance, issuer, thank-you footer. Reuse the existing receipt width (`ReceiptSettings::PAPER_WIDTHS`) and printer configuration.
- Both are generated server-side as a JSON snapshot and rendered client-side through the existing PDF helper, so archived documents keep the exact data at issue time.

## 8. Customer ledger

### 8.1 Model
The existing `CustomerTransaction` table is the ledger. Each row already stores `type`, `description`, `debit`, `credit`, `balance_after`, `reference`, `created_by`. New nullable link columns (Section 4.2) turn it into a fully navigable ledger:

- `sale_id` → the originating sale
- `customer_session_id` → the session that grouped it
- `invoice_id` → the invoice that invoiced it
- `payment_id` → the payment that settled it

Entry types after the change: `charge` (credit sale), `payment`, `refund`, `manual_charge`, `invoice_adjustment`, `reversal`.

### 8.2 Guarantees
- `CustomerLedgerService::charge/recordPayment/refund` remain the only writers; all use `DB::transaction` + `lockForUpdate()` on `CustomerAccount`.
- Reversals reference the original entry through `reference` and a `reversal_of` nullable column (new), keeping the audit chain.
- `balance_after` is stored on every row; the statement recomputes `opening + debits − credits` and compares, flagging drift rather than silently rewriting history.

### 8.3 Ledger page
- `/customers/{id}/ledger` — filter by date range, entry type, session, invoice, and "credit only".
- Columns: date, reference, type, description, session, invoice, debit, credit, running balance, actor.
- Header tiles: opening balance, total charges, total payments, closing balance, available credit.
- Export CSV/PDF; link to sale, invoice, receipt or session from each row.

## 9. Permissions & roles

New group in `PermissionCatalog`:

| Permission | Meaning |
|---|---|
| `customer_session.view` | View sessions and session reports |
| `customer_session.operate` | Open a session and attach/detach items |
| `customer_session.close` | Close a session (Manager or Rep) and generate the report |
| `customer_session.reopen` | Business Admin only — reopen a closed session |
| `customer_invoice.view` | View invoices and receipts |
| `customer_invoice.issue` | Create/issue credit invoices, void invoices |
| `customer_ledger.view` | View the customer ledger |

| Role | view session | operate | close | reopen | invoice view/issue | ledger view |
|---|---|---|---|---|---|---|
| Business Admin | ✓ | ✓ | ✓ | ✓ | ✓ / ✓ | ✓ |
| Store Manager | ✓ | ✓ | ✓ | — | ✓ / ✓ | ✓ |
| Sales Rep | ✓ (own branch) | — | ✓ (own session items) | — | ✓ / ✓ | ✓ |
| Finance Officer | ✓ | — | — | — | ✓ / — | ✓ |
| Auditor | ✓ | — | — | — | ✓ / — | ✓ |

`customer_session.close` for a Sales Rep is additionally restricted: they can only close sessions at their branch where they attached at least one item, unless a Manager delegates explicitly.

## 10. Notifications

| Type | Recipient | Trigger |
|---|---|---|
| `customer.session_opened` | Business Admin + assigned reps | Session opened |
| `customer.session_closed` | Business Admin | Session closed, report frozen |
| `customer.invoice_issued` | Business Admin + Finance | Credit invoice issued |
| `customer.payment_pending` | Finance Officers | Payment created in finance-confirmation mode |
| `customer.payment_confirmed` | Business Admin + issuer | Payment confirmed, receipt generated |
| `customer.invoice_overdue` | Finance Officer + Business Admin | Daily sweep, due date passed |

Types classify as **finance** or **sales** in the notification centre via the existing prefix-based classifier.

## 11. Pages & navigation

- `/customers` gains tabs: **Overview**, **Sessions**, **Invoices**, **Ledger** (permission-gated).
- `/customers/{id}` profile: KPI strip (outstanding, credit remaining, lifetime spend, open sessions), active session banner with "Close session" button, timeline of sessions → invoices → sales → payments.
- `/customer-sessions` — card list of sessions with status, customer, branch, date range, net position; 15 per page.
- `/customer-sessions/{id}` — session items, live totals, attach dialog, close dialog, report pane (print/CSV).
- `/customer-invoices` — invoice card list, status filters, "New credit invoice" dialog with credit-item selection.
- `/customer-invoices/{id}` — invoice detail + payment actions + linked receipts.
- `/customers/{id}/ledger` — ledger table with running balance.
- Sidebar: add **Customer Sessions** and **Customer Invoices** under Finance & People (or a new "Customer" group), gated by `customer_session.view` / `customer_invoice.view`.
- All lists use the shared `CardList`/`ListCard` primitive and 15-item pagination established across the app.

## 12. API sketch

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/customer-sessions` | `customer_session.view` | Paginated sessions (filters: customer, branch, status, date) |
| POST | `/customer-sessions` | `customer_session.operate` | Open a session |
| GET | `/customer-sessions/{id}` | `customer_session.view` | Session + items + live totals |
| POST | `/customer-sessions/{id}/items` | `customer_session.operate` | Attach a credit sale/payment |
| DELETE | `/customer-sessions/{id}/items/{item}` | `customer_session.operate` | Detach (open only) |
| POST | `/customer-sessions/{id}/close` | `customer_session.close` | Close + generate report |
| POST | `/customer-sessions/{id}/reopen` | `customer_session.reopen` | Reopen (admin) |
| GET | `/customer-sessions/{id}/report` | `customer_session.view` | Frozen report (latest revision) |
| GET | `/customer-sessions/{id}/report/export?format=csv\|pdf` | `customer_session.view` | Export report |
| GET | `/customer-invoices` | `customer_invoice.view` | Invoice list |
| GET | `/customer-invoices/eligible-credits?customer_id=` | `customer_invoice.issue` | Credit items available to invoice |
| POST | `/customer-invoices` | `customer_invoice.issue` | Issue invoice from selected items |
| POST | `/customer-invoices/{id}/void` | `customer_invoice.issue` | Void with reason |
| GET | `/customer-invoices/{id}/pdf` | `customer_invoice.view` | Printable invoice |
| GET | `/customer-receipts/{id}/pdf` | `customer_invoice.view` | Printable receipt |
| GET | `/customers/{id}/ledger` | `customer_ledger.view` | Paginated ledger with filters |
| GET | `/customers/{id}/sessions` | `customer_session.view` | Customer's sessions |

Existing endpoints (`/customers/{id}/statement`, `/customer-payments`) remain backward compatible and are documented as the statement/quick-payment views of the same ledger.

## 13. Audit trail

`AuditLog` entries: `customer_session.opened`, `.item_attached`, `.item_detached`, `.closed`, `.reopened`, `.cancelled`, `customer_invoice.issued`, `.voided`, `customer.payment_confirmed`, `customer.receipt_generated`. Each records old/new values where applicable (timestamps, amounts, references) and the actor.

## 14. Implementation sequence

1. Migrations: `customer_sessions`, `customer_session_items`, `customer_session_reports`, `customer_invoices`, `customer_invoice_items`, `customer_receipts`; add link columns to `customer_transactions`, `sales`, `customer_payments`; add `customer_payment_confirmation_mode` and `default_invoice_due_days` settings.
2. Models + `CustomerSessionService`, `CustomerInvoiceService`, `CustomerReceiptService`; extend `CustomerLedgerService` to stamp link columns.
3. POS hooks: auto-link sale to open session; payment hook to link and generate receipt.
4. Controllers, routes, `PermissionCatalog`, seeders, notification types.
5. Frontend: API client, customer profile tabs, session/invoice/ledger pages, attach/issue/close dialogs, printable layouts, sidebar entries.
6. Tests: one open session per customer/branch, auto-linking, attach/detach validation, close freezes report, invoice eligibility and double-invoice prevention, payment confirmation → receipt + ledger, finance-mode payment gating, ledger balance integrity, permission matrix.

## 15. Risks & decisions

- **Do not reuse `sale_sessions` for grouping.** It is per-rep till state with stock reconciliation and cannot represent a customer relationship window.
- **Invoice ≠ payment.** Issuing a credit invoice must not touch `CustomerAccount.balance`; only confirmed payments do. This prevents double counting with the existing credit-sale ledger charge.
- **Default payment confirmation stays auto** to preserve current behaviour; the finance gate is opt-in per business.
- **Session reports are snapshots**, not live queries — otherwise a later refund would silently rewrite a closed period's report.
- **Credit items are locked while an invoice is active**; voiding an invoice releases them. This prevents the same sale being invoiced twice.
- **Running-balance drift is flagged, never auto-corrected** — consistent with the append-only accounting ledger principle.
- **Open questions for the user before implementation**: (a) should a session be per customer globally or per customer *and branch*? (this design assumes per branch); (b) should Sales Reps be able to open sessions too, or only close? (this design allows close only); (c) should invoice numbers reset annually? (this design uses `INV-yymmdd-XXXXXX` with no annual reset).

## 16. Scope notes

This document is the specification only. No code has been changed for this feature yet. Implementation should follow Section 14 after the open questions in Section 15 are confirmed.
