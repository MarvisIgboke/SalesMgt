import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface Expense {
  id: number
  reference: string
  description: string
  amount: number
  receipt_path?: string | null
  category?: string | null
  branch_id: number
  branch_name: string
  status: 'pending' | 'approved' | 'rejected' | 'awaiting_approval'
  submitted_by: string
  approved_by?: string | null
  created_at: string
}

export interface ExpenseInput {
  description: string
  amount: number
  category?: string
  branch_id?: number
  date?: string
  staff_id?: number
  salary_month?: string
  receipt?: File | null
}

export interface ExpenseCategory {
  id: number
  name: string
}

export interface ExpenseCategoryInput {
  name: string
}

export interface CategoryTotal {
  category: string
  total: number
}

export interface CategoryCount {
  category: string
  count: number
}

export interface ExpenseSummary {
  total: number
  by_category: CategoryTotal[]
  pending_count: number
  pending_value: number
  period: {
    submitted_count: number
    submitted_value: number
    approved_count: number
    approved_value: number
    rejected_count: number
    rejected_value: number
  }
  status_counts: {
    all: number
    pending: number
    approved: number
    rejected: number
    awaiting_approval: number
  }
  category_counts: CategoryCount[]
  business_id?: number
}

export const expensesApi = {
  dashboard: (params?: { branch_id?: number; period?: string }) =>
    http.get<ApiEnvelope<ExpenseSummary>>('/expenses/dashboard', { params }),

  list: (params?: {
    page?: number
    per_page?: number
    status?: string
    category?: string
    search?: string
    branch_id?: number
  }) => http.get<Paginated<Expense>>('/expenses', { params }),

  create: (input: ExpenseInput | FormData) => http.post<ApiEnvelope<Expense>>('/expenses', input),

  categories: () => http.get<ApiEnvelope<ExpenseCategory[]>>('/expenses/categories'),

  createCategory: (input: ExpenseCategoryInput) =>
    http.post<ApiEnvelope<ExpenseCategory>>('/expenses/categories', input),

  approvals: (params?: { page?: number; per_page?: number }) =>
    http.get<Paginated<Expense>>('/expenses/approvals', { params }),

  decide: (id: number, decision: 'approved' | 'rejected', notes?: string) =>
    http.post<ApiEnvelope<Expense>>(`/expenses/${id}/decision`, { decision, notes }),
}