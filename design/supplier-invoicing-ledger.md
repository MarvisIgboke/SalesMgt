# Supplier Invoicing, Receipts, Part-Payments & Ledger — Design

## 1. Problem statement

The app currently has `SupplierInvoice`, `SupplierPayment` and `SupplierAccount`, but they are thin records:

- An invoice has only `invoice_number`, `amount`, `status`, `due_date` — no line items, tax, or document layout.
- A payment has `amount`, `method`, `reference`, and a free `invoice_id` — there is no allocation model, so a payment cannot be split across invoices, and an invoice cannot receive several part-payments.
- `SupplierAccount.balance` is a bare number with no transaction history, no receipt, and no way to prove how the balance was reached.
- There is no endpoint to create a supplier invoice or record a supplier payment; only read endpoints exist.

This design remodels the concept around **one authoritative document chain**:

> Purchase/GRN → **Supplier Invoice** → **Payment** (allocated, possibly in parts) → **Receipt** → **Ledger entry** → **Supplier statement**.

Every link in the chain is explicit, append-only, and printable.

## 2. Terminology (used consistently below)

| Term | Meaning |
|---|---|
| **Supplier Invoice** | The supplier's bill for goods/services received. May be keyed manually or generated from a GRN/PO. It creates a payable. |
| **Invoice line** | One item on the invoice (product, description, qty, unit price, tax, line total). |
| **Supplier Payment** | Money paid to a supplier. Exists independently of invoices. |
| **Allocation** | The portion of a payment applied to one specific invoice. This is how part-payment is represented. |
| **Unapplied credit** | Payment money not allocated to any invoice (overpayment/prepayment). Held against the supplier. |
| **Supplier Receipt** | Proof of payment issued to the supplier, showing the allocations. Generated once per confirmed payment. |
| **Credit Note** | A reduction in what we owe (return, overbilling, discount agreed after invoicing). |
| **Supplier Ledger** | Append-only running-balance record of every charge, payment, credit note and reversal for a supplier. |
| **Supplier Statement** | A printable period view of the ledger plus invoice balances and aging. |

## 3. Guiding principles

1. **Invoice-centric.** Every payable starts as an invoice. Payments do not create payables; they reduce them.
2. **Allocation, not a foreign key.** A payment relates to invoices through `supplier_payment_allocations`. One payment can cover many invoices; one invoice can receive many payments.
3. **Append-only ledger.** Corrections are reversals with a `reversal_of` reference — never edits to posted entries.
4. **Balance is derived, then cached.** `invoice.balance_due` and `supplier_account.balance` are computed from allocations/ledger and stored for speed; a daily job flags drift instead of silently rewriting.
5. **Finance-controlled.** Recording a payment is possible with `purchases.create`; confirming it (which posts the ledger and issues the receipt) requires `finance.payment_approve`, unless the business uses auto-confirm (default).
6. **Document parity.** The on-screen invoice, PDF, PNG and print output all render the same frozen snapshot.
7. **Tenant scoped.** Every row carries `business_id` (and `branch_id` where relevant) and uses `BelongsToBusiness`.

## 4. Data model

### 4.1 Modified tables

**`supplier_invoices`** (extend)
- add `reference` (`SINV-yymmdd-XXXXXX`, unique), `source` (`manual` | `goods_receipt` | `purchase_order`), `source_reference`
- add `issue_date`, `currency`, `subtotal`, `discount_total`, `tax_total`, `total`, `amount_allocated`, `balance_due`
- extend `status` to `draft` | `submitted` | `approved` | `partially_paid` | `paid` | `overdue` | `disputed` | `voided`
- add `submitted_by`, `approved_by`, `approved_at`, `attachment_path`, `notes`, `void_reason`
- keep `supplier_id`, `purchase_order_id`, `invoice_number` (supplier's own number), `due_date`

**`supplier_payments`** (extend)
- add `reference` (`SPAY-yymmdd-XXXXXX`, unique), `payment_date`, `currency`
- extend `status` to `draft` | `pending_approval` | `confirmed` | `rejected`
- add `bank_reference`, `unapplied_amount`, `approved_by`, `approved_at`, `receipt_id`
- **remove** the single `invoice_id` as the source of truth (keep it nullable as a legacy hint only)

**`supplier_accounts`** (extend)
- add `credit_balance` (unapplied credits), `last_ledger_id`, `drift_detected` boolean, `updated_at`

### 4.2 New tables

**`supplier_invoice_items`**
- `id`, `business_id`, `supplier_invoice_id`, `line_no`, `product_id` (nullable), `description`, `quantity`, `unit_price`, `tax_rate`, `discount`, `line_total`, timestamps.

**`supplier_payment_allocations`** — the heart of part-payment
- `id`, `business_id`, `payment_id`, `supplier_invoice_id`, `amount`, `allocated_by`, `allocated_at`, timestamps
- unique `(payment_id, supplier_invoice_id)` — an invoice appears once per payment
- constraint: `SUM(amount) per payment <= payment.amount`; `SUM(amount) per invoice <= invoice.total`

**`supplier_receipts`**
- `id`, `business_id`, `branch_id`, `supplier_id`, `payment_id` (unique), `reference` (`SRCP-yymmdd-XXXXXX`), `receipt_date`, `amount`, `currency`, `method`, `snapshot` JSON, `issued_by`, timestamps.

**`supplier_credit_notes`**
- `id`, `business_id`, `supplier_id`, `supplier_invoice_id` (nullable), `reference` (`SCN-yymmdd-XXXXXX`), `issue_date`, `amount`, `reason`, `status` (`draft` | `approved` | `applied`), `approved_by`, timestamps.

**`supplier_ledger_entries`** — append-only
- `id`, `business_id`, `branch_id`, `supplier_id`
- `entry_date`, `type` (`invoice_charge` | `payment` | `credit_note` | `adjustment` | `reversal`)
- `debit` (increases what we owe), `credit` (reduces it), `balance_after`
- `reference`, `description`
- `supplier_invoice_id`, `payment_id`, `receipt_id`, `credit_note_id`, `reversal_of` (all nullable)
- `created_by`, timestamps
- index `(supplier_id, entry_date)`, `(supplier_invoice_id)`, `(payment_id)`.

## 5. Workflows

### 5.1 Supplier invoice
1. **Create** — from a received GRN/PO (prefill lines from goods receipt items), or manually. Status `draft`.
2. **Submit** — requester submits for approval (`submitted`). Optional file attachment (scanned supplier bill).
3. **Approve** — Finance Officer/Business Admin approves (`approved`). Debit ledger `invoice_charge` for the full total; increase `SupplierAccount.balance`.
4. **Reject** — returns to `draft` with reason; no ledger effect.
5. **Amend** — allowed only in `draft`; after approval, changes require a credit note + new invoice.
6. **Due tracking** — `due_date < today` and `balance_due > 0` → `overdue`, with daily notification.

### 5.2 Payment with part-payment allocation
1. **Record** — user enters supplier, amount, date, method, reference, notes. A draft payment row is created.
2. **Allocate** — choose invoices and amounts. Rules:
   - sum of allocations ≤ payment amount;
   - an allocation amount ≤ that invoice's `balance_due`;
   - unallocated remainder becomes `unapplied_amount` (supplier credit);
   - the UI shows each invoice's outstanding balance and disables invoices already fully paid.
3. **Confirm** (finance gate) — on approval: `status = confirmed`, post one ledger **credit** entry for the payment, increase each invoice's `amount_allocated`, recompute `balance_due` and status (`partially_paid` or `paid`), reduce `SupplierAccount.balance`, generate the receipt.
4. **Receipt** — one per confirmed payment; includes an allocation table (invoice, amount applied, remaining) and the unapplied credit line. Printable as PDF/PNG.
5. **Reject** — no ledger effect; payment `rejected`; allocations discarded.

### 5.3 Worked example (clarity check)

| Step | Invoice | Total | Allocated | Balance | Payment | Unapplied |
|---|---|---:|---:|---:|---:|---:|
| Approve invoice | SINV-001 | 120,000 | 0 | 120,000 | — | — |
| Pay 50,000 → SINV-001 | SINV-001 | 120,000 | 50,000 | 70,000 | 50,000 | 0 |
| Pay 80,000 → 70,000 to SINV-001 + 10,000 left | SINV-001 | 120,000 | 120,000 | 0 | 80,000 | 10,000 |
| New invoice SINV-002 40,000; apply 10,000 credit | SINV-002 | 40,000 | 10,000 | 30,000 | — | 0 |

Receipts: one for 50,000 (allocation: SINV-001 50,000, remaining 70,000) and one for 80,000 (allocation: SINV-001 70,000, remaining 0; unapplied credit 10,000). Ledger: debit 120,000, credit 50,000, credit 80,000, debit 40,000, credit 10,000 (credit-note application) → running balance 20,000? No: 120,000 − 50,000 − 80,000 + 40,000 − 10,000 = **20,000**, which equals SINV-002 balance of 30,000 minus unapplied credit... → the rule is: **supplier balance = Σ invoice balances − Σ unapplied credits**. Here 30,000 − 10,000 = 20,000. Consistent.

This example is the reference case for the automated tests.

### 5.4 Credit notes & reversals
- A return or overbilling creates a `credit_note` (approved like an invoice) → ledger credit, reduces supplier balance. It may be **applied** to a specific invoice or left as general credit.
- Voiding a confirmed payment creates a reversal ledger entry (debit), cancels the receipt (marks `voided`, keeps snapshot), and restores invoice allocations.
- Voiding an invoice with allocations is blocked until its payments are reversed.

## 6. Balance & integrity rules

- `invoice.balance_due = invoice.total − SUM(allocations.amount) − SUM(applied credit notes)`
- `supplier_account.balance = SUM(invoice.balance_due across approved invoices) − unapplied_amount`
- `supplier_account.balance` must equal the latest `supplier_ledger_entries.balance_after`. A nightly check flags `drift_detected`; it never auto-corrects.
- All money changes run in `DB::transaction` with `lockForUpdate()` on the supplier account and affected invoices.
- Unique references and unique allocation pairs make retries idempotent.

## 7. Document design (print / PDF / image)

All documents use the same header convention as the customer/report suite: **business name, address, user position, document name, date**, then details.

**Supplier Invoice document**
- Header: business name/address/phone/email, "SUPPLIER INVOICE", reference, issue date, due date, status.
- Supplier block: name, address, contact, account code, payment terms.
- Line table: #, description, qty, unit price, tax, line total.
- Totals: subtotal, discount, tax, **total**, amount allocated, **balance due**, amount in words.
- Approval block: submitted by/position, approved by/position, timestamps.
- Footer: notes, attachment reference, audit hash, page x of y.

**Supplier Receipt document**
- Header: business name/address, "PAYMENT RECEIPT", receipt no, date, method, bank reference.
- Supplier block.
- Amount paid (large), then **allocation table**: invoice no, invoice date, amount applied, invoice balance after.
- Unapplied credit line when present.
- Issued by name/position; footer with audit hash.

**Supplier Statement document**
- Header + period + opening balance.
- Table: date, type, reference, description, debit, credit, running balance.
- Closing balance, aging buckets (current, 30, 60, 90+ days), list of unpaid invoices.

Exports: PDF and PNG generated client-side from the frozen snapshot (same approach as customer invoices/reports); print CSS isolates the document from the app shell.

## 8. Reports & pages

- **Purchasing → Supplier Invoices** — card list with filters (supplier, status, date, overdue); 15 per page; detail page with lines, allocation history, balance, receipt links, print/PDF/PNG.
- **Purchasing → Supplier Payments** — card list with method/status filters; detail page with allocations and linked receipt.
- **Suppliers → Supplier profile** — tabs: Overview, Invoices, Payments, Ledger, Credit Notes; KPI strip (outstanding, overdue, credit, lifetime spend).
- **Supplier Ledger** — filterable append-only entries with running balance and links to invoice/payment/receipt.
- **Supplier Statement** — printable period statement + aging.
- **Payables Aging report** — included in the reporting suite already designed.

All lists use `CardList`/`ListCard` and 15-item pagination.

## 9. Permissions & roles

| Action | Business Admin | Finance Officer | Purchasing Officer | Store Manager | Auditor |
|---|---|---|---|---|---|
| Create/submit invoice | ✓ | ✓ | ✓ | — | — |
| Approve invoice | ✓ | ✓ | — | — | — |
| Record payment | ✓ | ✓ | ✓ | — | — |
| Allocate payment | ✓ | ✓ | ✓ | — | — |
| Confirm payment | ✓ | ✓ | — | — | — |
| Issue credit note | ✓ | ✓ | — | — | — |
| View ledger/statement | ✓ | ✓ | ✓ | — | ✓ |
| Print/export documents | ✓ | ✓ | ✓ | — | ✓ |

## 10. Notifications

`supplier.invoice_submitted` (finance), `supplier.invoice_approved` (requester), `supplier.payment_pending` (finance), `supplier.payment_confirmed` (requester + admin), `supplier.invoice_overdue` (finance + admin daily), `supplier.credit_note_approved`, `supplier.ledger_drift` (admin).

## 11. API sketch

| Method | Endpoint | Purpose |
|---|---|---|
| GET/POST | `/supplier-invoices` | List / create draft invoice |
| POST | `/supplier-invoices/{id}/submit` | Submit for approval |
| POST | `/supplier-invoices/{id}/approve` | Approve and post ledger debit |
| GET | `/supplier-invoices/{id}/document` | Frozen document for PDF/PNG/print |
| GET/POST | `/supplier-payments` | List / record draft payment |
| POST | `/supplier-payments/{id}/allocate` | Set invoice allocations |
| POST | `/supplier-payments/{id}/confirm` | Finance confirm → ledger + receipt |
| GET | `/supplier-receipts/{id}/document` | Receipt document |
| GET/POST | `/supplier-credit-notes` | List / create credit note |
| GET | `/suppliers/{id}/ledger` | Append-only ledger |
| GET | `/suppliers/{id}/statement?from=&to=` | Printable statement |
| GET | `/suppliers/{id}/invoices/{invoiceId}/payments` | Payment history for one invoice |

Legacy `/purchasing/invoices` and `/purchasing/payments` remain as read-only compatibility views.

## 12. Implementation sequence

1. Migration: extend invoice/payment/account tables; create items, allocations, receipts, credit notes, ledger entries.
2. Models + `SupplierPayableService` (invoice approval, allocation, payment confirmation, receipt, credit note, reversals, drift check).
3. `SupplierDocumentService` for frozen invoice/receipt/statement snapshots.
4. Controllers, routes, permissions, notifications, seeders.
5. Frontend API clients, purchasing/supplier pages, document renderer with PDF/PNG/print, report integration.
6. Tests: worked-example part-payment, over-allocation rejection, overpayment credit, credit-note application, receipt generation once, ledger balance equals account balance, reversal restores allocations, permission gates, document header fields.

## 13. Risks & decisions

- **Keep the supplier's own invoice number** (`invoice_number`) distinct from our internal `reference`; suppliers' numbers are not unique across suppliers.
- **Receipt is immutable** — corrections void it and generate a replacement with a new reference; history is preserved.
- **Auto-confirm default** preserves today's behaviour; finance gate is opt-in per business, mirroring the customer-payment design.
- **Drift is flagged, never auto-corrected** — consistent with the customer ledger and accounting ledger principles.
- **Unapplied credit is a liability**, shown separately from invoice balances so management does not double count payables.

## 14. Discussion points / open questions

1. Should a payment be confirmable by the Purchasing Officer too, or strictly Finance? (design assumes Finance)
2. Should credit notes be applicable across invoices automatically (oldest-first), or only by explicit selection? (design assumes explicit)
3. Should the supplier statement be emailed, or in-app/print only? (design assumes in-app + print)
4. Should overpayments be refundable through this module, or handled as manual bank entries? (design treats them as unapplied credit; refund is phase 2)

## 15. Scope note

This document is a specification only. No code has been changed for this feature. Implementation follows Section 12 once the open questions in Section 14 are settled.
