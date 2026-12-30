import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export type ShiftStatus = 'open' | 'closed'

export interface Shift {
  id: number
  reference: string | null
  branch_id: number
  branch_name: string
  branch_code?: string
  user_id: number
  user_name: string
  user_role?: string
  closed_by_name?: string | null
  status: ShiftStatus
  assigned_user_ids: number[]
  opened_at: string
  closed_at?: string | null
  expected_cash: number
  opening_cash: number
  actual_cash?: number | null
  variance?: number | null
  opening_stock_qty?: number
  opening_stock_value?: number
  closing_stock_qty?: number | null
  closing_stock_value?: number | null
  stock_variance?: number | null
  sales_count?: number
  notes?: string | null
  summary?: ShiftSummary | null
}

export interface ShiftReconciliation {
  expected_cash: number
  actual_cash: number
  variance: number
  sales_total: number
  transaction_count: number
  refunds_total: number
  drops_total: number
  payouts_total: number
  expected_drawer: number
  payment_breakdown: Array<{ method: string; amount: number; count: number }>
}

export type ShiftSupervisor = {
  id: number
  name: string
  role: string
  email: string
}

export type AssignedRep = {
  id: number
  name: string
  role: string
}

export type SaleSessionStatus = 'open' | 'closed'

export interface SaleSessionSummary {
  id: number
  reference: string
  status: SaleSessionStatus
  business_id: number
  business_name: string
  branch_id: number
  branch_name: string
  branch_code: string
  shift_id: number
  shift_reference: string | null
  user_id: number
  user_name: string
  user_role: string
  closed_by_name?: string | null
  opened_at: string
  closed_at?: string | null
  opening_balance: number
  closing_amount: number | null
  expected_cash: number
  variance: number | null
  opening_stock_qty: number
  opening_stock_value: number
  closing_stock_qty: number | null
  closing_stock_value: number | null
  stock_variance: number | null
  opening_counted_qty?: number | null
  opening_counted_value?: number | null
  opening_variance_qty?: number | null
  opening_variance_value?: number | null
  closing_counted_qty?: number | null
  closing_counted_value?: number | null
  closing_variance_qty?: number | null
  closing_variance_value?: number | null
  stock_counts?: SaleSessionStockCount[]
  sales_total: number
  sales_count: number
  notes?: string | null
}

export interface SaleSessionReconciliation {
  from: string
  to: string
  opening_balance: number
  expected_cash: number
  closing_amount: number | null
  variance: number | null
  cash_sales: number
  digital_sales: number
  refunds_total: number
  drops_total: number
  payouts_total: number
  sales_total: number
  sales_count: number
  cogs: number
  sold_qty: number
  stock_variance?: number
  payment_breakdown: Array<{ method: string; amount: number; count: number }>
}

export interface SaleSessionSale {
  id: number
  reference: string | null
  customer_name?: string | null
  status: string
  payment_status: string
  total: number
  payment_methods: string[]
  created_at: string
}

export interface SaleSessionDetail extends SaleSessionSummary {
  reconciliation: SaleSessionReconciliation
  sales: SaleSessionSale[]
}

export interface ShiftDetail extends Shift {
  business_id: number
  business_name: string
  branch_code: string
  terminal: string
  supervisor: ShiftSupervisor | null
  assigned_reps: AssignedRep[]
  kpis: {
    opening_float: number
    gross_cash_sales: number
    cash_transactions: number
    net_cash_sales: number
    digital_pos: number
    digital_transactions: number
    refunds_total: number
    drops_total: number
    payouts_total: number
    gross_sales: number
    sales_transactions: number
    expected_drawer: number
  }
  reconciliation: ShiftReconciliation
  journal: ShiftJournalEvent[]
  sale_sessions: SaleSessionSummary[]
}

export type ShiftJournalEvent = {
  id: string
  kind: 'opening' | 'cash_sales' | 'refund' | 'drop' | 'payout'
  label: string
  reference?: string | null
  note?: string | null
  signed_amount: number
  balance: number
  happened_at: string
}

export interface ShiftConfig {
  shifts_enabled: boolean
  shifts_enabled_default: boolean
  shifts_enabled_branch_override: boolean
  require_cash_reconciliation: boolean
  require_sale_session: boolean
  require_stock_confirmation: boolean
}

export interface BranchShiftSetting {
  branch_id: number
  branch_name: string
  shifts_enabled: boolean
  has_override: boolean
}

export interface StockCountLine {
  product_id: number
  variant_id: number | null
  product_name: string
  variant_name?: string | null
  sku: string | null
  unit: string | null
  department_id: number | null
  department_name?: string | null
  system_qty: number
  unit_cost: number
  system_value: number
  sold_qty?: number | null
  opening_counted_qty?: number | null
  counted_qty?: number
  variance_qty?: number
  variance_value?: number
  auto_accepted?: boolean
  note?: string | null
}

export interface StockCountTotals {
  system_qty: number
  counted_qty: number
  variance_qty: number
  system_value: number
  counted_value: number
  variance_value: number
  line_count: number
  discrepancy_count: number
  expected_closing_qty?: number | null
  variance_vs_expected_qty?: number | null
  system_drift_qty?: number | null
}

export interface StockCountTemplate {
  shift_id: number
  shift_reference: string | null
  sale_session_id?: number | null
  branch_id: number
  branch_name: string
  department_id: number | null
  department_name: string | null
  phase: 'open' | 'close'
  required: boolean
  lines: StockCountLine[]
  totals: StockCountTotals
  snapshot_at: string
}

export interface SaleSessionStockCount {
  id: number
  reference: string
  phase: 'open' | 'close'
  department_name: string | null
  system_qty_total: number
  counted_qty_total: number
  variance_qty_total: number
  variance_value_total: number
  line_count: number
  discrepancy_count: number
  expected_closing_qty?: number | null
  variance_vs_expected_qty?: number | null
  system_drift_qty?: number | null
  confirmed_by_name?: string | null
  confirmed_at?: string | null
  adjustments_posted_at?: string | null
  adjustment_ids?: number[]
  stale_snapshot?: boolean
}

export interface StockVarianceReport {
  id: number
  reference: string
  phase: 'open' | 'close'
  shift_reference: string | null
  sale_session_reference: string | null
  branch_id: number
  branch_name: string
  department_id: number | null
  department_name: string | null
  confirmed_by_name: string | null
  confirmed_at: string | null
  snapshot_at: string | null
  stale_snapshot: boolean
  notes: string | null
  adjustments_posted_at: string | null
  adjustments_posted_by_name: string | null
  adjustment_ids: number[]
  totals: StockCountTotals
  lines: StockCountLine[]
  audit_hash: string
}

export interface ShiftSummary {
  shift_id: number
  status: ShiftStatus
  opening_cash: number
  cash_sales: number
  digital_sales: number
  refunds_total: number
  drops_total: number
  payouts_total: number
  sales_total: number
  sales_count: number
  expected_cash: number
  actual_cash: number | null
  variance: number | null
  payment_breakdown: Array<{ method: string; amount: number; count: number }>
}

export interface ShiftHistorySummary {
  branch_id: number | null
  range: { from: string | null; to: string | null }
  totals: {
    total_count: number
    closed_count: number
    open_count: number
    cash_sales: number
    digital_sales: number
    refunds_total: number
    drops_total: number
    payouts_total: number
    sales_count: number
    cash_reconciled: number
    net_variance: number
    accuracy_pct: number
  }
  filters: { all: number; balanced: number; overage: number; variance: number }
}

export const shiftApi = {
  config: (branchId?: number) =>
    http.get<ApiEnvelope<ShiftConfig>>('/shifts/config', {
      params: branchId ? { branch_id: branchId } : undefined,
    }),

  setConfig: (input: Partial<ShiftConfig>) =>
    http.put<ApiEnvelope<ShiftConfig>>('/shifts/config', input),

  branchSettings: () => http.get<ApiEnvelope<BranchShiftSetting[]>>('/shifts/branch-settings'),

  setBranchSetting: (input: { branch_id: number; shifts_enabled: boolean }) =>
    http.put<ApiEnvelope<BranchShiftSetting>>('/shifts/branch-settings', input),

  current: (branchId?: number) =>
    http.get<ApiEnvelope<Shift | null>>('/shifts/current', {
      params: branchId ? { branch_id: branchId } : undefined,
    }),

  open: (input: {
    branch_id?: number
    opening_cash?: number
    assigned_user_ids?: number[]
    latitude?: number
    longitude?: number
  }) =>
    http.post<ApiEnvelope<Shift>>('/shifts/open', input),

  close: (input: { actual_cash?: number; notes?: string; shift_id?: number }) =>
    http.post<ApiEnvelope<Shift & { reconciliation: ShiftReconciliation }>>(
      '/shifts/close',
      input,
    ),

  history: (params?: { page?: number; per_page?: number; status?: ShiftStatus; branch_id?: number; user_id?: number }) =>
    http.get<Paginated<Shift>>('/shifts', { params }),

  historySummary: (params?: { branch_id?: number; from?: string; to?: string }) =>
    http.get<ApiEnvelope<ShiftHistorySummary>>('/shifts/history/summary', { params }),

  detail: (shiftId: number | string) =>
    http.get<ApiEnvelope<ShiftDetail>>(`/shifts/${shiftId}`),

  recordMovement: (
    shiftId: number | string,
    input: { type: 'drop' | 'payout'; amount: number; reason?: string; sale_session_id?: number },
  ) =>
    http.post<ApiEnvelope<{ id: number; reference: string | null }>>(
      `/shifts/${shiftId}/movements`,
      input,
    ),

  reconcile: (input: { actual_cash: number; notes?: string }) =>
    http.post<ApiEnvelope<ShiftReconciliation>>('/shifts/reconcile', input),
}

export interface StockConfirmationPayload {
  snapshot_at?: string
  notes?: string
  lines: Array<{
    product_id: number
    variant_id?: number | null
    counted_qty: number | null
    note?: string
  }>
}

export const saleSessionApi = {
  current: (params?: { user_id?: number; branch_id?: number }) =>
    http.get<ApiEnvelope<SaleSessionSummary | null>>('/sale-sessions/current', { params }),

  stockTemplate: (params: { shift_id?: number; sale_session_id?: number; phase: 'open' | 'close' }) =>
    http.get<ApiEnvelope<StockCountTemplate>>('/sale-sessions/stock-count-template', { params }),

  stockReport: (
    sessionId: number | string,
    params: { phase: 'open' | 'close' },
  ) =>
    http.get<ApiEnvelope<StockVarianceReport>>(`/sale-sessions/${sessionId}/stock-report`, { params }),

  open: (input: {
    shift_id?: number
    opening_balance?: number
    stock_confirmation?: StockConfirmationPayload
    latitude?: number
    longitude?: number
  }) =>
    http.post<ApiEnvelope<SaleSessionSummary>>('/sale-sessions/open', input),

  close: (
    sessionId: number | string,
    input: { closing_amount: number; notes?: string; stock_confirmation?: StockConfirmationPayload },
  ) =>
    http.post<ApiEnvelope<SaleSessionSummary & { reconciliation: SaleSessionReconciliation }>>(
      `/sale-sessions/${sessionId}/close`,
      input,
    ),

  postStockAdjustments: (sessionId: number | string, countId: number | string) =>
    http.post<ApiEnvelope<{
      adjustments: Array<{
        id: number
        reference: string
        product_id: number
        product_name: string
        quantity: number
        status: string
      }>
      skipped_increases: number
      count: SaleSessionStockCount
    }>>(`/sale-sessions/${sessionId}/stock-counts/${countId}/post-adjustments`),

  detail: (sessionId: number | string) =>
    http.get<ApiEnvelope<SaleSessionDetail>>(`/sale-sessions/${sessionId}`),

  list: (params?: { page?: number; per_page?: number; shift_id?: number; user_id?: number; status?: SaleSessionStatus }) =>
    http.get<Paginated<SaleSessionSummary>>('/sale-sessions', { params }),
}
