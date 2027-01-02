import { useState } from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CalendarCheck2, CheckCircle2, ClipboardCheck, Clock3, Clock4, Download, FileImage, FileSpreadsheet, FileText, Landmark, LogIn, LogOut, MapPin, Plus, Printer, X, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CardActions } from '@/components/common/card-actions'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { Pagination } from '@/components/common/pagination'
import { usePagedRows } from '@/features/staff/use-paged-rows'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import { hrApi, type HrPayrollLine } from '@/lib/api/endpoints/hr'
import { attendanceTimePlanApi } from '@/lib/api/endpoints/attendance-time-plans'
import { exportAttendanceExcel, exportAttendancePdf, printAttendanceRecords } from '@/features/attendance/attendance-export'
import { exportLeaveExcel, exportLeavePdf, printLeaveRecords } from '@/features/leave/leave-export'
import { EngagementDocumentList, EngagementDocumentPicker } from '@/features/staff/engagement-document-picker'
import { staffApi } from '@/lib/api/endpoints/staff'
import { usePermissions } from '@/lib/use-permissions'
import { captureGps } from '@/lib/gps'
import { downloadPayslipImage, downloadPayslipPdf } from '@/features/hr/payslip-document'
import { PayrollDetailsModal, PayslipDetailsModal, SalaryAdjustmentModal } from '@/features/hr/salary-modals'
import { BankPaymentInstructionPanel } from '@/features/staff/bank-payment-instruction'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

export function AttendanceManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const { can } = usePermissions()
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null)
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [staffFilter, setStaffFilter] = useState('')
  const params = { from: from || undefined, to: to || undefined, user_id: staffFilter ? Number(staffFilter) : undefined }
  const attendance = useQuery({
    queryKey: ['hr', 'attendance', 'all', from, to, staffFilter],
    queryFn: () => hrApi.attendance({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const summary = useQuery({
    queryKey: ['hr', 'attendance', 'summary', from, to, staffFilter],
    queryFn: () => hrApi.attendanceSummary(params),
    placeholderData: (prev) => prev,
  })
  const directory = useQuery({
    queryKey: ['staff', 'directory'],
    queryFn: () => staffApi.list({ per_page: 100 }),
    enabled: can('staff.view'),
  })
  const myPlan = useQuery({ queryKey: ['attendance', 'time-plans', 'mine'], queryFn: () => attendanceTimePlanApi.myPlan() })
  const plan = myPlan.data?.data.plan ?? null
  const todayIso = new Date().getDay() || 7
  const isOffDay = plan !== null && !plan.workdays.includes(todayIso)
  const dayNames = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  const stats = summary.data?.data
  const attendanceRibbon = [
    { label: 'Total Attendance Record', value: formatNumber(stats?.total_records ?? 0), hint: 'Records in selected range', icon: ClipboardCheck, tone: 'text-primary' },
    { label: 'Total Duty Hours', value: `${formatNumber(stats?.total_duty_hours ?? 0)}h`, hint: 'Hours logged in range', icon: Clock4, tone: 'text-info' },
    { label: 'Total Late Clock-IN', value: formatNumber(stats?.total_late_clock_in ?? 0), hint: 'Past late threshold', icon: AlertTriangle, tone: 'text-warning' },
    { label: 'Total Early Clock-OUT', value: formatNumber(stats?.total_early_clock_out ?? 0), hint: 'Before early-out threshold', icon: LogOut, tone: 'text-destructive' },
  ]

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
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const exportFilters = {
    from,
    to,
    staffName: staffFilter ? (directory.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff',
  }
  const exportSummary = {
    total_records: stats?.total_records ?? rows.length,
    total_duty_hours: stats?.total_duty_hours ?? 0,
    total_late_clock_in: stats?.total_late_clock_in ?? 0,
    total_early_clock_out: stats?.total_early_clock_out ?? 0,
  }
  return (
    <StaffPageShell
      title="Attendance Management"
      description="GPS-Verified Clock-In/Clock-Out"
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {attendanceRibbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 truncate font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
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
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printAttendanceRecords(rows, exportSummary, exportFilters) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportAttendancePdf(rows, exportSummary, exportFilters) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportAttendanceExcel(rows, exportSummary, exportFilters) },
          ]} />
        </div>
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            {can('staff.view') && (
              <div className="grid min-w-52 flex-1 gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff</span>
                <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {(directory.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d))
              setStaffFilter('')
            }}>This month</Button>
          </div>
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
            subtitle={`${formatNumber(stats?.total_records ?? rows.length)} records · total ${formatNumber(stats?.total_duty_hours ?? 0)} hours`}
            rows={pagedRows}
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
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="records" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>
  )
}

export function LeaveManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const navigate = useNavigate()
  const { can } = usePermissions()
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [staffFilter, setStaffFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [typeId, setTypeId] = useState('')
  const [reqFrom, setReqFrom] = useState('')
  const [reqTo, setReqTo] = useState('')
  const [reason, setReason] = useState('')
  const [allowance, setAllowance] = useState('0')
  const [docs, setDocs] = useState<File[]>([])

  const params = {
    from: from || undefined,
    to: to || undefined,
    user_id: staffFilter ? Number(staffFilter) : undefined,
    status: statusFilter || undefined,
  }
  const requests = useQuery({
    queryKey: ['hr', 'leave-requests', 'all', from, to, staffFilter, statusFilter],
    queryFn: () => hrApi.leaveRequests({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const summary = useQuery({
    queryKey: ['hr', 'leave-requests', 'summary', from, to, staffFilter, statusFilter],
    queryFn: () => hrApi.leaveSummary(params),
    placeholderData: (prev) => prev,
  })
  const types = useQuery({ queryKey: ['hr', 'leave-types'], queryFn: () => hrApi.leaveTypes() })
  const directory = useQuery({
    queryKey: ['staff', 'directory'],
    queryFn: () => staffApi.list({ per_page: 100 }),
    enabled: can('staff.view'),
  })

  const resetForm = () => { setTypeId(''); setReqFrom(''); setReqTo(''); setReason(''); setAllowance('0'); setDocs([]) }
  const selectedType = (types.data?.data ?? []).find((t) => String(t.id) === typeId)
  const selectLeaveType = (id: string) => {
    setTypeId(id)
    const match = (types.data?.data ?? []).find((t) => String(t.id) === id)
    setAllowance(String(match?.allowance_amount ?? 0))
  }
  const requestLeave = useMutation({
    mutationFn: () => hrApi.requestLeave({
      hr_leave_type_id: Number(typeId), from_date: reqFrom, to_date: reqTo,
      reason: reason || undefined,
      allowance_amount: allowance === '' ? undefined : Number(allowance),
      documents: docs,
    }),
    onSuccess: () => {
      toast.success('Leave request submitted')
      setModalOpen(false); resetForm()
      void queryClient.invalidateQueries({ queryKey: ['hr'] })
    },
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

  const stats = summary.data?.data
  const leaveRibbon = [
    { label: 'Total Active Leave', value: formatNumber(stats?.total_active_leave ?? 0), hint: 'Current ongoing leave', icon: CalendarCheck2, tone: 'text-info' },
    { label: 'Total Pending Leave Requests', value: formatNumber(stats?.total_pending_leave_requests ?? 0), hint: 'Awaiting approval', icon: Clock3, tone: 'text-warning' },
    { label: 'Total Approved Leave', value: formatNumber(stats?.total_approved_leave ?? 0), hint: 'Approved in selected range', icon: CheckCircle2, tone: 'text-success' },
    { label: 'Total Rejected Leave Request', value: formatNumber(stats?.total_rejected_leave_request ?? 0), hint: 'Rejected in selected range', icon: XCircle, tone: 'text-destructive' },
  ]
  const rows = requests.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const exportFilters = {
    from,
    to,
    staffName: staffFilter ? (directory.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff',
    status: statusFilter ? statusFilter[0].toUpperCase() + statusFilter.slice(1) : 'All',
  }
  const exportSummary = {
    total_active_leave: stats?.total_active_leave ?? 0,
    total_pending_leave_requests: stats?.total_pending_leave_requests ?? 0,
    total_approved_leave: stats?.total_approved_leave ?? 0,
    total_rejected_leave_request: stats?.total_rejected_leave_request ?? 0,
  }

  return (
    <>
    <StaffPageShell
      title="Leave Management"
      description="Leave requests, balances and approvals."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {leaveRibbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 truncate font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => { resetForm(); setModalOpen(true) }}><Plus className="h-3.5 w-3.5" /> New leave request</Button>
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printLeaveRecords(rows, exportSummary, exportFilters) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportLeavePdf(rows, exportSummary, exportFilters) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportLeaveExcel(rows, exportSummary, exportFilters) },
          ]} />
        </div>
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs" />
            </div>
            {can('staff.view') && (
              <div className="grid min-w-52 flex-1 gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff</span>
                <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {(directory.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d))
              setStaffFilter('')
              setStatusFilter('')
            }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Leave Requests"
            subtitle={`${formatNumber(stats?.total_approved_leave ?? rows.length)} approved · ${formatNumber(stats?.total_pending_leave_requests ?? 0)} pending in range`}
            rows={pagedRows}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => r.user_name ?? '—' },
              { key: 'type', label: 'Type', render: (r) => r.leave_type ?? '—' },
              { key: 'period', label: 'Period', render: (r) => `${formatDate(r.from_date)} → ${formatDate(r.to_date)}` },
              { key: 'days', label: 'Days', align: 'right', render: (r) => formatNumber(r.days) },
              { key: 'allowance', label: 'Allowance', align: 'right', render: (r) => formatCurrency(r.allowance_amount ?? 0) },
              { key: 'reason', label: 'Reason', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.reason ?? ''}>{r.reason || '—'}</span> },
              { key: 'documents', label: 'Documents', render: (r) => <EngagementDocumentList documents={r.documents} /> },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => r.status === 'pending' && can('hr.leave.approve') ? (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>Approve</Button>
                  <Button variant="ghost" size="sm" disabled={reject.isPending} onClick={() => reject.mutate(r.id)}>Reject</Button>
                </div>
              ) : '—' },
            ]}
            cardTitle={(r) => r.user_name ?? 'Staff'}
            cardSubtitle={(r) => `${r.leave_type ?? 'Leave'} · ${formatDate(r.from_date)} → ${formatDate(r.to_date)}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            cardFields={(r) => [
              { label: 'Days', value: formatNumber(r.days) },
              { label: 'Allowance', value: formatCurrency(r.allowance_amount ?? 0) },
              { label: 'Reason', value: r.reason ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            cardActions={(r) => (
              <div className="flex items-center gap-1">
                {r.status === 'pending' && can('hr.leave.approve') && (
                  <>
                    <Button variant="ghost" size="sm" disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>Approve</Button>
                    <Button variant="ghost" size="sm" disabled={reject.isPending} onClick={() => reject.mutate(r.id)}>Reject</Button>
                  </>
                )}
                <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/${r.user_id}`)}>Profile</Button>
              </div>
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={requests.isLoading}
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="requests" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); resetForm() } }}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader className="flex-row items-center justify-between">
            <div>
              <DialogTitle>New leave request</DialogTitle>
              <DialogDescription>Submit a leave request with optional supporting documents.</DialogDescription>
            </div>
            <button type="button" aria-label="Close" onClick={() => { setModalOpen(false); resetForm() }} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Leave type</span>
              <select value={typeId} onChange={(e) => selectLeaveType(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select type</option>
                {(types.data?.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.name} ({formatNumber(t.annual_days)} days)</option>)}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <span className="font-mono text-[9px] uppercase text-muted-foreground">From</span>
                <Input type="date" value={reqFrom} onChange={(e) => setReqFrom(e.target.value)} />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[9px] uppercase text-muted-foreground">To</span>
                <Input type="date" value={reqTo} onChange={(e) => setReqTo(e.target.value)} />
              </div>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Leave allowance amount (₦)</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={allowance}
                onChange={(e) => setAllowance(e.target.value)}
                placeholder="0.00"
              />
              {selectedType && (
                <p className="font-mono text-[9px] text-muted-foreground">
                  Default for {selectedType.name}: {formatCurrency(selectedType.allowance_amount)} — editable for this request
                </p>
              )}
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Reason</span>
              <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional reason" rows={3} />
            </div>
            <div className="grid gap-1.5">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Supporting documents</span>
              <EngagementDocumentPicker files={docs} onChange={setDocs} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => { setModalOpen(false); resetForm() }}>Cancel</Button>
              <Button size="sm" disabled={!typeId || !reqFrom || !reqTo || requestLeave.isPending} onClick={() => requestLeave.mutate()}>
                <Plus className="h-3.5 w-3.5" /> Request leave
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function SalaryManagementPage() {
  const analytics = useStaffAnalytics()
  const queryClient = useQueryClient()
  const { can } = usePermissions()
  const currentMonth = () => new Date().toISOString().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [staffFilter, setStaffFilter] = useState('')
  const [adjustmentOpen, setAdjustmentOpen] = useState(false)
  const [payrollModalOpen, setPayrollModalOpen] = useState(false)
  const [showBankInstruction, setShowBankInstruction] = useState(false)
  const [payrollMonth, setPayrollMonth] = useState(currentMonth)
  const [payrollNotes, setPayrollNotes] = useState('')
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null)
  const [selectedLineId, setSelectedLineId] = useState<number | null>(null)

  const params = {
    month: month || undefined,
    from: month ? undefined : from || undefined,
    to: month ? undefined : to || undefined,
    user_id: staffFilter ? Number(staffFilter) : undefined,
  }
  const summary = useQuery({
    queryKey: ['hr', 'payroll', 'summary', month, from, to, staffFilter],
    queryFn: () => hrApi.payrollSummary(params),
    placeholderData: (prev) => prev,
  })
  const runsQuery = useQuery({
    queryKey: ['hr', 'payroll', 'runs', month, from, to],
    queryFn: () => hrApi.payrollRuns({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const runs = runsQuery.data?.data ?? []
  const runPages = usePagedRows(runs)
  const runDetails = useQueries({
    queries: runs.map((run) => ({ queryKey: ['hr', 'payroll', 'run', run.id], queryFn: () => hrApi.payrollRun(run.id) })),
  })
  const lines = (runDetails.flatMap((q) => q.data?.data.lines ?? []) as HrPayrollLine[])
    .filter((l) => !staffFilter || l.user_id === Number(staffFilter))
  const linePages = usePagedRows(lines)
  const adjustmentsQuery = useQuery({
    queryKey: ['hr', 'salary-adjustments', month, staffFilter],
    queryFn: () => hrApi.salaryAdjustments({ month: month || undefined, user_id: params.user_id }),
  })
  const directory = useQuery({
    queryKey: ['staff', 'directory'],
    queryFn: () => staffApi.list({ per_page: 100 }),
    enabled: can('staff.view'),
  })
  const staffOptions = (directory.data?.data ?? []).map((m) => ({ id: m.id, name: m.name }))

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['hr'] })
  const generate = useMutation({
    mutationFn: () => hrApi.generatePayroll({ month: payrollMonth, notes: payrollNotes.trim() || undefined }),
    onSuccess: () => {
      toast.success('Payroll generated — verify and obtain finance approval before posting to accounting')
      setPayrollModalOpen(false); setPayrollNotes(''); reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate payroll'),
  })
  const removeAdjustment = useMutation({
    mutationFn: (id: number) => hrApi.deleteSalaryAdjustment(id),
    onSuccess: () => { toast.success('Salary adjustment removed'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not remove adjustment'),
  })
  const approveAdjustment = useMutation({
    mutationFn: (id: number) => hrApi.approveSalaryAdjustment(id),
    onSuccess: () => { toast.success('Adjustment approved by finance'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not approve adjustment'),
  })
  const rejectAdjustment = useMutation({
    mutationFn: (id: number) => hrApi.rejectSalaryAdjustment(id),
    onSuccess: () => { toast.success('Adjustment rejected'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject adjustment'),
  })
  const exportPayslip = async (lineId: number) => {
    try { downloadPayslipPdf((await hrApi.payslip(lineId)).data); toast.success('Payslip PDF downloaded') }
    catch { toast.error('Could not export payslip') }
  }
  const exportPayslipImage = async (lineId: number) => {
    try { await downloadPayslipImage((await hrApi.payslip(lineId)).data); toast.success('Payslip image downloaded') }
    catch { toast.error('Could not export payslip image') }
  }

  const stats = summary.data?.data
  const salaryRibbon = [
    { label: 'Total Salary Paid', value: formatCurrency(stats?.total_salary_paid ?? 0), hint: 'Net paid after finance approval', icon: CheckCircle2, tone: 'text-success' },
    { label: 'Total Bonus', value: formatCurrency(stats?.total_bonus ?? 0), hint: 'Bonuses in selected range', icon: Plus, tone: 'text-primary' },
    { label: 'Total Deductions', value: formatCurrency(stats?.total_deductions ?? 0), hint: 'Deductions in selected range', icon: XCircle, tone: 'text-destructive' },
    { label: 'Total Salary Count', value: formatNumber(stats?.total_salary_count ?? 0), hint: 'Payslips in selected range', icon: ClipboardCheck, tone: 'text-info' },
  ]
  const adjustments = adjustmentsQuery.data?.data ?? []
  const adjustmentPages = usePagedRows(adjustments)

  return (
    <>
    <StaffPageShell
      title="Salary Management"
      description="Payroll runs, bonuses, deductions and standard printable payslips."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {salaryRibbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 truncate font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {(can('hr.view') || can('finance.view')) && (
            <Button size="sm" variant="outline" onClick={() => setShowBankInstruction((v) => !v)}>
              <Landmark className="h-3.5 w-3.5" /> Bank instruction
            </Button>
          )}
          {can('hr.payroll.run') && (
            <Button size="sm" variant="outline" onClick={() => setAdjustmentOpen(true)}><Plus className="h-3.5 w-3.5" /> Bonus / Deduction</Button>
          )}
          {can('hr.payroll.run') && (
            <Button size="sm" onClick={() => { setPayrollMonth(month || currentMonth()); setPayrollModalOpen(true) }}>
              <Clock4 className="h-3.5 w-3.5" /> Run payroll
            </Button>
          )}
        </div>
      }
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Month</span>
              <Input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setFrom(''); setTo('') }} className="h-9 w-40 text-xs" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</span>
              <Input type="date" value={from} disabled={!!month} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40 text-xs disabled:opacity-50" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</span>
              <Input type="date" value={to} disabled={!!month} onChange={(e) => setTo(e.target.value)} className="h-9 w-40 text-xs disabled:opacity-50" />
            </div>
            {can('staff.view') && (
              <div className="grid min-w-52 flex-1 gap-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Staff</span>
                <select value={staffFilter} onChange={(e) => setStaffFilter(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {staffOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => { setMonth(currentMonth()); setFrom(''); setTo(''); setStaffFilter('') }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Payroll Runs"
            subtitle={`${formatNumber(runs.length)} runs · net ${formatCurrency(runs.reduce((s, r) => s + Number(r.total_net ?? 0), 0))}`}
            rows={runPages.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => (
                <button type="button" onClick={() => setSelectedRunId(r.id)} className="font-mono text-xs font-bold text-primary hover:underline">{r.reference}</button>
              ) },
              { key: 'month', label: 'Month', render: (r) => r.month ? formatDate(r.month) : '—' },
              { key: 'staff', label: 'Staff', align: 'right', render: (r) => formatNumber(r.staff_count) },
              { key: 'gross', label: 'Gross', align: 'right', render: (r) => formatCurrency(r.total_gross) },
              { key: 'deductions', label: 'Deductions', align: 'right', render: (r) => formatCurrency(r.total_deductions) },
              { key: 'net', label: 'Net', align: 'right', render: (r) => <span className="font-bold text-primary">{formatCurrency(r.total_net)}</span> },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'actions', label: 'Details', align: 'right', render: (r) => (
                <Button variant="ghost" size="sm" onClick={() => setSelectedRunId(r.id)}>View</Button>
              ) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setSelectedRunId(r.id)} className="font-mono text-xs font-bold text-primary hover:underline">{r.reference}</button>
            )}
            cardSubtitle={(r) => r.month ? formatDate(r.month) : undefined}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-primary">{formatCurrency(r.total_net)}</span>}
            cardFields={(r) => [
              { label: 'Gross', value: formatCurrency(r.total_gross) },
              { label: 'Deductions', value: formatCurrency(r.total_deductions) },
              { label: 'Staff', value: formatNumber(r.staff_count) },
            ]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setSelectedRunId(r.id)}>Details</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={runsQuery.isLoading}
          />
          <Pagination page={runPages.page} lastPage={runPages.lastPage} total={runs.length} totalLabel="runs" onPageChange={runPages.onPageChange} />

          <StaffDataPanel
            title="Payslips"
            subtitle="Per-staff earnings and deductions — click a staff member to view their standard payslip"
            rows={linePages.pagedRows}
            columns={[
              { key: 'staff', label: 'Staff', render: (r) => (
                <button type="button" onClick={() => setSelectedLineId(r.id)} className="font-medium text-primary hover:underline">{r.employee_name ?? 'Staff'}</button>
              ) },
              { key: 'basic', label: 'Basic', align: 'right', render: (r) => formatCurrency(r.basic) },
              { key: 'bonus', label: 'Bonus', align: 'right', render: (r) => <span className="text-success">{formatCurrency(r.bonus)}</span> },
              { key: 'deductions', label: 'Deductions', align: 'right', render: (r) => <span className="text-destructive">-{formatCurrency(r.total_deductions)}</span> },
              { key: 'net', label: 'Net pay', align: 'right', render: (r) => <span className="font-bold text-primary">{formatCurrency(r.net)}</span> },
              { key: 'actions', label: 'Payslip', align: 'right', render: (r) => (
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setSelectedLineId(r.id)}>View</Button>
                  <Button variant="ghost" size="sm" onClick={() => void exportPayslip(r.id)}><Download className="h-3.5 w-3.5" /> PDF</Button>
                  <Button variant="ghost" size="sm" onClick={() => void exportPayslipImage(r.id)}><FileImage className="h-3.5 w-3.5" /> Image</Button>
                </div>
              ) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setSelectedLineId(r.id)} className="font-semibold text-primary hover:underline">{r.employee_name ?? 'Staff'}</button>
            )}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-primary">{formatCurrency(r.net)}</span>}
            cardFields={(r) => [
              { label: 'Basic', value: formatCurrency(r.basic) },
              { label: 'Bonus', value: formatCurrency(r.bonus), tone: 'text-success' },
              { label: 'Deductions', value: r.deductions.map((d) => `${d.label}: ${formatCurrency(d.amount)}`).join(', ') || '—', tone: 'text-destructive' },
            ]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setSelectedLineId(r.id)}>Payslip</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={runDetails.some((q) => q.isLoading)}
            emptyTitle="No payslips yet"
          />
          <Pagination page={linePages.page} lastPage={linePages.lastPage} total={lines.length} totalLabel="payslips" onPageChange={linePages.onPageChange} />

          <StaffDataPanel
            title="Bonus & Deduction Entries"
            subtitle="Recorded staff adjustments applied when payroll is generated"
            rows={adjustmentPages.pagedRows}
            columns={[
              { key: 'staff', label: 'Staff', render: (a) => a.user_name ?? '-' },
              { key: 'month', label: 'Month', render: (a) => a.month ?? '-' },
              { key: 'type', label: 'Type', render: (a) => <Badge variant={a.type === 'bonus' ? 'success' : 'destructive'}>{a.type}</Badge> },
              { key: 'label', label: 'Label', render: (a) => a.label },
              { key: 'amount', label: 'Amount', align: 'right', render: (a) => formatCurrency(a.amount) },
              { key: 'status', label: 'Status', render: (a) => <Badge variant={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'destructive' : 'warning'}>{a.status ?? 'pending'}</Badge> },
              { key: 'actions', label: 'Actions', align: 'right', render: (a) => (
                <div className="flex justify-end gap-1">
                  {(a.status ?? 'pending') === 'pending' && can('finance.payment_approve') && (
                    <>
                      <Button variant="ghost" size="sm" disabled={approveAdjustment.isPending} onClick={() => approveAdjustment.mutate(a.id)}>Approve</Button>
                      <Button variant="ghost" size="sm" disabled={rejectAdjustment.isPending} onClick={() => rejectAdjustment.mutate(a.id)}>Reject</Button>
                    </>
                  )}
                  {can('hr.payroll.run') && <Button variant="ghost" size="sm" disabled={removeAdjustment.isPending} onClick={() => removeAdjustment.mutate(a.id)}>Remove</Button>}
                </div>
              ) },
            ]}
            cardTitle={(a) => a.user_name ?? 'Staff'}
            cardSubtitle={(a) => `${a.type} · ${a.month ?? ''}`}
            cardMeta={(a) => <span className="font-mono text-sm font-bold">{formatCurrency(a.amount)}</span>}
            cardFields={(a) => [
              { label: 'Label', value: a.label },
              { label: 'Status', value: <Badge variant={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'destructive' : 'warning'}>{a.status ?? 'pending'}</Badge> },
              ...(a.note ? [{ label: 'Note', value: a.note }] : []),
            ]}
            cardActions={(a) => (
              <div className="flex flex-wrap gap-1">
                {(a.status ?? 'pending') === 'pending' && can('finance.payment_approve') && (
                    <>
                      <Button variant="ghost" size="sm" disabled={approveAdjustment.isPending} onClick={() => approveAdjustment.mutate(a.id)}>Approve</Button>
                      <Button variant="ghost" size="sm" disabled={rejectAdjustment.isPending} onClick={() => rejectAdjustment.mutate(a.id)}>Reject</Button>
                    </>
                )}
                {can('hr.payroll.run') && <Button variant="ghost" size="sm" disabled={removeAdjustment.isPending} onClick={() => removeAdjustment.mutate(a.id)}>Remove</Button>}
              </div>
            )}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={adjustmentsQuery.isLoading}
            emptyTitle="No bonus or deduction entries"
          />
          <Pagination page={adjustmentPages.page} lastPage={adjustmentPages.lastPage} total={adjustments.length} totalLabel="entries" onPageChange={adjustmentPages.onPageChange} />
        </>
      )}
    </StaffPageShell>

    {showBankInstruction && (
      <div className="mt-4">
        <BankPaymentInstructionPanel />
      </div>
    )}

    <PayrollDetailsModal
      runId={selectedRunId}
      onClose={() => setSelectedRunId(null)}
      onOpenPayslip={(lineId) => { setSelectedRunId(null); setSelectedLineId(lineId) }}
    />
    <PayslipDetailsModal lineId={selectedLineId} onClose={() => setSelectedLineId(null)} />
    <SalaryAdjustmentModal
      open={adjustmentOpen}
      onClose={() => setAdjustmentOpen(false)}
      defaultMonth={month || currentMonth()}
      staffOptions={staffOptions}
      onSaved={reload}
    />

    <Dialog open={payrollModalOpen} onOpenChange={setPayrollModalOpen}>
      <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Execute payroll</DialogTitle>
          <DialogDescription>Generate a monthly payroll run. Finance approval is required before it posts to Accounting Core.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Month</span>
            <Input type="month" value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} />
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Notes (optional)</span>
            <Textarea value={payrollNotes} onChange={(e) => setPayrollNotes(e.target.value)} placeholder="Optional payroll notes" rows={3} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setPayrollModalOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!payrollMonth || generate.isPending} onClick={() => generate.mutate()}>
              Generate payroll
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    </>
  )
}
