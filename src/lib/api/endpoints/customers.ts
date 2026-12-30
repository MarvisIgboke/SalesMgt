import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export const CUSTOMER_TIERS = ['Platinum B2B', 'Black Card VIP', 'Gold', 'Silver', 'Standard'] as const
export type CustomerTier = (typeof CUSTOMER_TIERS)[number]

export const TIER_DEFAULT_CREDIT_LIMITS: Record<string, number> = {
  'Platinum B2B': 1_000_000,
  'Black Card VIP': 800_000,
  'Gold': 600_000,
  'Silver': 400_000,
  'Standard': 200_000,
}

export interface Customer {
  id: number
  name: string
  email?: string | null
  phone?: string | null
  address?: string | null
  credit_limit?: number | null
  sex?: string | null
  company?: string | null
  tier?: string | null
  outstanding_balance: number
  deposit_balance?: number
  credit_remaining?: number | null
  total_purchases: number
  created_at?: string
}

export interface CustomerInput {
  name: string
  email?: string
  phone?: string
  address?: string
  credit_limit?: number | null
  sex?: string
  company?: string
  tier?: string
}

export interface CustomerStatement {
  customer_id: number
  opening_balance: number
  charges: number
  payments: number
  closing_balance: number
  entries: Array<{
    id: number
    date: string
    description: string
    debit: number
    credit: number
    balance: number
  }>
}

export interface CustomerPaymentInput {
  customer_id: number
  amount: number
  method: string
  reference?: string
  notes?: string
  customer_invoice_id?: number
  customer_session_id?: number
}

export interface CustomerLedgerEntry {
  id: number
  date: string
  type: string
  description: string
  reference: string | null
  debit: number
  credit: number
  balance: number
  customer_session_id: number | null
  invoice_id: number | null
  payment_id: number | null
  sale_id: number | null
  created_by?: string | null
}

export interface CustomerProfileStats {
  total: number
  new_this_week: number
  walkin: number
}

export interface CustomerArStats {
  total: number
  accounts: number
  due_high: number
  credit_accounts: number
  current_accounts: number
  book_health_pct: number
  available: number
  utilisation_pct: number
}

export interface CustomerLoyaltyStats {
  repeat_buyers: number
  retention_pct: number
  lifetime_orders: number
}

export interface CustomerGmvStats {
  value: number
  orders: number
  average: number
  prev_value: number
  mom_pct: number
}

export interface CustomerFilterCounts {
  all: number
  credit_due: number
  walkin: number
}

export interface CustomerPipelineStats {
  outstanding: number
  accounts: number
  available: number
}

export interface CustomerCard {
  id: number
  name: string
  email?: string | null
  phone?: string | null
  address?: string | null
  sex?: string | null
  company?: string | null
  account_code: string
  tier: string
  credit_limit: number | null
  outstanding_balance: number
  overall_credit?: number
  overall_debit?: number
  net_balance?: number
  deposit_balance?: number
  credit_remaining: number | null
  utilisation_pct: number
  over_limit: boolean
  lifetime_spend: number
  orders_total: number
  orders_30d: number
  spend_30d: number
  last_purchase_at?: string | null
  is_walkin: boolean
  created_at?: string | null
}

export interface CustomerSummary {
  business_id: number
  currency: string
  profiles: CustomerProfileStats
  ar: CustomerArStats
  loyalty: CustomerLoyaltyStats
  gmv_30d: CustomerGmvStats
  filters: CustomerFilterCounts
  pipeline: CustomerPipelineStats
  customers: CustomerCard[]
}

export interface ChartDatum {
  label: string
  value: number
  color?: string
}

export interface CustomerDashboard {
  stats: {
    total_customers: number
    total_receivable: number
    total_deposits: number
    total_open_sessions: number
    total_active_customers: number
    ledger: {
      total_credit: number
      total_debit: number
      total_receivable: number
      total_deposits: number
    }
  }
  charts: {
    spend_share: ChartDatum[]
    monthly_sales: ChartDatum[]
    monthly_collections: ChartDatum[]
    transaction_trend: ChartDatum[]
  }
  performance: {
    by_customer: Array<{
      customer_id: number
      customer_name: string
      phone: string | null
      tier: string | null
      sales_value: number
      sales_count: number
      overall_credit: number
      overall_debit: number
      total_receivable: number
      total_deposit_balance: number
      payments_value: number
      deposits_value: number
      collections_value: number
      transactions: number
      average_order_value: number
      repeat_rate_pct: number
      outstanding_balance: number
      credit_limit: number | null
      utilisation_pct: number
      last_activity_at: string | null
    }>
    monthly: Array<{
      month: string
      sales_value: number
      collections_value: number
      transactions: number
      sales_count: number
      average_order_value: number
      active_customers: number
    }>
    total_sales: number
    total_collections: number
    total_deposits: number
    total_credit: number
    total_debit: number
    total_receivable: number
    total_deposit_balance: number
    total_transactions: number
  }
  filters: { from: string; to: string; branch_id: number | null }
}

export const customersApi = {
  list: (params?: { page?: number; per_page?: number; search?: string }) =>
    http.get<Paginated<Customer>>('/customers', { params }),

  summary: () => http.get<ApiEnvelope<CustomerSummary>>('/customers/summary'),

  dashboard: (params?: { from?: string; to?: string; branch_id?: number; customer_id?: number }) =>
    http.get<ApiEnvelope<CustomerDashboard>>('/customers/dashboard', { params }),

  get: (id: number) => http.get<ApiEnvelope<Customer>>(`/customers/${id}`),

  create: (input: CustomerInput) => http.post<ApiEnvelope<Customer>>('/customers', input),

  update: (id: number, input: Partial<CustomerInput>) =>
    http.put<ApiEnvelope<Customer>>(`/customers/${id}`, input),

  statement: (id: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<CustomerStatement>>(`/customers/${id}/statement`, { params }),

  history: (id: number, params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<unknown>>(`/customers/${id}/purchases`, { params }),

  pay: (input: CustomerPaymentInput) =>
    http.post<ApiEnvelope<{ id: number; status: string }>>('/customer-payments', input),

  confirmPayment: (id: number) =>
    http.post<ApiEnvelope<{ id: number; status: string; receipt_id: number; receipt_reference: string; ledger_id: number }>>(
      `/customer-payments/${id}/confirm`,
    ),

  payments: (id: number, params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<unknown>>(`/customers/${id}/payments`, { params }),

  ledger: (id: number, params?: { type?: string; from?: string; to?: string; customer_session_id?: number; invoice_id?: number; page?: number; per_page?: number }) =>
    http.get<Paginated<CustomerLedgerEntry>>(`/customers/${id}/ledger`, { params }),

  sessions: (id: number, params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<unknown>>(`/customers/${id}/sessions`, { params }),
}