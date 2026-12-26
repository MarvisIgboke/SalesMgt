import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface Supplier {
  id: number
  name: string
  contact_name?: string | null
  email?: string | null
  phone?: string | null
  address?: string | null
  description?: string | null
  is_active?: boolean
  outstanding_balance: number
  total_purchases: number
  orders_count?: number
  in_transit_count?: number
  open_orders?: number
  last_order_at?: string | null
  created_at?: string
}

export interface SupplierInput {
  name: string
  contact_name?: string
  email?: string
  phone?: string
  address?: string
  description?: string
}

export interface SupplierPurchase {
  id: number
  reference: string
  status: string
  total: number
  destination?: 'direct' | 'store' | null
  destination_vault?: 'pos_sale' | 'store'
  destination_label?: string
  invoice_id?: number | null
  invoice_reference?: string | null
  expected_at?: string | null
  created_at?: string
}

export interface SupplierPaymentRecord {
  id: number
  amount: number
  method?: string | null
  reference?: string | null
  status?: string | null
  payment_date?: string | null
  bank_reference?: string | null
  attachment_path?: string | null
  receipt_id?: number | null
  receipt_reference?: string | null
  notes?: string | null
  created_at?: string
}

export interface SupplierSummary {
  active_suppliers: { count: number; with_orders: number }
  ap_outstanding: { count: number; value: number }
  purchases: { count: number; value: number }
  inbound: { count: number; value: number }
  ap_due_14d: { count: number; value: number }
  filters: { all: number; active: number; new: number; balance: number; clear: number }
}

export interface SupplierDashboard {
  from: string
  to: string
  stats: {
    total_suppliers: number
    active_suppliers: number
    total_po: number
    pending_po: number
    total_payable: number
    total_spend: number
  }
  spend_share: Array<{ label: string; value: number }>
  monthly_spend: Array<{ month: string; spend: number; orders: number }>
  payables_trend: Array<{ month: string; amount: number }>
  performance: Array<{
    id: number
    name: string
    is_active: boolean
    po_count: number
    spend: number
    outstanding: number
  }>
}

export interface SupplierReport {
  title: string
  business_name: string
  branch_name: string
  generated_at: string
  from: string
  to: string
  stats: {
    total_suppliers: number
    total_po: number
    total_spend: number
    payments_count: number
    payments_value: number
    payable: number
    unpaid_invoices: number
    unpaid_invoice_value: number
  }
  suppliers: Array<{
    id: number
    name: string
    description?: string | null
    po_count: number
    spend: number
    payments_count: number
    paid: number
    outstanding: number
  }>
  items: Array<{ product: string; sku?: string | null; quantity: number; value: number }>
  payment_methods: Array<{ method: string; count: number; value: number }>
  orders: Array<{
    reference: string
    supplier?: string | null
    date?: string | null
    status: string
    total: number
  }>
}

export type SupplierFilter = 'all' | 'active' | 'new' | 'balance' | 'clear'

export const suppliersApi = {
  list: (params?: { page?: number; per_page?: number; search?: string; filter?: SupplierFilter; from?: string; to?: string }) =>
    http.get<Paginated<Supplier>>('/suppliers', { params }),

  get: (id: number) => http.get<ApiEnvelope<Supplier>>(`/suppliers/${id}`),

  create: (input: SupplierInput) => http.post<ApiEnvelope<Supplier>>('/suppliers', input),

  update: (id: number, input: Partial<SupplierInput>) =>
    http.put<ApiEnvelope<Supplier>>(`/suppliers/${id}`, input),

  summary: () => http.get<ApiEnvelope<SupplierSummary>>('/suppliers/summary'),

  dashboard: (params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<SupplierDashboard>>('/suppliers/dashboard', { params }),

  toggle: (id: number) => http.post<ApiEnvelope<Supplier>>(`/suppliers/${id}/toggle`),

  report: (params?: { from?: string; to?: string; branch_id?: number }) =>
    http.get<ApiEnvelope<SupplierReport>>('/suppliers/report', { params }),

  purchases: (id: number, params?: { page?: number; per_page?: number; from?: string; to?: string }) =>
    http.get<Paginated<SupplierPurchase>>(`/suppliers/${id}/purchases`, { params }),

  payments: (id: number, params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierPaymentRecord>>(`/suppliers/${id}/payments`, { params }),

  ledger: (id: number, params?: { from?: string; to?: string; type?: string }) =>
    http.get<Paginated<unknown>>(`/suppliers/${id}/ledger`, { params }),
}