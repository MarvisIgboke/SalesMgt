import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'
import type { CustomerSessionEligibleItem } from './customer-sessions'

export interface CustomerInvoice {
  id: number
  reference: string
  type: 'credit' | 'settlement'
  status: 'draft' | 'issued' | 'partially_paid' | 'paid' | 'voided'
  customer_id: number
  customer_name?: string | null
  customer_session_id: number | null
  issue_date: string
  due_date: string | null
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  amount_paid: number
  balance_due: number
  currency?: string | null
  notes?: string | null
  void_reason?: string | null
  issued_by_name?: string | null
  items?: CustomerInvoiceItem[]
  receipts?: CustomerReceipt[]
  created_at?: string | null
}

export interface CustomerInvoiceItem {
  id: number
  line_no: number
  source_type: 'sale' | 'manual_charge'
  source_id: number
  source_reference?: string | null
  description?: string | null
  quantity: number
  unit_price: number
  line_total: number
}

export interface CustomerReceipt {
  id: number
  reference: string
  receipt_date: string
  customer_id: number
  customer_name?: string | null
  customer_invoice_id: number | null
  customer_payment_id: number | null
  sale_id: number | null
  amount: number
  method?: string | null
  currency?: string | null
  payee_name?: string | null
  snapshot?: Record<string, unknown>
  issued_at?: string | null
}

export interface CustomerInvoiceDocument {
  reference: string
  issue_date: string
  due_date: string | null
  status: string
  business: { name?: string; address?: string; email?: string; phone?: string }
  branch?: string
  customer: { name?: string; account_code?: string; address?: string; email?: string; phone?: string; outstanding: number }
  items: CustomerInvoiceItem[]
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  amount_paid: number
  balance_due: number
  notes?: string | null
  receipts: CustomerReceipt[]
}

export interface CustomerReceiptDocument {
  reference: string
  type?: string
  deposit_reference?: string | null
  receipt_date: string
  amount: number
  method?: string | null
  currency?: string | null
  customer: { name?: string; account_code?: string; address?: string }
  invoice_reference?: string
  snapshot?: {
    business?: { name?: string; address?: string; email?: string; phone?: string }
    [key: string]: unknown
  }
}

export const customerInvoiceApi = {
  list: (params?: { customer_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<CustomerInvoice>>('/customer-invoices', { params }),

  eligibleCredits: (customerId: number) =>
    http.get<ApiEnvelope<CustomerSessionEligibleItem[]>>('/customer-invoices/eligible-credits', {
      params: { customer_id: customerId },
    }),

  create: (input: {
    customer_id: number
    customer_session_id?: number
    items: Array<{ source_type: 'sale' | 'manual_charge'; source_id: number; description?: string; amount?: number }>
    due_date?: string
    currency?: string
    notes?: string
    draft?: boolean
  }) => http.post<ApiEnvelope<CustomerInvoice>>('/customer-invoices', input),

  get: (id: number) => http.get<ApiEnvelope<CustomerInvoice>>(`/customer-invoices/${id}`),

  void: (id: number, reason: string) =>
    http.post<ApiEnvelope<CustomerInvoice>>(`/customer-invoices/${id}/void`, { reason }),

  document: (id: number) => http.get<ApiEnvelope<CustomerInvoiceDocument>>(`/customer-invoices/${id}/document`),
}

export const customerReceiptApi = {
  get: (id: number) => http.get<ApiEnvelope<CustomerReceipt>>(`/customer-receipts/${id}`),
  document: (id: number) => http.get<ApiEnvelope<CustomerReceiptDocument>>(`/customer-receipts/${id}/document`),
}
