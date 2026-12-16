import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface Account {
  id: number
  code: string
  name: string
  type: 'asset' | 'liability' | 'equity' | 'income' | 'expense'
  parent_id: number | null
  parent_name?: string | null
  is_active: boolean
  is_system: boolean
  description?: string | null
}

export interface JournalLine {
  id: number
  journal_entry_id: number
  account_id: number
  account_code?: string | null
  account_name?: string | null
  account_type?: string | null
  debit: number
  credit: number
  description?: string | null
}

export interface JournalEntry {
  id: number
  reference: string
  entry_date: string
  description?: string | null
  source_type?: string | null
  source_id?: number | null
  status: string
  reversal_of?: number | null
  created_by_name?: string | null
  total_debit: number
  total_credit: number
  lines?: JournalLine[]
  created_at?: string | null
}

export interface TrialBalanceRow {
  account_id: number
  code: string
  account: string
  type: string
  debit: number
  credit: number
}

export interface TrialBalance {
  period_from: string | null
  period_to: string | null
  rows: TrialBalanceRow[]
  total_debit: number
  total_credit: number
  balanced: boolean
}

export interface AccountLedger {
  account: Account
  rows: Array<{
    id: number
    date: string
    reference: string
    description: string | null
    debit: number
    credit: number
    balance: number
  }>
  total_debit: number
  total_credit: number
  closing_balance: number
}

export const accountingCoreApi = {
  accounts: (params?: { type?: string; is_active?: boolean }) =>
    http.get<ApiEnvelope<Account[]>>('/accounts', { params }),

  createAccount: (input: { code: string; name: string; type: string; parent_id?: number; description?: string }) =>
    http.post<ApiEnvelope<Account>>('/accounts', input),

  updateAccount: (id: number, input: Partial<{ name: string; description: string; is_active: boolean }>) =>
    http.put<ApiEnvelope<Account>>(`/accounts/${id}`, input),

  entries: (params?: { from?: string; to?: string; status?: string; account_id?: number; page?: number; per_page?: number }) =>
    http.get<Paginated<JournalEntry>>('/journal', { params }),

  post: (input: {
    entry_date?: string
    description?: string
    branch_id?: number
    lines: Array<{ account_id: number; debit?: number; credit?: number; description?: string }>
  }) => http.post<ApiEnvelope<JournalEntry>>('/journal', input),

  get: (id: number) => http.get<ApiEnvelope<JournalEntry>>(`/journal/${id}`),

  reverse: (id: number, description?: string) =>
    http.post<ApiEnvelope<JournalEntry>>(`/journal/${id}/reverse`, { description }),

  trialBalance: (params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<TrialBalance>>('/journal/trial-balance', { params }),

  accountLedger: (accountId: number, params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<AccountLedger>>(`/journal/accounts/${accountId}/ledger`, { params }),
}
