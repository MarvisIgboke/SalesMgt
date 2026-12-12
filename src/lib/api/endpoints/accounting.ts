import { http } from '../client'
import type { ApiEnvelope, Paginated, PaginationMeta } from '../types'

export interface Income {
  id: number
  reference: string
  branch_id: number | null
  branch_name?: string | null
  category_id: number | null
  category?: string | null
  source: string
  source_reference?: string | null
  description: string
  amount: number
  receipt_path?: string | null
  income_date: string
  status: string
  recorded_by_name?: string | null
  approved_by_name?: string | null
  approved_at?: string | null
  created_at?: string | null
}

export interface IncomeCategory {
  id: number
  name: string
  code?: string | null
  description?: string | null
  is_active: boolean
}

export interface IncomeInput {
  income_category_id: number
  description: string
  amount: number
  income_date?: string
  branch_id?: number
  receipt?: File | null
}

export interface AccountingSummary {
  income: number
  expense: number
  net_profit: number
  margin_pct: number
  salaries: number
  entries: number
  by_category: Array<{
    category: string
    income: number
    expense: number
    net: number
  }>
  monthly: Array<{ month: string; income: number; expense: number; net: number }>
}

export interface AccountingEntry {
  id: number
  entry_date: string
  direction: 'credit' | 'debit'
  account_type: string
  category?: string | null
  reference: string
  amount: number
  source_type: string
  source_id: number
  created_by_name?: string | null
  created_at?: string | null
}

export interface SalaryRow {
  staff_id: number
  name: string
  email: string
  monthly_salary: number
  status: 'paid' | 'pending'
}

export interface SalaryRegister {
  month: string
  staff: SalaryRow[]
  total: number
  paid_total: number
}

export const accountingApi = {
  incomes: (params?: {
    page?: number
    per_page?: number
    status?: string
    branch_id?: number
    category_id?: number
    from?: string
    to?: string
    search?: string
  }) =>
    http.get<
      Paginated<Income> & {
        meta: PaginationMeta & {
          summary?: {
            pending: number
            posted: number
            rejected: number
            sales_income: number
          }
        }
      }
    >('/incomes', { params }),

  createIncome: (input: IncomeInput | FormData) => http.post<ApiEnvelope<Income>>('/incomes', input),

  decideIncome: (id: number, decision: 'approved' | 'rejected', notes?: string) =>
    http.post<ApiEnvelope<Income>>(`/incomes/${id}/decide`, { decision, notes }),

  incomeCategories: () => http.get<ApiEnvelope<IncomeCategory[]>>('/income-categories'),

  createIncomeCategory: (input: { name: string; code?: string; description?: string }) =>
    http.post<ApiEnvelope<IncomeCategory>>('/income-categories', input),

  summary: (params?: { from?: string; to?: string; branch_id?: number }) =>
    http.get<ApiEnvelope<AccountingSummary>>('/accounting/summary', { params }),

  ledger: (params?: {
    page?: number
    per_page?: number
    from?: string
    to?: string
    branch_id?: number
    direction?: string
    category?: string
  }) => http.get<Paginated<AccountingEntry>>('/accounting/ledger', { params }),

  salaries: (params?: { month?: string }) =>
    http.get<ApiEnvelope<SalaryRegister>>('/accounting/salaries', { params }),

  createSalary: (input: { staff_id: number; salary_month: string; branch_id?: number }) =>
    http.post<ApiEnvelope<{ id: number; reference: string }>>('/accounting/salaries', input),
}
