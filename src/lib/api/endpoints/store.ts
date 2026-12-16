import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface StoreOverview {
  store: { id: number; name: string; code: string | null }
  skus: number
  units: number
  stock_value: number
  low_stock: number
  pending_requests: number
  receipts_today: number
  issues_today: number
}

export interface StoreStockRow {
  id: number
  store_id: number
  product_id: number
  product_name?: string | null
  sku?: string | null
  variant_id: number | null
  variant_name?: string | null
  quantity: number
  avg_cost: number
  value: number
  is_low: boolean
}

export interface StoreReceiptRow {
  id: number
  reference: string
  store_id: number
  purchase_order_id: number | null
  purchase_order_reference?: string | null
  supplier_id: number | null
  supplier_name?: string | null
  receipt_date: string
  notes?: string | null
  total: number
  units: number
  items?: StoreReceiptItem[]
}

export interface StoreReceiptItem {
  id: number
  product_id: number
  product_name?: string | null
  sku?: string | null
  variant_id: number | null
  quantity: number
  unit_cost: number
  line_total: number
  batch_number?: string | null
  expiry_date?: string | null
}

export interface StoreRequisitionItem {
  id: number
  product_id: number
  product_name?: string | null
  sku?: string | null
  requested_qty: number
  approved_qty: number
  issued_qty: number
  balance_qty: number
  unit_cost: number
  notes?: string | null
}

export interface StoreRequisition {
  id: number
  reference: string
  store_id: number
  branch_id: number
  branch_name?: string | null
  status: 'pending' | 'approved' | 'partially_issued' | 'issued' | 'rejected'
  requested_by_name?: string | null
  approved_by_name?: string | null
  approved_at?: string | null
  notes?: string | null
  requested_units: number
  issued_units: number
  created_at?: string | null
  items?: StoreRequisitionItem[]
}

export interface StoreLedgerRow {
  id: number
  date: string
  type: string
  product_id: number | null
  product_name?: string | null
  branch_id: number | null
  quantity: number
  balance_after: number
  reference: string | null
  description: string | null
}

export interface StoreEodSection {
  title: string
  kpis: Array<{ label: string; value: string | number }>
  columns: string[]
  rows: Array<Record<string, unknown>>
}

export interface StoreEod {
  document_name: string
  reference: string
  business_name?: string | null
  business_address?: string | null
  branch_name: string
  report_date: string
  sections: StoreEodSection[]
}

export const storeApi = {
  overview: () => http.get<ApiEnvelope<StoreOverview>>('/store'),

  stock: (params?: { search?: string; low_only?: boolean; page?: number; per_page?: number }) =>
    http.get<Paginated<StoreStockRow>>('/store/stock', { params }),

  receive: (input: {
    purchase_order_id?: number
    supplier_id?: number
    receipt_date?: string
    notes?: string
    items?: Array<{ product_id: number; variant_id?: number; quantity: number; unit_cost?: number; batch_number?: string; expiry_date?: string }>
  }) => http.post<ApiEnvelope<StoreReceiptRow>>('/store/receive', input),

  receipts: (params?: { from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<StoreReceiptRow>>('/store/receipts', { params }),

  requestStock: (input: {
    branch_id?: number
    notes?: string
    items: Array<{ product_id: number; variant_id?: number; requested_qty: number; notes?: string }>
  }) => http.post<ApiEnvelope<StoreRequisition>>('/store/requests', input),

  requisitions: (params?: { status?: string; branch_id?: number; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<StoreRequisition>>('/store/requests', { params }),

  requisition: (id: number) => http.get<ApiEnvelope<StoreRequisition>>(`/store/requests/${id}`),

  approve: (id: number, lines: Array<{ item_id: number; approved_qty: number }>) =>
    http.post<ApiEnvelope<StoreRequisition>>(`/store/requests/${id}/approve`, { lines }),

  reject: (id: number, reason: string) =>
    http.post<ApiEnvelope<StoreRequisition>>(`/store/requests/${id}/reject`, { reason }),

  ledger: (params?: { type?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<StoreLedgerRow>>('/store/ledger', { params }),

  eod: (date?: string) => http.get<ApiEnvelope<StoreEod>>('/store/eod', { params: { date } }),

  purchaseOrders: () => http.get<Paginated<{ id: number; reference: string; supplier_name?: string | null; total: number; status: string }>>('/purchasing/orders', { params: { per_page: 100 } }),

  products: () => http.get<Paginated<{ id: number; name: string; sku?: string | null; cost_price: number; low_stock_threshold?: number | null }>>('/products', { params: { per_page: 100 } }),

  branches: () => http.get<Paginated<{ id: number; name: string }>>('/branches', { params: { per_page: 100 } }),
}
