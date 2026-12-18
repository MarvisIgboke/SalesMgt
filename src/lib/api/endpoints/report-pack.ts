import { http } from '../client'
import type { ApiEnvelope } from '../types'
import type { TrialBalance, BalanceSheet, ProfitAndLoss, AccountingPeriod, AccountingPeriodCheck } from './accounting-core'
import type { BudgetReport } from './budgets'
import type { BankSummary } from './bank-reconciliation'
import type { DepreciationRow } from './fixed-assets'

export interface ReportPack {
  period: string
  period_end: string
  generated_at: string
  trial_balance: TrialBalance
  balance_sheet: BalanceSheet
  profit_and_loss: ProfitAndLoss
  budget: BudgetReport
  bank_reconciliations: BankSummary[]
  depreciation: DepreciationRow[]
  close: AccountingPeriod | null
  checklist: AccountingPeriodCheck[]
}

export const reportPackApi = {
  get: (period?: string) =>
    http.get<ApiEnvelope<ReportPack>>('/accounting/report-pack', { params: { period } }),
}
