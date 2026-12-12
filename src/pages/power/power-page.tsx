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
import { powerApi } from '@/lib/api/endpoints/power'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { saveBlob, cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

function minutesLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`
}

export function PowerPage() {
  const { can } = usePermissions()
  const canRecord = can('power.record')
  const canManage = can('power.manage')
  const queryClient = useQueryClient()

  const [sourceOpen, setSourceOpen] = useState(false)
  const [sourceName, setSourceName] = useState('')
  const [sourceType, setSourceType] = useState('generator')
  const [sourceCost, setSourceCost] = useState('')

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
    queryKey: ['power', 'daily'],
    queryFn: () => powerApi.daily(),
  })
  const logsQuery = useQuery({
    queryKey: ['power', 'logs'],
    queryFn: () => powerApi.logs({ per_page: 50 }),
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['power'] })

  const message = (text: string) => ({
    onSuccess: () => {
      toast.success(text)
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

  const exportDaily = async () => {
    try {
      const blob = await powerApi.export()
      saveBlob(blob, 'power-daily.csv')
    } catch {
      toast.error('Could not export daily summary')
    }
  }

  const today = todayQuery.data?.data
  const cards = today?.cards ?? []
  const totalSources = cards.length
  const onNow = cards.filter((card) => card.is_on).length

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

          {(today?.gaps.length ?? 0) > 0 && (
            <Card className="border-warning/30 bg-warning/5">
              <CardContent className="pt-4">
                <p className="text-sm font-semibold text-warning">Periods with no recorded power</p>
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {today?.gaps.map((gap) => (
                    <li key={gap.from}>
                      {formatDateTime(gap.from)} – {formatDateTime(gap.to)} · {minutesLabel(gap.minutes)}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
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
                  {(sourcesQuery.data?.data ?? []).map((source) => (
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
          <Button variant="outline" size="sm" onClick={() => void exportDaily()}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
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
                      <TableCell><StatusBadge status={log.status} /></TableCell>
                      <TableCell>
                        {canRecord && log.status === 'running' && (
                          <Button variant="ghost" size="sm" onClick={() => cancel.mutate(log.id)}>
                            Cancel
                          </Button>
                        )}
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
