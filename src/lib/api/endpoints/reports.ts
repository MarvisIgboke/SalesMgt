import { http } from '../client'
import type { ApiEnvelope } from '../types'

export type ReportType =
  | 'sales'
  | 'inventory-valuation'
  | 'inventory-movement'
  | 'low-stock'
  | 'expired'
  | 'expiring'
  | 'damaged'
  | 'transfers'
  | 'revenue'
  | 'expenses'
  | 'profit'
  | 'receivables'
  | 'payables'
  | 'reconciliation'
  | 'cash-variance'
  | 'stock-variance'

export interface ReportParams {
  report_type?: ReportType
  from?: string
  to?: string
  branch_id?: number
  product_id?: number
  category_id?: number
  staff_id?: number
  customer_id?: number
  payment_method?: string
  group_by?: string
}

export interface ReportDataset {
  report_type: ReportType
  title: string
  period: { from?: string; to?: string }
  summary: Record<string, number | string>
  rows: unknown[]
  columns: string[]
  generated_at: string
}

export type ExportFormat = 'pdf' | 'excel' | 'csv'

export interface EndOfDayReport {
  date: string
  branch: { id: number | null; name: string }
  generated_at: string
  audit_hash: string
  kpis: {
    total_sales: number
    total_cash: number
    total_credit: number
    total_pos: number
    total_discount: number
    expenses_total: number
    net_position: number
    transactions: number
  }
  shifts: Array<{
    id: number
    reference: string
    branch?: string | null
    operator?: string | null
    closed_by?: string | null
    status: string
    opened_at?: string | null
    closed_at?: string | null
    opening_float: number
    gross_sales: number
    cash_sales: number
    digital_sales: number
    expected_drawer: number
    actual_cash: number | null
    variance: number | null
    assigned_reps: number
  }>
  sale_sessions: Array<{
    id: number
    reference: string
    shift_reference?: string | null
    user?: string | null
    status: string
    opened_at?: string | null
    closed_at?: string | null
    opening_balance: number
    closing_amount: number | null
    expected_cash: number
    cash_variance: number | null
    sales_total: number
    sales_count: number
    opening_stock_value: number
    closing_stock_value: number | null
    stock_variance: number | null
    closed_by?: string | null
  }>
  attendants: Array<{
    user_id: number
    name: string
    role: string
    sales_count: number
    sales_total: number
    discount_total: number
    credit_total: number
    average_basket: number
  }>
  items_sold: Array<{
    product: string
    sku?: string | null
    product_id: number
    department?: string | null
    quantity: number
    revenue: number
    discount: number
    cost: number
    margin: number
  }>
  stock_at_close: Array<{
    session?: string | null
    product: string
    sku?: string | null
    system_qty: number
    counted_qty: number
    variance_qty: number
    variance_value: number
  }>
  variance: {
    till: number
    cash: number
    stock: number
    count: number
    total: number
  }
  stock_added: Array<{
    batch?: string | null
    product?: string | null
    sku?: string | null
    branch?: string | null
    quantity: number
    cost_price: number
    value: number
    supplier?: string | null
  }>
  expenses: Array<{
    reference: string
    description: string
    category?: string | null
    branch?: string | null
    amount: number
    status: string
    submitted_by?: string | null
    approved_by?: string | null
    date?: string | null
  }>
  power: Array<{
    source?: string | null
    type?: string | null
    on_minutes: number
    off_minutes: number
    sessions: number
    estimated_cost: number
  }>
  balances: {
    wallet_balance: number
    wallet_pending: number
    till_cash: number
    receivables: number
    payables: number
    net_position: number
  }
}

export const reportsApi = {
  endOfDay: (params: { date?: string; branch_id?: number }) =>
    http.get<ApiEnvelope<EndOfDayReport>>('/reports/end-of-day', { params }),

  get: (params: ReportParams) =>
    http.get<ApiEnvelope<ReportDataset>>('/reports', { params }),

  export: (format: ExportFormat, params: ReportParams) =>
    http.get<ApiEnvelope<{ url: string; filename: string; format: ExportFormat; title: string }>>(
      `/reports/export/${format}`,
      { params },
    ),

  download: (filename: string) =>
    http.get<Blob>(`/reports/download/${encodeURIComponent(filename)}`, {
      responseType: 'blob',
    }),
}