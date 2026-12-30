import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface VirtualLedgerLine {
  source_type: 'ledger' | 'manual'
  source_id?: number | null
  date: string
  type: string
  reference: string | null
  description: string
  debit: number
  credit: number
  balance_after: number
}

export interface VirtualLedgerInputLine {
  source_type: 'ledger' | 'manual'
  source_id?: number | null
  date?: string
  type?: string
  reference?: string | null
  description?: string
  debit: number
  credit: number
}

export interface CustomerVirtualLedger {
  id: number
  reference: string
  title: string | null
  notes: string | null
  customer_id: number
  customer_name: string | null
  customer_account_code: string | null
  customer_tier: string | null
  customer_phone: string | null
  customer_address: string | null
  branch_id: number | null
  branch_name: string | null
  opening_balance: number
  total_debit: number
  total_credit: number
  closing_balance: number
  balance_type: 'deposit' | 'receivable' | 'settled'
  lines: VirtualLedgerLine[]
  created_by_name: string | null
  created_at: string | null
}

export interface VirtualLedgerDocumentMeta {
  business_name?: string | null
  business_address?: string | null
  business_phone?: string | null
  business_email?: string | null
  currency?: string
  logo_url?: string
}

export const customerVirtualLedgerApi = {
  list: (params?: { customer_id?: number; from?: string; to?: string; search?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<CustomerVirtualLedger>>('/customer-virtual-ledgers', { params }),

  get: (id: number) =>
    http.get<ApiEnvelope<CustomerVirtualLedger>>(`/customer-virtual-ledgers/${id}`),

  create: (input: {
    customer_id: number
    title?: string
    notes?: string
    lines: VirtualLedgerInputLine[]
  }) => http.post<ApiEnvelope<CustomerVirtualLedger>>('/customer-virtual-ledgers', input),

  remove: (id: number) =>
    http.delete<ApiEnvelope<null>>(`/customer-virtual-ledgers/${id}`),
}
