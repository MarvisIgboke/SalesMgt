import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface PurchaseItemOption {
  source_type: 'goods_receipt_item' | 'purchase_item'
  source_id: number
  product_id: number | null
  product_name?: string | null
  sku?: string | null
  description: string
  quantity: number
  unit_price: number
  invoiced: boolean
}

export interface SupplierInvoiceLine {
  id: number
  line_no: number
  product_id: number | null
  source_type?: string | null
  source_id?: number | null
  sku?: string | null
  product_name?: string | null
  description: string | null
  quantity: number
  unit_price: number
  tax_rate: number
  discount: number
  line_total: number
}

export interface SupplierAllocation {
  id: number
  payment_id: number
  supplier_invoice_id?: number
  reference?: string | null
  payment_reference?: string | null
  invoice_reference?: string | null
  invoice_number?: string | null
  amount: number
  allocated_at?: string | null
  allocated_by_name?: string | null
  payment_date?: string | null
  method?: string | null
  status?: string | null
}

export interface SupplierInvoice {
  id: number
  reference: string
  invoice_number: string
  supplier_id: number
  supplier_name?: string | null
  source: string
  source_reference?: string | null
  issue_date: string | null
  due_date: string | null
  status: string
  subtotal: number
  discount_total: number
  tax_total: number
  amount: number
  total: number
  amount_allocated: number
  balance_due: number
  notes?: string | null
  submitted_by_name?: string | null
  approved_by_name?: string | null
  items?: SupplierInvoiceLine[]
  allocations?: SupplierAllocation[]
  payment_history?: SupplierAllocation[]
}

export interface SupplierPayment {
  id: number
  reference: string
  supplier_id: number
  supplier_name?: string | null
  payment_date: string | null
  amount: number
  unapplied_amount: number
  method: string | null
  bank_reference?: string | null
  status: string
  notes?: string | null
  attachment_path?: string | null
  recorded_by_name?: string | null
  approved_by_name?: string | null
  created_at?: string | null
  receipt_id: number | null
  receipt_reference?: string | null
  allocations?: SupplierAllocation[]
}

export interface SupplierReceipt {
  id: number
  reference: string
  receipt_date: string
  supplier_id: number
  supplier_name?: string | null
  supplier_payment_id: number
  amount: number
  method?: string | null
  snapshot?: Record<string, unknown>
  voided: boolean
}

export interface SupplierCreditNote {
  id: number
  reference: string
  supplier_id: number
  supplier_name?: string | null
  supplier_invoice_id: number | null
  issue_date: string
  amount: number
  reason?: string | null
  status: string
}

export interface SupplierLedgerEntry {
  id: number
  date: string
  created_at?: string | null
  type: string
  reference: string | null
  description: string | null
  debit: number
  credit: number
  balance: number
  supplier_invoice_id: number | null
  supplier_payment_id: number | null
  supplier_receipt_id: number | null
  credit_note_id: number | null
  created_by?: string | null
}

export interface SupplierStatement {
  supplier: { name?: string; address?: string; email?: string; phone?: string }
  period_from: string | null
  period_to: string | null
  opening_balance: number
  charges: number
  payments: number
  closing_balance: number
  account_balance: number
  credit_balance: number
  entries: SupplierLedgerEntry[]
  invoices: Array<{
    reference: string
    invoice_number: string
    issue_date: string | null
    due_date: string | null
    amount: number
    balance_due: number
    status: string
  }>
}

export interface SupplierInvoiceDocument {
  document_name: string
  reference: string
  invoice_number?: string | null
  source_reference?: string | null
  issue_date: string | null
  due_date: string | null
  status: string
  supplier: { name?: string; address?: string; email?: string; phone?: string }
  items: SupplierInvoiceLine[]
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  amount_allocated: number
  balance_due: number
  submitted_by?: string | null
  approved_by?: string | null
  approved_at?: string | null
  notes?: string | null
}

export interface SupplierReceiptDocument {
  document_name: string
  reference: string
  payment_reference?: string | null
  bank_reference?: string | null
  receipt_date: string
  amount: number
  method?: string | null
  supplier: { name?: string; address?: string; email?: string; phone?: string }
  allocations: Array<{ reference: string | null; invoice_number: string | null; amount: number; balance_after: number }>
  unapplied_amount: number
  snapshot?: Record<string, unknown>
}

type InvoiceInput = {
  supplier_id: number
  invoice_number?: string
  issue_date?: string
  due_date?: string
  currency?: string
  notes?: string
  source?: 'manual' | 'goods_receipt' | 'purchase_order'
  source_reference?: string
  purchase_order_id?: number
  items?: Array<{ description?: string; product_id?: number; source_type?: string; source_id?: number; sku?: string; quantity: number; unit_price: number; tax_rate?: number; discount?: number }>
}

type PaymentInput = {
  supplier_id: number
  amount: number
  payment_date?: string
  method?: string
  bank_reference?: string
  currency?: string
  notes?: string
  allocations?: Array<{ supplier_invoice_id: number; amount: number }>
}

export const supplierPayableApi = {
  invoices: (params?: { supplier_id?: number; purchase_order_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierInvoice>>('/supplier-invoices', { params }),

  createInvoice: (input: InvoiceInput) =>
    http.post<ApiEnvelope<SupplierInvoice>>('/supplier-invoices', input),

  purchaseItems: (supplierId: number, purchaseOrderId?: number) =>
    http.get<ApiEnvelope<PurchaseItemOption[]>>('/supplier-invoices/purchase-items', {
      params: { supplier_id: supplierId, purchase_order_id: purchaseOrderId },
    }),

  invoice: (id: number) => http.get<ApiEnvelope<SupplierInvoice>>(`/supplier-invoices/${id}`),

  submitInvoice: (id: number) => http.post<ApiEnvelope<SupplierInvoice>>(`/supplier-invoices/${id}/submit`),

  approveInvoice: (id: number) => http.post<ApiEnvelope<SupplierInvoice>>(`/supplier-invoices/${id}/approve`),

  rejectInvoice: (id: number, reason: string) =>
    http.post<ApiEnvelope<SupplierInvoice>>(`/supplier-invoices/${id}/reject`, { reason }),

  invoiceDocument: (id: number) =>
    http.get<ApiEnvelope<SupplierInvoiceDocument>>(`/supplier-invoices/${id}/document`),

  invoicePayments: (id: number) =>
    http.get<ApiEnvelope<SupplierAllocation[]>>(`/supplier-invoices/${id}/payments`),

  payments: (params?: { supplier_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierPayment>>('/supplier-payments', { params }),

  recordPayment: (input: PaymentInput | FormData) =>
    http.post<ApiEnvelope<SupplierPayment>>('/supplier-payments', input),

  payment: (id: number) => http.get<ApiEnvelope<SupplierPayment>>(`/supplier-payments/${id}`),

  allocate: (id: number, allocations: Array<{ supplier_invoice_id: number; amount: number }>) =>
    http.post<ApiEnvelope<SupplierPayment>>(`/supplier-payments/${id}/allocate`, { allocations }),

  confirmPayment: (id: number) =>
    http.post<ApiEnvelope<{ payment: SupplierPayment; ledger: SupplierLedgerEntry; receipt: SupplierReceipt }>>(`/supplier-payments/${id}/confirm`),

  rejectPayment: (id: number, reason: string) =>
    http.post<ApiEnvelope<SupplierPayment>>(`/supplier-payments/${id}/reject`, { reason }),

  receiptDocument: (id: number) =>
    http.get<ApiEnvelope<SupplierReceiptDocument>>(`/supplier-receipts/${id}/document`),

  creditNotes: (params?: { supplier_id?: number; page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierCreditNote>>('/supplier-credit-notes', { params }),

  createCreditNote: (input: { supplier_id: number; supplier_invoice_id?: number; amount: number; issue_date?: string; reason?: string }) =>
    http.post<ApiEnvelope<SupplierCreditNote>>('/supplier-credit-notes', input),

  approveCreditNote: (id: number) =>
    http.post<ApiEnvelope<SupplierCreditNote>>(`/supplier-credit-notes/${id}/approve`),

  ledger: (supplierId: number, params?: { type?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<SupplierLedgerEntry>>(`/suppliers/${supplierId}/ledger`, { params }),

  statement: (supplierId: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<SupplierStatement>>(`/suppliers/${supplierId}/statement`, { params }),

  payableSheet: (supplierId: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<{
      supplier: { id: number; name: string }
      totals: {
        po_total: number
        invoiced: number
        paid: number
        balance_due: number
        po_count: number
        invoice_count: number
        po_without_invoice: number
        payment_count: number
        receipt_count: number
      }
      rows: Array<SupplierLedgerEntry & {
        purchase_order_id?: number | null
        po_reference?: string | null
        invoice_reference?: string | null
        payment_reference?: string | null
        receipt_reference?: string | null
        attachment_path?: string | null
      }>
    }>>(`/suppliers/${supplierId}/payable-sheet`, { params }),
}
