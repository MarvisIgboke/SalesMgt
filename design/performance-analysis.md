# Performance Analysis — Design

## 1. Purpose

A read-only analytics page that ranks and compares **products, departments, staff and branches** over the same period, so management can see what is selling, who is selling it, and where.

## 2. Access

- Route: `/performance` inside `RequireAuth`.
- Permission: `reports.view` or `dashboard.view` (Auditor, Finance Officer, Business Admin, Store Manager, Super Admin).
- Sidebar: **System → Performance Analysis**, next to Reports and Financial Report.

## 3. Filters

| Filter | Default | Notes |
|---|---|---|
| Period | This month | Today, Yesterday, This Week, This Month, Custom (from/to) |
| Branch | Selected branch | "All branches" allowed for business-wide comparison |
| Department | All | Applies to product/staff rankings; branch/department views remain comparable |
| Staff | All | Optional drill-down |

All four comparison blocks must use the **same filter set** so rankings are directly comparable.

## 4. Backend contract

`GET /api/v1/performance?period=month&from=&to=&branch_id=&department_id=&user_id=`

Handler: `PerformanceController::index()` → `PerformanceService::build($params)`.

```json
{
  "period": { "from": "...", "to": "...", "label": "This Month" },
  "scope": { "branch": "...", "department": "...", "staff": "..." },
  "summary": {
    "gross_sales": 0, "orders": 0, "units_sold": 0,
    "average_basket": 0, "discounts": 0, "refunds": 0
  },
  "products": [], "departments": [], "staff": [], "branches": [],
  "trend": [], "generated_at": "..."
}
```

## 5. Data & calculations

All rankings use sales with status `completed`, `verified` or `partially_refunded` (cancelled/refunded excluded, refunds reported separately). Payments are counted only when `status IN (confirmed, completed)`.

### 5.1 Best-selling products
Source: `sale_items` joined to eligible `sales` and `products`.
- quantity sold, gross revenue, discount, cost (COGS from `sale_items.cost_price × quantity`), margin, margin %.
- rank by revenue (toggle: units).
- product name, SKU, department, category, image (product image or category image).

### 5.2 Best-selling departments
Source: `products.department_id` on sold lines; unassigned products grouped as "Unassigned".
- revenue, units, orders (distinct sales), share of total revenue, margin, top product in each department.
- rank by revenue.

### 5.3 Staff performance
Source: `sales.user_id` joined to `users` and their roles.
- sales count, revenue, average basket, units, discount given, credit sales, cash/POS split.
- sessions opened/closed and total shift hours where available (from `sale_sessions`/`shifts`).
- Super Admin accounts excluded from staff rankings; inactive staff included only if they sold in the period.

### 5.4 Branch performance
Source: `sales.branch_id` joined to `branches`.
- revenue, orders, average basket, units, active tills (open shifts), stock value at branch, variance total.
- share of company revenue, rank by revenue.

### 5.5 Summary & trend
- gross sales, orders, units, average basket, discounts, refunds (from approved refunds in period).
- daily/weekly trend series from `sales.created_at`, used for a sparkline/bar chart.

## 6. Frontend layout

1. **Header** — title, period selector, branch/department/staff filters, `Refresh`, `CSV`, `PDF`, `Print`.
2. **Summary strip** — Gross Sales, Orders, Units Sold, Average Basket, Discounts, Refunds.
3. **Podium cards** — #1 in each of the four categories (product, department, staff, branch) with revenue and share.
4. **Comparison grids** — four tables/cards with rank, name, revenue, units, share bar and margin; click a row to drill into that entity's detail.
5. **Trend chart** — lightweight CSS bar chart (no chart library needed) from `trend` data.
6. **Empty states** per block and an overall "No sales in this period" state.

## 7. Export & audit

- CSV: one section per category with rank, name, revenue, units, share, margin.
- PDF/print: same layout as on-screen.
- Audit log `report.performance_generated` with period, filters and timestamp.

## 8. Permissions & notifications

- No new permissions; reuse `reports.view`/`dashboard.view`.
- No notifications (read-only analytics).

## 9. Implementation sequence

1. `PerformanceService` + `PerformanceController` + route + tests.
2. API client types + endpoint in `src/lib/api/endpoints/performance.ts`.
3. `src/pages/reports/performance-page.tsx` + sidebar item.
4. Exports and drill-down links to existing product/staff/branch detail pages.

## 10. Limitations

- Revenue is gross of refunds; refunds are shown separately.
- Margin uses recorded `cost_price` at time of sale, not current product cost.
- Department rankings exclude sales of products with no department (shown as "Unassigned" rather than dropped).
