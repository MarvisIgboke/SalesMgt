import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface CustomerPaymentRecord {
  id: number
  kind: 'customer_payment' | 'pos_payment'
  reference: string
  customer_id: number | null
  customer_name?: string | null
  sale_id: number | null
  sale_reference?: string | null
  amount: number
  method: string
  source: string
  status: string
  receipt_reference?: string | null
  bank_reference?: string | null
  notes?: string | null
  created_at?: string | null
}

export interface CustomerDepositRecord {
  id: number
  reference: string
  customer_id: number
  customer_name?: string | null
  branch_name?: string | null
  amount: number
  available_balance: number
  total_deducted: number
  total_refunded: number
  status: string
  method?: string | null
  receipt_id?: number | null
  receipt_reference?: string | null
  created_at?: string | null
}

export interface CustomerReceiptRecord {
  id: number
  reference: string
  type: string
  receipt_date?: string | null
  customer_id: number
  customer_name?: string | null
  customer_invoice_id?: number | null
  customer_payment_id?: number | null
  customer_deposit_id?: number | null
  deposit_reference?: string | null
  payment_reference?: string | null
  invoice_reference?: string | null
  amount: number
  method?: string | null
  currency?: string | null
  issued_at?: string | null
}

export interface CustomerRefundRecord {
  id: number
  reference: string
  sale_id: number | null
  sale_reference?: string | null
  customer_id: number | null
  customer_name?: string | null
  customer_session_id?: number | null
  total: number
  reason?: string | null
  type?: string
  status: string
  created_by_name?: string | null
  approved_by_name?: string | null
  created_at?: string | null
}

export interface CustomerLedgerRecord {
  id: number
  customer_id: number
  customer_name?: string | null
  type: string
  description?: string | null
  reference?: string | null
  debit: number
  credit: number
  balance_after: number
  sale_id: number | null
  sale_reference?: string | null
  payment_id: number | null
  pos_payment_id: number | null
  pos_payment_reference?: string | null
  created_at?: string | null
}

export interface CustomerRecordsFilter {
  customer_id?: number
  branch_id?: number
  status?: string
  type?: string
  method?: string
  from?: string
  to?: string
  page?: number
  per_page?: number
}

export interface CustomerLedgerStats {
  total_credit: number
  total_debit: number
  total_receivable: number
  total_deposits: number
}

export const customerRecordsApi = {
  payments: (params?: CustomerRecordsFilter) =>
    http.get<Paginated<CustomerPaymentRecord>>('/customer-records/payments', { params }),
  deposits: (params?: CustomerRecordsFilter) =>
    http.get<Paginated<CustomerDepositRecord>>('/customer-records/deposits', { params }),
  receipts: (params?: CustomerRecordsFilter) =>
    http.get<Paginated<CustomerReceiptRecord>>('/customer-records/receipts', { params }),
  refunds: (params?: CustomerRecordsFilter) =>
    http.get<Paginated<CustomerRefundRecord>>('/customer-records/refunds', { params }),
  createDebit: (input: {
    customer_id: number
    type: 'refund_to_customer' | 'charge_customer'
    amount: number
    customer_session_id?: number
    reason?: string
  }) => http.post<ApiEnvelope<{ id: number; reference: string; status: string }>>('/debit-customer', input),
  ledger: (params?: CustomerRecordsFilter) =>
    http.get<Paginated<CustomerLedgerRecord>>('/customer-records/ledger', { params }),
  ledgerStats: (params?: CustomerRecordsFilter) =>
    http.get<ApiEnvelope<CustomerLedgerStats>>('/customer-records/ledger-stats', { params }),
}
