import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface StaffPaymentRecord {
  id: string
  key: string
  kind: 'POS payment' | 'Customer receipt'
  reference: string
  sale_reference?: string | null
  sale_id?: number | null
  customer_name?: string | null
  method: string
  source: string
  amount: number
  currency: string
  status: string
  bank_reference?: string | null
  cash_received?: number | null
  change_due: number
  notes?: string | null
  receipt_id?: number | null
  receipt_reference?: string | null
  recorded_by?: string | null
  created_at?: string | null
  confirmed_at?: string | null
}

export interface StaffPaymentsSummary {
  total_payments: number
  total_received: number
  cash_received: number
  digital_received: number
  receipts_documented: number
  change_due: number
}

export interface StaffPaymentsFilters {
  from?: string
  to?: string
  method?: string
  status?: string
}

export const staffPaymentsApi = {
  list: (staffId: number, params?: StaffPaymentsFilters) =>
    http.get<ApiEnvelope<StaffPaymentRecord[]>>(`/staff/${staffId}/payments`, { params }),
  summary: (staffId: number, params?: StaffPaymentsFilters) =>
    http.get<ApiEnvelope<StaffPaymentsSummary>>(`/staff/${staffId}/payments/summary`, { params }),
}
