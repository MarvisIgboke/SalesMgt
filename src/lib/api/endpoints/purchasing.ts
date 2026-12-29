import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface PurchaseOrder {
  id: number
  reference: string
  supplier_id?: number | null
  supplier_name?: string | null
  branch_id: number
  branch_name: string
  status: string
  expected_at?: string | null
  total: number
  created_by: string
  created_at: string
  notes?: string | null
  destination?: 'direct' | 'store' | null
  destination_vault?: 'pos_sale' | 'store'
  destination_label?: string
  invoice_id?: number | null
  invoice_reference?: string | null
  decision_notes?: string | null
  approved_by_name?: string | null
  approved_at?: string | null
  store_approved_by_name?: string | null
  store_approved_at?: string | null
  evidences?: PurchaseOrderEvidence[]
  items_count?: number
  units?: number
  item_preview?: string[]
  items?: PurchaseOrderLine[]
}

export interface PurchaseOrderEvidence {
  id: number
  path: string
  original_name?: string | null
  created_at?: string | null
}

export interface PurchaseOrderLine {
  id: number
  product_id: number
  product_name?: string | null
  variant_id?: number | null
  quantity: number
  unit_cost: number
  line_total: number
  unit_name?: string | null
  conversion_factor?: number
  base_quantity?: number
  batch_number?: string | null
  manufacturing_date?: string | null
  expiry_date?: string | null
  freshness_date?: string | null
}

export interface PurchaseOrderInput {
  supplier_id?: number
  branch_id: number
  expected_at?: string
  items: Array<{
    product_id: number
    quantity: number
    unit_cost?: number
    variant_id?: number
    product_unit_id?: number
    manufacturing_date?: string
    expiry_date?: string
    freshness_date?: string
  }>
  notes?: string
  destination?: 'direct' | 'store'
  evidences?: File[]
}

export interface PurchaseRequisition {
  id: number
  reference: string
  product_name: string
  quantity: number
  branch_name: string
  requested_by: string
  status: string
  created_at: string
}

export interface PurchasingKpi {
  count: number
  value: number
}

export interface SupplierInvoiceRecord {
  id: number
  invoice_number?: string | null
  supplier_name?: string | null
  amount: number
  status: string
  due_date?: string | null
  created_at?: string
}

export interface PurchasingSummary {
  kpis: {
    open_pos: PurchasingKpi
    inbound: PurchasingKpi
    grn_dock: PurchasingKpi
    payables_14d: PurchasingKpi
  }
  status_counts: Record<string, number> & { all: number }
  spend: {
    mtd: number
    mtd_orders: number
    open_commitment: number
  }
}

export const purchasingApi = {
  requisitions: (params?: { page?: number; per_page?: number; status?: string }) =>
    http.get<Paginated<PurchaseRequisition>>('/purchasing/requisitions', { params }),

  createRequisition: (input: {
    product_id: number
    quantity: number
    branch_id: number
    notes?: string
  }) => http.post<ApiEnvelope<PurchaseRequisition>>('/purchasing/requisitions', input),

  orders: (params?: {
    page?: number
    per_page?: number
    status?: string
    supplier_id?: number
    search?: string
    from?: string
    to?: string
    payment_status?: 'paid' | 'unpaid'
  }) => http.get<Paginated<PurchaseOrder>>('/purchasing/orders', { params }),

  createOrder: (input: PurchaseOrderInput) => {
    if (input.evidences?.length) {
      const form = new FormData()
      form.append('branch_id', String(input.branch_id))
      if (input.supplier_id) form.append('supplier_id', String(input.supplier_id))
      if (input.expected_at) form.append('expected_at', input.expected_at)
      if (input.notes) form.append('notes', input.notes)
      if (input.destination) form.append('destination', input.destination)
      input.items.forEach((item, index) => {
        form.append(`items[${index}][product_id]`, String(item.product_id))
        form.append(`items[${index}][quantity]`, String(item.quantity))
        if (item.unit_cost !== undefined) form.append(`items[${index}][unit_cost]`, String(item.unit_cost))
        if (item.variant_id) form.append(`items[${index}][variant_id]`, String(item.variant_id))
        if (item.product_unit_id) form.append(`items[${index}][product_unit_id]`, String(item.product_unit_id))
        if (item.manufacturing_date) form.append(`items[${index}][manufacturing_date]`, item.manufacturing_date)
        if (item.expiry_date) form.append(`items[${index}][expiry_date]`, item.expiry_date)
        if (item.freshness_date) form.append(`items[${index}][freshness_date]`, item.freshness_date)
      })
      input.evidences.forEach((file) => form.append('evidences[]', file))
      return http.post<ApiEnvelope<PurchaseOrder>>('/purchasing/orders', form)
    }
    return http.post<ApiEnvelope<PurchaseOrder>>('/purchasing/orders', input)
  },

  order: (id: number) => http.get<ApiEnvelope<PurchaseOrder>>(`/purchasing/orders/${id}`),

  updateOrderStatus: (id: number, status: string) =>
    http.post<ApiEnvelope<PurchaseOrder>>(`/purchasing/orders/${id}/status`, { status }),

  approve: (id: number, destination: 'direct' | 'store', notes?: string) =>
    http.post<ApiEnvelope<PurchaseOrder>>(`/purchasing/orders/${id}/approve`, { destination, notes }),

  approveStore: (id: number, notes?: string) =>
    http.post<ApiEnvelope<PurchaseOrder>>(`/purchasing/orders/${id}/store-approve`, { notes }),

  uploadEvidences: (id: number, files: File[]) => {
    const form = new FormData()
    files.forEach((file) => form.append('evidences[]', file))
    return http.post<ApiEnvelope<PurchaseOrder>>(`/purchasing/orders/${id}/evidences`, form)
  },

  importOrders: (file: File, defaultBranchId?: number) => {
    const form = new FormData()
    form.append('file', file)
    if (defaultBranchId) form.append('default_branch_id', String(defaultBranchId))
    return http.post<ApiEnvelope<{ imported: number; failed: number; errors: string[] }>>(
      '/purchasing/orders/import',
      form,
    )
  },

  poPayments: (id: number) => http.get<Paginated<unknown>>(`/purchasing/orders/${id}/payments`),

  poLedger: (id: number) => http.get<ApiEnvelope<Array<{
    id: string
    type: string
    reference?: string | null
    amount: number
    date?: string | null
  }>>>(`/purchasing/orders/${id}/ledger`),

  summary: () => http.get<ApiEnvelope<PurchasingSummary>>('/purchasing/summary'),

  invoices: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierInvoiceRecord>>('/purchasing/invoices', { params }),

  supplierPayments: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<unknown>>('/purchasing/payments', { params }),

  returns: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<unknown>>('/purchasing/returns', { params }),
}