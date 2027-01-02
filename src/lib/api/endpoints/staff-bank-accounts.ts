import { http } from '../client'
import type { ApiEnvelope } from '../types'

export type StaffBankAccountStatus = 'pending_verification' | 'active' | 'inactive' | 'rejected'

export interface StaffBankAccount {
  id: number
  user_id: number
  staff_name?: string | null
  account_name: string
  account_number: string
  bank_name: string
  bank_code?: string | null
  branch_name?: string | null
  swift_code?: string | null
  is_primary: boolean
  status: StaffBankAccountStatus
  verified_by?: number | null
  verified_by_name?: string | null
  verified_at?: string | null
  verification_note?: string | null
  created_by_name?: string | null
  created_at?: string | null
}

export interface BankInstructionRow {
  user_id: number
  staff_name: string
  department: string
  role: string
  salary: number
  deduction: number
  bonus: number
  payable: number
  account_name?: string | null
  account_number?: string | null
  bank_name?: string | null
  bank_account_id?: number | null
  reason?: string
}

export interface BankPaymentInstruction {
  month: string
  month_label: string
  reference: string
  payroll_reference: string
  generated_at: string
  business: { name?: string; address?: string; email?: string; phone?: string }
  rows: BankInstructionRow[]
  exceptions: BankInstructionRow[]
  totals: {
    staff_count: number
    exception_count: number
    salary: number
    deduction: number
    bonus: number
    payable: number
  }
}

export interface BankInstructionExport {
  id: number
  reference: string
  month: string
  payroll_run_id?: number | null
  generated_by_name?: string | null
  row_count: number
  exception_count: number
  total_payable: number
  created_at?: string | null
}

export interface StaffBankAccountInput {
  user_id: number
  account_name: string
  account_number: string
  bank_name: string
  bank_code?: string
  branch_name?: string
  swift_code?: string
  is_primary?: boolean
}

export const staffBankAccountsApi = {
  list: (params?: { user_id?: number; status?: string }) =>
    http.get<ApiEnvelope<StaffBankAccount[]>>('/staff-bank-accounts', { params }),

  create: (input: StaffBankAccountInput) =>
    http.post<ApiEnvelope<StaffBankAccount>>('/staff-bank-accounts', input),

  update: (id: number, input: Omit<StaffBankAccountInput, 'user_id'>) =>
    http.put<ApiEnvelope<StaffBankAccount>>(`/staff-bank-accounts/${id}`, input),

  verify: (id: number, note?: string) =>
    http.post<ApiEnvelope<StaffBankAccount>>(`/staff-bank-accounts/${id}/verify`, { note }),

  reject: (id: number, reason?: string) =>
    http.post<ApiEnvelope<StaffBankAccount>>(`/staff-bank-accounts/${id}/reject`, { reason }),

  deactivate: (id: number) =>
    http.post<ApiEnvelope<StaffBankAccount>>(`/staff-bank-accounts/${id}/deactivate`, {}),

  instruction: (month: string) =>
    http.get<ApiEnvelope<BankPaymentInstruction>>('/staff-bank-accounts/instruction', { params: { month } }),

  instructionExcel: (month: string) =>
    http.get<Blob>('/staff-bank-accounts/instruction.xlsx', { params: { month }, responseType: 'blob' }),

  exports: () => http.get<ApiEnvelope<BankInstructionExport[]>>('/staff-bank-accounts/exports'),
}
