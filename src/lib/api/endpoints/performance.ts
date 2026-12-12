import { http } from '../client'
import type { ApiEnvelope } from '../types'

export interface PerformanceRank {
  rank: number
  id: number | null
  name: string
  revenue: number
  share_pct: number
  [key: string]: unknown
}

export interface PerformanceReport {
  period: { from: string; to: string; label: string }
  scope: { branch: string; department: string; staff: string }
  summary: {
    gross_sales: number
    orders: number
    units_sold: number
    average_basket: number
    discounts: number
    refunds: number
  }
  products: PerformanceRank[]
  departments: PerformanceRank[]
  staff: PerformanceRank[]
  branches: PerformanceRank[]
  trend: Array<{ date: string; value: number; orders: number }>
  generated_at: string
}

export const performanceApi = {
  get: (params?: {
    period?: 'today' | 'yesterday' | 'week' | 'month' | 'custom'
    from?: string
    to?: string
    branch_id?: number
    department_id?: number
    user_id?: number
  }) => http.get<ApiEnvelope<PerformanceReport>>('/performance', { params }),
}
