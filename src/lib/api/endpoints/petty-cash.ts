import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface PettyCashAccount {
  id: number
  code: string
  name: string
  branch_id: number | null
  custodian_id: number | null
  custodian_name?: string | null
  opening_balance: number
  float_limit: number | null
  status: 'active' | 'inactive'
  balance?: number
}

export interface PettyCashTransaction {
  id: number
  reference: string
  account_id: number
  account_code?: string | null
  account_name?: string | null
  type: 'topup' | 'disbursement'
  date: string
  amount: number
  category?: string | null
  payee?: string | null
  description?: string | null
  receipt_path?: string | null
  created_by_name?: string | null
  created_at?: string | null
  balance?: number
}

export interface PettyCashReconciliation {
  id: number
  account_id: number
  account_code?: string | null
  account_name?: string | null
  date: string
  counted_amount: number
  system_amount: number
  variance: number
  notes?: string | null
  reconciled_by_name?: string | null
  created_at?: string | null
}

export interface PettyCashStatement {
  account: PettyCashAccount
  from: string | null
  to: string | null
  rows: PettyCashTransaction[]
  opening_balance: number
  total_topups: number
  total_spend: number
  closing_balance: number
}

export const pettyCashApi = {
  accounts: () => http.get<ApiEnvelope<PettyCashAccount[]>>('/petty-cash/accounts'),

  createAccount: (input: {
    code: string
    name: string
    branch_id?: number
    custodian_id?: number
    opening_balance?: number
    float_limit?: number
  }) => http.post<ApiEnvelope<PettyCashAccount>>('/petty-cash/accounts', input),

  updateAccount: (id: number, input: Partial<{
    name: string
    custodian_id: number | null
    float_limit: number | null
    status: 'active' | 'inactive'
  }>) => http.put<ApiEnvelope<PettyCashAccount>>(`/petty-cash/accounts/${id}`, input),

  transactions: (params?: {
    account_id?: number
    type?: string
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<PettyCashTransaction>>('/petty-cash/transactions', { params }),

  topUp: (accountId: number, input: { amount: number; date?: string; description?: string }) =>
    http.post<ApiEnvelope<PettyCashTransaction>>(`/petty-cash/accounts/${accountId}/topup`, input),

  disburse: (accountId: number, input: {
    amount: number
    date?: string
    category?: string
    payee?: string
    description?: string
    receipt?: File
  }) => {
    const form = new FormData()
    form.append('amount', String(input.amount))
    if (input.date) form.append('date', input.date)
    if (input.category) form.append('category', input.category)
    if (input.payee) form.append('payee', input.payee)
    if (input.description) form.append('description', input.description)
    if (input.receipt) form.append('receipt', input.receipt)
    return http.post<ApiEnvelope<PettyCashTransaction>>(`/petty-cash/accounts/${accountId}/disburse`, form)
  },

  reconcile: (accountId: number, input: { counted_amount: number; date?: string; notes?: string }) =>
    http.post<ApiEnvelope<PettyCashReconciliation>>(`/petty-cash/accounts/${accountId}/reconcile`, input),

  reconciliations: (params?: {
    account_id?: number
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<PettyCashReconciliation>>('/petty-cash/reconciliations', { params }),

  statement: (accountId: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<PettyCashStatement>>(`/petty-cash/accounts/${accountId}/statement`, { params }),
}
