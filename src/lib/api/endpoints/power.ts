import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'

export interface PowerSource {
  id: number
  name: string
  code: string | null
  type: 'mains' | 'generator' | 'inverter' | 'solar' | 'other'
  description: string | null
  branch_id: number | null
  branch_name?: string | null
  hourly_cost: number
  is_active: boolean
  sort_order: number
}

export interface PowerLog {
  id: number
  power_source_id: number
  source_name?: string | null
  branch_id: number | null
  started_at: string
  stopped_at: string | null
  started_by?: number | null
  stopped_by?: number | null
  started_by_name?: string | null
  stopped_by_name?: string | null
  start_note?: string | null
  stop_note?: string | null
  status: 'running' | 'completed' | 'cancelled'
  duration_minutes: number
  elapsed_minutes: number
}

export interface PowerDailyRow {
  id: number
  date: string
  power_source_id: number
  source_name?: string | null
  source_type?: string | null
  branch_id: number | null
  branch_name?: string | null
  total_on_minutes: number
  total_off_minutes: number
  sessions: number
  longest_on_minutes: number
  estimated_cost: number
}

export interface PowerInterval {
  id: number
  from: string
  to: string
  minutes: number
  status: 'running' | 'completed' | 'cancelled'
}

export interface PowerToday {
  date: string
  cards: Array<{
    source: PowerSource
    is_on: boolean
    log: PowerLog | null
    on_minutes_today: number
    estimated_cost_today: number
    intervals: PowerInterval[]
  }>
  total_on_minutes: number
  estimated_cost: number
  gaps: Array<{ from: string; to: string; minutes: number }>
}

export const powerApi = {
  sources: () => http.get<ApiEnvelope<PowerSource[]>>('/power/sources'),

  createSource: (input: {
    name: string
    code?: string
    type?: string
    description?: string
    hourly_cost?: number
    branch_id?: number
    is_active?: boolean
    sort_order?: number
  }) => http.post<ApiEnvelope<PowerSource>>('/power/sources', input),

  updateSource: (id: number, input: Partial<PowerSource>) =>
    http.put<ApiEnvelope<PowerSource>>(`/power/sources/${id}`, input),

  deleteSource: (id: number) =>
    http.delete<ApiEnvelope<null>>(`/power/sources/${id}`),

  start: (input: { power_source_id: number; started_at?: string; start_note?: string }) =>
    http.post<ApiEnvelope<PowerLog>>('/power/logs/start', input),

  stop: (id: number, input: { stopped_at?: string; stop_note?: string }) =>
    http.post<ApiEnvelope<PowerLog>>(`/power/logs/${id}/stop`, input),

  correct: (id: number, input: Partial<{ started_at: string; stopped_at: string; start_note: string; stop_note: string }>) =>
    http.put<ApiEnvelope<PowerLog>>(`/power/logs/${id}`, input),

  cancel: (id: number, reason?: string) => http.post<ApiEnvelope<PowerLog>>(`/power/logs/${id}/cancel`, { reason }),

  logs: (params?: { page?: number; per_page?: number; date?: string; power_source_id?: number }) =>
    http.get<Paginated<PowerLog>>('/power/logs', { params }),

  today: () => http.get<ApiEnvelope<PowerToday>>('/power/today'),

  daily: (params?: { from?: string; to?: string; power_source_id?: number }) =>
    http.get<ApiEnvelope<PowerDailyRow[]>>('/power/daily', { params }),

  export: (params?: { from?: string; to?: string; power_source_id?: number }) =>
    http.get<Blob>('/power/daily/export', { params, responseType: 'blob' }),
}
