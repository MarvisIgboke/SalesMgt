import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Bell, Building2, CheckCheck, CheckCircle2, ClipboardList, Clock3, Eye, FileSpreadsheet, FileText, Globe, Inbox, MailOpen, Megaphone, Plus, Printer, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CardActions } from '@/components/common/card-actions'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { Pagination } from '@/components/common/pagination'
import { usePagedRows } from '@/features/staff/use-paged-rows'
import { EngagementDocumentPicker, EngagementDocumentList } from '@/features/staff/engagement-document-picker'
import { exportEngagementExcel, exportEngagementPdf, printEngagementReport, type EngagementExportConfig } from '@/features/staff/engagement-export'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { staffApi, type StaffEngagementItem } from '@/lib/api/endpoints/staff'
import { businessApi } from '@/lib/api/endpoints/business'
import { departmentsApi } from '@/lib/api/endpoints/departments'
import { notificationsApi } from '@/lib/api/endpoints/notifications'
import { ApiError } from '@/lib/api/errors'
import { cn, formatDate, formatDateTime, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

export function TasksManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const [title, setTitle] = useState('')
  const [staffId, setStaffId] = useState('')
  const [description, setDescription] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [response, setResponse] = useState<Record<number, string>>({})
  const [docs, setDocs] = useState<File[]>([])
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [submitTaskId, setSubmitTaskId] = useState<number | null>(null)
  const [submitReport, setSubmitReport] = useState('')
  const [submitDocs, setSubmitDocs] = useState<File[]>([])
  const [detailTaskId, setDetailTaskId] = useState<number | null>(null)
  const { can, canAny } = usePermissions()
  const currentUserId = useAuthStore((s) => s.session?.user.id)
  const canComplete = can('staff.edit')
  const canAssign = canAny('staff.edit', 'staff.view', 'store.manage')

  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [filterStaff, setFilterStaff] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))

  const params = {
    user_id: filterStaff ? Number(filterStaff) : undefined,
    status: statusFilter || undefined,
    from: from || undefined,
    to: to || undefined,
  }
  const tasks = useQuery({
    queryKey: ['staff', 'engagement', 'tasks', from, to, filterStaff, statusFilter],
    queryFn: () => staffApi.tasks({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }), enabled: canAssign })
  const staffSummary = useQuery({ queryKey: ['staff', 'summary'], queryFn: () => staffApi.summary(), enabled: canAssign })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })

  const create = useMutation({
    mutationFn: () => staffApi.createTask({ staff_id: Number(staffId), title, description: description || undefined, due_date: dueDate || undefined, documents: docs }),
    onSuccess: () => {
      toast.success('Task assigned')
      setTitle(''); setDescription(''); setDueDate(''); setDocs([])
      setTaskModalOpen(false)
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create task'),
  })
  const submitEvidence = useMutation({
    mutationFn: () => staffApi.submitTask(submitTaskId!, submitReport, submitDocs),
    onSuccess: () => {
      toast.success('Report and evidence submitted for admin review')
      setSubmitTaskId(null); setSubmitReport(''); setSubmitDocs([])
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit task evidence'),
  })
  const review = useMutation({
    mutationFn: ({ id, decision, notes }: { id: number; decision: 'completed' | 'returned' | 'cancelled'; notes?: string }) => staffApi.reviewTask(id, decision, notes),
    onSuccess: (res) => {
      const s = res.data.status
      toast.success(s === 'completed' ? 'Task marked completed' : s === 'cancelled' ? 'Task cancelled' : 'Task returned for revision')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not review task'),
  })

  const rows = tasks.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const submitTaskRow = rows.find((r) => r.id === submitTaskId)
  const detailRow = rows.find((r) => r.id === detailTaskId)
  const completedCount = rows.filter((r) => ['accepted', 'completed'].includes(r.status ?? '')).length
  const openCount = rows.length - completedCount
  const staffCount = staffSummary.data?.data.staff.total ?? (members.data?.data.length ?? 0)
  const taskRibbon = [
    { label: 'Total Tasks', value: formatNumber(rows.length), hint: 'Tasks in selected range', icon: ClipboardList, tone: 'text-primary' },
    { label: 'Total Completed Tasks', value: formatNumber(completedCount), hint: 'Accepted & completed', icon: CheckCircle2, tone: 'text-success' },
    { label: 'Total Open Tasks', value: formatNumber(openCount), hint: 'Assigned, submitted or returned', icon: CheckCheck, tone: 'text-warning' },
    { label: 'Total Staffs', value: formatNumber(staffCount), hint: 'Workforce profiles', icon: Users, tone: 'text-info' },
  ]

  const taskRowActions = (r: StaffEngagementItem) => {
    const status = r.status ?? ''
    const isMine = r.staff_id === currentUserId
    const showSubmit = isMine && ['assigned', 'returned'].includes(status)
    const showReview = canComplete && status === 'submitted'
    if (!showSubmit && !showReview) {
      return <Button size="sm" variant="ghost" onClick={() => setDetailTaskId(r.id)}><Eye className="h-3.5 w-3.5" /> View details</Button>
    }
    return (
      <div className="flex flex-wrap items-center justify-end gap-1">
        <Button size="sm" variant="ghost" onClick={() => setDetailTaskId(r.id)}><Eye className="h-3.5 w-3.5" /> Details</Button>
        {showSubmit && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => { setSubmitTaskId(r.id); setSubmitReport(r.report ?? ''); setSubmitDocs([]) }}
          >
            <ClipboardList className="h-3.5 w-3.5" /> Submit report
          </Button>
        )}
        {showReview && (
          <>
            <input
              value={response[r.id] ?? ''}
              onChange={(e) => setResponse((p) => ({ ...p, [r.id]: e.target.value }))}
              placeholder="Review notes"
              className="h-7 w-28 rounded border border-input bg-background px-2 text-[10px]"
            />
            <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: r.id, decision: 'completed', notes: response[r.id] })}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark completed
            </Button>
            <Button variant="ghost" size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: r.id, decision: 'returned', notes: response[r.id] })}>
              Return
            </Button>
          </>
        )}
      </div>
    )
  }

  return (
    <>
    <StaffPageShell
      title="Tasks Management"
      description="Assign, track and review staff tasks."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {taskRibbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>{card.value}</p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={canAssign ? <Button size="sm" onClick={() => setTaskModalOpen(true)}><Plus className="h-3.5 w-3.5" /> New task</Button> : undefined}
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
                <select value={filterStaff} onChange={(e) => setFilterStaff(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="">All staff</option>
                  {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All statuses</option>
                <option value="assigned">Assigned</option>
                <option value="submitted">Submitted</option>
                <option value="completed">Completed</option>
                <option value="returned">Returned</option>
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d))
              setFilterStaff('')
              setStatusFilter('')
            }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Staff Tasks"
            subtitle={`${rows.length} tasks · ${openCount} open`}
            rows={pagedRows}
            columns={[
              { key: 'title', label: 'Task', render: (r) => (
                <button type="button" onClick={() => setDetailTaskId(r.id)} className="text-left font-semibold text-primary hover:underline">
                  {r.title ?? 'Task'}
                </button>
              ) },
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'due', label: 'Due', render: (r) => r.due_date ? formatDate(r.due_date) : '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'pending'} /> },
              { key: 'evidence', label: 'Report / Evidence', render: (r) => (
                <div className="max-w-64 space-y-1">
                  <p className="truncate text-xs">{r.report ?? '—'}</p>
                  <EngagementDocumentList documents={r.documents} />
                </div>
              ) },
              { key: 'actions', label: 'Actions', align: 'right', render: (r) => taskRowActions(r) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setDetailTaskId(r.id)} className="text-left font-semibold text-primary hover:underline">
                {r.title ?? 'Task'}
              </button>
            )}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'}${r.due_date ? ` · due ${formatDate(r.due_date)}` : ''}`}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'pending'} />}
            cardFields={(r) => [
              { label: 'Description', value: r.description ?? '—' },
              { label: 'Report', value: r.report ?? '—' },
              ...(r.documents?.length ? [{ label: 'Evidence', value: <EngagementDocumentList documents={r.documents} /> }] : []),
              ...(r.review_notes ? [{ label: 'Review note', value: r.review_notes }] : []),
            ]}
            cardActions={(r) => taskRowActions(r)}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={tasks.isLoading}
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="tasks" onPageChange={onPageChange} />
        </>
      )}
      </StaffPageShell>

      <Dialog open={taskModalOpen} onOpenChange={setTaskModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader className="flex-row items-center justify-between">
            <DialogTitle>New task</DialogTitle>
            <button type="button" aria-label="Close" onClick={() => setTaskModalOpen(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select staff</option>
                {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Task title</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task title" className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Description</span>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional description" rows={4} />
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Due date</span>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm" />
            </div>
            <EngagementDocumentPicker files={docs} onChange={setDocs} />
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setTaskModalOpen(false)}>Cancel</Button>
              <Button size="sm" disabled={!staffId || !title || create.isPending} onClick={() => create.mutate()}>
                <Plus className="h-3.5 w-3.5" /> Assign task
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={submitTaskId !== null} onOpenChange={(open) => { if (!open) { setSubmitTaskId(null); setSubmitReport(''); setSubmitDocs([]) } }}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader className="flex-row items-center justify-between">
            <DialogTitle>Submit task report</DialogTitle>
            <button type="button" aria-label="Close" onClick={() => { setSubmitTaskId(null); setSubmitReport(''); setSubmitDocs([]) }} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            {submitTaskRow && (
              <div className="rounded-xl border border-border/70 bg-surface-sunken/50 px-3 py-2">
                <p className="text-sm font-semibold">{submitTaskRow.title}</p>
                {submitTaskRow.description && <p className="mt-1 text-xs text-muted-foreground">{submitTaskRow.description}</p>}
                {submitTaskRow.review_notes && <p className="mt-1 text-xs text-warning">Review note: {submitTaskRow.review_notes}</p>}
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Completion report</span>
              <Textarea
                value={submitReport}
                onChange={(e) => setSubmitReport(e.target.value)}
                placeholder="Describe how the task was completed..."
                rows={5}
              />
            </div>
            {submitTaskRow?.documents?.length ? (
              <div className="grid gap-1.5">
                <span className="font-mono text-[9px] uppercase text-muted-foreground">Previously submitted evidence</span>
                <EngagementDocumentList documents={submitTaskRow.documents} />
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Evidence documents</span>
              <EngagementDocumentPicker files={submitDocs} onChange={setSubmitDocs} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => { setSubmitTaskId(null); setSubmitReport(''); setSubmitDocs([]) }}>Cancel</Button>
              <Button size="sm" disabled={!submitReport.trim() || submitDocs.length === 0 || submitEvidence.isPending} onClick={() => submitEvidence.mutate()}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Submit for review
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={detailTaskId !== null} onOpenChange={(open) => { if (!open) setDetailTaskId(null) }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {detailRow && (() => {
            const status = detailRow.status ?? 'assigned'
            const isMine = detailRow.staff_id === currentUserId
            const showSubmit = isMine && ['assigned', 'returned'].includes(status)
            const showReview = canComplete && status === 'submitted'
            const meta = [
              { label: 'Assigned to', value: detailRow.staff_name ?? '—' },
              { label: 'Due date', value: detailRow.due_date ? formatDate(detailRow.due_date) : '—' },
              { label: 'Submitted', value: detailRow.submitted_at ? formatDateTime(detailRow.submitted_at) : '—' },
              { label: 'Reviewed', value: detailRow.reviewed_at ? formatDateTime(detailRow.reviewed_at) : '—' },
            ]
            return (
              <>
                <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                    <div className="min-w-0">
                      <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Task details</span>
                      <DialogTitle className="mt-1 text-lg leading-tight">{detailRow.title ?? 'Task'}</DialogTitle>
                      <DialogDescription>Task #{detailRow.id} · {detailRow.staff_name ?? 'Unassigned'}</DialogDescription>
                    </div>
                    <StatusBadge status={status} />
                  </div>
                </DialogHeader>
                <div className="grid gap-4">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
                    {meta.map((m) => (
                      <div key={m.label} className="min-w-0">
                        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{m.label}</p>
                        <p className="mt-1 truncate text-xs font-medium" title={m.value}>{m.value}</p>
                      </div>
                    ))}
                  </div>
                  <section className="space-y-1.5">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Description</h4>
                    <p className="whitespace-pre-wrap text-sm">{detailRow.description || 'No description provided.'}</p>
                  </section>
                  <section className="space-y-1.5 rounded-xl border border-border/70 bg-surface-elevated p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Submitted report</h4>
                    <p className="whitespace-pre-wrap text-sm">{detailRow.report || 'No report has been submitted yet.'}</p>
                  </section>
                  <section className="space-y-2">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents & evidence</h4>
                    {detailRow.documents?.length ? (
                      <div className="space-y-2">
                        <EngagementDocumentList documents={detailRow.documents} />
                        <p className="font-mono text-[9px] text-muted-foreground">Click a document to preview or open it.</p>
                      </div>
                    ) : <p className="text-xs text-muted-foreground">No documents attached.</p>}
                  </section>
                  {detailRow.review_notes && (
                    <section className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-3">
                      <h4 className="font-mono text-[10px] uppercase tracking-wider text-warning">Review note</h4>
                      <p className="whitespace-pre-wrap text-sm">{detailRow.review_notes}</p>
                    </section>
                  )}
                  {(showSubmit || showReview) && (
                    <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-primary/40 bg-surface-sunken/30 p-3">
                      {showSubmit && (
                        <Button size="sm" onClick={() => {
                          setSubmitTaskId(detailRow.id); setSubmitReport(detailRow.report ?? ''); setSubmitDocs([])
                          setDetailTaskId(null)
                        }}>
                          <ClipboardList className="h-3.5 w-3.5" /> Submit report & evidence
                        </Button>
                      )}
                      {(showReview || (canAssign && !['completed', 'cancelled'].includes(status))) && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={response[detailRow.id] ?? ''}
                            onChange={(e) => setResponse((p) => ({ ...p, [detailRow.id]: e.target.value }))}
                            placeholder="Review note (optional)"
                            className="h-8 w-48 text-xs"
                          />
                          {showReview && (
                            <>
                              <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: detailRow.id, decision: 'completed', notes: response[detailRow.id] })}>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Mark completed
                              </Button>
                              <Button size="sm" variant="outline" disabled={review.isPending} onClick={() => review.mutate({ id: detailRow.id, decision: 'returned', notes: response[detailRow.id] })}>
                                Return
                              </Button>
                            </>
                          )}
                          {canAssign && !['completed', 'cancelled'].includes(status) && (
                            <Button size="sm" variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ id: detailRow.id, decision: 'cancelled', notes: response[detailRow.id] })}>
                              Cancel task
                            </Button>
                          )}
                        </div>
                      )}
                    </section>
                  )}
                </div>
                <div className="flex justify-end border-t border-border/70 pt-4">
                  <Button variant="outline" size="sm" onClick={() => setDetailTaskId(null)}>Close</Button>
                </div>
              </>
            )
          })()}
        </DialogContent>
      </Dialog>
    </>
  )
}

export function QueryManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const { can, canAny } = usePermissions()
  const canManage = canAny('staff.edit', 'store.manage')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [staffFilter, setStaffFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [staffId, setStaffId] = useState('')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [docs, setDocs] = useState<File[]>([])
  const [responses, setResponses] = useState<Record<number, string>>({})

  const params = {
    user_id: staffFilter ? Number(staffFilter) : undefined,
    status: statusFilter || undefined,
    from: from || undefined,
    to: to || undefined,
  }
  const queries = useQuery({
    queryKey: ['staff', 'engagement', 'queries', from, to, staffFilter, statusFilter],
    queryFn: () => staffApi.queries({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }), enabled: can('staff.view') })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })

  const create = useMutation({
    mutationFn: () => staffApi.createQuery({ staff_id: Number(staffId), title, message, documents: docs }),
    onSuccess: () => {
      toast.success('Query raised'); setTitle(''); setMessage(''); setDocs([]); setStaffId('')
      setModalOpen(false); reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not raise query'),
  })
  const respond = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => staffApi.respondQuery(id, text),
    onSuccess: () => { toast.success('Response sent'); setResponses((p) => ({ ...p, [detailId ?? 0]: '' })); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not respond'),
  })

  const rows = queries.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const detailRow = rows.find((r) => r.id === detailId)
  const openCount = rows.filter((r) => (r.status ?? 'open') === 'open').length
  const resolvedCount = rows.length - openCount
  const documentCount = rows.reduce((sum, r) => sum + (r.documents?.length ?? 0), 0)
  const stats = [
    { label: 'Total Queries', value: rows.length, hint: 'Queries in selected range', icon: ClipboardList, tone: 'text-primary' },
    { label: 'Total Open Queries', value: openCount, hint: 'Awaiting response', icon: Clock3, tone: 'text-warning' },
    { label: 'Total Resolved Queries', value: resolvedCount, hint: 'Responded in range', icon: CheckCircle2, tone: 'text-success' },
    { label: 'Total Documents', value: documentCount, hint: 'Attached files', icon: FileText, tone: 'text-info' },
  ]
  const exportConfig: EngagementExportConfig = {
    title: 'Query Management',
    filename: 'staff-queries',
    sheetName: 'Queries',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Staff', value: staffFilter ? (members.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff' },
      { label: 'Status', value: statusFilter || 'All' },
    ],
    stats: stats.map((s) => ({ label: s.label, value: s.value })),
    headers: ['Subject', 'Staff', 'Status', 'Message', 'Response', 'Documents', 'Date'],
    rowValues: (r) => [
      r.title ?? '', r.staff_name ?? '', r.status ?? '', r.message ?? '', r.response ?? '',
      String(r.documents?.length ?? 0), r.created_at ? formatDateTime(r.created_at) : '',
    ],
  }

  return (
    <>
    <StaffPageShell
      title="Query Management"
      description="Staff queries and management responses."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {stats.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>{formatNumber(card.value)}</p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <Button size="sm" onClick={() => setModalOpen(true)}><Plus className="h-3.5 w-3.5" /> New query</Button>}
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(rows, exportConfig) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(rows, exportConfig) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(rows, exportConfig) },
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
                  {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-40 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d)); setStaffFilter(''); setStatusFilter('')
            }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Staff Queries"
            subtitle={`${rows.length} queries · ${openCount} open`}
            rows={pagedRows}
            columns={[
              { key: 'title', label: 'Subject', render: (r) => (
                <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? 'Query'}</button>
              ) },
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'open'} /> },
              { key: 'message', label: 'Message', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.message ?? ''}>{r.message || '—'}</span> },
              { key: 'response', label: 'Response', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.response ?? ''}>{r.response || '—'}</span> },
              { key: 'documents', label: 'Documents', render: (r) => <EngagementDocumentList documents={r.documents} /> },
              { key: 'actions', label: 'Details', align: 'right', render: (r) => (
                <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}><Eye className="h-3.5 w-3.5" /> View</Button>
              ) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? 'Query'}</button>
            )}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'}${r.message ? ` · ${r.message}` : ''}`}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'open'} />}
            cardFields={(r) => [
              { label: 'Message', value: r.message ?? '—' },
              { label: 'Response', value: r.response ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}>View details</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={queries.isLoading}
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="queries" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>

    <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setTitle(''); setMessage(''); setDocs([]); setStaffId('') } }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader className="flex-row items-center justify-between">
          <div>
            <DialogTitle>New query</DialogTitle>
            <DialogDescription>Raise a query with supporting documents.</DialogDescription>
          </div>
          <button type="button" aria-label="Close" onClick={() => setModalOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
            <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">Select staff</option>
              {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Subject</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Query subject" />
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Message</span>
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe the query" rows={4} />
          </div>
          <EngagementDocumentPicker files={docs} onChange={setDocs} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!staffId || !title.trim() || !message.trim() || create.isPending} onClick={() => create.mutate()}>
              <Plus className="h-3.5 w-3.5" /> Raise query
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {detailRow && (() => {
          const status = detailRow.status ?? 'open'
          const showRespond = canManage && status === 'open'
          const meta = [
            { label: 'Staff', value: detailRow.staff_name ?? '—' },
            { label: 'Status', value: status },
            { label: 'Created', value: detailRow.created_at ? formatDateTime(detailRow.created_at) : '—' },
            { label: 'Responded', value: detailRow.responded_at ? formatDateTime(detailRow.responded_at) : '—' },
          ]
          return (
            <>
              <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                  <div className="min-w-0">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Query details</span>
                    <DialogTitle className="mt-1 text-lg leading-tight">{detailRow.title ?? 'Query'}</DialogTitle>
                    <DialogDescription>Query #{detailRow.id} · {detailRow.staff_name ?? 'Staff'}</DialogDescription>
                  </div>
                  <StatusBadge status={status} />
                </div>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
                  {meta.map((m) => (
                    <div key={m.label} className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{m.label}</p>
                      <p className="mt-1 truncate text-xs font-medium" title={m.value}>{m.value}</p>
                    </div>
                  ))}
                </div>
                <section className="space-y-1.5 rounded-xl border border-border/70 bg-surface-elevated p-3">
                  <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message</h4>
                  <p className="whitespace-pre-wrap text-sm">{detailRow.message || '—'}</p>
                </section>
                <section className="space-y-2">
                  <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents</h4>
                  {detailRow.documents?.length ? (
                    <div className="space-y-2">
                      <EngagementDocumentList documents={detailRow.documents} />
                      <p className="font-mono text-[9px] text-muted-foreground">Click a document to preview or open it.</p>
                    </div>
                  ) : <p className="text-xs text-muted-foreground">No documents attached.</p>}
                </section>
                {detailRow.response && (
                  <section className="space-y-1.5 rounded-xl border border-success/40 bg-success/10 p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-success">Response</h4>
                    <p className="whitespace-pre-wrap text-sm">{detailRow.response}</p>
                  </section>
                )}
                {showRespond && (
                  <section className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-surface-sunken/30 p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-primary">Send response</h4>
                    <Textarea
                      value={responses[detailRow.id] ?? ''}
                      onChange={(e) => setResponses((p) => ({ ...p, [detailRow.id]: e.target.value }))}
                      placeholder="Write a response..."
                      rows={3}
                    />
                    <Button size="sm" disabled={!responses[detailRow.id]?.trim() || respond.isPending} onClick={() => respond.mutate({ id: detailRow.id, text: responses[detailRow.id] })}>
                      Send response
                    </Button>
                  </section>
                )}
              </div>
              <div className="flex justify-end border-t border-border/70 pt-4">
                <Button variant="outline" size="sm" onClick={() => setDetailId(null)}>Close</Button>
              </div>
            </>
          )
        })()}
      </DialogContent>
    </Dialog>
    </>
  )
}

export function CommentsManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const { can, canAny } = usePermissions()
  const canManage = canAny('staff.edit', 'store.manage')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [staffFilter, setStaffFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [type, setType] = useState('comment')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [responses, setResponses] = useState<Record<number, string>>({})
  const [docs, setDocs] = useState<File[]>([])

  const params = {
    user_id: staffFilter ? Number(staffFilter) : undefined,
    status: statusFilter || undefined,
    type: typeFilter || undefined,
    from: from || undefined,
    to: to || undefined,
  }
  const comments = useQuery({
    queryKey: ['staff', 'engagement', 'comments', from, to, staffFilter, statusFilter, typeFilter],
    queryFn: () => staffApi.comments({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }), enabled: can('staff.view') })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })
  const create = useMutation({
    mutationFn: () => staffApi.createComment({ type, title: title.trim() || undefined, body, documents: docs }),
    onSuccess: () => {
      toast.success('Comment posted'); setTitle(''); setBody(''); setDocs([]); setType('comment')
      setModalOpen(false); reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not post comment'),
  })
  const respond = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => staffApi.respondComment(id, text),
    onSuccess: () => { toast.success('Response posted'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not respond'),
  })
  const markRead = useMutation({
    mutationFn: (id: number) => staffApi.markCommentRead(id),
    onSuccess: () => { toast.success('Comment marked as read'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not mark comment as read'),
  })

  const rows = comments.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const detailRow = rows.find((r) => r.id === detailId)
  const openCount = rows.filter((r) => (r.status ?? 'open') === 'open').length
  const acknowledgedCount = rows.length - openCount
  const complaintCount = rows.filter((r) => r.type === 'complaint').length
  const documentCount = rows.reduce((sum, r) => sum + (r.documents?.length ?? 0), 0)
  const stats = [
    { label: 'Total Comments', value: rows.length, hint: 'Comments in selected range', icon: ClipboardList, tone: 'text-primary' },
    { label: 'Total Open Comments', value: openCount, hint: 'Awaiting response', icon: Clock3, tone: 'text-warning' },
    { label: 'Total Acknowledged', value: acknowledgedCount, hint: 'Responded in range', icon: CheckCircle2, tone: 'text-success' },
    { label: 'Total Complaints', value: complaintCount, hint: `${formatNumber(documentCount)} attached documents`, icon: AlertTriangle, tone: 'text-destructive' },
  ]
  const exportConfig: EngagementExportConfig = {
    title: 'Comments Management',
    filename: 'staff-comments',
    sheetName: 'Comments',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Staff', value: staffFilter ? (members.data?.data.find((m) => String(m.id) === staffFilter)?.name ?? 'Selected staff') : 'All staff' },
      { label: 'Status', value: statusFilter || 'All' },
      { label: 'Type', value: typeFilter || 'All' },
    ],
    stats: stats.map((s) => ({ label: s.label, value: s.value })),
    headers: ['Title', 'Staff', 'Type', 'Status', 'Body', 'Response', 'Documents', 'Date'],
    rowValues: (r) => [
      r.title ?? '', r.staff_name ?? '', r.type ?? '', r.status ?? '', r.body ?? '', r.response ?? '',
      String(r.documents?.length ?? 0), r.created_at ? formatDateTime(r.created_at) : '',
    ],
  }

  return (
    <>
    <StaffPageShell
      title="Comments Management"
      description="Staff comments, feedback and responses."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {stats.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>{formatNumber(card.value)}</p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setModalOpen(true)}><Plus className="h-3.5 w-3.5" /> New comment</Button>
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(rows, exportConfig) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(rows, exportConfig) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(rows, exportConfig) },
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
                  {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            )}
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-36 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="acknowledged">Acknowledged</option>
              </select>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Type</span>
              <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="h-9 w-36 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All types</option>
                <option value="comment">Comment</option>
                <option value="suggestion">Suggestion</option>
                <option value="complaint">Complaint</option>
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d)); setStaffFilter(''); setStatusFilter(''); setTypeFilter('')
            }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Staff Comments"
            subtitle={`${rows.length} comments · ${openCount} open`}
            rows={pagedRows}
            columns={[
              { key: 'title', label: 'Title', render: (r) => (
                <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? r.body ?? 'Comment'}</button>
              ) },
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'type', label: 'Type', render: (r) => <Badge variant="outline">{r.type ?? '—'}</Badge> },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'open'} /> },
              { key: 'body', label: 'Body', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.body ?? ''}>{r.body || '—'}</span> },
              { key: 'response', label: 'Response', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.response ?? ''}>{r.response || '—'}</span> },
              { key: 'documents', label: 'Documents', render: (r) => <EngagementDocumentList documents={r.documents} /> },
              { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'actions', label: 'Details', align: 'right', render: (r) => (
                <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}><Eye className="h-3.5 w-3.5" /> View</Button>
              ) },
            ]}
            cardTitle={(r: StaffEngagementItem) => (
              <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? r.body ?? 'Comment'}</button>
            )}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'}${r.created_at ? ` · ${formatDateTime(r.created_at)}` : ''}`}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'open'} />}
            cardFields={(r) => [
              { label: 'Type', value: r.type ?? '—' },
              { label: 'Body', value: r.body ?? '—' },
              { label: 'Response', value: r.response ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}>View details</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={comments.isLoading}
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="comments" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>

    <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setTitle(''); setBody(''); setDocs([]); setType('comment') } }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader className="flex-row items-center justify-between">
          <div>
            <DialogTitle>New comment</DialogTitle>
            <DialogDescription>Post feedback, a suggestion or a complaint with supporting documents.</DialogDescription>
          </div>
          <button type="button" aria-label="Close" onClick={() => setModalOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="comment">Comment</option>
                <option value="suggestion">Suggestion</option>
                <option value="complaint">Complaint</option>
              </select>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Title (optional)</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional title" />
            </div>
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Body</span>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment" rows={4} />
          </div>
          <EngagementDocumentPicker files={docs} onChange={setDocs} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!body.trim() || create.isPending} onClick={() => create.mutate()}>
              <Plus className="h-3.5 w-3.5" /> Post comment
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {detailRow && (() => {
          const status = detailRow.status ?? 'open'
          const showRespond = canManage && status === 'open'
          const meta = [
            { label: 'Staff', value: detailRow.staff_name ?? '—' },
            { label: 'Type', value: detailRow.type ?? '—' },
            { label: 'Created', value: detailRow.created_at ? formatDateTime(detailRow.created_at) : '—' },
            { label: 'Responded', value: detailRow.responded_at ? formatDateTime(detailRow.responded_at) : '—' },
          ]
          return (
            <>
              <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                  <div className="min-w-0">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Comment details</span>
                    <DialogTitle className="mt-1 text-lg leading-tight">{detailRow.title ?? detailRow.body ?? 'Comment'}</DialogTitle>
                    <DialogDescription>Comment #{detailRow.id} · {detailRow.staff_name ?? 'Staff'}</DialogDescription>
                  </div>
                  <StatusBadge status={status} />
                </div>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-border/70 bg-surface-sunken/40 p-3 sm:grid-cols-4">
                  {meta.map((m) => (
                    <div key={m.label} className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{m.label}</p>
                      <p className="mt-1 truncate text-xs font-medium" title={m.value}>{m.value}</p>
                    </div>
                  ))}
                </div>
                <section className="space-y-1.5 rounded-xl border border-border/70 bg-surface-elevated p-3">
                  <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Body</h4>
                  <p className="whitespace-pre-wrap text-sm">{detailRow.body || '—'}</p>
                </section>
                <section className="space-y-2">
                  <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents</h4>
                  {detailRow.documents?.length ? (
                    <div className="space-y-2">
                      <EngagementDocumentList documents={detailRow.documents} />
                      <p className="font-mono text-[9px] text-muted-foreground">Click a document to preview or open it.</p>
                    </div>
                  ) : <p className="text-xs text-muted-foreground">No documents attached.</p>}
                </section>
                {detailRow.response && (
                  <section className="space-y-1.5 rounded-xl border border-success/40 bg-success/10 p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-success">Response</h4>
                    <p className="whitespace-pre-wrap text-sm">{detailRow.response}</p>
                  </section>
                )}
                {showRespond && (
                  <section className="space-y-2 rounded-xl border border-dashed border-primary/40 bg-surface-sunken/30 p-3">
                    <h4 className="font-mono text-[10px] uppercase tracking-wider text-primary">Send response</h4>
                    <Textarea
                      value={responses[detailRow.id] ?? ''}
                      onChange={(e) => setResponses((p) => ({ ...p, [detailRow.id]: e.target.value }))}
                      placeholder="Write a response..."
                      rows={3}
                    />
                    <Button size="sm" disabled={!responses[detailRow.id]?.trim() || respond.isPending} onClick={() => respond.mutate({ id: detailRow.id, text: responses[detailRow.id] })}>
                      Send response
                    </Button>
                  </section>
                )}
              </div>
              <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
                {canManage && !detailRow.read_at && (
                  <Button variant="outline" size="sm" loading={markRead.isPending} onClick={() => markRead.mutate(detailRow.id)}>
                    Mark as read
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setDetailId(null)}>Close</Button>
              </div>
            </>
          )
        })()}
      </DialogContent>
    </Dialog>
    </>
  )
}

export function StaffNotificationsPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const notifications = useQuery({ queryKey: ['notifications', 'all'], queryFn: () => notificationsApi.list({ per_page: 100 }) })
  const summary = useQuery({ queryKey: ['notifications', 'summary'], queryFn: () => notificationsApi.summary(), placeholderData: (prev) => prev })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['notifications'] })

  const markRead = useMutation({
    mutationFn: (id: number) => notificationsApi.markRead(id),
    onSuccess: reload,
  })
  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => { toast.success('All notifications marked read'); reload() },
  })

  const stats = summary.data?.data
  const notificationRibbon = [
    { label: 'Total Notifications', value: formatNumber(stats?.total ?? 0), hint: 'All notifications', icon: Bell, tone: 'text-primary' },
    { label: 'Total Unread', value: formatNumber(stats?.unread ?? 0), hint: 'Awaiting attention', icon: Inbox, tone: 'text-warning' },
    { label: 'Total Read', value: formatNumber(stats?.read ?? 0), hint: `${formatNumber(stats?.read_rate_pct ?? 0)}% read rate`, icon: MailOpen, tone: 'text-success' },
    { label: 'Action Required', value: formatNumber(stats?.action_required ?? 0), hint: 'Unread critical & warning', icon: AlertTriangle, tone: 'text-destructive' },
  ]
  const rows = notifications.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  return (
    <StaffPageShell
      title="Notifications"
      description="System and staff notifications across the business."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {notificationRibbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={<Button size="sm" variant="outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}><CheckCheck className="h-3.5 w-3.5" /> Mark all read</Button>}
    >
      {({ viewMode, setViewMode }) => (
        <>
        <StaffDataPanel
          title="Notifications"
          subtitle={`${rows.filter((r) => !r.is_read).length} unread of ${rows.length}`}
          rows={pagedRows}
          columns={[
            { key: 'title', label: 'Title', render: (r) => r.title },
            { key: 'category', label: 'Category', render: (r) => <Badge variant="outline">{r.category}</Badge> },
            { key: 'severity', label: 'Severity', render: (r) => <StatusBadge status={r.severity} /> },
            { key: 'date', label: 'Date', render: (r) => formatDateTime(r.created_at) },
            { key: 'status', label: 'Status', render: (r) => (r.is_read ? <Badge variant="secondary">Read</Badge> : <Badge variant="default">New</Badge>) },
            { key: 'actions', label: 'Action', align: 'right', render: (r) => (!r.is_read ? <Button variant="ghost" size="sm" onClick={() => markRead.mutate(r.id)}>Mark read</Button> : '—') },
          ]}
          cardTitle={(r) => r.title}
          cardSubtitle={(r) => r.body ?? ''}
          cardMeta={(r) => (r.is_read ? <Badge variant="secondary">Read</Badge> : <Badge variant="default">New</Badge>)}
          cardFields={(r) => [{ label: 'Category', value: r.category }, { label: 'Severity', value: r.severity }]}
          cardActions={(r) => (!r.is_read ? <Button variant="ghost" size="sm" onClick={() => markRead.mutate(r.id)}>Mark read</Button> : undefined)}
          viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
          loading={notifications.isLoading}
        />
        <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="notifications" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>
  )
}

export function AnnouncementsManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const { canAny } = usePermissions()
  const canManage = canAny('staff.edit', 'store.manage')
  const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const [from, setFrom] = useState(() => localDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(() => localDate(new Date()))
  const [audienceFilter, setAudienceFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState('all')
  const [branchId, setBranchId] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [docs, setDocs] = useState<File[]>([])

  const params = {
    audience: audienceFilter || undefined,
    from: from || undefined,
    to: to || undefined,
  }
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff', 'engagement', 'announcements'] })
  const announcements = useQuery({
    queryKey: ['staff', 'engagement', 'announcements', from, to, audienceFilter],
    queryFn: () => staffApi.announcements({ ...params, per_page: 100 }),
    placeholderData: (prev) => prev,
  })
  const summary = useQuery({
    queryKey: ['staff', 'engagement', 'announcements', 'summary', from, to, audienceFilter],
    queryFn: () => staffApi.announcementsSummary(params),
    placeholderData: (prev) => prev,
  })
  const branches = useQuery({ queryKey: ['branches', 'list'], queryFn: () => businessApi.listBranches({ per_page: 100 }), enabled: canManage })
  const departments = useQuery({ queryKey: ['departments', 'list'], queryFn: () => departmentsApi.list(), enabled: canManage })

  const create = useMutation({
    mutationFn: () => staffApi.createAnnouncement({
      title, body, audience,
      branch_id: audience === 'branch' ? Number(branchId) || undefined : undefined,
      department_id: audience === 'department' ? Number(departmentId) || undefined : undefined,
      documents: docs,
    }),
    onSuccess: () => {
      toast.success('Announcement posted')
      setTitle(''); setBody(''); setAudience('all'); setBranchId(''); setDepartmentId(''); setDocs([])
      setModalOpen(false); reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not post announcement'),
  })

  const rows = announcements.data?.data ?? []
  const { page, lastPage, pagedRows, onPageChange } = usePagedRows(rows)
  const detailRow = rows.find((r) => r.id === detailId)
  const stats = summary.data?.data
  const ribbon = [
    { label: 'Total Announcements', value: formatNumber(stats?.total_announcements ?? 0), hint: 'Posted in selected range', icon: Megaphone, tone: 'text-primary' },
    { label: 'All Staff Announcements', value: formatNumber(stats?.total_all_staff ?? 0), hint: 'Broadcast to everyone', icon: Globe, tone: 'text-success' },
    { label: 'Targeted Announcements', value: formatNumber(stats?.total_targeted ?? 0), hint: 'Branch or department', icon: Building2, tone: 'text-info' },
    { label: 'Attached Documents', value: formatNumber(stats?.total_documents ?? 0), hint: 'Files on announcements', icon: FileText, tone: 'text-warning' },
  ]
  const audienceLabel = (row: StaffEngagementItem) => row.audience === 'all'
    ? 'All staff'
    : row.audience === 'branch' ? `Branch${row.branch_name ? `: ${row.branch_name}` : ''}`
      : `Department${row.department_name ? `: ${row.department_name}` : ''}`
  const exportConfig: EngagementExportConfig = {
    title: 'Announcements',
    filename: 'staff-announcements',
    sheetName: 'Announcements',
    filters: [
      { label: 'From', value: from || 'Start' },
      { label: 'To', value: to || 'Today' },
      { label: 'Audience', value: audienceFilter || 'All' },
    ],
    stats: ribbon.map((r) => ({ label: r.label, value: r.value })),
    headers: ['Title', 'Audience', 'Published', 'Body', 'Documents'],
    rowValues: (r) => [
      r.title ?? '', audienceLabel(r), r.published_at ? formatDateTime(r.published_at) : '', r.body ?? '', String(r.documents?.length ?? 0),
    ],
  }

  return (
    <>
    <StaffPageShell
      title="Announcements"
      description="Broadcast updates and targeted notices to staff."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      ribbonOverride={
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {ribbon.map((card) => (
            <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
                <card.icon className={cn('h-4 w-4', card.tone)} />
              </div>
              <p className={cn('mt-2 font-mono text-xl font-bold', card.tone)}>
                {summary.isLoading ? '—' : card.value}
              </p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">{card.hint}</p>
            </div>
          ))}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canManage && <Button size="sm" onClick={() => setModalOpen(true)}><Plus className="h-3.5 w-3.5" /> New announcement</Button>}
          <CardActions iconOnly actions={[
            { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => printEngagementReport(rows, exportConfig) },
            { label: 'PDF', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => exportEngagementPdf(rows, exportConfig) },
            { label: 'Excel', icon: <FileSpreadsheet className="h-3.5 w-3.5" />, onClick: () => void exportEngagementExcel(rows, exportConfig) },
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
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Audience</span>
              <select value={audienceFilter} onChange={(e) => setAudienceFilter(e.target.value)} className="h-9 w-44 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">All audiences</option>
                <option value="all">All staff</option>
                <option value="branch">Branch</option>
                <option value="department">Department</option>
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => {
              const d = new Date()
              setFrom(localDate(new Date(d.getFullYear(), d.getMonth(), 1)))
              setTo(localDate(d)); setAudienceFilter('')
            }}>This month</Button>
          </div>

          <StaffDataPanel
            title="Staff Announcements"
            subtitle={`${rows.length} announcements · ${stats?.total_documents ?? 0} documents`}
            rows={pagedRows}
            columns={[
              { key: 'title', label: 'Title', render: (r) => (
                <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? 'Announcement'}</button>
              ) },
              { key: 'audience', label: 'Audience', render: (r) => <Badge variant="outline">{audienceLabel(r)}</Badge> },
              { key: 'published', label: 'Published', render: (r) => r.published_at ? formatDateTime(r.published_at) : '—' },
              { key: 'body', label: 'Message', render: (r) => <span className="block w-56 truncate text-xs text-muted-foreground" title={r.body ?? ''}>{r.body || '—'}</span> },
              { key: 'documents', label: 'Documents', render: (r) => <EngagementDocumentList documents={r.documents} /> },
              { key: 'actions', label: 'Details', align: 'right', render: (r) => (
                <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}><Eye className="h-3.5 w-3.5" /> View</Button>
              ) },
            ]}
            cardTitle={(r) => (
              <button type="button" onClick={() => setDetailId(r.id)} className="text-left font-semibold text-primary hover:underline">{r.title ?? 'Announcement'}</button>
            )}
            cardSubtitle={(r) => `${audienceLabel(r)}${r.published_at ? ` · ${formatDateTime(r.published_at)}` : ''}`}
            cardMeta={(r) => <Badge variant="outline">{r.documents?.length ?? 0} docs</Badge>}
            cardFields={(r) => [
              { label: 'Message', value: r.body ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            cardActions={(r) => <Button variant="ghost" size="sm" onClick={() => setDetailId(r.id)}>View details</Button>}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={announcements.isLoading}
          />
          <Pagination page={page} lastPage={lastPage} total={rows.length} totalLabel="announcements" onPageChange={onPageChange} />
        </>
      )}
    </StaffPageShell>

    <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setTitle(''); setBody(''); setAudience('all'); setBranchId(''); setDepartmentId(''); setDocs([]) } }}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader className="flex-row items-center justify-between">
          <div>
            <DialogTitle>New announcement</DialogTitle>
            <DialogDescription>Broadcast an announcement with optional supporting documents.</DialogDescription>
          </div>
          <button type="button" aria-label="Close" onClick={() => setModalOpen(false)} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </DialogHeader>
        <div className="grid gap-3 py-2">
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Title</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" />
          </div>
          <div className="grid gap-1">
            <span className="font-mono text-[9px] uppercase text-muted-foreground">Message</span>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write the announcement" rows={4} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <span className="font-mono text-[9px] uppercase text-muted-foreground">Audience</span>
              <select value={audience} onChange={(e) => setAudience(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="all">All staff</option>
                <option value="branch">Branch</option>
                <option value="department">Department</option>
              </select>
            </div>
            {audience === 'branch' && (
              <div className="grid gap-1">
                <span className="font-mono text-[9px] uppercase text-muted-foreground">Branch</span>
                <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Select branch</option>
                  {(branches.data?.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
            {audience === 'department' && (
              <div className="grid gap-1">
                <span className="font-mono text-[9px] uppercase text-muted-foreground">Department</span>
                <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Select department</option>
                  {(departments.data?.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
            )}
          </div>
          <EngagementDocumentPicker files={docs} onChange={setDocs} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!title.trim() || !body.trim() || (audience === 'branch' && !branchId) || (audience === 'department' && !departmentId) || create.isPending} onClick={() => create.mutate()}>
              <Plus className="h-3.5 w-3.5" /> Post announcement
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) setDetailId(null) }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        {detailRow && (
          <>
            <DialogHeader className="space-y-2 border-b border-border/70 pb-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
                <div className="min-w-0">
                  <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Announcement details</span>
                  <DialogTitle className="mt-1 text-lg leading-tight">{detailRow.title ?? 'Announcement'}</DialogTitle>
                  <DialogDescription>Published {detailRow.published_at ? formatDateTime(detailRow.published_at) : '—'}</DialogDescription>
                </div>
                <Badge variant="outline">{audienceLabel(detailRow)}</Badge>
              </div>
            </DialogHeader>
            <div className="grid gap-4">
              <section className="space-y-1.5 rounded-xl border border-border/70 bg-surface-elevated p-3">
                <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Message</h4>
                <p className="whitespace-pre-wrap text-sm">{detailRow.body || '—'}</p>
              </section>
              <section className="space-y-2">
                <h4 className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Documents</h4>
                {detailRow.documents?.length ? (
                  <div className="space-y-2">
                    <EngagementDocumentList documents={detailRow.documents} />
                    <p className="font-mono text-[9px] text-muted-foreground">Click a document to preview or open it.</p>
                  </div>
                ) : <p className="text-xs text-muted-foreground">No documents attached.</p>}
              </section>
            </div>
            <div className="flex justify-end border-t border-border/70 pt-4">
              <Button variant="outline" size="sm" onClick={() => setDetailId(null)}>Close</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
    </>
  )
}
