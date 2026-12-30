import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface CustomerSession {
  id: number
  reference: string
  title: string | null
  sale_limit?: number | null
  allowed_department_ids?: number[]
  status: 'open' | 'closed' | 'cancelled'
  customer_id: number
  customer_name?: string | null
  branch_id: number | null
  branch_name?: string | null
  opened_by_name?: string | null
  closed_by_name?: string | null
  opened_at: string
  closed_at: string | null
  notes?: string | null
  cancel_reason?: string | null
  total_transactions: number
  total_sales: number
  total_payments: number
  net_position: number
  total_credit?: number
  total_debit?: number
  total_receivable?: number
  total_deposit_balance?: number
  ledger_balance?: number
  has_report: boolean
}

export interface CustomerSessionItem {
  id: number
  customer_session_id: number
  source_type: 'sale' | 'payment' | 'manual_charge' | 'refund'
  source_id: number
  source_reference?: string | null
  description?: string | null
  transaction_type: string
  amount: number
  currency?: string | null
  attached_by_name?: string | null
  attached_at: string | null
}

export interface CustomerSessionReport {
  id: number
  report_no: string
  revision: number
  period_from: string | null
  period_to: string | null
  total_transactions: number
  total_sales: number
  total_credit: number
  total_payments: number
  net_position: number
  opening_balance: number
  closing_balance: number
  generated_at: string | null
  snapshot: {
    customer?: { name?: string; account_code?: string; tier?: string; credit_limit?: number }
    business?: string
    branch?: string
    prepared_by?: string
    generated_at?: string
    pending_approvals?: number
    lines?: Array<{
      date: string
      type: string
      reference: string
      description: string
      amount: number
      running_balance: number
    }>
  }
}

export interface CustomerSessionDetail {
  session: CustomerSession
  items: CustomerSessionItem[]
  report: CustomerSessionReport | null
  totals: {
    transactions: number
    sales: number
    credit: number
    payments: number
    net: number
    net_balance?: number
    ledger_balance?: number
  }
}

export interface CustomerSessionEligibleItem {
  id: number
  source_type?: 'sale' | 'payment'
  source_id?: number
  reference: string
  date: string | null
  description: string
  amount: number
  currency?: string | null
  payment_status: string
}

export const customerSessionApi = {
  list: (params?: { customer_id?: number; branch_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<CustomerSession>>('/customer-sessions', { params }),

  create: (input: {
    customer_id: number
    branch_id?: number
    title?: string
    sale_limit?: number
    allowed_department_ids?: number[]
    notes?: string
  }) =>
    http.post<ApiEnvelope<CustomerSession>>('/customer-sessions', input),

  get: (id: number) => http.get<ApiEnvelope<CustomerSessionDetail>>(`/customer-sessions/${id}`),

  eligibleItems: (id: number) =>
    http.get<ApiEnvelope<CustomerSessionEligibleItem[]>>(`/customer-sessions/${id}/eligible-items`),

  attach: (id: number, input: { source_type: string; source_id: number }) =>
    http.post<ApiEnvelope<CustomerSessionItem>>(`/customer-sessions/${id}/items`, input),

  detach: (id: number, itemId: number) =>
    http.delete<ApiEnvelope<null>>(`/customer-sessions/${id}/items/${itemId}`),

  close: (id: number, notes?: string) =>
    http.post<ApiEnvelope<CustomerSessionReport>>(`/customer-sessions/${id}/close`, { notes }),

  reopen: (id: number) => http.post<ApiEnvelope<CustomerSession>>(`/customer-sessions/${id}/reopen`),

  cancel: (id: number, reason: string) =>
    http.post<ApiEnvelope<CustomerSession>>(`/customer-sessions/${id}/cancel`, { reason }),

  report: (id: number) => http.get<ApiEnvelope<CustomerSessionReport | null>>(`/customer-sessions/${id}/report`),
}
