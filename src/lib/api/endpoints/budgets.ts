import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface BudgetReportRow {
  account_id: number
  code: string
  account: string
  type: 'income' | 'expense'
  budget: number
  actual: number
  variance: number
  variance_pct: number | null
  favourable: boolean | null
  has_budget: boolean
  budget_id: number | null
  notes?: string | null
}

export interface BudgetReport {
  period: string
  period_end: string
  rows: BudgetReportRow[]
  total_budget: number
  total_actual: number
  total_variance: number
  favourable_count: number
  unfavourable_count: number
}

export interface SavedBudget {
  id: number
  period: string
  account_id: number
  account_code?: string | null
  account_name?: string | null
  account_type?: string | null
  amount: number
  notes?: string | null
}

export const budgetApi = {
  report: (period?: string) =>
    http.get<ApiEnvelope<BudgetReport>>('/budgets', { params: { period } }),

  periods: () => http.get<ApiEnvelope<string[]>>('/budgets/periods'),

  save: (input: { period: string; account_id: number; amount: number; notes?: string }) =>
    http.post<ApiEnvelope<SavedBudget>>('/budgets', input),

  remove: (id: number) => http.delete<ApiEnvelope<null>>(`/budgets/${id}`),
}
