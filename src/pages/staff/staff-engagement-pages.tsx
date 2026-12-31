import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCheck, CheckCircle2, ClipboardList, Eye, Plus, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/common/status-badge'
import { StaffPageShell } from '@/features/staff/staff-page-shell'
import { StaffDataPanel } from '@/features/staff/staff-data-panel'
import { EngagementDocumentPicker, EngagementDocumentList } from '@/features/staff/engagement-document-picker'
import { useStaffAnalytics } from '@/features/staff/use-staff-analytics'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { staffApi, type StaffEngagementItem } from '@/lib/api/endpoints/staff'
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
    queryFn: () => staffApi.tasks(params),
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
    mutationFn: ({ id, decision, notes }: { id: number; decision: 'completed' | 'returned'; notes?: string }) => staffApi.reviewTask(id, decision, notes),
    onSuccess: (res) => { toast.success(res.data.status === 'completed' ? 'Task marked completed' : 'Task returned for revision'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not review task'),
  })

  const rows = tasks.data?.data ?? []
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
            rows={rows}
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
                      {showReview && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={response[detailRow.id] ?? ''}
                            onChange={(e) => setResponse((p) => ({ ...p, [detailRow.id]: e.target.value }))}
                            placeholder="Review note (optional)"
                            className="h-8 w-48 text-xs"
                          />
                          <Button size="sm" disabled={review.isPending} onClick={() => review.mutate({ id: detailRow.id, decision: 'completed', notes: response[detailRow.id] })}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Mark completed
                          </Button>
                          <Button size="sm" variant="destructive" disabled={review.isPending} onClick={() => review.mutate({ id: detailRow.id, decision: 'returned', notes: response[detailRow.id] })}>
                            Return
                          </Button>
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
  const [staffId, setStaffId] = useState('')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [responses, setResponses] = useState<Record<number, string>>({})
  const [docs, setDocs] = useState<File[]>([])

  const queries = useQuery({ queryKey: ['staff', 'engagement', 'queries'], queryFn: () => staffApi.queries() })
  const members = useQuery({ queryKey: ['staff', 'directory'], queryFn: () => staffApi.list({ per_page: 100 }) })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })

  const create = useMutation({
    mutationFn: () => staffApi.createQuery({ staff_id: Number(staffId), title, message, documents: docs }),
    onSuccess: () => { toast.success('Query raised'); setTitle(''); setMessage(''); setDocs([]); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not raise query'),
  })
  const respond = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => staffApi.respondQuery(id, text),
    onSuccess: () => { toast.success('Response sent'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not respond'),
  })

  const rows = queries.data?.data ?? []
  return (
    <StaffPageShell
      title="Query Management"
      description="Staff queries and management responses."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Staff</span>
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className="h-9 w-48 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="">Select staff</option>
                {(members.data?.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Subject</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Query subject" className="h-9 rounded-lg border border-input bg-background px-3 text-xs" /></div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Message</span><Textarea value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Details" rows={3} className="min-h-16 text-xs" /></div>
            <Button size="sm" disabled={!staffId || !title || !message || create.isPending} onClick={() => create.mutate()}><Plus className="h-3.5 w-3.5" /> Raise query</Button>
          </div>
          <EngagementDocumentPicker files={docs} onChange={setDocs} />

          <StaffDataPanel
            title="Staff Queries"
            rows={rows}
            columns={[
              { key: 'title', label: 'Subject', render: (r) => r.title ?? '—' },
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status ?? 'open'} /> },
              { key: 'message', label: 'Message', render: (r) => r.message ?? '—' },
              { key: 'response', label: 'Response', render: (r) => r.response ?? '—' },
              { key: 'actions', label: 'Respond', align: 'right', render: (r) => (
                <div className="flex items-center justify-end gap-1">
                  <input value={responses[r.id] ?? ''} onChange={(e) => setResponses((p) => ({ ...p, [r.id]: e.target.value }))} placeholder="Response" className="h-7 w-28 rounded border border-input bg-background px-1 text-[10px]" />
                  <Button variant="ghost" size="sm" disabled={!responses[r.id] || respond.isPending} onClick={() => respond.mutate({ id: r.id, text: responses[r.id] })}>Send</Button>
                </div>
              ) },
            ]}
            cardTitle={(r) => r.title ?? 'Query'}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'} · ${r.message ?? ''}`}
            cardMeta={(r) => <StatusBadge status={r.status ?? 'open'} />}
            cardFields={(r) => [
              { label: 'Response', value: r.response ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={queries.isLoading}
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function CommentsManagementPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const [type, setType] = useState('comment')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [responses, setResponses] = useState<Record<number, string>>({})
  const [docs, setDocs] = useState<File[]>([])

  const comments = useQuery({ queryKey: ['staff', 'engagement', 'comments'], queryFn: () => staffApi.comments() })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['staff'] })
  const create = useMutation({
    mutationFn: () => staffApi.createComment({ type, title: title || undefined, body, documents: docs }),
    onSuccess: () => { toast.success('Comment posted'); setTitle(''); setBody(''); setDocs([]); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not post comment'),
  })
  const respond = useMutation({
    mutationFn: ({ id, text }: { id: number; text: string }) => staffApi.respondComment(id, text),
    onSuccess: () => { toast.success('Response posted'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not respond'),
  })

  const rows = comments.data?.data ?? []
  return (
    <StaffPageShell
      title="Comments Management"
      description="Staff comments, feedback and responses."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
    >
      {({ viewMode, setViewMode }) => (
        <>
          <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-border/70 bg-surface-elevated p-4">
            <div className="grid gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-36 rounded-lg border border-input bg-background px-2 text-xs">
                <option value="comment">Comment</option><option value="suggestion">Suggestion</option><option value="complaint">Complaint</option>
              </select>
            </div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Title</span><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Optional title" className="h-9 rounded-lg border border-input bg-background px-3 text-xs" /></div>
            <div className="grid flex-1 gap-1"><span className="font-mono text-[9px] uppercase text-muted-foreground">Body</span><Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment" rows={3} className="min-h-16 text-xs" /></div>
            <Button size="sm" disabled={!body || create.isPending} onClick={() => create.mutate()}><Plus className="h-3.5 w-3.5" /> Post</Button>
          </div>
          <EngagementDocumentPicker files={docs} onChange={setDocs} />

          <StaffDataPanel
            title="Staff Comments"
            rows={rows}
            columns={[
              { key: 'title', label: 'Title', render: (r) => r.title ?? r.body ?? '—' },
              { key: 'staff', label: 'Staff', render: (r) => r.staff_name ?? '—' },
              { key: 'type', label: 'Type', render: (r) => r.type ?? '—' },
              { key: 'date', label: 'Date', render: (r) => r.created_at ? formatDateTime(r.created_at) : '—' },
              { key: 'response', label: 'Response', render: (r) => r.response ?? '—' },
              { key: 'actions', label: 'Respond', align: 'right', render: (r) => (
                <div className="flex items-center justify-end gap-1">
                  <input value={responses[r.id] ?? ''} onChange={(e) => setResponses((p) => ({ ...p, [r.id]: e.target.value }))} placeholder="Response" className="h-7 w-28 rounded border border-input bg-background px-1 text-[10px]" />
                  <Button variant="ghost" size="sm" disabled={!responses[r.id] || respond.isPending} onClick={() => respond.mutate({ id: r.id, text: responses[r.id] })}>Send</Button>
                </div>
              ) },
            ]}
            cardTitle={(r: StaffEngagementItem) => r.title ?? r.body ?? 'Comment'}
            cardSubtitle={(r) => `${r.staff_name ?? 'Staff'}${r.created_at ? ` · ${formatDateTime(r.created_at)}` : ''}`}
            cardFields={(r) => [
              { label: 'Type', value: r.type ?? '—' },
              { label: 'Response', value: r.response ?? '—' },
              ...(r.documents?.length ? [{ label: 'Documents', value: <EngagementDocumentList documents={r.documents} /> }] : []),
            ]}
            viewMode={viewMode} onViewModeChange={setViewMode} showSwitch={false}
            loading={comments.isLoading}
          />
        </>
      )}
    </StaffPageShell>
  )
}

export function StaffNotificationsPage() {
  const queryClient = useQueryClient()
  const analytics = useStaffAnalytics()
  const notifications = useQuery({ queryKey: ['notifications', 'all'], queryFn: () => notificationsApi.list({ per_page: 100 }) })

  const markRead = useMutation({
    mutationFn: (id: number) => notificationsApi.markRead(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })
  const markAll = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => { toast.success('All notifications marked read'); void queryClient.invalidateQueries({ queryKey: ['notifications'] }) },
  })

  const rows = notifications.data?.data ?? []
  return (
    <StaffPageShell
      title="Notifications"
      description="System and staff notifications across the business."
      ribbon={analytics.ribbon} ribbonLoading={analytics.loading}
      actions={<Button size="sm" variant="outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}><CheckCheck className="h-3.5 w-3.5" /> Mark all read</Button>}
    >
      {({ viewMode, setViewMode }) => (
        <StaffDataPanel
          title="Notifications"
          subtitle={`${rows.filter((r) => !r.is_read).length} unread of ${rows.length}`}
          rows={rows}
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
      )}
    </StaffPageShell>
  )
}
