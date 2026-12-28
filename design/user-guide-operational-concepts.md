# User Guide — Vaults, Deposits, Pack Units, GPS Geofence & POS Payments

A practical guide for day-to-day operations. **Business Admin** has full access to every role and is exempt from branch and GPS restrictions.

---

## 1. Three-Vault Stock (`Stock / Store Mgt → Vault Dashboard`)

All products physically reside in one of three vaults per branch:

| Vault | Owner | Typical use |
|---|---|---|
| **POS / SALE** | Sales Rep | Stock available for POS sales |
| **Store** | Store Staff | Reserve/back stock |
| **Expired / Damaged / Others** | Branch Manager | Quarantine for expired, damaged or returned items |

**Key rules**
- Every PO receipt creates an auto-generated **Batch No** (`BAT-YYYYMMDD-####`) with its own **Expiry Date** and **Freshness Date**. All stock quantities are tracked per batch in the vault.
- POS sales consume **only from POS / SALE** on a FEFO basis (earliest expiry first). If the POS/SALE vault is short, the sale is blocked — raise a Store → POS/SALE transfer first.
- Moving qty between vaults requires an **approved transfer**:
  1. Store Staff or Branch Manager opens `Initiate Transfer`, picks From/To vault, product/batch and qty.
  2. Business Admin (or a staff with `vault.approve`) approves or rejects from **Pending Transfer Requests**.
  3. On approval, source batch decreases and destination batch increases with the same batch number, expiry and freshness.
- Moving into or out of **Expired / Damaged / Others** requires a reason.
- **One-click quarantine**: on *Expiry Manager*, expiring/expired or freshness-overdue cards in POS/SALE or Store show a **Quarantine** action. It opens a prefilled **Move to Expired / Damaged vault** request (quantity + required reason) that goes to the pending transfer queue for Business Admin approval; no stock moves until approved.
- The dashboard includes per-vault Qty / Amount / Products cards, pending requests, pie/bar/line charts, IN/OUT performance analysis, tabbed batch lists and an All Products list, with print/PDF/image/CSV exports.
- The **Suppliers & PO Dashboard → PO Batch List** tab shows all PO-generated batches with **Batch No** (or PO reference) and **Stocked date range** filters, plus print/PDF/image/CSV exports.

---

## 2. Customer Deposits (`Customer Mgt → New Deposit`)

A deposit is **prepaid money held for a registered customer**. There is no dedicated deposit details page or separate deposit ledger: deposits are created from the **New Deposit** button on the Customers page, and every deposit appears as a **Credit** entry in the customer ledger.

**How to use**
1. **Open a customer session first** (POS → *Open customer session*, or `Customer Mgt → Sessions`). Deposits and deductions only work while an open session exists for that customer.
2. On the **Customers** page, click **New Deposit**, choose the customer, amount and payment method → the system issues a **Deposit Receipt** (print/PDF/image supported) and posts a Credit entry to the customer ledger.
3. To use the deposit:
   - **At POS checkout**: choose **Deposit** as the payment method and select one of the customer's active deposits.
   - **From the open Customer Session Detail page**: use the *Customer deposits* panel to record a deposit, deduct or refund without leaving the session; entries are pinned to the session you are viewing.
4. A **Customer Session** is simply a grouping of a registered customer's sales, payments, deposits and refunds within an opened date range.
5. Unused balances **carry forward** to the customer's next open session.

**Accounting**: Dr Cash / Cr *Customer Deposits* liability on receipt; Dr Liability / Cr AR or Sales on deduction; reversed on refund. Finance full-gate approvals apply deposit deductions once approved.

**Customer ledger convention**: Sales and refunds are **Debits**; payments and deposits are **Credits**. The running balance determines the position — a **negative** balance is Receivable (customer owes you), a **positive** balance is a customer Deposit (you owe the customer). Walk-in sales are not customer accounts.

**Refund governance**: a sale refund is recorded as a **pending** request and routed to the Finance approval queue. Stock is restocked, the customer ledger is credited (for credit sales) and the sale status changes **only after Finance approves** the request; a rejected refund leaves stock, ledger and sale untouched.

---

## 3. Pack / Larger Units (`Stock / Store Mgt → Products`)

Products are always stored and consumed in **base units** (e.g. Bottle or Piece). Larger units are conversion definitions per product, e.g. **1 Bag = 20 Bottles**, **1 Carton = 12 Bottles**.

**Create a unit**
1. On a product card, open `⋯ → Product units`.
2. Review the locked **Base** unit (factor 1).
3. Under *Add a larger unit*, enter the Unit name (e.g. `Bag`), **Pieces inside** (e.g. `20`), and optional cost/selling price per pack → **Add unit**.
4. A non-base unit can be removed/deactivated; the base unit cannot be changed.

**Use on a New PO**
1. In the PO line, pick the **Unit** (defaults to base). Selecting `Bag (×20)` shows unit cost per Bag (defaulting to the pack's cost price).
2. Ordering `2 Bag @ ₦2,400` = PO total ₦4,800 → receipt posts **40 base bottles** at **₦120** base cost, with one auto Batch No and expiry/freshness dates.
3. CSV/Excel PO imports accept a `unit` column with the unit name.

**Use at POS**
- In the cart, use the line's **Unit** selector to switch to `Bag (×20)`. The line shows both pack quantity and `= N base`; checkout consumes base stock and records `unit_name` / `unit_quantity` on the sale item.

---

## 4. Branch GPS Geofence (`Staffs Mgt → Branches`)

Each branch can define a GPS location and allowed radius for attendance and sales operations.

**Setup (Business Admin only)**
1. On the branch card, open `⋯ → GPS geofence`.
2. Click **Capture branch GPS** (browser auto-capture; no manual entry).
3. Set **Allowed radius (metres)** — defaults to **500 m** — and save. **Clear GPS** disables the geofence for that branch.

**Staff rules (auto-capture only)**
- Branches without GPS set are unrestricted.
- Clock-in/out, **Shift open**, **Sale Session open** and **POS charge** automatically capture the device's GPS (enable browser/device location access).
- Outside the radius → `403 OUTSIDE_BRANCH_RADIUS` with the actual distance and allowed radius; missing GPS → `403 GPS_REQUIRED`.
- Attendance and sales records store `gps_source = auto`, coordinates and `gps_distance_m` for audit.
- **Business Admin / Super Admin are exempt** from the geofence and from all role restrictions.

---

## 5. POS Payments & Receipts (`POS / Sales → Sell / Scan`, `Sales History`)

Every payment on a sale has its own **payment record** (`PAY-…`), even when a sale is paid by split tender, customer deposit or credit.

**How it works**
1. At checkout choose **Cash**, **Bank transfer**, **Card**, **Online**, **Credit**, **Deposit** or **Split**.
   - For **Split**, add a tender row per method and amount; each tender becomes a separate payment record.
2. In **verification-only** mode, the sale completes and its payment record(s) are confirmed immediately. In **full-gate** mode, payment records stay **pending** until Finance approves the sale (rejection voids them).
3. **1 payment → 1 receipt** (`RCP-…`): confirming a payment posts its accounting/ledger entries once and issues a receipt referencing that payment. A sale is **not tied to a receipt** — it is only a nullable reference, so a sale can have multiple payment records and receipts (e.g. split tenders).
4. **Sales History → Inspect tape** shows each payment record (reference, method, source, status, amount) and lets you reprint its receipt by receipt reference. Existing `GET /pos/receipts/{sale-reference}` resolves to the latest issued receipt for compatibility.

**Accounting per confirmed payment**: Dr Cash (`1100`) / Bank (`1200`) / Customer Deposits (`2300`) / Accounts Receivable (`1300` for credit) → Cr Sales (`4100`). A single sale-level income summary entry is posted once so the accounting dashboard never double-counts split tenders. Pending payments post nothing.

---

## Quick troubleshooting

| Symptom | What to check |
|---|---|
| POS says "Insufficient stock in POS/SALE vault" | Raise an approved Store → POS/SALE transfer in the Vault Dashboard. |
| "Open a customer session before recording or deducting a deposit" | Open a session for that customer from POS or Customer Sessions. |
| PO cost/quantity looks multiplied | Confirm the line's selected unit (`Bag ×20`) and that unit cost is **per selected unit**. |
| "OUTSIDE_BRANCH_RADIUS" / "GPS_REQUIRED" | Stand within the branch radius and allow browser location access; contact Business Admin to review the branch GPS/radius. |
