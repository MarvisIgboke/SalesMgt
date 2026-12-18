import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Camera, Check, Clock, Download, FileText, Image as ImageIcon, MapPin, Plus, Printer, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { hrApi, type HrPayslip } from '@/lib/api/endpoints/hr'
import { payslipDocument, downloadPayslipImage, downloadPayslipPdf } from '@/features/hr/payslip-document'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

export function HrPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const queryClient = useQueryClient()

  const [employeePage, setEmployeePage] = useState(1)
  const [attendancePage, setAttendancePage] = useState(1)
  const [leavePage, setLeavePage] = useState(1)
  const [runPage, setRunPage] = useState(1)
  const [search, setSearch] = useState('')
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [payrollOpen, setPayrollOpen] = useState(false)
  const [payslip, setPayslip] = useState<HrPayslip | null>(null)
  const [attendanceOpen, setAttendanceOpen] = useState<'in' | 'out' | null>(null)
  const [attendanceTarget, setAttendanceTarget] = useState('')
  const [attendanceNote, setAttendanceNote] = useState('')
  const [attendancePhoto, setAttendancePhoto] = useState<File | null>(null)
  const [attendanceLocation, setAttendanceLocation] = useState<{ latitude: number; longitude: number } | null>(null)
  const [leaveType, setLeaveType] = useState('')
  const [leaveFrom, setLeaveFrom] = useState('')
  const [leaveTo, setLeaveTo] = useState('')
  const [leaveReason, setLeaveReason] = useState('')
  const [payrollMonth, setPayrollMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [payrollLines, setPayrollLines] = useState<Array<{
    user_id: number
    overtime_hours: string
    bonus: string
    deductions: Array<{ label: string; amount: string }>
  }>>([])

  const overview = useQuery({ queryKey: ['hr', 'overview'], queryFn: () => hrApi.overview() })
  const employees = useQuery({
    queryKey: ['hr', 'employees', search, employeePage],
    queryFn: () => hrApi.employees({ search: search || undefined, page: employeePage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const attendance = useQuery({
    queryKey: ['hr', 'attendance', attendancePage],
    queryFn: () => hrApi.attendance({ page: attendancePage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const leaveRequests = useQuery({
    queryKey: ['hr', 'leave', leavePage],
    queryFn: () => hrApi.leaveRequests({ page: leavePage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })
  const leaveTypes = useQuery({ queryKey: ['hr', 'leave-types'], queryFn: () => hrApi.leaveTypes() })
  const runs = useQuery({
    queryKey: ['hr', 'payroll', runPage],
    queryFn: () => hrApi.payrollRuns({ page: runPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['hr'] })

  const action = (fn: (id: number) => Promise<unknown>, msg: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(msg); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })
  const checkIn = useMutation({
    mutationFn: () => hrApi.checkIn(),
    onSuccess: () => { toast.success('Checked in'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not check in'),
  })
  const checkOut = useMutation({
    mutationFn: () => hrApi.checkOut(),
    onSuccess: () => { toast.success('Checked out'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not check out'),
  })
  const logForStaff = useMutation({
    mutationFn: () => hrApi[attendanceOpen === 'in' ? 'checkIn' : 'checkOut']({
      user_id: Number(attendanceTarget),
      note: attendanceNote || undefined,
      photo: attendancePhoto,
      ...(attendanceLocation ?? {}),
    }),
    onSuccess: () => {
      toast.success(attendanceOpen === 'in' ? 'Check-in recorded' : 'Check-out recorded')
      setAttendanceOpen(null); setAttendanceNote(''); setAttendancePhoto(null); setAttendanceLocation(null)
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not record attendance'),
  })

  const captureLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not available')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setAttendanceLocation({
          latitude: Number(position.coords.latitude.toFixed(7)),
          longitude: Number(position.coords.longitude.toFixed(7)),
        })
        toast.success('Location captured')
      },
      () => toast.error('Could not capture location'),
    )
  }
  const requestLeave = useMutation({
    mutationFn: () => hrApi.requestLeave({
      hr_leave_type_id: Number(leaveType),
      from_date: leaveFrom,
      to_date: leaveTo,
      reason: leaveReason || undefined,
    }),
    onSuccess: () => { toast.success('Leave request submitted'); setLeaveOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit leave'),
  })
  const approveLeave = useMutation(action((id: number) => hrApi.approveLeave(id), 'Leave approved'))
  const rejectLeave = useMutation(action((id: number) => hrApi.rejectLeave(id), 'Leave rejected'))
  const generate = useMutation({
    mutationFn: () => hrApi.generatePayroll({
      month: payrollMonth,
      lines: payrollLines.map((line) => ({
        user_id: line.user_id,
        overtime_hours: Number(line.overtime_hours),
        bonus: Number(line.bonus),
        deductions: line.deductions
          .filter((row) => row.label.trim() && Number(row.amount) > 0)
          .map((row) => ({ label: row.label.trim(), amount: Number(row.amount) })),
      })),
    }),
    onSuccess: () => { toast.success('Payroll generated'); setPayrollOpen(false); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate payroll'),
  })
  const verify = useMutation(action((id: number) => hrApi.verifyPayroll(id), 'Payroll verified'))
  const approve = useMutation(action((id: number) => hrApi.approvePayroll(id), 'Payroll approved'))

  const openPayslip = async (runId: number) => {
    try {
      const run = await hrApi.payrollRun(runId)
      const firstLine = run.data.lines?.[0]
      if (!firstLine) {
        toast.error('No payslips in this run')
        return
      }
      const res = await hrApi.payslip(firstLine.id)
      setPayslip(res.data)
    } catch {
      toast.error('Could not load payslip')
    }
  }

  const o = overview.data?.data
  const canManage = can('hr.manage')
  const canPayroll = can('hr.payroll.run')
  const canLeaveApprove = can('hr.leave.approve')

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Human Resources" description="Employee records, attendance, leave and payroll in one place.">
        <div className="flex flex-wrap gap-2">
          {can('hr.leave.request') && <Button size="sm" variant="outline" onClick={() => setLeaveOpen(true)}><Plus className="h-4 w-4" /> Request leave</Button>}
          {canPayroll && <Button size="sm" onClick={() => setPayrollOpen(true)}><FileText className="h-4 w-4" /> Run payroll</Button>}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <Tile label="Employees" value={String(o?.employees ?? 0)} />
        <Tile label="Leave types" value={String(o?.leave_types ?? 0)} />
        <Tile label="Pending leave" value={String(o?.pending_leave ?? 0)} tone="text-warning" />
        <Tile label="Attendance today" value={String(o?.attendance_today ?? 0)} tone="text-success" />
        <Tile label="Payroll runs" value={String(o?.payroll_runs ?? 0)} tone="text-primary" />
      </div>

      <Tabs defaultValue="employees">
        <TabsList>
          <TabsTrigger value="employees">Employees</TabsTrigger>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="leave">Leave</TabsTrigger>
          <TabsTrigger value="payroll">Payroll</TabsTrigger>
        </TabsList>

        <TabsContent value="employees" className="space-y-3">
          <Input placeholder="Search name, code or job title" value={search} onChange={(e) => { setSearch(e.target.value); setEmployeePage(1) }} className="max-w-sm" />
          {employees.isLoading && <LoadingState rows={4} />}
          {employees.isError && <ErrorState error={employees.error} onRetry={() => employees.refetch()} />}
          {!employees.isLoading && (employees.data?.data ?? []).length === 0 && (
            <EmptyState title="No employees" description="Add staff from the Staff page (HR and Business Admin only)." />
          )}
          <CardList>
            {(employees.data?.data ?? []).map((employee) => (
              <ListCard
                key={employee.id}
                title={employee.name ?? `Employee ${employee.user_id}`}
                subtitle={`${employee.employee_code ?? '—'} · ${employee.job_title ?? employee.position ?? 'Staff'}`}
                meta={<StatusBadge status={employee.is_active ? 'active' : 'closed'} />}
                fields={[
                  { label: 'Sex', value: employee.sex ?? '—' },
                  { label: 'Marital status', value: employee.marital_status ?? '—' },
                  { label: 'Age', value: employee.age ?? '—' },
                  { label: 'Address', value: employee.address ?? '—' },
                  { label: 'Phone', value: employee.phone ?? '—' },
                  { label: 'Salary', value: formatCurrency(employee.salary), mono: true },
                ]}
                actions={
                  <Button variant="ghost" size="sm" onClick={() => navigate(`/staff/hr/employees/${employee.user_id}`)}>
                    Open profile
                  </Button>
                }
              />
            ))}
          </CardList>
          <Pagination page={employeePage} lastPage={employees.data?.meta?.last_page ?? 1} total={employees.data?.meta?.total} totalLabel="employees" isFetching={employees.isFetching} onPageChange={setEmployeePage} />
        </TabsContent>

        <TabsContent value="attendance" className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={checkIn.isPending} onClick={() => checkIn.mutate()}><Clock className="h-4 w-4" /> Check in</Button>
            <Button size="sm" variant="outline" loading={checkOut.isPending} onClick={() => checkOut.mutate()}><Clock className="h-4 w-4" /> Check out</Button>
            {can('hr.attendance.manage') && (
              <>
                <Button size="sm" variant="secondary" onClick={() => { setAttendanceTarget(employees.data?.data?.[0]?.user_id ? String(employees.data.data[0].user_id) : ''); setAttendanceOpen('in') }}>
                  <Plus className="h-4 w-4" /> Check in for staff
                </Button>
                <Button size="sm" variant="outline" onClick={() => { setAttendanceTarget(employees.data?.data?.[0]?.user_id ? String(employees.data.data[0].user_id) : ''); setAttendanceOpen('out') }}>
                  <Plus className="h-4 w-4" /> Check out for staff
                </Button>
              </>
            )}
          </div>
          {attendance.isLoading && <LoadingState rows={4} />}
          <CardList>
            {(attendance.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.user_name ?? `Employee ${row.user_id}`}
                subtitle={formatDate(row.date)}
                meta={row.is_late ? <Badge variant="warning">Late</Badge> : <Badge variant="success">On time</Badge>}
                fields={[
                  { label: 'Check in', value: row.check_in ? formatDateTime(row.check_in) : '—' },
                  { label: 'Check out', value: row.check_out ? formatDateTime(row.check_out) : '—' },
                  { label: 'Hours', value: String(row.hours), mono: true },
                  { label: 'Location', value: row.check_in_location ? `${row.check_in_location.lat}, ${row.check_in_location.lng}` : '—', mono: true },
                  { label: 'Photo', value: row.check_in_photo ? 'Captured' : '—' },
                ]}
                actions={
                  row.check_in_photo ? (
                    <a href={row.check_in_photo} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">View photo</a>
                  ) : undefined
                }
              />
            ))}
          </CardList>
          <Pagination page={attendancePage} lastPage={attendance.data?.meta?.last_page ?? 1} total={attendance.data?.meta?.total} totalLabel="records" isFetching={attendance.isFetching} onPageChange={setAttendancePage} />
        </TabsContent>

        <TabsContent value="leave" className="space-y-3">
          {leaveRequests.isLoading && <LoadingState rows={4} />}
          <CardList>
            {(leaveRequests.data?.data ?? []).map((row) => (
              <ListCard
                key={row.id}
                title={row.user_name ?? `Employee ${row.user_id}`}
                subtitle={`${row.leave_type ?? 'Leave'} · ${formatDate(row.from_date)} → ${formatDate(row.to_date)}`}
                meta={<StatusBadge status={row.status} />}
                fields={[
                  { label: 'Days', value: String(row.days), mono: true },
                  { label: 'Paid', value: row.is_paid ? 'Yes' : 'No' },
                  { label: 'Reason', value: row.reason ?? '—' },
                ]}
                actions={row.status === 'pending' && canLeaveApprove ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => approveLeave.mutate(row.id)}><Check className="h-3.5 w-3.5" /> Approve</Button>
                    <Button variant="outline" size="sm" onClick={() => rejectLeave.mutate(row.id)}><X className="h-3.5 w-3.5" /> Reject</Button>
                  </div>
                ) : undefined}
              />
            ))}
          </CardList>
          <Pagination page={leavePage} lastPage={leaveRequests.data?.meta?.last_page ?? 1} total={leaveRequests.data?.meta?.total} totalLabel="requests" isFetching={leaveRequests.isFetching} onPageChange={setLeavePage} />
        </TabsContent>

        <TabsContent value="payroll" className="space-y-3">
          {runs.isLoading && <LoadingState rows={4} />}
          {!runs.isLoading && (runs.data?.data ?? []).length === 0 && <EmptyState title="No payroll runs" description="Generate a monthly payroll to begin." />}
          <CardList>
            {(runs.data?.data ?? []).map((run) => (
              <ListCard
                key={run.id}
                title={run.reference}
                subtitle={`${run.month} · ${run.staff_count} staff`}
                meta={<StatusBadge status={run.status} />}
                fields={[
                  { label: 'Gross', value: formatCurrency(run.total_gross), mono: true },
                  { label: 'Deductions', value: formatCurrency(run.total_deductions), mono: true },
                  { label: 'Net', value: formatCurrency(run.total_net), mono: true },
                ]}
                actions={
                  <div className="flex flex-wrap gap-2">
                    {run.status === 'draft' && canPayroll && <Button size="sm" onClick={() => verify.mutate(run.id)}>Verify</Button>}
                    {run.status === 'verified' && can('hr.payroll.approve') && <Button size="sm" onClick={() => approve.mutate(run.id)}>Approve</Button>}
                    <Button variant="outline" size="sm" onClick={() => void openPayslip(run.id)}>Payslip</Button>
                  </div>
                }
              />
            ))}
          </CardList>
          <Pagination page={runPage} lastPage={runs.data?.meta?.last_page ?? 1} total={runs.data?.meta?.total} totalLabel="runs" isFetching={runs.isFetching} onPageChange={setRunPage} />
        </TabsContent>
      </Tabs>

      <Dialog open={leaveOpen} onOpenChange={setLeaveOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Request leave</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Leave type</Label>
              <select value={leaveType} onChange={(e) => setLeaveType(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select type</option>
                {(leaveTypes.data?.data ?? []).map((type) => <option key={type.id} value={type.id}>{type.name} · {type.annual_days} days</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>From</Label><Input type="date" value={leaveFrom} onChange={(e) => setLeaveFrom(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>To</Label><Input type="date" value={leaveTo} onChange={(e) => setLeaveTo(e.target.value)} /></div>
            </div>
            <div className="grid gap-1.5"><Label>Reason</Label><Input value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeaveOpen(false)}>Cancel</Button>
            <Button loading={requestLeave.isPending} disabled={!leaveType || !leaveFrom || !leaveTo} onClick={() => requestLeave.mutate()}>Submit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={payrollOpen} onOpenChange={setPayrollOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Generate payroll</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label>Month</Label><Input type="month" value={payrollMonth} onChange={(e) => setPayrollMonth(e.target.value)} /></div>
            <div className="space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Overtime, bonus &amp; deductions per employee</p>
              {(employees.data?.data ?? []).map((employee) => {
                const line = payrollLines.find((l) => l.user_id === employee.user_id) ?? {
                  user_id: employee.user_id, overtime_hours: '0', bonus: '0', deductions: [],
                }
                const updateLine = (patch: Partial<typeof line>) =>
                  setPayrollLines((prev) => [...prev.filter((l) => l.user_id !== employee.user_id), { ...line, ...patch }])

                return (
                  <div key={employee.user_id} className="space-y-2 rounded-lg border border-border p-2.5">
                    <div className="grid grid-cols-[1fr_100px_100px] items-center gap-2">
                      <span className="truncate text-sm font-medium">{employee.name}</span>
                      <Input type="number" min="0" step="0.5" placeholder="OT hours" value={line.overtime_hours} onChange={(e) => updateLine({ overtime_hours: e.target.value })} />
                      <Input type="number" min="0" step="0.01" placeholder="Bonus" value={line.bonus} onChange={(e) => updateLine({ bonus: e.target.value })} />
                    </div>
                    <div className="space-y-1.5 border-t border-border/60 pt-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Deductions</span>
                        <Button variant="ghost" size="sm" onClick={() => updateLine({ deductions: [...line.deductions, { label: '', amount: '' }] })}>
                          <Plus className="h-3 w-3" /> Add deduction
                        </Button>
                      </div>
                      {line.deductions.map((row, index) => (
                        <div key={index} className="grid grid-cols-[1fr_100px_auto] gap-2">
                          <Input placeholder="e.g. Advance" value={row.label} onChange={(e) => updateLine({ deductions: line.deductions.map((r, i) => i === index ? { ...r, label: e.target.value } : r) })} />
                          <Input type="number" min="0" step="0.01" placeholder="Amount" value={row.amount} onChange={(e) => updateLine({ deductions: line.deductions.map((r, i) => i === index ? { ...r, amount: e.target.value } : r) })} />
                          <Button variant="ghost" size="icon-sm" onClick={() => updateLine({ deductions: line.deductions.filter((_, i) => i !== index) })}>
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayrollOpen(false)}>Cancel</Button>
            <Button loading={generate.isPending} onClick={() => generate.mutate()}>Generate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={attendanceOpen !== null} onOpenChange={(open) => !open && setAttendanceOpen(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{attendanceOpen === 'in' ? 'Check in for staff' : 'Check out for staff'}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Staff member</Label>
              <select value={attendanceTarget} onChange={(e) => setAttendanceTarget(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select staff</option>
                {(employees.data?.data ?? []).map((employee) => (
                  <option key={employee.user_id} value={employee.user_id}>{employee.name}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Note (optional)</Label>
              <Input value={attendanceNote} onChange={(e) => setAttendanceNote(e.target.value)} placeholder="e.g. arrived at store" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={captureLocation}>
                <MapPin className="h-4 w-4" />
                {attendanceLocation ? 'Location captured' : 'Capture location'}
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-input px-3 py-2 text-sm">
                <Camera className="h-4 w-4" />
                {attendancePhoto ? 'Photo ready' : 'Take photo'}
                <input
                  type="file" accept="image/*" capture="environment" className="hidden"
                  onChange={(e) => setAttendancePhoto(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            {attendanceLocation && (
              <p className="font-mono text-[10px] text-muted-foreground">
                {attendanceLocation.latitude}, {attendanceLocation.longitude}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttendanceOpen(null)}>Cancel</Button>
            <Button loading={logForStaff.isPending} disabled={!attendanceTarget} onClick={() => logForStaff.mutate()}>
              Record {attendanceOpen === 'in' ? 'check-in' : 'check-out'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={payslip !== null} onOpenChange={(open) => !open && setPayslip(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{payslip?.reference ?? 'Payslip'}</DialogTitle></DialogHeader>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => payslip && downloadPayslipPdf(payslip)}><Download className="h-4 w-4" /> PDF</Button>
            <Button variant="outline" size="sm" onClick={async () => { if (payslip) { try { await downloadPayslipImage(payslip) } catch { toast.error('Could not export image') } } }}><ImageIcon className="h-4 w-4" /> Image</Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</Button>
          </div>
          {payslip && <SupplierDocumentView document={payslipDocument(payslip)} />}
          <DialogFooter><Button variant="outline" onClick={() => setPayslip(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {canManage && <p className="px-1 text-[10px] text-muted-foreground">Only HR Officers and Business Admin can add staff.</p>}
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
