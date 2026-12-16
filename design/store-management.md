# Central Store / Warehouse Management — Design

## 1. Purpose

Introduce a **central store** distinct from sales branches. Goods from suppliers are received into the store, held in bulk, and issued to branches on approved request. The current system only tracks stock at branches (`inventory_balances`), so warehouse activity is indistinguishable from sales activity and there is no store keeper, no store-side receiving, and no requisition approval chain.

This design adds that subsystem with its own stock, documents, ledger, requests, reports and End-of-Day report.

## 2. Terminology

| Term | Meaning |
|---|---|
| **Store** | One central warehouse per business. Receives goods, holds bulk stock, issues to branches. Has no POS. |
| **Branch** | Sales outlet with POS. Holds its own stock, receives issues from the store, sells from them. |
| **Goods Receipt (GRN)** | Document recording goods received into the store, normally from an approved purchase order. |
| **Requisition** | A branch's request for stock, with one or more product lines. |
| **Issue** | The stock movement from store to branch when a requisition is approved. |
| **Backorder** | Requested quantity not approved/issued in the current approval; remains visible as `requested − issued`. |
| **Store Ledger** | Append-only record of every quantity movement in the store with running balance. |

## 3. Roles

| Role | Receives goods | Requests stock | Approves requests | Views store |
|---|---|---|---|---|
| Business Admin | ✓ | ✓ | ✓ | ✓ |
| Store Manager (store keeper) | ✓ | ✓ | ✓ | ✓ |
| Branch Manager | — | ✓ | — | ✓ |
| Sales Representative | — | ✓ | — | ✓ |
| Finance Officer | — | — | — | ✓ |
| Inventory Officer | ✓ | ✓ | — | ✓ |
| Auditor | — | — | — | ✓ |

`Branch Manager` is a new role. Permissions added: `store.view`, `store.manage`, `store.request`, `store.approve`.

## 4. Data model

- **`stores`** — `business_id`, `name`, `code`, `is_active`. Unique `(business_id, name)`.
- **`store_stocks`** — `store_id`, `product_id`, `variant_id`, `quantity`, `avg_cost`. Unique `(store_id, product_id, variant_id)`. Weighted-average cost is updated on each receipt.
- **`store_receipts`** — `reference` (`GRN-...`), `store_id`, `purchase_order_id`, `supplier_id`, `receipt_date`, `notes`, `created_by`.
- **`store_receipt_items`** — product, variant, quantity, unit cost, line total, optional batch number and expiry date.
- **`store_requisitions`** — `reference` (`REQ-...`), `store_id`, `branch_id`, `status`, `requested_by`, `approved_by`, `approved_at`, notes. Statuses: `pending`, `approved`, `partially_issued`, `issued`, `rejected`.
- **`store_requisition_items`** — `requested_qty`, `approved_qty`, `issued_qty`, `unit_cost`, notes. `balance_qty = requested − issued` (the backorder view).
- **`store_ledger_entries`** — append-only: `entry_date`, `type` (`receipt_in` | `issue_out`), product/variant, signed `quantity`, `balance_after`, reference, description, branch, document links, actor.

## 5. Workflows

### 5.1 Goods receipt
1. Finance approves a purchase order.
2. Store Manager receives against the PO (lines prefilled from PO items), or creates a manual receipt.
3. On save: `store_stocks` quantity and weighted-average cost are updated, and a `receipt_in` ledger entry is posted.
4. Batch number and expiry date are preserved where supplied.

### 5.2 Requisition and issue
1. Branch Manager (or Sales Rep) raises a requisition for any products; low-stock levels are advisory, not restrictive.
2. Status starts `pending`; store staff are notified.
3. Store Manager approves per-line quantities. Rules:
   - approved quantity ≤ requested quantity;
   - approved quantity ≤ available store stock;
   - at least one line must be approved.
4. On approval, one DB transaction:
   - store stock decreases;
   - `issue_out` ledger entry posted;
   - `InventoryService::move()` increases the requesting branch's `inventory_balances` — **this is what makes the items appear on that branch's POS**.
5. If every line is fully approved → `issued`; otherwise → `partially_issued` and `requested − issued` remains as a backorder.
6. Rejection requires a reason and has no stock effect.

### 5.3 Integrity
- All stock mutations run in `DB::transaction` with row locking on requisition and stock rows.
- The ledger is append-only; corrections are reversals, never edits.
- `avg_cost` is weighted: `(oldQty × oldCost + receivedQty × unitCost) ÷ newQty`.

## 6. Pages

- **Central Store** (`/store`) with tabs:
  - **Stock** — one card per SKU with quantity, average cost, value and low-stock flag.
  - **Goods received** — receipt cards with supplier, PO reference, units and value.
  - **Requests** — status filter; pending requests have Review and Reject actions; the Review dialog lets the keeper set approved quantities per line.
  - **Movement ledger** — append-only entries with running balance.
  - **Store EOD** — printable document with Print and export.
- KPI strip: SKUs, units, stock value, low stock, pending requests, receipts today, issues today.
- All lists use the shared `CardList`/`ListCard` primitives and 15-per-page pagination.

## 7. Store End of Day

`GET /store/eod?date=` produces a frozen-style document with header (business name, address, store name, date), then:
- **Headline** — goods received units, units issued, receipt count, requests raised/issued, stock value.
- **Stock Movements** — ledger entries for the day.
- **Requests** — requests raised that day with requested vs issued units.

Print CSS isolates the document; CSV/text export is available from the page.

## 8. API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/store` | Overview KPIs |
| GET | `/store/stock` | Store stock list |
| POST | `/store/receive` | Receive goods (from PO or manual lines) |
| GET | `/store/receipts` | Receipt list |
| POST | `/store/requests` | Raise a requisition |
| GET | `/store/requests` | Requisition list (status filter) |
| GET | `/store/requests/{id}` | Requisition detail with lines |
| POST | `/store/requests/{id}/approve` | Approve with per-line quantities |
| POST | `/store/requests/{id}/reject` | Reject with reason |
| GET | `/store/ledger` | Movement ledger |
| GET | `/store/eod` | Store EOD document |

## 9. Notifications

`store.goods_received` (store approvers), `store.request_pending` (store approvers), `store.request_approved` (requester). All in-app via the existing notification centre.

## 10. Implementation sequence

1. Migration: stores, stock, receipts, requisitions, ledger.
2. Models and `StoreService` (receive, request, approve/issue, reject, ledger, EOD).
3. `StoreController`, routes, permissions, new Branch Manager role, seeder.
4. Frontend API client, `/store` page, sidebar entry, mini-mode inclusion.
5. Tests: receiving, branch POS stock update, partial approval/backorder, rejection, over-approval, EOD.

## 11. Decisions / risks

- **Store is not a branch.** Reusing a branch would pollute sales KPIs and put a POS on the warehouse; a separate entity keeps reports clean.
- **Approval equals issue.** In this version, approving a line immediately issues it. A later two-step "approve then dispatch" workflow can be added without changing the data model by adding a `dispatch` status and a separate `issued_qty` update.
- **Weighted average cost**, not FEFO, is used for store valuation; branch-level FEFO consumption remains in `InventoryService`.
- **Low stock is advisory.** Branch managers may request anything; the system does not restrict requests to flagged items.
- **Backorders are informational.** A partially issued requisition keeps its outstanding quantity visible; fulfilment later is a new requisition in v1.

## 12. Scope note

Implemented in full. Tests cover the receiving → request → approval → branch-POS-update chain, partial approval, rejection, over-approval protection and EOD content. The written spec and code are kept in sync; future changes should update both.
