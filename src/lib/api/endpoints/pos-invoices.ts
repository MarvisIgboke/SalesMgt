import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export type PosInvoiceStatus = 'pending_approval' | 'approved' | 'rejected' | 'voided'

export interface PosInvoiceItem {
  id: number
  product_id: number | null
  variant_id: number | null
  product_unit_id: number | null
  product_name: string
  variant_name?: string | null
  sku?: string | null
  unit_name?: string | null
  quantity: number
  base_quantity: number
  conversion_factor: number
  base_unit_price: number
  unit_price: number
  discount: number
  tax: number
  line_total: number
}

export interface PosInvoice {
  id: number
  reference: string
  status: PosInvoiceStatus
  branch_id: number | null
  branch_name?: string | null
  customer_id: number
  customer_name?: string | null
  customer_email?: string | null
  customer_phone?: string | null
  customer_address?: string | null
  issued_by?: number | null
  issued_by_name?: string | null
  issue_date: string
  due_date?: string | null
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  currency: string
  payment_method?: string | null
  payment_reference?: string | null
  notes?: string | null
  rejection_reason?: string | null
  approved_by?: number | null
  approved_by_name?: string | null
  approved_at?: string | null
  sale_id?: number | null
  sale_reference?: string | null
  created_at?: string | null
  items?: PosInvoiceItem[]
}

export interface PosInvoiceDocument {
  reference: string
  status: PosInvoiceStatus
  issue_date: string
  due_date?: string | null
  approved_at?: string | null
  payment_method?: string | null
  sale_reference?: string | null
  business: { name?: string; address?: string; email?: string; phone?: string }
  branch?: string
  customer: { name?: string; email?: string; phone?: string; address?: string }
  issued_by?: string
  approved_by?: string
  items: PosInvoiceItem[]
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  currency: string
  notes?: string | null
  rejection_reason?: string | null
}

export const posInvoicesApi = {
  list: (params?: { page?: number; per_page?: number; status?: string; customer_id?: number; from?: string; to?: string }) =>
    http.get<Paginated<PosInvoice>>('/pos/invoices', { params }),

  get: (id: number) => http.get<ApiEnvelope<PosInvoice>>(`/pos/invoices/${id}`),

  document: (id: number) => http.get<ApiEnvelope<PosInvoiceDocument>>(`/pos/invoices/${id}/document`),

  issue: (input: { customer_id: number; reference?: string; due_date?: string; notes?: string }) =>
    http.post<ApiEnvelope<PosInvoice>>('/pos/invoices', input),

  approve: (id: number, input: { payment_method: string; notes?: string }) =>
    http.post<ApiEnvelope<unknown>>(`/pos/invoices/${id}/approve`, input),

  reject: (id: number, reason?: string) =>
    http.post<ApiEnvelope<unknown>>(`/pos/invoices/${id}/reject`, { reason }),
}
