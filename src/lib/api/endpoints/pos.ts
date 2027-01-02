import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'
import type { ReceiptConfig } from './settings'

export interface SellableVariant {
  id: number
  name: string
  sku: string
  barcode?: string | null
  price: number
  cost_price: number
  stock_qty: number
  is_sellable: boolean
  reason?: string | null
}

export interface SellableProduct {
  id: number
  name: string
  type: 'product' | 'service'
  is_service?: boolean
  sku: string
  brand?: string | null
  category?: string | null
  department?: string | null
  unit?: string | null
  image_url?: string | null
  category_image_url?: string | null
  price: number
  cost_price: number
  discount?: number | null
  tax_rate?: number | null
  stock_qty: number | null
  low_stock_threshold?: number | null
  is_sellable: boolean
  reason?: string | null
  requires_expiry: boolean
  expiry_warning?: {
    status: 'expired' | 'expiring_soon' | 'ok'
    days?: number
    message?: string
  } | null
  variants?: SellableVariant[]
}

export interface CartItem {
  id: number
  product_id: number
  is_service?: boolean
  variant_id?: number | null
  product_name: string
  variant_name?: string | null
  sku: string
  quantity: number
  base_quantity?: number
  product_unit_id?: number | null
  unit_name?: string | null
  conversion_factor?: number
  unit_price: number
  discount: number
  tax: number
  line_total: number
  stock_qty: number | null
  stock_warning?: string | null
  expiry_warning?: string | null
  requires_approval?: boolean
  approval_reasons?: string[]
}

export interface CartResponse {
  reference: string
  customer_id?: number | null
  items: CartItem[]
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  currency: string
  customer_credit: number
  requires_approval: boolean
  approval_reasons: string[]
  warnings: Array<{ code: string; message: string }>
}

export interface AddItemInput {
  product_id: number
  variant_id?: number
  quantity?: number
  product_unit_id?: number
}

export interface UpdateItemInput {
  line_id: number
  quantity: number
  discount?: number
  product_unit_id?: number
}

export interface CartPayload {
  reference?: string
}

export type PaymentMethod =
  | 'cash'
  | 'bank_transfer'
  | 'card'
  | 'online'
  | 'credit'
  | 'split'
  | 'deposit'

export interface PaymentInput {
  method: PaymentMethod
  amount?: number
  split?: Array<{ method: PaymentMethod; amount: number }>
  bank_reference?: string
  cash_received?: number
  customer_deposit_id?: number
  customer_id?: number | null
  notes?: string
}

export interface SaleApproval {
  status: 'approved' | 'rejected' | 'pending' | 'awaiting_finance' | 'awaiting_manager' | 'awaiting_inventory'
  approved_by?: string | null
  approved_at?: string | null
  reason?: string | null
}

export interface SalePaymentRecord {
  id: number
  reference: string
  sale_id: number | null
  sale_reference?: string | null
  customer_id: number | null
  customer_name?: string | null
  method: string
  source: string
  payment_group_id: number | null
  customer_deposit_id: number | null
  amount: number
  currency: string
  status: string
  bank_reference?: string | null
  notes?: string | null
  cash_received?: number | null
  change_due: number
  receipt_id: number | null
  receipt_reference?: string | null
  created_by: number | null
  confirmed_by: number | null
  confirmed_at?: string | null
  created_at?: string | null
}

export interface SaleReceiptRecord {
  id: number
  reference: string
  payment_id: number
  payment_reference?: string | null
  sale_id: number | null
  sale_reference?: string | null
  receipt_date?: string | null
  amount: number
  method: string
  currency: string
  status: string
  issued_at?: string | null
  snapshot?: Partial<Receipt> & { payment_reference?: string }
}

export interface Receipt {
  business_name: string
  branch_name: string
  receipt_number: string
  sale_reference: string
  payment_reference?: string | null
  customer_name?: string | null
  staff_name: string
  items: CartItem[]
  subtotal: number
  discount_total: number
  tax_total: number
  total: number
  amount_paid: number
  change_due: number
  payment_status: string
  payment_methods: Array<{ method: PaymentMethod; amount: number }>
  created_at: string
  config?: ReceiptConfig
  qr_verification?: { payload: string; url?: string }
}

export interface SaleResult {
  status: 'completed' | 'queued' | 'awaiting_approval' | 'awaiting_verification'
  client_request_id: string
  sale?: {
    id: number
    reference: string
    receipt: Receipt
    approval: SaleApproval
    verification_status?: 'pending' | 'verified' | 'rejected'
    receipt_path?: string | null
  }
  message?: string
}

export interface HeldSale {
  reference: string
  customer_id?: number | null
  customer_name?: string | null
  items_count: number
  subtotal: number
  total: number
  held_until: string | null
  created_at: string | null
  updated_at: string | null
}

export const posApi = {
  searchProducts: (params: {
    q?: string
    category?: string
    department_id?: number
    page?: number
    per_page?: number
  }) => http.get<Paginated<SellableProduct>>('/pos/search', { params }),

  lookupBarcode: (barcode: string) =>
    http.get<ApiEnvelope<SellableProduct>>(`/pos/barcode/${encodeURIComponent(barcode)}`),

  uploadReceipt: (saleId: number, file: File) => {
    const form = new FormData()
    form.append('receipt', file)
    return http.post<ApiEnvelope<{ receipt_path: string }>>(`/pos/sales/${saleId}/receipt`, form)
  },

  getCart: (reference?: string) =>
    http.get<ApiEnvelope<CartResponse>>('/pos/cart', {
      params: reference ? { reference } : undefined,
    }),

  addItem: (input: AddItemInput, reference?: string) =>
    http.post<ApiEnvelope<CartResponse>>('/pos/cart/items', {
      ...input,
      reference,
    }),

  updateItem: (input: UpdateItemInput, reference?: string) =>
    http.put<ApiEnvelope<CartResponse>>(`/pos/cart/items/${input.line_id}`, {
      quantity: input.quantity,
      product_unit_id: input.product_unit_id,
      reference,
    }),

  removeItem: (lineId: number, reference?: string) =>
    http.delete<ApiEnvelope<CartResponse>>(`/pos/cart/items/${lineId}`, {
      params: reference ? { reference } : undefined,
    }),

  setCustomer: (customerId: number | null, reference?: string) =>
    http.post<ApiEnvelope<CartResponse>>('/pos/cart/customer', {
      customer_id: customerId,
      reference,
    }),

  initializeSale: (payload: CartPayload) =>
    http.post<ApiEnvelope<CartResponse>>('/pos/sales/initialize', payload),

  charge: (payment: PaymentInput & CartPayload) =>
    http.post<ApiEnvelope<SaleResult>>('/pos/sales/charge', payment),

  getReceipt: (reference: string) =>
    http.get<ApiEnvelope<Receipt>>(`/pos/receipts/${encodeURIComponent(reference)}`),

  payments: (params?: {
    sale_id?: number
    status?: string
    method?: string
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<SalePaymentRecord>>('/pos/payments', { params }),

  payment: (id: number) =>
    http.get<ApiEnvelope<SalePaymentRecord>>(`/pos/payments/${id}`),

  salePayments: (saleId: number, params?: { status?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<SalePaymentRecord>>(`/pos/sales/${saleId}/payments`, { params }),

  saleReceipts: (saleId: number, params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<SaleReceiptRecord>>(`/pos/sales/${saleId}/receipts`, { params }),

  saleReceipt: (id: number) =>
    http.get<ApiEnvelope<SaleReceiptRecord>>(`/pos/sale-receipts/${id}`),

  holdSale: (payload: CartPayload) =>
    http.post<ApiEnvelope<{ reference: string; held_until: string | null }>>(
      '/pos/sales/hold',
      payload,
    ),

  resumeSale: (reference: string) =>
    http.post<ApiEnvelope<CartResponse>>('/pos/sales/resume', { reference }),

  getHeldSales: () =>
    http.get<ApiEnvelope<{ carts: HeldSale[] }>>('/pos/sales/held'),
}