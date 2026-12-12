import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Download, Plus, Power, Zap } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { powerApi, type PowerLog, type PowerToday } from '@/lib/api/endpoints/power'
import { usePermissions } from '@/lib/use-permissions'
import { useAuthStore } from '@/stores/auth'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { saveBlob, cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

function minutesLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`
}

function toDateInput(iso: string): string {
  const date = new Date(iso)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function todayInput(): string {
  return toDateInput(new Date().toISOString()).slice(0, 10)
}

function dayPercent(iso: string): number {
  const date = new Date(iso)
  return ((date.getHours() * 60 + date.getMinutes()) / 1440) * 100
}

function widthPercent(minutes: number): string {
  return `${Math.max(0.6, (minutes / 1440) * 100)}%`
}

type TimelineProps = {
  cards: PowerToday['cards']
  gaps: PowerToday['gaps']
}

function Timeline({ cards, gaps }: TimelineProps) {
  const gapMinutes = gaps.reduce((sum, gap) => sum + gap.minutes, 0)

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-foreground">Day timeline</p>
          <p className="font-mono text-[10px] text-muted-foreground">00:00 — 24:00</p>
        </div>
        <div className="mt-3 space-y-2.5">
          {cards.map((card) => (
            <div key={card.source.id}>
              <div className="mb-1 flex justify-between font-mono text-[10px]">
                <span className="font-semibold text-foreground">{card.source.name}</span>
                <span className="text-muted-foreground">{minutesLabel(card.on_minutes_today)} ON</span>
              </div>
              <div className="relative h-3 w-full overflow-hidden rounded-full bg-muted">
                {card.intervals.map((interval) => (
                  <div
                    key={interval.id}
                    title={`${formatDateTime(interval.from)} – ${formatDateTime(interval.to)}`}
                    className={cn(
                      'absolute inset-y-0 rounded-full',
                      interval.status === 'running' ? 'bg-success' : 'bg-primary',
                    )}
                    style={{ left: `${dayPercent(interval.from)}%`, width: widthPercent(interval.minutes) }}
                  />
                ))}
              </div>
            </div>
          ))}
          <div>
            <div className="mb-1 flex justify-between font-mono text-[10px]">
              <span className="font-semibold text-warning">No power</span>
              <span className="text-muted-foreground">{minutesLabel(gapMinutes)} total</span>
            </div>
            <div className="relative h-3 w-full overflow-hidden rounded-full bg-muted">
              {gaps.map((gap) => (
                <div
                  key={gap.from}
                  title={`${formatDateTime(gap.from)} – ${formatDateTime(gap.to)}`}
                  className="absolute inset-y-0 rounded-full bg-warning/70"
                  style={{ left: `${dayPercent(gap.from)}%`, width: widthPercent(gap.minutes) }}
                />
              ))}
            </div>
          </div>
          <div className="flex justify-between font-mono text-[9px] text-muted-foreground">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export function PowerPage() {
  const { can } = usePermissions()
  const currentUserId = useAuthStore((s) => s.session?.user.id)
  const canRecord = can('power.record')
  const canManage = can('power.manage')
  const queryClient = useQueryClient()

  const [sourceOpen, setSourceOpen] = useState(false)
  const [sourceName, setSourceName] = useState('')
  const [sourceType, setSourceType] = useState('generator')
  const [sourceCost, setSourceCost] = useState('')

  const [dailyFrom, setDailyFrom] = useState('')
  const [dailyTo, setDailyTo] = useState(todayInput())
  const [dailySource, setDailySource] = useState('')

  const [editLog, setEditLog] = useState<PowerLog | null>(null)
  const [editStart, setEditStart] = useState('')
  const [editStop, setEditStop] = useState('')
  const [editNote, setEditNote] = useState('')
  const [voidLog, setVoidLog] = useState<PowerLog | null>(null)
  const [voidReason, setVoidReason] = useState('')

  const todayQuery = useQuery({
    queryKey: ['power', 'today'],
    queryFn: () => powerApi.today(),
    refetchInterval: 30_000,
  })
  const sourcesQuery = useQuery({
    queryKey: ['power', 'sources'],
    queryFn: () => powerApi.sources(),
  })
  const dailyQuery = useQuery({
    queryKey: ['power', 'daily', dailyFrom, dailyTo, dailySource],
    queryFn: () =>
      powerApi.daily({
        from: dailyFrom || undefined,
        to: dailyTo || undefined,
        power_source_id: dailySource ? Number(dailySource) : undefined,
      }),
  })
  const logsQuery = useQuery({
    queryKey: ['power', 'logs'],
    queryFn: () => powerApi.logs({ per_page: 50 }),
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['power'] })

  const message = (text: string) => ({
    onSuccess: () => {
      toast.success(text)
      setEditLog(null)
      setVoidLog(null)
      reload()
    },
    onError: (err: unknown) =>
      toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })

  const createSource = useMutation({
    mutationFn: () =>
      powerApi.createSource({
        name: sourceName.trim(),
        type: sourceType,
        hourly_cost: Number(sourceCost) || 0,
      }),
    onSuccess: () => {
      toast.success('Power source created')
      setSourceOpen(false)
      setSourceName('')
      setSourceCost('')
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create source'),
  })

  const start = useMutation({
    mutationFn: (id: number) => powerApi.start({ power_source_id: id }),
    ...message('Power source switched ON'),
  })
  const stop = useMutation({
    mutationFn: (id: number) => powerApi.stop(id, {}),
    ...message('Power source switched OFF'),
  })
  const cancel = useMutation({
    mutationFn: (id: number) => powerApi.cancel(id),
    ...message('Power log cancelled'),
  })
  const correct = useMutation({
    mutationFn: () =>
      powerApi.correct(editLog!.id, {
        started_at: new Date(editStart).toISOString(),
        stopped_at: new Date(editStop).toISOString(),
        stop_note: editNote || undefined,
      }),
    ...message('Power log corrected'),
  })
  const voidCompleted = useMutation({
    mutationFn: () => powerApi.cancel(voidLog!.id, voidReason.trim()),
    ...message('Power log voided'),
  })

  const exportDaily = async () => {
    try {
      const blob = await powerApi.export({
        from: dailyFrom || undefined,
        to: dailyTo || undefined,
        power_source_id: dailySource ? Number(dailySource) : undefined,
      })
      saveBlob(blob, 'power-daily.csv')
    } catch {
      toast.error('Could not export daily summary')
    }
  }

  const today = todayQuery.data?.data
  const cards = today?.cards ?? []
  const totalSources = cards.length
  const onNow = cards.filter((card) => card.is_on).length
  const sources = sourcesQuery.data?.data ?? []

  const isOwnTodayLog = (log: PowerLog) =>
    log.started_by === currentUserId &&
    new Date(log.started_at).toDateString() === new Date().toDateString()

  const openEdit = (log: PowerLog) => {
    setEditLog(log)
    setEditStart(toDateInput(log.started_at))
    setEditStop(toDateInput(log.stopped_at ?? log.started_at))
    setEditNote(log.stop_note ?? '')
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Electricity Power Tracker"
        description="Log when each power source is ON/OFF and review daily runtime."
      >
        <Badge variant="outline" className="gap-1 font-mono">
          <Activity className="h-3 w-3" />
          {onNow}/{totalSources} ON now
        </Badge>
      </PageHeader>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Kpi label="ON today (all sources)" value={minutesLabel(today?.total_on_minutes ?? 0)} icon={<Zap className="h-4 w-4" />} />
        <Kpi label="Sources ON now" value={`${onNow} of ${totalSources}`} icon={<Power className="h-4 w-4" />} />
        <Kpi label="Estimated cost today" value={formatCurrency(today?.estimated_cost ?? 0)} icon={<Activity className="h-4 w-4" />} />
        <Kpi label="Power gaps" value={formatNumber(today?.gaps.length ?? 0)} icon={<Activity className="h-4 w-4" />} tone={(today?.gaps.length ?? 0) > 0 ? 'text-warning' : undefined} />
      </div>

      <Tabs defaultValue="today">
        <TabsList>
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="sources">Sources</TabsTrigger>
          <TabsTrigger value="daily">Daily Summary</TabsTrigger>
          <TabsTrigger value="logs">Event Log</TabsTrigger>
        </TabsList>

        <TabsContent value="today" className="space-y-3">
          {todayQuery.isLoading && <LoadingState rows={3} />}
          {todayQuery.isError && <ErrorState error={todayQuery.error} />}
          {cards.length === 0 && !todayQuery.isLoading && (
            <EmptyState title="No power sources" description="Add a power source to begin tracking." />
          )}
          {cards.length > 0 && <Timeline cards={cards} gaps={today?.gaps ?? []} />}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((card) => (
              <Card key={card.source.id} className={cn(card.is_on && 'border-success/40')}>
                <CardContent className="pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-bold text-primary">{card.source.code || card.source.type}</p>
                      <h3 className="text-sm font-semibold text-foreground">{card.source.name}</h3>
                    </div>
                    <Badge variant={card.is_on ? 'success' : 'secondary'}>
                      {card.is_on ? 'ON' : 'OFF'}
                    </Badge>
                  </div>
                  <p className="mt-3 font-mono text-lg font-bold text-foreground">
                    {minutesLabel(card.on_minutes_today)}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">ON today</p>
                  {card.is_on && card.log && (
                    <p className="mt-1 font-mono text-xs text-success">
                      Running {minutesLabel(card.log.elapsed_minutes)} · since {formatDateTime(card.log.started_at)}
                    </p>
                  )}
                  <div className="mt-3 flex gap-2">
                    {canRecord && (
                      card.is_on && card.log ? (
                        <Button size="sm" variant="outline" onClick={() => stop.mutate(card.log!.id)} loading={stop.isPending}>
                          Switch OFF
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => start.mutate(card.source.id)} loading={start.isPending}>
                          Switch ON
                        </Button>
                      )
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="sources" className="space-y-3">
          {canManage && (
            <Button size="sm" onClick={() => setSourceOpen(true)}>
              <Plus className="h-4 w-4" /> Add source
            </Button>
          )}
          <Card>
            <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Source</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Hourly cost</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sources.map((source) => (
                    <TableRow key={source.id}>
                      <TableCell>
                        <p className="font-medium">{source.name}</p>
                        <p className="font-mono text-[10px] text-muted-foreground">{source.code ?? '—'}</p>
                      </TableCell>
                      <TableCell className="capitalize">{source.type}</TableCell>
                      <TableCell className="font-mono">{formatCurrency(source.hourly_cost)}</TableCell>
                      <TableCell><StatusBadge status={source.is_active ? 'active' : 'closed'} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="daily" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">From</Label>
              <Input type="date" value={dailyFrom} onChange={(e) => setDailyFrom(e.target.value)} className="h-9 w-36" />
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label>
              <Input type="date" value={dailyTo} onChange={(e) => setDailyTo(e.target.value)} className="h-9 w-36" />
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Source</Label>
              <select
                value={dailySource}
                onChange={(e) => setDailySource(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">All sources</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>{source.name}</option>
                ))}
              </select>
            </div>
            <Button variant="outline" size="sm" onClick={() => void exportDaily()}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </div>
          <Card>
            <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>ON</TableHead>
                    <TableHead>OFF</TableHead>
                    <TableHead>Sessions</TableHead>
                    <TableHead>Longest</TableHead>
                    <TableHead>Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(dailyQuery.data?.data ?? []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>{row.date}</TableCell>
                      <TableCell className="font-medium">{row.source_name ?? '—'}</TableCell>
                      <TableCell className="font-mono">{minutesLabel(row.total_on_minutes)}</TableCell>
                      <TableCell className="font-mono">{minutesLabel(row.total_off_minutes)}</TableCell>
                      <TableCell>{row.sessions}</TableCell>
                      <TableCell>{minutesLabel(row.longest_on_minutes)}</TableCell>
                      <TableCell className="font-mono">{formatCurrency(row.estimated_cost)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="logs">
          <Card>
            <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Source</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Stopped</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>By</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(logsQuery.data?.data ?? []).map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="font-medium">{log.source_name ?? '—'}</TableCell>
                      <TableCell>{formatDateTime(log.started_at)}</TableCell>
                      <TableCell>{log.stopped_at ? formatDateTime(log.stopped_at) : '—'}</TableCell>
                      <TableCell className="font-mono">{minutesLabel(log.elapsed_minutes)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{log.started_by_name ?? '—'}</TableCell>
                      <TableCell><StatusBadge status={log.status} /></TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {canRecord && log.status === 'running' && (
                            <Button variant="ghost" size="sm" onClick={() => cancel.mutate(log.id)} loading={cancel.isPending}>
                              Cancel
                            </Button>
                          )}
                          {canRecord && log.status === 'completed' && isOwnTodayLog(log) && (
                            <Button variant="ghost" size="sm" onClick={() => openEdit(log)}>
                              Edit
                            </Button>
                          )}
                          {canManage && log.status === 'completed' && (
                            <Button variant="ghost" size="sm" onClick={() => { setVoidLog(log); setVoidReason('') }}>
                              Void
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={sourceOpen} onOpenChange={setSourceOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Add power source</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Name</Label>
              <Input value={sourceName} onChange={(e) => setSourceName(e.target.value)} placeholder="e.g. SOLAR" />
            </div>
            <div className="grid gap-1.5">
              <Label>Type</Label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="mains">Mains</option>
                <option value="generator">Generator</option>
                <option value="inverter">Inverter</option>
                <option value="solar">Solar</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Hourly cost (optional)</Label>
              <Input type="number" min={0} step="0.01" value={sourceCost} onChange={(e) => setSourceCost(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSourceOpen(false)}>Cancel</Button>
            <Button
              loading={createSource.isPending}
              disabled={!sourceName.trim()}
              onClick={() => createSource.mutate()}
            >
              Create source
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editLog !== null} onOpenChange={(open) => !open && setEditLog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Correct power log</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Started at</Label>
              <Input type="datetime-local" value={editStart} onChange={(e) => setEditStart(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Stopped at</Label>
              <Input type="datetime-local" value={editStop} onChange={(e) => setEditStop(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Note</Label>
              <Input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Reason for correction" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditLog(null)}>Cancel</Button>
            <Button
              loading={correct.isPending}
              disabled={!editStart || !editStop}
              onClick={() => correct.mutate()}
            >
              Save correction
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidLog !== null} onOpenChange={(open) => !open && setVoidLog(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Void completed log</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            This removes the log from daily totals and requires a reason.
          </p>
          <div className="grid gap-1.5">
            <Label>Reason</Label>
            <Input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="e.g. duplicate entry" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidLog(null)}>Cancel</Button>
            <Button
              variant="destructive"
              loading={voidCompleted.isPending}
              disabled={!voidReason.trim()}
              onClick={() => voidCompleted.mutate()}
            >
              Void log
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Kpi({
  label,
  value,
  icon,
  tone,
}: {
  label: string
  value: string
  icon: ReactNode
  tone?: string
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
        <span className={tone ?? 'text-primary'}>{icon}</span>
      </div>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
