import { http } from '@/lib/api/client'
import type { ApiEnvelope } from '@/lib/api/types'

export interface AttendanceTimePlan {
  id: number
  name: string
  description: string | null
  workdays: number[]
  duty_hours: number
  clock_in_from: string
  clock_in_to: string
  clock_out_from: string
  clock_out_to: string
  late_after: string
  early_out_before: string
  is_default: boolean
  is_active: boolean
  assigned_staff_count?: number
}

export interface StaffTimePlanAssignment {
  user_id: number
  name: string
  email: string
  department?: string | null
  assigned_plan_id: number | null
  assigned_plan_name: string | null
  effective_plan_id: number | null
  effective_plan_name: string | null
  is_inherited_default: boolean
  assigned_at: string | null
}

export interface TimePlanAssignmentHistory {
  id: number
  user_id: number
  user_name?: string | null
  time_plan_id: number | null
  time_plan_name: string
  previous_plan_name?: string | null
  assigned_by_name?: string | null
  note?: string | null
  created_at?: string | null
}

export interface AttendanceTimePlansData {
  plans: AttendanceTimePlan[]
  assignments: StaffTimePlanAssignment[]
  history: TimePlanAssignmentHistory[]
}

export interface MyTimePlanData {
  is_assigned: boolean
  plan: AttendanceTimePlan | null
}

export type AttendanceTimePlanInput = Omit<AttendanceTimePlan, 'id' | 'is_default' | 'assigned_staff_count'> & {
  is_default?: boolean
}

export const attendanceTimePlanApi = {
  index: () => http.get<ApiEnvelope<AttendanceTimePlansData>>('/attendance/time-plans'),
  myPlan: () => http.get<ApiEnvelope<MyTimePlanData>>('/attendance/time-plans/mine'),
  create: (input: AttendanceTimePlanInput) => http.post<ApiEnvelope<AttendanceTimePlan>>('/attendance/time-plans', input),
  update: (id: number, input: AttendanceTimePlanInput) => http.put<ApiEnvelope<AttendanceTimePlan>>(`/attendance/time-plans/${id}`, input),
  toggle: (id: number) => http.post<ApiEnvelope<AttendanceTimePlan>>(`/attendance/time-plans/${id}/toggle`),
  setDefault: (id: number) => http.post<ApiEnvelope<AttendanceTimePlan>>(`/attendance/time-plans/${id}/default`),
  assign: (userId: number, timePlanId: number | null, note?: string) =>
    http.post<ApiEnvelope<null>>('/attendance/time-plans/assign', { user_id: userId, time_plan_id: timePlanId, note }),
  history: (userId?: number) =>
    http.get<ApiEnvelope<TimePlanAssignmentHistory[]>>('/attendance/time-plans/history', {
      params: userId ? { user_id: userId } : undefined,
    }),
}
