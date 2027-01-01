import { http } from '../client'
import type { ApiEnvelope, Paginated } from '../types'
import type { EngagementDocument } from './staff'

export interface HrEmployee {
  id: number
  user_id: number
  name?: string | null
  email?: string | null
  phone?: string | null
  avatar_url?: string | null
  position?: string | null
  department_id?: number | null
  salary: number
  is_active: boolean
  employee_code: string | null
  job_title: string | null
  employment_type: string
  hire_date: string | null
  date_of_birth: string | null
  age: number | null
  sex: string | null
  marital_status: string | null
  nationality: string | null
  address: string | null
  city: string | null
  state: string | null
  postal_code: string | null
  emergency_contact_name: string | null
  emergency_contact_phone: string | null
  next_of_kin_name: string | null
  next_of_kin_relationship: string | null
  notes: string | null
  documents?: HrDocument[]
  leave_balances?: HrLeaveBalance[]
  recent_attendance?: HrAttendance[]
}

export interface HrDocument {
  id: number
  user_id: number
  name: string
  type: string | null
  path: string
  uploaded_at?: string | null
}

export interface HrLeaveBalance {
  id: number
  user_id: number
  leave_type_id: number
  leave_type?: string | null
  code?: string | null
  year: number
  opening: number
  used: number
  remaining: number
}

export interface HrAttendance {
  id: number
  user_id: number
  user_name?: string | null
  date: string
  check_in: string | null
  check_out: string | null
  hours: number
  is_late: boolean
  is_early_out?: boolean
  late_minutes?: number
  early_out_minutes?: number
  time_plan_id?: number | null
  time_plan_name?: string | null
  expected_hours?: number | null
  hours_variance?: number | null
  note?: string | null
  check_in_location?: { lat: number; lng: number } | null
  check_out_location?: { lat: number; lng: number } | null
  check_in_photo?: string | null
  check_out_photo?: string | null
  recorded_by?: number | null
}

export interface HrLeaveType {
  id: number
  name: string
  code: string
  annual_days: number
  allowance_amount: number
  is_paid: boolean
  is_active: boolean
  requests_count?: number | null
}

export type HrLeaveTypeInput = Pick<HrLeaveType, 'name' | 'code' | 'annual_days' | 'allowance_amount' | 'is_paid' | 'is_active'>

export interface HrLeaveSummary {
  total_active_leave: number
  total_pending_leave_requests: number
  total_approved_leave: number
  total_rejected_leave_request: number
}

export interface HrLeaveRequest {
  id: number
  user_id: number
  user_name?: string | null
  leave_type_id: number
  leave_type?: string | null
  is_paid?: boolean
  from_date: string
  to_date: string
  days: number
  allowance_amount?: number | null
  reason?: string | null
  documents?: EngagementDocument[]
  status: string
  approved_by_name?: string | null
  decided_at?: string | null
  decision_note?: string | null
  created_at?: string | null
}

export interface HrPayrollSummary {
  total_salary_paid: number
  total_bonus: number
  total_deductions: number
  total_salary_count: number
}

export interface StaffSalaryAdjustment {
  id: number
  user_id: number
  user_name?: string | null
  month: string
  type: 'bonus' | 'deduction'
  label: string
  amount: number
  note?: string | null
  status?: 'pending' | 'approved' | 'rejected'
  approved_at?: string | null
  source_type?: string | null
  source_id?: number | null
  created_at?: string | null
}

export interface HrPayrollRun {
  id: number
  reference: string
  month: string
  status: string
  generated_by_name?: string | null
  total_gross: number
  total_deductions: number
  total_net: number
  notes?: string | null
  staff_count: number
  lines?: HrPayrollLine[]
  created_at?: string | null
}

export interface HrPayrollLine {
  id: number
  run_id: number
  user_id: number
  employee_name?: string | null
  position?: string | null
  basic: number
  working_days: number
  days_present: number
  paid_leave_days: number
  unpaid_leave_days: number
  overtime_hours: number
  overtime_rate: number
  overtime_amount: number
  bonus: number
  deductions: Array<{ label: string; amount: number }>
  total_deductions: number
  net: number
}

export interface HrPayslip {
  document_name: string
  reference: string
  business_name?: string | null
  business_address?: string | null
  business_phone?: string | null
  business_email?: string | null
  employee: { name?: string; employee_code?: string; position?: string; department?: string }
  month?: string | null
  working_days: number
  days_present: number
  paid_leave_days: number
  unpaid_leave_days: number
  earnings: Array<{ label: string; amount: number }>
  deductions: Array<{ label: string; amount: number }>
  gross: number
  total_deductions: number
  net: number
}

export interface AttendanceInput {
  user_id?: number
  date?: string
  time?: string
  note?: string
  latitude?: number
  longitude?: number
  photo?: File | null
}

function toAttendanceBody(input?: AttendanceInput): unknown {
  if (!input) return {}
  const { photo, ...rest } = input
  if (!photo) return rest
  const body = new FormData()
  Object.entries(rest).forEach(([key, value]) => {
    if (value !== undefined && value !== null) body.append(key, String(value))
  })
  body.append('photo', photo)
  return body
}

export const hrApi = {
  overview: () => http.get<ApiEnvelope<{
    employees: number
    leave_types: number
    pending_leave: number
    attendance_today: number
    payroll_runs: number
  }>>('/hr/overview'),

  employees: (params?: { search?: string; department_id?: number; is_active?: boolean; page?: number; per_page?: number }) =>
    http.get<Paginated<HrEmployee>>('/hr/employees', { params }),

  employee: (id: number) => http.get<ApiEnvelope<HrEmployee>>(`/hr/employees/${id}`),

  updateProfile: (id: number, input: Partial<HrEmployee>) =>
    http.put<ApiEnvelope<HrEmployee>>(`/hr/employees/${id}/profile`, input),

  uploadDocument: (id: number, input: { name: string; type?: string; file: File }) => {
    const body = new FormData()
    body.append('name', input.name)
    if (input.type) body.append('type', input.type)
    body.append('file', input.file)
    return http.post<ApiEnvelope<HrDocument>>(`/hr/employees/${id}/documents`, body)
  },

  deleteDocument: (id: number) => http.delete<ApiEnvelope<null>>(`/hr/documents/${id}`),

  attendance: (params?: { user_id?: number; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<HrAttendance>>('/hr/attendance', { params }),

  attendanceSummary: (params?: { user_id?: number; from?: string; to?: string }) =>
    http.get<ApiEnvelope<{
      total_records: number
      total_duty_hours: number
      total_late_clock_in: number
      total_early_clock_out: number
    }>>('/hr/attendance/summary', { params }),

  checkIn: (input?: AttendanceInput) =>
    http.post<ApiEnvelope<HrAttendance>>('/hr/attendance/check-in', toAttendanceBody(input)),

  checkOut: (input?: AttendanceInput) =>
    http.post<ApiEnvelope<HrAttendance>>('/hr/attendance/check-out', toAttendanceBody(input)),

  leaveTypes: (params?: { all?: boolean }) => http.get<ApiEnvelope<HrLeaveType[]>>('/hr/leave-types', { params }),

  createLeaveType: (input: HrLeaveTypeInput) => http.post<ApiEnvelope<HrLeaveType>>('/hr/leave-types', input),
  updateLeaveType: (id: number, input: HrLeaveTypeInput) => http.put<ApiEnvelope<HrLeaveType>>(`/hr/leave-types/${id}`, input),
  deleteLeaveType: (id: number) => http.delete<ApiEnvelope<null>>(`/hr/leave-types/${id}`),

  seedBalances: (year?: number) => http.post<ApiEnvelope<{ seeded: number }>>('/hr/leave/seed-balances', {}, { params: { year } }),

  leaveRequests: (params?: { user_id?: number; status?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<HrLeaveRequest>>('/hr/leave-requests', { params }),

  leaveSummary: (params?: { user_id?: number; status?: string; from?: string; to?: string }) =>
    http.get<ApiEnvelope<HrLeaveSummary>>('/hr/leave-requests/summary', { params }),

  requestLeave: (input: { hr_leave_type_id: number; from_date: string; to_date: string; reason?: string; allowance_amount?: number; documents?: File[] }) => {
    const form = new FormData()
    form.append('hr_leave_type_id', String(input.hr_leave_type_id))
    form.append('from_date', input.from_date)
    form.append('to_date', input.to_date)
    if (input.reason) form.append('reason', input.reason)
    if (input.allowance_amount !== undefined) form.append('allowance_amount', String(input.allowance_amount))
    input.documents?.forEach((file) => form.append('documents[]', file))
    return http.post<ApiEnvelope<HrLeaveRequest>>('/hr/leave-requests', form)
  },

  approveLeave: (id: number, note?: string) => http.post<ApiEnvelope<HrLeaveRequest>>(`/hr/leave-requests/${id}/approve`, { note }),

  rejectLeave: (id: number, note?: string) => http.post<ApiEnvelope<HrLeaveRequest>>(`/hr/leave-requests/${id}/reject`, { note }),

  payrollRuns: (params?: { month?: string; from?: string; to?: string; page?: number; per_page?: number }) =>
    http.get<Paginated<HrPayrollRun>>('/hr/payroll/runs', { params }),

  payrollSummary: (params?: { user_id?: number; month?: string; from?: string; to?: string }) =>
    http.get<ApiEnvelope<HrPayrollSummary>>('/hr/payroll/summary', { params }),

  salaryAdjustments: (params?: { user_id?: number; month?: string }) =>
    http.get<ApiEnvelope<StaffSalaryAdjustment[]>>('/hr/salary-adjustments', { params }),

  createSalaryAdjustment: (input: {
    user_id: number; month: string; type: 'bonus' | 'deduction'; label: string; amount: number; note?: string
  }) => http.post<ApiEnvelope<StaffSalaryAdjustment>>('/hr/salary-adjustments', input),

  deleteSalaryAdjustment: (id: number) => http.delete<ApiEnvelope<null>>(`/hr/salary-adjustments/${id}`),

  approveSalaryAdjustment: (id: number) => http.post<ApiEnvelope<StaffSalaryAdjustment>>(`/hr/salary-adjustments/${id}/approve`, {}),
  rejectSalaryAdjustment: (id: number, note?: string) => http.post<ApiEnvelope<StaffSalaryAdjustment>>(`/hr/salary-adjustments/${id}/reject`, { note }),

  generatePayroll: (input: {
    month: string
    notes?: string
    lines?: Array<{ user_id: number; overtime_hours?: number; bonus?: number; deductions?: Array<{ label: string; amount: number }> }>
  }) => http.post<ApiEnvelope<HrPayrollRun>>('/hr/payroll/runs', input),

  payrollRun: (id: number) => http.get<ApiEnvelope<HrPayrollRun>>(`/hr/payroll/runs/${id}`),

  verifyPayroll: (id: number) => http.post<ApiEnvelope<HrPayrollRun>>(`/hr/payroll/runs/${id}/verify`),

  approvePayroll: (id: number) => http.post<ApiEnvelope<HrPayrollRun>>(`/hr/payroll/runs/${id}/approve`),

  payslip: (lineId: number) => http.get<ApiEnvelope<HrPayslip>>(`/hr/payroll/payslips/${lineId}`),

  employeePayslip: (userId: number, month?: string) =>
    http.get<ApiEnvelope<HrPayslip>>(`/hr/payroll/employees/${userId}/payslip`, { params: { month } }),
}
