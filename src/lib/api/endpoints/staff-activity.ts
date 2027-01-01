import { http } from '../client'
import type { ApiEnvelope } from '../types'
import type { SaleListItem } from './sales'
import type { SaleSessionSummary, Shift } from './shifts'

export interface StaffActivityFilters {
  from?: string
  to?: string
  user_id?: number
}

export interface StaffActivitySummary {
  total_sales_amount: number
  total_sales_count: number
  total_shifts: number
  total_sale_sessions: number
}

export const staffActivityApi = {
  summary: (params?: StaffActivityFilters) =>
    http.get<ApiEnvelope<StaffActivitySummary>>('/staff/activity/summary', { params }),
  sales: (params?: StaffActivityFilters) =>
    http.get<ApiEnvelope<SaleListItem[]>>('/staff/activity/sales', { params }),
  shifts: (params?: StaffActivityFilters) =>
    http.get<ApiEnvelope<Shift[]>>('/staff/activity/shifts', { params }),
  sessions: (params?: StaffActivityFilters) =>
    http.get<ApiEnvelope<SaleSessionSummary[]>>('/staff/activity/sessions', { params }),
}
