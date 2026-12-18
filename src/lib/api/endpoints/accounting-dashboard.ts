import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface AccountingDashboard {
  as_of: string
  cash_and_bank: number
  receivables: number
  payables: number
  income_mtd: number
  expenses_mtd: number
  net_income_mtd: number
  budget: {
    total_budget: number
    total_actual: number
    utilisation_pct: number | null
  }
  close: {
    status: string
    checks_completed: number
    checks_total: number
  }
  journals: {
    posted: number
    reversed: number
    last_entry_date: string | null
  }
  trend: Array<{ month: string; income: number; expenses: number }>
  income_breakdown: Array<{ label: string; value: number }>
  expense_breakdown: Array<{ label: string; value: number }>
}

export const accountingDashboardApi = {
  get: (asOf?: string) =>
    http.get<ApiEnvelope<AccountingDashboard>>('/accounting/dashboard', { params: { as_of: asOf } }),
}
