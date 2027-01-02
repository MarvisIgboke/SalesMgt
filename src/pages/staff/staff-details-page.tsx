import { useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, BadgeCheck, Bell, CalendarDays, ClipboardCheck,
  Download, FileImage, Landmark, MapPin, Printer, Shield, UserRound, Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { ViewSwitch } from '@/components/common/view-switch'
import { CardActions } from '@/components/common/card-actions'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { StaffRibbonStats } from '@/features/staff/staff-ribbon-stats'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { StaffGpsClock } from '@/features/staff/staff-gps-clock'
import { StaffEodView } from '@/components/staff/staff-eod-view'
import { StaffPaymentsPanel } from '@/features/staff/staff-payments-panel'
import { StaffBankAccountTab } from '@/features/staff/staff-bank-account-tab'
import { downloadStaffEodImage, downloadStaffEodPdf } from '@/features/staff/staff-eod-document'
import { staffApi, type StaffEngagementItem } from '@/lib/api/endpoints/staff'
import { hrApi, type HrPayrollLine } from '@/lib/api/endpoints/hr'
import { salesApi, type SaleListItem } from '@/lib/api/endpoints/sales'
import { shiftApi, saleSessionApi } from '@/lib/api/endpoints/shifts'
import { notificationsApi } from '@/lib/api/endpoints/notifications'
import { staffEodApi } from '@/lib/api/endpoints/staff-eod'
import { useAuthStore } from '@/stores/auth'
import { usePermissions } from '@/lib/use-permissions'
import { usePagedRows } from '@/features/staff/use-paged-rows'
import { Pagination } from '@/components/common/pagination'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber, initials } from '@/lib/utils'
import { businessApi } from '@/lib/api/endpoints/business'

const APPROVED = ['completed', 'verified', 'partially_refunded']

export function StaffDetailsPage() {
  const { id } = useParams()
  const staffId = Number(id)
  const navigate = useNavigate()
  const currentUserId = useAuthStore((s) => s.session?.user.id)
  const { can } = usePermissions()
  const eodAllowed = currentUserId === staffId || can('staff_eod.view_all')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [eodDate, setEodDate] = useState(() => localDate(new Date()))
  const enabled = Number.isFinite(staffId) && staffId > 0
  const dateParams = { from: from || undefined, to: to || undefined }
  const inRange = (value?: string | null) => {
    if (!value) return !from && !to
    const day = value.slice(0, 10)
    return (!from || day >= from) && (!to || day <= to)
  }

  const profile = useQuery({ queryKey: ['staff', staffId, 'detail'], queryFn: () => staffApi.get(staffId), enabled })
  const permissions = useQuery({ queryKey: ['staff', staffId, 'permissions'], queryFn: () => staffApi.staffPermissions(staffId), enabled })
  const hrEmployee = useQuery({ queryKey: ['hr', 'employee', staffId], queryFn: () => hrApi.employee(staffId), enabled })
  const sales = useQuery({ queryKey: ['staff', staffId, 'sales', from, to], queryFn: () => salesApi.list({ user_id: staffId, ...dateParams, per_page: 100 }), enabled, placeholderData: (prev) => prev })
  const shifts = useQuery({ queryKey: ['staff', staffId, 'shifts'], queryFn: () => shiftApi.history({ user_id: staffId, per_page: 100 }), enabled })
  const saleSessions = useQuery({ queryKey: ['staff', staffId, 'sale-sessions'], queryFn: () => saleSessionApi.list({ user_id: staffId, per_page: 100 }), enabled })
  const attendance = useQuery({ queryKey: ['staff', staffId, 'attendance', from, to], queryFn: () => hrApi.attendance({ user_id: staffId, ...dateParams, per_page: 100 }), enabled, placeholderData: (prev) => prev })
  const leave = useQuery({ queryKey: ['staff', staffId, 'leave', from, to], queryFn: () => hrApi.leaveRequests({ user_id: staffId, ...dateParams, per_page: 100 }), enabled, placeholderData: (prev) => prev })
  const payrollRuns = useQuery({ queryKey: ['hr', 'payroll', 'runs'], queryFn: () => hrApi.payrollRuns({ per_page: 50 }), enabled })
  const tasks = useQuery({ queryKey: ['staff', 'engagement', 'tasks'], queryFn: () => staffApi.tasks({ per_page: 100 }), enabled })
  const comments = useQuery({ queryKey: ['staff', 'engagement', 'comments'], queryFn: () => staffApi.comments({ per_page: 100 }), enabled })
  const queries = useQuery({ queryKey: ['staff', 'engagement', 'queries'], queryFn: () => staffApi.queries({ per_page: 100 }), enabled })
  const announcements = useQuery({ queryKey: ['staff', 'engagement', 'announcements'], queryFn: () => staffApi.announcements({ per_page: 100 }), enabled })
  const isSelf = currentUserId === staffId
  const notifications = useQuery({ queryKey: ['notifications', 'all'], queryFn: () => notificationsApi.list({ per_page: 100 }), enabled: enabled && isSelf })
  const activity = useQuery({ queryKey: ['staff', staffId, 'activity'], queryFn: () => staffApi.activity({ user_id: staffId, per_page: 100 }), enabled })
  const eod = useQuery({
    queryKey: ['staff', staffId, 'eod', eodDate],
    queryFn: () => staffEodApi.get({ user_id: staffId, date: eodDate }),
    enabled: enabled && eodAllowed && Boolean(eodDate),
    retry: false,
  })
  const branches = useQuery({ queryKey: ['business', 'branches', 'gps'], queryFn: () => businessApi.listBranches({ per_page: 100 }), enabled })

  const runDetails = useQueries({
    queries: (payrollRuns.data?.data ?? []).map((run) => ({
      queryKey: ['hr', 'payroll', 'run', run.id],
      queryFn: () => hrApi.payrollRun(run.id),
      enabled,
    })),
  })


  const member = profile.data?.data
  const hr = hrEmployee.data?.data
  const employeeCode = hr?.employee_code ?? `EMP-${String(staffId).padStart(3, '0')}`
  const branchNames = (branches.data?.data ?? [])
    .filter((b) => (member?.branch_ids ?? []).includes(b.id))
    .map((b) => b.name)
    .join(', ') || 'No branch'
  const payrollLines = runDetails
    .flatMap((q) => (q.data?.data.lines ?? []))
    .filter((line) => line.user_id === staffId)
    .map((line: HrPayrollLine) => {
      const run = (payrollRuns.data?.data ?? []).find((r) => r.id === line.run_id)
      return { ...line, month: run?.month ?? '—', run_date: run?.month ?? run?.created_at ?? null }
    })
    .filter((line) => inRange(line.run_date))
  const saleRows = (sales.data?.data ?? []).filter((row: SaleListItem) => APPROVED.includes(row.status))
  const shiftRows = (shifts.data?.data ?? []).filter((r) => inRange(r.opened_at))
  const sessionRows = (saleSessions.data?.data ?? []).filter((r) => inRange(r.opened_at))
  const attendanceRows = (attendance.data?.data ?? []).filter((r) => inRange(r.date))
  const leaveRows = (leave.data?.data ?? []).filter((r) => inRange(r.created_at) || inRange(r.from_date))
  const taskRows = (tasks.data?.data ?? []).filter((r: StaffEngagementItem) =>
    (r.staff_id === staffId || r.staff_name === member?.name) &&
    (inRange(r.created_at) || inRange(r.due_date)),
  )
  const commentRows = (comments.data?.data ?? []).filter((r: StaffEngagementItem) =>
    (r.staff_id === staffId || r.staff_name === member?.name) && inRange(r.created_at),
  )
  const queryRows = (queries.data?.data ?? []).filter((r: StaffEngagementItem) =>
    (r.staff_id === staffId || r.staff_name === member?.name) && inRange(r.created_at),
  )
  const notificationRows = isSelf
    ? (notifications.data?.data ?? []).filter((n) => inRange(n.created_at))
    : []
  const activityRows = (activity.data?.data ?? []).filter((r) => inRange(r.created_at))
  const salePage = usePagedRows(saleRows)
  const shiftPage = usePagedRows(shiftRows)
  const sessionPage = usePagedRows(sessionRows)
  const attendancePage = usePagedRows(attendanceRows)
  const leavePage = usePagedRows(leaveRows)
  const payrollPage = usePagedRows(payrollLines)
  const taskPage = usePagedRows(taskRows)
  const commentPage = usePagedRows(commentRows)
  const queryPage = usePagedRows(queryRows)
  const notificationPage = usePagedRows(notificationRows)
  const activityPage = usePagedRows(activityRows)
  const announcementRows = (announcements.data?.data ?? []).filter((a) => inRange(a.created_at))
  const announcementPage = usePagedRows(announcementRows)

  if (!enabled) return <EmptyState title="Invalid staff" description="Select a staff member from the Staff directory." />
  if (profile.isLoading) return <LoadingState rows={5} />
  if (profile.isError || !member) return <ErrorState error={profile.error} onRetry={() => profile.refetch()} />

  const perm = permissions.data?.data

  const ribbon = {
    sales: saleRows.reduce((s, r) => s + Number(r.total ?? 0), 0),
    shifts: shiftRows.length + sessionRows.length,
    hours: attendanceRows.reduce((s, r) => s + Number(r.hours ?? 0), 0),
    payroll: payrollLines.reduce((s, r) => s + Number(r.net ?? 0), 0),
  }

  return (
    <div className="animate-fade-in space-y-4 pb-20">
      <PageHeader
        eyebrow="Staffs Mgt"
        title={member.name}
        description={`${member.roles.join(' · ') || 'Staff'} · ${member.department ?? 'No department'} · ${employeeCode}`}
      >
        <Button variant="outline" size="sm" onClick={() => navigate('/staff')}>
          <ArrowLeft className="h-4 w-4" /> Back to staff
        </Button>
        <ViewSwitch value={viewMode} onChange={setViewMode} />
      </PageHeader>

      {/* Profile hero */}
      <div className="overflow-hidden rounded-2xl border border-primary/20 bg-surface-elevated shadow-[0_18px_50px_-32px_rgba(0,0,0,0.5)]">
        <div className="h-1.5 bg-gradient-to-r from-primary via-info to-success" />
        <div className="flex flex-wrap items-start justify-between gap-5 p-5">
          <div className="flex min-w-0 items-start gap-4">
            <Avatar className="h-16 w-16 shrink-0 ring-2 ring-primary/20">
              <AvatarFallback className="text-lg font-bold">{initials(member.name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight">{member.name}</h2>
                <StatusBadge status={member.is_active ? 'active' : 'disabled'} />
                {hr?.job_title && <Badge variant="outline">{hr.job_title}</Badge>}
              </div>
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {employeeCode} · {member.email} · {member.phone ?? 'No phone'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {member.roles.map((role) => <Badge key={role} variant="secondary">{role}</Badge>)}
                {hr?.employment_type && <Badge variant="outline">{hr.employment_type}</Badge>}
              </div>
              <div className="flex flex-wrap gap-3 pt-1 font-mono text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 text-primary" /> {branchNames}</span>
                {hr?.hire_date && <span className="inline-flex items-center gap-1"><CalendarDays className="h-3 w-3 text-primary" /> Hired {formatDate(hr.hire_date)}</span>}
                <span className="inline-flex items-center gap-1"><Wallet className="h-3 w-3 text-primary" /> Salary {formatCurrency(hr?.salary ?? member.salary)}</span>
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <StaffGpsClock staffId={staffId} branchIds={member.branch_ids} />
            <p className="font-mono text-[10px] text-muted-foreground">
              Clock-in/out uses your assigned branch GPS radius.
            </p>
          </div>
        </div>
      </div>

      <div className="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-r from-surface-elevated via-card to-surface-elevated/60 px-4 py-3 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <div aria-hidden="true" className="pointer-events-none absolute -left-10 -top-10 h-24 w-24 rounded-full bg-primary/10 blur-2xl" />
        <div className="relative flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
            <CalendarDays className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Reporting period</p>
            <p className="truncate text-xs font-semibold text-foreground">
              {from || to ? `${from || 'Start'} → ${to || 'Today'}` : 'All dates'}
            </p>
          </div>
        </div>

        <div className="relative flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-xl border border-border/70 bg-background/70 p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => { setFrom(localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1))); setTo(localDate(new Date())) }}
              className={cn('h-8 rounded-lg px-3 text-[11px] font-semibold transition-colors', from || to ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              This month
            </button>
            <button
              type="button"
              onClick={() => { setFrom(''); setTo('') }}
              className={cn('h-8 rounded-lg px-3 text-[11px] font-semibold transition-colors', !from && !to ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground')}
            >
              All dates
            </button>
          </div>

          <div className="inline-flex h-9 items-center gap-1 rounded-xl border border-border/70 bg-background/70 px-2 shadow-sm">
            <Input
              type="date"
              aria-label="From date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-7 w-[126px] border-0 bg-transparent p-0 text-[11px] shadow-none focus-visible:ring-0"
            />
            <span className="font-mono text-[10px] text-muted-foreground">→</span>
            <Input
              type="date"
              aria-label="To date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-7 w-[126px] border-0 bg-transparent p-0 text-[11px] shadow-none focus-visible:ring-0"
            />
          </div>
        </div>
      </div>

      <StaffRibbonStats data={ribbon} loading={profile.isLoading} />

      <Tabs defaultValue="overview">
        <div className="visible-x-scrollbar overflow-x-auto rounded-xl border border-border bg-surface-elevated px-2 pt-2">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="overview"><UserRound className="mr-1.5 h-3.5 w-3.5" /> Overview</TabsTrigger>
            <TabsTrigger value="hr"><BadgeCheck className="mr-1.5 h-3.5 w-3.5" /> HR & Engagement</TabsTrigger>
            <TabsTrigger value="activity"><Shield className="mr-1.5 h-3.5 w-3.5" /> Activity Log</TabsTrigger>
            <TabsTrigger value="eod"><ClipboardCheck className="mr-1.5 h-3.5 w-3.5" /> EOD Reports</TabsTrigger>
            <TabsTrigger value="permissions"><Bell className="mr-1.5 h-3.5 w-3.5" /> Permissions</TabsTrigger>
            <TabsTrigger value="bank-account"><Landmark className="mr-1.5 h-3.5 w-3.5" /> Bank account</TabsTrigger>
          </TabsList>
        </div>

        {/* a) Profile + b) Sales/Shifts/Sale Sessions */}
        <TabsContent value="overview" className="mt-3 space-y-3">
          <div className="rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <h3 className="text-sm font-semibold">Profile Info</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Employee code', value: employeeCode },
                { label: 'Department', value: member.department ?? '—' },
                { label: 'Sex', value: member.sex ?? '—' },
                { label: 'Date of birth', value: member.dob ? formatDate(member.dob) : '—' },
                { label: 'Address', value: member.address ?? '—' },
                { label: 'Guarantor', value: member.guarantor_name ?? '—' },
                { label: 'Guarantor phone', value: member.guarantor_phone ?? '—' },
                { label: 'Last active', value: member.last_active_at ? formatDateTime(member.last_active_at) : '—' },
                ...(hr ? [
                  { label: 'Nationality', value: hr.nationality ?? '—' },
                  { label: 'Marital status', value: hr.marital_status ?? '—' },
                  { label: 'Emergency contact', value: hr.emergency_contact_name ?? '—' },
                  { label: 'Next of kin', value: hr.next_of_kin_name ?? '—' },
                ] : []),
              ].map((field) => (
                <div key={field.label} className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2.5">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{field.label}</p>
                  <p className="mt-1 truncate font-mono text-xs font-semibold">{field.value}</p>
                </div>
              ))}
            </div>
          </div>

          <StaffDataPanel
            title="Sales"
            subtitle="Approved sales recorded by this staff member"
            rows={salePage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'date', label: 'Date', render: (r) => formatDateTime(r.created_at) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'total', label: 'Total', align: 'right', render: (r) => formatCurrency(r.total) },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => formatDateTime(r.created_at)}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-success">{formatCurrency(r.total)}</span>}
            cardFields={(r) => [
              { label: 'Status', value: r.status },
              { label: 'Payment', value: r.payment_status.replace(/_/g, ' ') },
            ]}
            cardActions={(r) => (<Button variant="ghost" size="sm" onClick={() => navigate(`/sales/history/${r.id}`)}>Open</Button>)}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={sales.isLoading}
          />
          <Pagination page={salePage.page} lastPage={salePage.lastPage} total={saleRows.length} totalLabel="sales" onPageChange={salePage.onPageChange} />

          <StaffPaymentsPanel
            staffId={staffId}
            staffName={member.name}
            from={from}
            to={to}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />

          <StaffDataPanel
            title="Shifts"
            subtitle="Shifts opened or assigned to this staff member"
            rows={shiftPage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'branch', label: 'Branch', render: (r) => r.branch_name ?? '—' },
              { key: 'opened', label: 'Opened', render: (r) => formatDateTime(r.opened_at) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => `${r.branch_name ?? 'Branch'} · ${formatDateTime(r.opened_at)}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={shifts.isLoading}
          />
          <Pagination page={shiftPage.page} lastPage={shiftPage.lastPage} total={shiftRows.length} totalLabel="shifts" onPageChange={shiftPage.onPageChange} />

          <StaffDataPanel
            title="Sale Sessions"
            subtitle="POS sale sessions associated with this staff member"
            rows={sessionPage.pagedRows}
            columns={[
              { key: 'ref', label: 'Reference', render: (r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span> },
              { key: 'opened', label: 'Opened', render: (r) => formatDateTime(r.opened_at) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'cash', label: 'Expected cash', align: 'right', render: (r) => formatCurrency(Number(r.expected_cash ?? 0)) },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.reference}</span>}
            cardSubtitle={(r) => formatDateTime(r.opened_at)}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{formatCurrency(Number(r.expected_cash ?? 0))}</span>}
            cardFields={(r) => [{ label: 'Status', value: r.status }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={saleSessions.isLoading}
          />
          <Pagination page={sessionPage.page} lastPage={sessionPage.lastPage} total={sessionRows.length} totalLabel="sessions" onPageChange={sessionPage.onPageChange} />
        </TabsContent>

        {/* c) Attendance/Leave/Payroll/Deductions/Bonus/Tasks/Comments/Queries/Notifications */}
        <TabsContent value="hr" className="mt-3 space-y-3">
          <StaffDataPanel
            title="Attendance"
            subtitle="GPS-verified clock-in / clock-out records"
            rows={attendancePage.pagedRows}
            columns={[
              { key: 'date', label: 'Date', render: (r) => formatDate(r.date) },
              { key: 'in', label: 'Check in', render: (r) => r.check_in ?? '—' },
              { key: 'out', label: 'Check out', render: (r) => r.check_out ?? '—' },
              { key: 'hours', label: 'Hours', align: 'right', render: (r) => `${formatNumber(r.hours)}h` },
              { key: 'late', label: 'Late', render: (r) => (r.is_late ? <Badge variant="destructive">Late</Badge> : <Badge variant="success">On time</Badge>) },
              { key: 'gps', label: 'GPS', render: (r) => r.check_in_location ? `${Number(r.check_in_location.lat).toFixed(4)}, ${Number(r.check_in_location.lng).toFixed(4)}` : '—' },
            ]}
            cardTitle={(r) => formatDate(r.date)}
            cardSubtitle={(r) => `${r.check_in ?? '—'} → ${r.check_out ?? '—'}`}
            cardMeta={(r) => <span className="font-mono text-sm font-bold">{formatNumber(r.hours)}h</span>}
            cardFields={(r) => [
              { label: 'Punctuality', value: r.is_late ? 'Late' : 'On time' },
              { label: 'GPS', value: r.check_in_location ? `${Number(r.check_in_location.lat).toFixed(4)}, ${Number(r.check_in_location.lng).toFixed(4)}` : '—' },
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={attendance.isLoading}
          />
          <Pagination page={attendancePage.page} lastPage={attendancePage.lastPage} total={attendanceRows.length} totalLabel="records" onPageChange={attendancePage.onPageChange} />

          <StaffDataPanel
            title="Leave Requests"
            subtitle="Leave history and balances"
            rows={leavePage.pagedRows}
            columns={[
              { key: 'type', label: 'Type', render: (r) => r.leave_type ?? '—' },
              { key: 'period', label: 'Period', render: (r) => `${formatDate(r.from_date)} → ${formatDate(r.to_date)}` },
              { key: 'days', label: 'Days', align: 'right', render: (r) => formatNumber(r.days) },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
            ]}
            cardTitle={(r) => r.leave_type ?? 'Leave'}
            cardSubtitle={(r) => `${formatDate(r.from_date)} → ${formatDate(r.to_date)}`}
            cardMeta={(r) => <StatusBadge status={r.status} />}
            cardFields={(r) => [{ label: 'Days', value: formatNumber(r.days) }, { label: 'Reason', value: r.reason ?? '—' }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={leave.isLoading}
          />
          <Pagination page={leavePage.page} lastPage={leavePage.lastPage} total={leaveRows.length} totalLabel="requests" onPageChange={leavePage.onPageChange} />

          <StaffDataPanel
            title="Payroll, Bonus & Deductions"
            subtitle="Payslip lines across payroll runs"
            rows={payrollPage.pagedRows}
            columns={[
              { key: 'month', label: 'Month', render: (r) => r.month ?? '—' },
              { key: 'basic', label: 'Basic', align: 'right', render: (r) => formatCurrency(r.basic) },
              { key: 'bonus', label: 'Bonus', align: 'right', render: (r) => <span className="text-success">{formatCurrency(r.bonus)}</span> },
              { key: 'deductions', label: 'Deductions', align: 'right', render: (r) => <span className="text-destructive">-{formatCurrency(r.total_deductions)}</span> },
              { key: 'net', label: 'Net pay', align: 'right', render: (r) => <span className="font-bold text-primary">{formatCurrency(r.net)}</span> },
            ]}
            cardTitle={(r) => r.month ?? 'Payroll'}
            cardMeta={(r) => <span className="font-mono text-sm font-bold text-primary">{formatCurrency(r.net)}</span>}
            cardFields={(r) => [
              { label: 'Bonus', value: formatCurrency(r.bonus), tone: 'text-success' },
              { label: 'Deductions', value: formatCurrency(r.total_deductions), tone: 'text-destructive' },
              { label: 'Breakdown', value: r.deductions.map((d) => `${d.label}: ${formatCurrency(d.amount)}`).join(', ') || '—' },
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={payrollRuns.isLoading || runDetails.some((q) => q.isLoading)}
            emptyTitle="No payroll lines yet"
          />

          <StaffDataPanel
            title="Tasks"
            subtitle="Assigned tasks and submissions"
            rows={taskPage.pagedRows}
            columns={[
              { key: 'title', label: 'Task', render: (r) => r.title ?? '—' },
              { key: 'due', label: 'Due', render: (r) => r.due_date ? formatDate(r.due_date) : '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'pending'} /> },
            ]}
            cardTitle={(r) => r.title ?? 'Task'}
            cardSubtitle={(r) => r.description ?? ''}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'pending'} />}
            cardFields={(r) => [{ label: 'Due', value: r.due_date ? formatDate(r.due_date) : '—' }, { label: 'Report', value: r.report ?? '—' }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={tasks.isLoading}
          />
          <Pagination page={taskPage.page} lastPage={taskPage.lastPage} total={taskRows.length} totalLabel="tasks" onPageChange={taskPage.onPageChange} />

          <StaffDataPanel
            title="Comments"
            subtitle="Staff comments and responses"
            rows={commentPage.pagedRows}
            columns={[
              { key: 'title', label: 'Title', render: (r) => r.title ?? r.body ?? '—' },
              { key: 'type', label: 'Type', render: (r) => r.type ?? '—' },
              { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'response', label: 'Response', render: (r) => r.response ?? '—' },
            ]}
            cardTitle={(r) => r.title ?? r.body ?? 'Comment'}
            cardSubtitle={(r) => r.created_at ? formatDateTime(r.created_at) : undefined}
            cardFields={(r) => [{ label: 'Type', value: r.type ?? '—' }, { label: 'Response', value: r.response ?? '—' }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={comments.isLoading}
          />
          <Pagination page={commentPage.page} lastPage={commentPage.lastPage} total={commentRows.length} totalLabel="comments" onPageChange={commentPage.onPageChange} />

          <StaffDataPanel
            title="Queries"
            subtitle="Queries raised and responses"
            rows={queryPage.pagedRows}
            columns={[
              { key: 'title', label: 'Query', render: (r) => r.title ?? '—' },
              { key: 'message', label: 'Message', render: (r) => r.message ?? '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'open'} /> },
              { key: 'response', label: 'Response', render: (r) => r.response ?? '—' },
            ]}
            cardTitle={(r) => r.title ?? 'Query'}
            cardSubtitle={(r) => r.message ?? ''}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'open'} />}
            cardFields={(r) => [{ label: 'Response', value: r.response ?? '—' }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={queries.isLoading}
          />
          <Pagination page={queryPage.page} lastPage={queryPage.lastPage} total={queryRows.length} totalLabel="queries" onPageChange={queryPage.onPageChange} />

          {isSelf && (
            <StaffDataPanel
              title="My Notifications"
              subtitle="Your personal notifications"
              rows={notificationPage.pagedRows}
              columns={[
                { key: 'title', label: 'Title', render: (r) => r.title ?? '—' },
                { key: 'body', label: 'Message', render: (r) => r.body ?? '—' },
                { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              ]}
              cardTitle={(r) => r.title ?? 'Notification'}
              cardSubtitle={(r) => r.body ?? ''}
              viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
              loading={notifications.isLoading}
            />
          )}

          {announcements.data?.data && announcements.data.data.length > 0 && (
            <StaffDataPanel
              title="Company Announcements"
              subtitle="Latest broadcasts"
              rows={announcementPage.pagedRows}
              columns={[
                { key: 'title', label: 'Title', render: (r) => r.title ?? '—' },
                { key: 'audience', label: 'Audience', render: (r) => r.audience ?? '—' },
                { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              ]}
              cardTitle={(r) => r.title ?? 'Announcement'}
              cardSubtitle={(r) => r.body ?? ''}
              cardFields={(r) => [{ label: 'Audience', value: r.audience ?? '—' }]}
              viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            />
          )}
        </TabsContent>

        {/* d) Staff Activity Log */}
        <TabsContent value="activity" className="mt-3">
          <StaffDataPanel
            title="Staff Activity Log"
            subtitle="Audit trail of actions performed by this staff member"
            rows={activityPage.pagedRows}
            columns={[
              { key: 'action', label: 'Action', render: (r) => <span className="font-mono text-xs font-semibold text-primary">{r.action}</span> },
              { key: 'description', label: 'Entity', render: (r) => r.description ?? '—' },
              { key: 'ip', label: 'IP', render: (r) => r.ip ?? '—' },
              { key: 'date', label: 'When', render: (r) => formatDateTime(r.created_at) },
            ]}
            cardTitle={(r) => <span className="font-mono text-xs font-bold text-primary">{r.action}</span>}
            cardSubtitle={(r) => formatDateTime(r.created_at)}
            cardFields={(r) => [{ label: 'Entity', value: r.description ?? '—' }, { label: 'IP', value: r.ip ?? '—' }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={activity.isLoading}
            emptyTitle="No activity yet"
          />
        </TabsContent>

        {/* e) EOD Reports */}
        <TabsContent value="eod" className="mt-3 space-y-3">
          <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/70 bg-card/90 p-4 shadow-card backdrop-blur">
            <div>
              <h3 className="text-sm font-semibold">End of Day Report</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">Role-based daily report for {member.name}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Report date</span>
                <Input type="date" value={eodDate} onChange={(e) => setEodDate(e.target.value)} className="h-9 w-44 text-xs" />
              </div>
              <Button variant="outline" size="sm" className="h-9" onClick={() => setEodDate(localDate(new Date()))}>Today</Button>
              <Button variant="outline" size="sm" className="h-9" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); setEodDate(localDate(d)) }}>Yesterday</Button>
              {eod.data?.data && (
                <CardActions iconOnly actions={[
                  { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
                  { label: 'PDF', icon: <Download className="h-3.5 w-3.5" />, onClick: () => downloadStaffEodPdf(eod.data!.data) },
                  { label: 'Image', icon: <FileImage className="h-3.5 w-3.5" />, onClick: () => void downloadStaffEodImage(eod.data!.data) },
                ]} />
              )}
            </div>
          </div>
          {!eodAllowed ? (
            <EmptyState title="Not permitted" description="You do not have permission to view this staff member's EOD report." icon={<Shield className="h-6 w-6" />} />
          ) : eod.isLoading ? (
            <div className="space-y-4">
              <div className="shimmer h-72 rounded-3xl border border-border/70 bg-card" />
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                {[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-24 rounded-2xl border border-border/70 bg-card" />)}
              </div>
              <div className="shimmer h-56 rounded-2xl border border-border/70 bg-card" />
            </div>
          ) : eod.isError ? (
            <ErrorState error={eod.error} onRetry={() => eod.refetch()} />
          ) : eod.data?.data ? (
            <StaffEodView document={eod.data.data} />
          ) : (
            <EmptyState title="No EOD report" description="No end-of-day report available for the selected date." icon={<ClipboardCheck className="h-6 w-6" />} />
          )}
        </TabsContent>

        {/* f) Staff Permissions */}
        <TabsContent value="permissions" className="mt-3 space-y-3">
          <div className="rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Roles &amp; Effective Permissions</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {perm?.roles.join(' · ') || 'No roles'} · {perm?.effective_permissions.length ?? 0} effective permissions
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(perm?.roles ?? []).map((role) => <Badge key={role} variant="secondary">{role}</Badge>)}
              </div>
            </div>
          </div>
          <StaffDataPanel
            title="Permission Catalog"
            subtitle="Effective permissions granted to this staff member"
            rows={(perm?.catalog ?? []).filter((item) => perm?.effective_permissions.includes(item.key)).map((item, idx) => ({ id: idx, ...item }))}
            columns={[
              { key: 'group', label: 'Group', render: (r) => r.group },
              { key: 'key', label: 'Permission', render: (r) => <span className="font-mono text-xs">{r.key}</span> },
              { key: 'label', label: 'Label', render: (r) => r.label },
            ]}
            cardTitle={(r) => r.label}
            cardSubtitle={(r) => r.group}
            cardFields={(r) => [{ label: 'Key', value: r.key, mono: true }]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={permissions.isLoading}
            emptyTitle="No permissions"
          />
        </TabsContent>

        <TabsContent value="bank-account" className="mt-3 space-y-3">
          <StaffBankAccountTab staffId={staffId} staffName={member.name} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
