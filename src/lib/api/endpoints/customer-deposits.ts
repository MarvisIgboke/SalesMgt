import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface CustomerDeposit {
  id: number
  reference: string
  customer_id: number
  customer_name?: string | null
  branch_id: number | null
  branch_name?: string | null
  opened_session_id: number | null
  opened_session_reference?: string | null
  amount: number
  available_balance: number
  total_deducted: number
  total_refunded: number
  status: 'active' | 'depleted' | 'closed' | 'cancelled'
  method?: string | null
  notes?: string | null
  created_by_name?: string | null
  created_at?: string | null
  ledger?: CustomerDepositLedgerEntry[]
  receipts?: Array<{
    id: number
    reference: string
    type?: string
    amount: number
    receipt_date?: string | null
  }>
}

export interface CustomerDepositLedgerEntry {
  id: number
  customer_deposit_id: number
  deposit_reference?: string | null
  customer_id: number
  customer_name?: string | null
  customer_session_id: number | null
  session_reference?: string | null
  type: 'deposit' | 'deduction' | 'refund' | 'reversal'
  amount: number
  balance_after: number
  reference?: string | null
  sale_id: number | null
  receipt_id: number | null
  receipt_reference?: string | null
  description?: string | null
  created_by_name?: string | null
  happened_at?: string | null
}

export interface CustomerDepositSummary {
  total_deposits: number
  active_deposits: number
  total_deposited: number
  deposit_count?: number
  total_deducted: number
  total_refunded: number
  available_balance: number
}

export const customerDepositApi = {
  summary: (params?: { customer_id?: number; branch_id?: number; opened_session_id?: number }) =>
    http.get<ApiEnvelope<CustomerDepositSummary>>('/customer-deposits/summary', { params }),

  /** Deposit ledger movement (deposits, deductions, refunds) attributed to one customer session. */
  sessionSummary: (params?: { customer_session_id?: number; customer_id?: number }) =>
    http.get<ApiEnvelope<CustomerDepositSummary>>('/customer-deposits/session-summary', { params }),

  list: (params?: {
    customer_id?: number
    branch_id?: number
    opened_session_id?: number
    customer_session_id?: number
    status?: string
    search?: string
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<CustomerDeposit>>('/customer-deposits', { params }),

  get: (id: number) => http.get<ApiEnvelope<CustomerDeposit>>(`/customer-deposits/${id}`),

  create: (input: { customer_id: number; branch_id?: number; customer_session_id?: number; amount: number; method?: string; notes?: string }) =>
    http.post<ApiEnvelope<CustomerDeposit>>('/customer-deposits', input),

  deduct: (id: number, input: { amount: number; customer_session_id?: number; sale_id?: number; description?: string }) =>
    http.post<ApiEnvelope<CustomerDepositLedgerEntry>>(`/customer-deposits/${id}/deduct`, input),

  refund: (id: number, input: { amount: number; customer_session_id?: number; description?: string }) =>
    http.post<ApiEnvelope<{ entry: CustomerDepositLedgerEntry; receipt_id: number; receipt_reference: string }>>(
      `/customer-deposits/${id}/refund`,
      input,
    ),

  issueReceipt: (id: number) =>
    http.post<ApiEnvelope<{ id: number; reference: string }>>(`/customer-deposits/${id}/receipt`),

  ledger: (params?: {
    customer_deposit_id?: number
    customer_id?: number
    customer_session_id?: number
    type?: string
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<CustomerDepositLedgerEntry>>('/customer-deposits/ledger', { params }),
}
