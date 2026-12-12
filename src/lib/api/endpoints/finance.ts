import { http } from '../client'
import type { ApiEnvelope, Paginated, PaginationMeta } from '../types'

export interface FinanceQueueItem {
  id: number
  sale_reference: string
  customer_name?: string | null
  amount: number
  payment_method: string
  bank_reference?: string | null
  match_result?: {
    status: 'matched' | 'partial' | 'unmatched'
    confidence?: number
  } | null
  branch_name: string
  sales_rep: string
  created_at: string
  status: string
  kind?: string | null
  reason?: string | null
  notes?: string | null
  decided_at?: string | null
  subject_type?: string
  subject_id?: number
  requested_by_name?: string | null
  old_values?: Record<string, unknown>
  new_values?: Record<string, unknown>
  subject?: {
    reference?: string
    total?: number
    status?: string
    verification_status?: string
    customer?: string | null
    branch?: string | null
    description?: string | null
    receipt_path?: string | null
  } | null
}

export interface FinanceApprovalSummary {
  pending_count: number
  pending_amount: number
  approved_count: number
  rejected_count: number
  overdue_count: number
  oldest_pending_at: string | null
  cleared_today_count: number
  cleared_today_amount: number
  rejected_today_count: number
  rejected_today_amount: number
}

export type FinanceApprovalPage = Paginated<FinanceQueueItem> & {
  meta: PaginationMeta & { summary?: FinanceApprovalSummary }
}

export interface ApprovalAction {
  id: number
  decision: 'approved' | 'rejected'
  notes?: string
}

export const financeApi = {
  approvalsQueue: (params?: { page?: number; per_page?: number; status?: string }) =>
    http.get<FinanceApprovalPage & { meta: PaginationMeta & { mode?: string } }>(
      '/finance/requests',
      { params },
    ),

  approve: (id: number, decision: 'approved' | 'rejected', notes?: string) =>
    http.post<ApiEnvelope<FinanceQueueItem>>(`/finance/requests/${id}/decide`, {
      decision,
      notes,
    }),

  updateMode: (mode: 'full_gate' | 'verification_only') =>
    http.put<ApiEnvelope<{ mode: 'full_gate' | 'verification_only' }>>('/finance/settings', { mode }),

  reconciliation: (params?: { page?: number; per_page?: number; status?: string }) =>
    http.get<Paginated<unknown>>('/finance/reconciliation', { params }),

  receivables: () =>
    http.get<ApiEnvelope<{ total: number; outstanding: number; overdue: number }>>(
      '/finance/receivables-summary',
    ),

  payables: () =>
    http.get<ApiEnvelope<{ total: number; outstanding: number; overdue: number }>>(
      '/finance/payables-summary',
    ),
}

export const settingsApi = {
  get: () => http.get<ApiEnvelope<Record<string, unknown>>>('/settings'),

  update: (input: Record<string, unknown>) =>
    http.put<ApiEnvelope<Record<string, unknown>>>('/settings', input),

  preferences: () => http.get<ApiEnvelope<Record<string, unknown>>>('/settings/preferences'),
}