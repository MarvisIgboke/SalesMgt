import { useQuery } from '@tanstack/react-query'
import { salesApi } from '@/lib/api/endpoints/sales'
import { shiftApi } from '@/lib/api/endpoints/shifts'
import { hrApi } from '@/lib/api/endpoints/hr'
import type { StaffRibbonData } from './staff-ribbon-stats'

const APPROVED = ['completed', 'verified', 'partially_refunded']

/** Shared Sales · Shifts · Hours · Payroll ribbon analytics for the Staff module. */
export function useStaffAnalytics() {
  const sales = useQuery({ queryKey: ['staff-analytics', 'sales'], queryFn: () => salesApi.list({ per_page: 100 }) })
  const shifts = useQuery({ queryKey: ['staff-analytics', 'shifts'], queryFn: () => shiftApi.history({ per_page: 100 }) })
  const attendance = useQuery({ queryKey: ['staff-analytics', 'attendance'], queryFn: () => hrApi.attendance({ per_page: 100 }) })
  const payroll = useQuery({ queryKey: ['staff-analytics', 'payroll'], queryFn: () => hrApi.payrollRuns({ per_page: 50 }) })

  const ribbon: StaffRibbonData = {
    sales: (sales.data?.data ?? []).filter((r) => APPROVED.includes(r.status)).reduce((s, r) => s + Number(r.total ?? 0), 0),
    shifts: (shifts.data?.data ?? []).length,
    hours: (attendance.data?.data ?? []).reduce((s, r) => s + Number(r.hours ?? 0), 0),
    payroll: (payroll.data?.data ?? []).reduce((s, r) => s + Number(r.total_net ?? 0), 0),
  }

  return {
    ribbon,
    loading: sales.isLoading || shifts.isLoading || attendance.isLoading || payroll.isLoading,
    sales, shifts, attendance, payroll,
  }
}
