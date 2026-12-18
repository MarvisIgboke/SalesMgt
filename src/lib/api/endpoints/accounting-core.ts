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

export interface BalanceSheetLine {
  account_id: number
  code: string
  name: string
  type: string
  balance: number
}

export interface BalanceSheet {
  as_of: string | null
  assets: BalanceSheetLine[]
  liabilities: BalanceSheetLine[]
  equity: BalanceSheetLine[]
  retained_earnings: number
  total_assets: number
  total_liabilities: number
  total_equity: number
  net_income: number
  balanced: boolean
}

export interface PeriodSnapshot {
  captured_at: string
  through: string
  total_debit: number
  total_credit: number
  trial_balance_balanced: boolean
  total_assets: number
  total_liabilities: number
  total_equity: number
  balance_sheet_balanced: boolean
  journal_entries: number
}

export interface AccountingPeriod {
  id: number | null
  period: string
  label: string
  status: 'open' | 'closed'
  closed_by_name?: string | null
  closed_at?: string | null
  notes?: string | null
  snapshot?: PeriodSnapshot | null
}

export interface AccountingPeriodCheck {
  id: number
  code: string
  title: string
  description?: string | null
  is_mandatory: boolean
  status: 'pending' | 'completed'
  completed_by_name?: string | null
  completed_at?: string | null
  notes?: string | null
  requires_bank_reconciliation?: boolean
  bank_reconciliation_satisfied?: boolean
}

export interface AccountingPeriodEvent {
  id: number
  period: string
  event: string
  actor_name?: string | null
  notes?: string | null
  metadata?: Record<string, unknown> | null
  created_at?: string | null
}

export interface ProfitAndLoss {
  period_from: string | null
  period_to: string | null
  income: BalanceSheetLine[]
  expenses: BalanceSheetLine[]
  total_income: number
  total_expenses: number
  net_income: number
}

export interface GeneralLedgerAccount {
  account_id: number
  code: string
  name: string
  type: string
  rows: AccountLedger['rows']
  total_debit: number
  total_credit: number
  closing_balance: number
}

export interface GeneralLedger {
  period_from: string | null
  period_to: string | null
  accounts: GeneralLedgerAccount[]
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

  balanceSheet: (params?: { as_of?: string }) =>
    http.get<ApiEnvelope<BalanceSheet>>('/journal/balance-sheet', { params }),

  periods: () => http.get<ApiEnvelope<AccountingPeriod[]>>('/accounting-periods'),

  closePeriod: (period: string, notes?: string) =>
    http.post<ApiEnvelope<AccountingPeriod>>('/accounting-periods/close', { period, notes }),

  reopenPeriod: (period: string, reason?: string) =>
    http.post<ApiEnvelope<AccountingPeriod>>('/accounting-periods/reopen', { period, reason }),

  checklist: (period: string) =>
    http.get<ApiEnvelope<AccountingPeriodCheck[]>>('/accounting-periods/checklist', { params: { period } }),

  completeCheck: (period: string, code: string, notes?: string) =>
    http.post<ApiEnvelope<AccountingPeriodCheck>>('/accounting-periods/checks/complete', { period, code, notes }),

  reopenCheck: (period: string, code: string) =>
    http.post<ApiEnvelope<AccountingPeriodCheck>>('/accounting-periods/checks/reopen', { period, code }),

  completeAllChecks: (period: string) =>
    http.post<ApiEnvelope<AccountingPeriodCheck[]>>('/accounting-periods/checks/complete-all', { period }),

  events: (period: string) =>
    http.get<ApiEnvelope<AccountingPeriodEvent[]>>('/accounting-periods/events', { params: { period } }),

  profitAndLoss: (params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<ProfitAndLoss>>('/journal/profit-and-loss', { params }),

  generalLedger: (params?: { from?: string; to?: string }) =>
    http.get<ApiEnvelope<GeneralLedger>>('/journal/general-ledger', { params }),
}
