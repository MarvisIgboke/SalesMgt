import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock3, Crown, Pencil, Plus, Power, Users } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { LoadingState } from '@/components/common/loading-state'
import {
  attendanceTimePlanApi,
  type AttendanceTimePlan,
  type AttendanceTimePlanInput,
  type StaffTimePlanAssignment,
} from '@/lib/api/endpoints/attendance-time-plans'
import { ApiError } from '@/lib/api/errors'
import { cn, formatDateTime, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

const DAYS = [
  { iso: 1, short: 'Mon', long: 'Monday' },
  { iso: 2, short: 'Tue', long: 'Tuesday' },
  { iso: 3, short: 'Wed', long: 'Wednesday' },
  { iso: 4, short: 'Thu', long: 'Thursday' },
  { iso: 5, short: 'Fri', long: 'Friday' },
  { iso: 6, short: 'Sat', long: 'Saturday' },
  { iso: 7, short: 'Sun', long: 'Sunday' },
]

interface FormState {
  name: string
  description: string
  workdays: number[]
  duty_hours: string
  clock_in_from: string
  clock_in_to: string
  clock_out_from: string
  clock_out_to: string
  late_after: string
  early_out_before: string
  is_active: boolean
  is_default: boolean
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  workdays: [1, 2, 3, 4, 5],
  duty_hours: '8',
  clock_in_from: '07:30',
  clock_in_to: '09:30',
  clock_out_from: '16:00',
  clock_out_to: '18:00',
  late_after: '08:00',
  early_out_before: '17:00',
  is_active: true,
  is_default: false,
}

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

function toInput(form: FormState): AttendanceTimePlanInput | string {
  if (!form.name.trim()) return 'Enter a Time Plan name.'
  if (form.workdays.length === 0) return 'Select at least one working day.'
  const hours = Number(form.duty_hours)
  if (!Number.isFinite(hours) || hours < 0.5 || hours > 24) return 'Duty range must be between 0.5 and 24 hours.'
  const times = [form.clock_in_from, form.clock_in_to, form.clock_out_from, form.clock_out_to, form.late_after, form.early_out_before]
  if (times.some((t) => !/^\d{2}:\d{2}$/.test(t))) return 'Complete all clock and threshold times.'
  if (minutes(form.clock_in_to) <= minutes(form.clock_in_from)) return 'Clock-in end must be after clock-in start.'
  if (minutes(form.clock_out_from) <= minutes(form.clock_in_from)) return 'Clock-out start must be after clock-in start.'
  if (minutes(form.clock_out_to) <= minutes(form.clock_out_from)) return 'Clock-out end must be after clock-out start.'
  if (minutes(form.late_after) < minutes(form.clock_in_from) || minutes(form.late_after) > minutes(form.clock_in_to)) {
    return 'Late Clock IN must fall within the clock-in window.'
  }
  if (minutes(form.early_out_before) < minutes(form.clock_out_from) || minutes(form.early_out_before) > minutes(form.clock_out_to)) {
    return 'Early Clock OUT must fall within the clock-out window.'
  }

  return {
    name: form.name.trim(),
    description: form.description.trim() || null,
    workdays: [...form.workdays].sort((a, b) => a - b),
    duty_hours: hours,
    clock_in_from: form.clock_in_from,
    clock_in_to: form.clock_in_to,
    clock_out_from: form.clock_out_from,
    clock_out_to: form.clock_out_to,
    late_after: form.late_after,
    early_out_before: form.early_out_before,
    is_active: form.is_active,
    is_default: form.is_default,
  }
}

export function AttendanceTimePlanSection() {
  const queryClient = useQueryClient()
  const data = useQuery({ queryKey: ['attendance', 'time-plans'], queryFn: () => attendanceTimePlanApi.index() })
  const reload = () => void queryClient.invalidateQueries({ queryKey: ['attendance', 'time-plans'] })
  const onError = (err: Error) => toast.error(err instanceof ApiError ? err.message : 'Could not save Time Plan')

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<AttendanceTimePlan | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [sectionTab, setSectionTab] = useState('plans')
  const [staffSelections, setStaffSelections] = useState<Record<number, string>>({})

  const savePlan = useMutation({
    mutationFn: () => {
      const input = toInput(form)
      if (typeof input === 'string') {
        setFormError(input)
        throw new Error(input)
      }
      return editing ? attendanceTimePlanApi.update(editing.id, input) : attendanceTimePlanApi.create(input)
    },
    onSuccess: () => {
      toast.success(editing ? 'Time Plan updated' : 'Time Plan created')
      setModalOpen(false); setEditing(null); setForm(EMPTY_FORM); setFormError('')
      reload()
    },
    onError,
  })
  const togglePlan = useMutation({
    mutationFn: (plan: AttendanceTimePlan) => attendanceTimePlanApi.toggle(plan.id),
    onSuccess: (res) => { toast.success(res.data.is_active ? 'Time Plan enabled' : 'Time Plan disabled'); reload() },
    onError,
  })
  const setDefault = useMutation({
    mutationFn: (plan: AttendanceTimePlan) => attendanceTimePlanApi.setDefault(plan.id),
    onSuccess: () => { toast.success('Business default Time Plan updated'); reload() },
    onError,
  })
  const assignPlan = useMutation({
    mutationFn: ({ userId, planId }: { userId: number; planId: number | null }) => attendanceTimePlanApi.assign(userId, planId),
    onSuccess: () => { toast.success('Staff Time Plan assignment saved'); reload() },
    onError,
  })

  const openCreate = () => { setEditing(null); setForm(EMPTY_FORM); setFormError(''); setModalOpen(true) }
  const openEdit = (plan: AttendanceTimePlan) => {
    setEditing(plan)
    setForm({
      name: plan.name,
      description: plan.description ?? '',
      workdays: plan.workdays,
      duty_hours: String(plan.duty_hours),
      clock_in_from: plan.clock_in_from,
      clock_in_to: plan.clock_in_to,
      clock_out_from: plan.clock_out_from,
      clock_out_to: plan.clock_out_to,
      late_after: plan.late_after,
      early_out_before: plan.early_out_before,
      is_active: plan.is_active,
      is_default: plan.is_default,
    })
    setFormError('')
    setModalOpen(true)
  }

  const plans = data.data?.data.plans ?? []
  const assignments = data.data?.data.assignments ?? []
  const history = data.data?.data.history ?? []
  const activePlans = plans.filter((p) => p.is_active)

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Clock3 className="h-4 w-4 text-primary" /> Attendance Time Plan
          </CardTitle>
          <CardDescription>
            Define each staff member's duty cycle, daily hours, allowed clock-in/out windows and late / early thresholds.
          </CardDescription>
        </div>
        <Button size="sm" onClick={openCreate}><Plus className="h-4 w-4" /> New Time Plan</Button>
      </CardHeader>
      <CardContent>
        <Tabs value={sectionTab} onValueChange={setSectionTab}>
          <TabsList>
            <TabsTrigger value="plans">Time Plans ({plans.length})</TabsTrigger>
            <TabsTrigger value="assignments">Staff assignments ({assignments.length})</TabsTrigger>
            <TabsTrigger value="history">Assignment history</TabsTrigger>
          </TabsList>

          <TabsContent value="plans" className="mt-4">
            {data.isLoading && <LoadingState rows={2} />}
            <div className="grid gap-3 md:grid-cols-2">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className={cn(
                    'space-y-3 rounded-2xl border p-4 transition-all',
                    plan.is_active ? 'border-border/70 bg-surface-elevated' : 'border-border/50 bg-surface-sunken/40 opacity-75',
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-semibold">{plan.name}</h4>
                        {plan.is_default && <Badge variant="secondary" className="gap-1"><Crown className="h-3 w-3" /> Default</Badge>}
                        <Badge variant={plan.is_active ? 'success' : 'outline'}>{plan.is_active ? 'Active' : 'Disabled'}</Badge>
                      </div>
                      {plan.description && <p className="mt-1 text-xs text-muted-foreground">{plan.description}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" aria-label={`Edit ${plan.name}`} onClick={() => openEdit(plan)}>
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      {!plan.is_default && plan.is_active && (
                        <Button size="sm" variant="ghost" onClick={() => setDefault.mutate(plan)}>
                          <Crown className="h-3.5 w-3.5" /> Set default
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${plan.is_active ? 'Disable' : 'Enable'} ${plan.name}`}
                        onClick={() => togglePlan.mutate(plan)}
                      >
                        <Power className="h-3.5 w-3.5" /> {plan.is_active ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {DAYS.map((d) => (
                      <span
                        key={d.iso}
                        className={cn(
                          'rounded-md px-1.5 py-0.5 font-mono text-[9px] uppercase',
                          plan.workdays.includes(d.iso)
                            ? 'bg-primary/15 text-primary'
                            : 'bg-surface-sunken text-muted-foreground/50',
                        )}
                      >
                        {d.short}
                      </span>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-sunken/50 p-3 text-xs sm:grid-cols-3">
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Duty range</p><p className="mt-0.5 font-semibold">{formatNumber(plan.duty_hours)}h / day</p></div>
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Clock IN window</p><p className="mt-0.5 font-semibold">{plan.clock_in_from} – {plan.clock_in_to}</p></div>
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Clock OUT window</p><p className="mt-0.5 font-semibold">{plan.clock_out_from} – {plan.clock_out_to}</p></div>
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Late Clock IN after</p><p className="mt-0.5 font-semibold text-warning">{plan.late_after}</p></div>
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Early Clock OUT before</p><p className="mt-0.5 font-semibold text-warning">{plan.early_out_before}</p></div>
                    <div><p className="font-mono text-[9px] uppercase text-muted-foreground">Assigned staff</p><p className="mt-0.5 font-semibold">{formatNumber(plan.assigned_staff_count ?? 0)}</p></div>
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="assignments" className="mt-4">
            <div className="overflow-x-auto rounded-xl border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow className="bg-surface-sunken/70">
                    <TableHead className="font-mono text-[10px] uppercase">Staff</TableHead>
                    <TableHead className="font-mono text-[10px] uppercase">Department</TableHead>
                    <TableHead className="font-mono text-[10px] uppercase">Effective plan</TableHead>
                    <TableHead className="font-mono text-[10px] uppercase">Assign Time Plan</TableHead>
                    <TableHead className="font-mono text-[10px] uppercase text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {assignments.map((row: StaffTimePlanAssignment) => {
                    const selected = staffSelections[row.user_id] ?? (row.assigned_plan_id != null ? String(row.assigned_plan_id) : '')
                    const dirty = selected !== (row.assigned_plan_id != null ? String(row.assigned_plan_id) : '')
                    return (
                      <TableRow key={row.user_id}>
                        <TableCell>
                          <p className="font-medium">{row.name}</p>
                          <p className="text-[11px] text-muted-foreground">{row.email}</p>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{row.department || '—'}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium">{row.effective_plan_name ?? 'No active plan'}</span>
                            {row.is_inherited_default && <Badge variant="outline">Default</Badge>}
                          </div>
                        </TableCell>
                        <TableCell>
                          <select
                            value={selected}
                            onChange={(e) => setStaffSelections((p) => ({ ...p, [row.user_id]: e.target.value }))}
                            className="h-9 w-52 rounded-lg border border-input bg-background px-2 text-xs"
                          >
                            <option value="">Use business default</option>
                            {activePlans.map((plan) => (
                              <option key={plan.id} value={String(plan.id)}>{plan.name}{plan.is_default ? ' (Default)' : ''}</option>
                            ))}
                          </select>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            disabled={!dirty || assignPlan.isPending}
                            onClick={() => assignPlan.mutate({ userId: row.user_id, planId: selected ? Number(selected) : null })}
                          >
                            Save
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
            <p className="mt-2 flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
              <Users className="h-3 w-3" /> Staff with no explicit assignment inherit the active business default Time Plan.
            </p>
          </TabsContent>

          <TabsContent value="history" className="mt-4">
            <div className="space-y-2">
              {history.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-surface-elevated px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold">{entry.user_name ?? 'Staff'}</span>
                    <span className="mx-1.5 text-muted-foreground">→</span>
                    <span>{entry.time_plan_name}</span>
                    {entry.previous_plan_name && <span className="ml-2 text-muted-foreground">(was {entry.previous_plan_name})</span>}
                    {entry.note && <span className="ml-2 italic text-muted-foreground">· {entry.note}</span>}
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {entry.assigned_by_name ? `${entry.assigned_by_name} · ` : ''}{entry.created_at ? formatDateTime(entry.created_at) : ''}
                  </span>
                </div>
              ))}
              {!history.length && <p className="text-xs text-muted-foreground">No assignments recorded yet.</p>}
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!open) { setModalOpen(false); setFormError('') } }}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Time Plan' : 'New Time Plan'}</DialogTitle>
            <DialogDescription>
              Out-of-window and off-day punches are blocked; punches inside the window are flagged Late or Early out using the thresholds.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-1">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground">Plan name</span>
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Morning Shift" />
              </div>
              <div className="grid gap-1">
                <span className="font-mono text-[10px] uppercase text-muted-foreground">Duty range (hours / day)</span>
                <Input type="number" step="0.5" min="0.5" max="24" value={form.duty_hours} onChange={(e) => setForm({ ...form, duty_hours: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-1">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Description</span>
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Optional description" rows={2} />
            </div>

            <div className="grid gap-1.5">
              <span className="font-mono text-[10px] uppercase text-muted-foreground">Duty cycle — working days</span>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((day) => {
                  const selected = form.workdays.includes(day.iso)
                  return (
                    <button
                      key={day.iso}
                      type="button"
                      title={day.long}
                      onClick={() => setForm({ ...form, workdays: selected ? form.workdays.filter((d) => d !== day.iso) : [...form.workdays, day.iso] })}
                      className={cn(
                        'h-8 rounded-lg border px-2.5 font-mono text-[10px] uppercase transition-colors',
                        selected ? 'border-primary/60 bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-accent',
                      )}
                    >
                      {day.short}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
                <p className="font-mono text-[10px] uppercase text-primary">Clock IN</p>
                <TimeField label="Allowed from" value={form.clock_in_from} onChange={(v) => setForm({ ...form, clock_in_from: v })} />
                <TimeField label="Allowed to" value={form.clock_in_to} onChange={(v) => setForm({ ...form, clock_in_to: v })} />
                <TimeField label="Late Clock IN after" value={form.late_after} onChange={(v) => setForm({ ...form, late_after: v })} />
              </div>
              <div className="space-y-2 rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
                <p className="font-mono text-[10px] uppercase text-primary">Clock OUT</p>
                <TimeField label="Allowed from" value={form.clock_out_from} onChange={(v) => setForm({ ...form, clock_out_from: v })} />
                <TimeField label="Allowed to" value={form.clock_out_to} onChange={(v) => setForm({ ...form, clock_out_to: v })} />
                <TimeField label="Early Clock OUT before" value={form.early_out_before} onChange={(v) => setForm({ ...form, early_out_before: v })} />
              </div>
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                Active (can be assigned)
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
                Set as business default
              </label>
            </div>

            {formError && <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{formError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button disabled={savePlan.isPending} onClick={() => savePlan.mutate()}>
              {editing ? 'Save changes' : 'Create Time Plan'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input type="time" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-32 rounded-lg border border-input bg-background px-2 text-xs" />
    </label>
  )
}
