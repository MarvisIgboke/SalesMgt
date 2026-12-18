import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface BankAccount {
  id: number
  code: string
  name: string
  account_number?: string | null
  branch_id: number | null
  chart_account_id: number
  chart_account_code?: string | null
  opening_balance: number
  status: 'active' | 'inactive'
  system_balance?: number
  statement_balance?: number
}

export interface BankStatementLine {
  id: number
  account_id: number
  account_code?: string | null
  date: string
  description: string
  reference?: string | null
  amount: number
  status: 'unmatched' | 'matched'
  journal_line_id?: number | null
  matched_reference?: string | null
  created_at?: string | null
}

export interface BankSummary {
  account: BankAccount
  as_of: string
  system_balance: number
  statement_balance: number
  variance: number
  matched_count: number
  unmatched_count: number
  unmatched_lines: BankStatementLine[]
}

export interface BankReconciliationRecord {
  id: number
  account_id: number
  account_code?: string | null
  account_name?: string | null
  date: string
  statement_balance: number
  system_balance: number
  variance: number
  matched_count: number
  unmatched_count: number
  notes?: string | null
  reconciled_by_name?: string | null
  created_at?: string | null
}

export const bankReconciliationApi = {
  accounts: () => http.get<ApiEnvelope<BankAccount[]>>('/bank-reconciliation/accounts'),

  createAccount: (input: {
    code: string
    name: string
    account_number?: string
    chart_account_id?: number
    branch_id?: number
    opening_balance?: number
  }) => http.post<ApiEnvelope<BankAccount>>('/bank-reconciliation/accounts', input),

  updateAccount: (id: number, input: Partial<{
    name: string
    account_number: string | null
    status: 'active' | 'inactive'
  }>) => http.put<ApiEnvelope<BankAccount>>(`/bank-reconciliation/accounts/${id}`, input),

  statementLines: (params?: {
    account_id?: number
    status?: string
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<BankStatementLine>>('/bank-reconciliation/statement-lines', { params }),

  addLine: (accountId: number, input: { date?: string; description: string; reference?: string; amount: number }) =>
    http.post<ApiEnvelope<BankStatementLine>>(`/bank-reconciliation/accounts/${accountId}/lines`, input),

  importCsv: (accountId: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return http.post<ApiEnvelope<{ imported: number; skipped: number; errors: string[] }>>(
      `/bank-reconciliation/accounts/${accountId}/import`,
      form,
    )
  },

  match: (lineId: number) =>
    http.post<ApiEnvelope<BankStatementLine>>(`/bank-reconciliation/lines/${lineId}/match`),

  unmatch: (lineId: number) =>
    http.post<ApiEnvelope<BankStatementLine>>(`/bank-reconciliation/lines/${lineId}/unmatch`),

  summary: (accountId: number, asOf?: string) =>
    http.get<ApiEnvelope<BankSummary>>(`/bank-reconciliation/accounts/${accountId}/summary`, {
      params: { as_of: asOf || undefined },
    }),

  reconcile: (accountId: number, input: { date?: string; notes?: string }) =>
    http.post<ApiEnvelope<BankReconciliationRecord>>(`/bank-reconciliation/accounts/${accountId}/reconcile`, input),

  reconciliations: (params?: {
    account_id?: number
    from?: string
    to?: string
    page?: number
    per_page?: number
  }) => http.get<Paginated<BankReconciliationRecord>>('/bank-reconciliation/reconciliations', { params }),
}
