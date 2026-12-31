import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Download, FileImage, LogIn, LogOut, MapPin, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import { hrApi, type HrPayrollLine } from '@/lib/api/endpoints/hr'
import { attendanceTimePlanApi } from '@/lib/api/endpoints/attendance-time-plans'
import { captureGps } from '@/lib/gps'
import { downloadPayslipImage, downloadPayslipPdf } from '@/features/hr/payslip-document'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

export function AttendanceManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null)
  const attendance = useQuery({ queryKey: ['hr', 'attendance', 'all'], queryFn: () => hrApi.attendance({ per_page: 100 }) })
  const myPlan = useQuery({ queryKey: ['attendance', 'time-plans', 'mine'], queryFn: () => attendanceTimePlanApi.myPlan() })
  const plan = myPlan.data?.data.plan ?? null
  const todayIso = new Date().getDay() || 7
  const isOffDay = plan !== null && !plan.workdays.includes(todayIso)
  const dayNames = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  const clockIn = useMutation({
    mutationFn: async () => {
      const position = await captureGps(); setCoords(position)
      return hrApi.checkIn({ latitude: position.latitude, longitude: position.longitude })
    },
    onSuccess: () => { toast.success('Clocked in at branch GPS'); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'Could not clock in'),
  })
  const clockOut = useMutation({
    mutationFn: async () => {
      const position = await captureGps(); setCoords(position)
      return hrApi.checkOut({ latitude: position.latitude, longitude: position.longitude })
    },
    onSuccess: () => { toast.success('Clocked out at branch GPS'); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError || err instanceof Error ? err.message : 'Could not clock out'),
  })
  const rows = attendance.data?.data ?? []
  return (
    <StaffPageShell
      title="Attendance Management"
      description="GPS-verified clock-in / clock-out records pinned to each staff member's branch coordinates."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {coords && <span className="inline-flex items-center gap-1 font-mono text-[10px] text-success"><MapPin className="h-3 w-3" /> {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}</span>}
          {plan && (
            <span className="font-mono text-[10px] text-muted-foreground">
              IN {plan.clock_in_from}–{plan.clock_in_to} · OUT {plan.clock_out_from}–{plan.clock_out_to}
            </span>
          )}
          <Button size="sm" disabled={clockIn.isPending || isOffDay} title={plan ? `Allowed ${plan.clock_in_from}–${plan.clock_in_to}` : undefined} onClick={() => clockIn.mutate()}><LogIn className="h-3.5 w-3.5" /> Clock in</Button>
          <Button size="sm" variant="outline" disabled={clockOut.isPending || isOffDay} title={plan ? `Allowed ${plan.clock_out_from}–${plan.clock_out_to}` : undefined} onClick={() => clockOut.mutate()}><LogOut className="h-3.5 w-3.5" /> Clock out</Button>
        </div>
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          {plan && (
            <div className="rounded-2xl border border-border/70 bg-surface-elevated px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Your active Time Plan</span>
                  <p className="mt-0.5 text-sm font-semibold">
                    {plan.name}
                    {!myPlan.data?.data.is_assigned && <Badge variant="outline" className="ml-2">Business default</Badge>}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 font-mono text-[10px] text-muted-foreground">
                  <span>Duty {formatNumber(plan.duty_hours)}h</span>
                  <span>· {plan.workdays.map((d) => dayNames[d] ?? d).join(' ')}</span>
                  <span>· Late after {plan.late_after}</span>
                  <span>· Early out before {plan.early_out_before}</span>
                </div>
              </div>
              {isOffDay && <p className="mt-2 text-xs text-warning">Today is an off day under this duty cycle; clock-in and clock-out are disabled.</p>}
            </div>
          )}
          <StaffDataPanel
            title="Attendance Records"
            subtitle={`${formatNumber(rows.length)} records · total ${formatNumber(rows.reduce((s, r) => s + Number(r.hours ?? 0), 0))} hours`}
            rows={rows}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.user_name ?? '—' },
              { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
              { key: 'plan', label: 'Time Plan', render: (r) => r.time_plan_name ?? '—' },
              { key: 'in', label: 'Check in', render: (r) => r.check_in ?? '—' },
              { key: 'out', label: 'Check out', render: (r) => r.check_out ?? '—' },
              { key: 'hours', label: 'Hours', align: 'right', render: (r) => `${formatNumber(r.hours)}h` },
              { key: 'expected', label: 'Expected / Variance', align: 'right', render: (r) => r.expected_hours == null ? '—' : (
                <span className="font-mono text-xs">
                  {formatNumber(r.expected_hours)}h
                  {r.hours_variance != null && <span className={r.hours_variance < 0 ? 'ml-1 text-warning' : 'ml-1 text-muted-foreground'}>({r.hours_variance > 0 ? '+' : ''}{formatNumber(r.hours_variance)})</span>}
                </span>
              ) },
              { key: 'status', label: 'Status', render: (r) => (
                <div className="flex flex-wrap gap-1">
                  {r.is_late && <Badge variant="destructive">Late{r.late_minutes ? ` ${r.late_minutes}m` : ''}</Badge>}
                  {r.is_early_out && <Badge variant="warning">Early out{r.early_out_minutes ? ` ${r.early_out_minutes}m` : ''}</Badge>}
                  {!r.is_late && !r.is_early_out && <Badge variant="success">On time</Badge>}
                </div>
              ) },
              { key: 'gps', label: 'GPS', render: (r) => r.check_in_location ? `${Number(r.check_in_location.lat).toFixed(4)}, ${Number(r.check_in_location.lng).toFixed(4)}` : '—' },
            ]}
            cardTitle={(r) => r.user_name ?? 'Staff'}
            cardSubtitle={(r) => `${formatDate(r.date)}${r.time_plan_name ? ` · ${r.time_plan_name}` : ''}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{formatNumber(r.hours)}h</span>}
            cardFields={(r) => [
              { label: 'Check in', value: r.check_in ?? '—' },
              { label: 'Check out', value: r.check_out ?? '—' },
              { label: 'Expected hours', value: r.expected_hours == null ? '—' : `${formatNumber(r.expected_hours)}h` },
              { label: 'Variance', value: r.hours_variance == null ? '—' : `${r.hours_variance > 0 ? '+' : ''}${formatNumber(r.hours_variance)}h` },
              { label: 'Status', value: [r.is_late ? `Late ${r.late_minutes ?? 0}m` : '', r.is_early_out ? `Early out ${r.early_out_minutes ?? 0}m` : ''].filter(Boolean).join(' · ') || 'On time' },
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={attendance.isLoading}
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function LeaveManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const navigate = useNavigate()
  const [typeId, setTypeId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('')

  const requests = useQuery({ queryKey: ['hr', 'leave-requests'], queryFn: () => hrApi.leaveRequests({ per_page: 100 }) })
  const types = useQuery({ queryKey: ['hr', 'leave-types'], queryFn: () => hrApi.leaveTypes() })

  const requestLeave = useMutation({
    mutationFn: () => hrApi.requestLeave({ hr_leave_type_id: Number(typeId), from_date: from, to_date: to, reason: reason || undefined }),
    onSuccess: () => { toast.success('Leave request submitted'); setTypeId(''); setFrom(''); setTo(''); setReason(''); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit leave'),
  })
  const approve = useMutation({
    mutationFn: (id: number) => hrApi.approveLeave(id),
    onSuccess: () => { toast.success('Leave approved'); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not approve leave'),
  })
  const reject = useMutation({
    mutationFn: (id: number) => hrApi.rejectLeave(id),
    onSuccess: () => { toast.success('Leave rejected'); void queryClient.invalidateQueries({ queryKey: ['hr'] }) },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject leave'),
  })
  const rows = requests.data?.data ?? []
  return (
    <StaffPageShell
      title="Leave Management"
      description="Leave requests, balances and approvals."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Leave type</span>
              <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">Select type</option>
                {(types.data?.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">From</span><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs" /></div>
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">To</span><input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs" /></div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Reason</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional reason" className="h-9 rounded-lg border border-input bg-background px-3 text-xs" /></div>
            <Button size="sm" disabled={!typeId || !from || !to || requestLeave.isPending} onClick={() => requestLeave.mutate()}><Plus className="h-3.5 w-3.5" /> Request leave</Button>
          </div>

          <StaffDataPanel
            title="Leave Requests"
            subtitle={`${formatNumber(rows.length)} requests · ${formatNumber(rows.filter((r) => r.status === 'pending').length)} pending`}
            rows={rows}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.user_name ?? '—' },
              { key: 'type', label: 'Type', render: (r) => r.leave_type ?? '—' },
              { key: 'period', label: 'Period', render: (r) => `${formatDate(r.from_date)} → ${formatDate(r.to_date)}` },
              { key: 'days', label: 'Days', align: 'right', render: (r) => formatNumber(r.days) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => r.status === 'pending' ? (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>Approve</Button>
                  <Button variant="ghost" size="sm" disabled={reject.isPending} onClick={() => reject.mutate(r.id)}>Reject</Button>
                </div>
              ) : '—' },
            ]}
            cardTitle={(r) => r.user_name ?? 'Staff'}
            cardSubtitle={(r) => `${r.leave_type ?? 'Leave'} · ${formatDate(r.from_date)} → ${formatDate(r.to_date)}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            cardFields={(r) => [{ label: 'Days', value: formatNumber(r.days) }, { label: 'Reason', value: r.reason ?? '—' }]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/${r.user_id}`)}>Profile</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={requests.isLoading}
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function SalaryManagementPage() {
  const analytics = useStaffAnalytics()
  const navigate = useNavigate()
  const runs = analytics.payroll.data?.data ?? []
  const runDetails = useQueries({
    queries: runs.map((run) => ({ queryKey: ['hr', 'payroll', 'run', run.id], queryFn: () => hrApi.payrollRun(run.id) })),
  })
  const lines = runDetails.flatMap((q) => q.data?.data.lines ?? []) as HrPayrollLine[]

  const exportPayslip = async (lineId: number) => {
    try {
      const slip = await hrApi.payslip(lineId)
      downloadPayslipPdf(slip.data)
      toast.success('Payslip PDF downloaded')
    } catch { toast.error('Could not export payslip') }
  }
  const exportPayslipImage = async (lineId: number) => {
    try {
      const slip = await hrApi.payslip(lineId)
      await downloadPayslipImage(slip.data)
      toast.success('Payslip image downloaded')
    } catch { toast.error('Could not export payslip image') }
  }

  return (
    <StaffPageShell
      title="Salary Management"
      description="Payroll runs, basic pay, overtime, bonuses, deductions and printable payslips."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <StaffDataPanel
            title="Payroll Runs"
            subtitle={`${formatNumber(runs.length)} runs · net ${formatCurrency(runs.reduce((s, r) => s + Number(r.total_net ?? 0), 0))}`}
            rows={runs}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'month', label: 'Month', render: (r) => r.month ?? '—' },
              { key: 'staff', label: 'Staff', align: 'right', render: (r) => formatNumber(r.staff_count) },
              { key: 'gross', label: 'Gross', align: 'right', render: (r) => formatCurrency(r.total_gross) },
              { key: 'deductions', label: 'Deductions', align: 'right', render: (r) => formatCurrency(r.total_deductions) },
              { key: 'net', label: 'Net', align: 'right', render: (r) => <span className="font-bold text-primary">{formatCurrency(r.total_net)}</span> },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => r.month ?? undefined}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-primary">{formatCurrency(r.total_net)}</span>}
            cardFields={(r) => [
              { label: 'Gross', value: formatCurrency(r.total_gross) },
              { label: 'Deductions', value: formatCurrency(r.total_deductions) },
              { label: 'Staff', value: formatNumber(r.staff_count) },
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={analytics.payroll.isLoading}
          />

          <StaffDataPanel
            title="Payslips, Bonus & Deductions"
            subtitle="Per-staff earnings and deduction breakdown"
            rows={lines}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.employee_name ?? '—' },
              { key: 'basic', label: 'Basic', align: 'right', render: (r) => formatCurrency(r.basic) },
              { key: 'bonus', label: 'Bonus', align: 'right', render: (r) => <span className="text-success">{formatCurrency(r.bonus)}</span> },
              { key: 'deductions', label: 'Deductions', align: 'right', render: (r) => <span className="text-destructive">-{formatCurrency(r.total_deductions)}</span> },
              { key: 'net', label: 'Net pay', align: 'right', render: (r) => <span className="font-bold text-primary">{formatCurrency(r.net)}</span> },
              { key: 'actions', label: 'Payslip', align: 'right', render: (r) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => void exportPayslip(r.id)}><Download className="h-3.5 w-3.5" /> PDF</Button>
                  <Button variant="ghost" size="sm" onClick={() => void exportPayslipImage(r.id)}><FileImage className="h-3.5 w-3.5" /> Image</Button>
                </div>
              ) },
            ]}
            cardTitle={(r) => r.employee_name ?? 'Staff'}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-primary">{formatCurrency(r.net)}</span>}
            cardFields={(r) => [
              { label: 'Basic', value: formatCurrency(r.basic) },
              { label: 'Bonus', value: formatCurrency(r.bonus), tone: 'text-success' },
              { label: 'Deductions', value: r.deductions.map((d) => `${d.label}: ${formatCurrency(d.amount)}`).join(', ') || '—', tone: 'text-destructive' },
            ]}
            cardActions={(r) => (
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/${r.user_id}`)}>Profile</Button>
                <Button variant="ghost" size="sm" onClick={() => void exportPayslip(r.id)}>Payslip</Button>
              </div>
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={runDetails.some((q) => q.isLoading)}
            emptyTitle="No payslips yet"
          />
        </>
      )}
    </StaffPageShell>
  )
}
