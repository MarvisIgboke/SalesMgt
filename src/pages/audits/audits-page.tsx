import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileCheck2, Play, Plus, Send, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAppStore } from '@/stores/app'
import { auditsApi, type Audit } from '@/lib/api/endpoints/audits'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { saveBlob, cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

export function AuditsPage() {
  const { can } = usePermissions()
  const canRecord = can('audit.record')
  const canExecute = can('audit.execute')
  const queryClient = useQueryClient()
  const branches = useAppStore((s) => s.branches)
  const contextBranch = useAppStore((s) => s.context?.branch?.id)

  const [status, setStatus] = useState('all')
  const [branchId, setBranchId] = useState(contextBranch ? String(contextBranch) : 'all')
  const [selected, setSelected] = useState<number | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [findings, setFindings] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [counted, setCounted] = useState<Record<number, string>>({})
  const [notes, setNotes] = useState<Record<number, string>>({})

  const listQuery = useQuery({
    queryKey: ['audits', status, branchId],
    queryFn: () =>
      auditsApi.list({
        status: status === 'all' ? undefined : status,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
        per_page: 50,
      }),
  })

  const detailQuery = useQuery({
    queryKey: ['audits', 'detail', selected],
    queryFn: () => auditsApi.get(selected!),
    enabled: selected !== null,
  })

  const audit = detailQuery.data?.data

  useEffect(() => {
    if (!audit) return
    setFindings(audit.general_findings ?? '')
    setRecommendations(audit.recommendations ?? '')
    setCounted(
      Object.fromEntries(
        (audit.lines ?? []).map((line) => [line.id, line.counted_qty === null ? '' : String(line.counted_qty)]),
      ),
    )
    setNotes(Object.fromEntries((audit.lines ?? []).map((line) => [line.id, line.note ?? ''])))
  }, [audit?.id, audit?.status, audit?.lines?.length])

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['audits'] })

  const action = (message: string) => ({
    onSuccess: () => {
      toast.success(message)
      reload()
    },
    onError: (err: unknown) =>
      toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })

  const update = useMutation({
    mutationFn: () =>
      auditsApi.update(selected!, {
        general_findings: findings,
        recommendations,
        lines: (audit?.lines ?? []).map((line) => ({
          id: line.id,
          counted_qty: counted[line.id] === '' || counted[line.id] === undefined ? null : Number(counted[line.id]),
          note: notes[line.id] || undefined,
        })),
      }),
    ...action('Audit saved'),
  })

  const create = useMutation({
    mutationFn: () =>
      auditsApi.create({
        branch_id: branchId === 'all' ? undefined : Number(branchId),
        audit_date: new Date().toISOString().slice(0, 10),
      }),
    ...action('Audit draft created'),
  })

  const submit = useMutation({
    mutationFn: (id: number) => auditsApi.submit(id),
    ...action('Audit submitted for review'),
  })

  const execute = useMutation({
    mutationFn: (id: number) => auditsApi.execute(id),
    ...action('Audit executed. Stock updated.'),
  })

  const cancel = useMutation({
    mutationFn: (id: number) => auditsApi.cancel(id, 'Cancelled by user'),
    ...action('Audit cancelled'),
  })

  const exportReport = async (audit: Audit) => {
    try {
      const { data } = await auditsApi.export(audit.id)
      saveBlob(data, `${audit.reference.replace(/-/g, '_')}.csv`)
    } catch {
      toast.error('Could not export the report')
    }
  }

  const audits = listQuery.data?.data ?? []

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Auditor Reports"
        description="Record physical stock counts, review variances and execute approved adjustments."
      >
        {canRecord && (
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New audit
          </Button>
        )}
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          <div className="grid gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Status</span>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-9 w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="submitted">Submitted</SelectItem>
                <SelectItem value="executed">Executed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Branch</span>
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {listQuery.isLoading && <LoadingState rows={4} />}
      {listQuery.isError && <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />}
      {!listQuery.isLoading && audits.length === 0 && (
        <EmptyState title="No audit reports" description="Create an audit to begin a physical stock count." />
      )}

      {audits.length > 0 && (
        <Card>
          <CardContent className="px-0 pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reference</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Auditor</TableHead>
                  <TableHead>Lines</TableHead>
                  <TableHead>Variance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {audits.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs">{item.reference}</TableCell>
                    <TableCell>{formatDate(item.audit_date)}</TableCell>
                    <TableCell>{item.branch_name ?? '—'}</TableCell>
                    <TableCell>{item.auditor_name ?? '—'}</TableCell>
                    <TableCell>{item.summary?.counted_lines ?? 0}/{item.summary?.line_count ?? 0}</TableCell>
                    <TableCell className={cn('font-mono', (item.summary?.variance_qty ?? 0) !== 0 && 'text-warning')}>
                      {formatNumber(item.summary?.variance_qty ?? 0)}
                    </TableCell>
                    <TableCell><StatusBadge status={item.status} /></TableCell>
                    <TableCell>
                      <Button variant="outline" size="sm" onClick={() => setSelected(item.id)}>
                        Open
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>New stock audit</DialogTitle>
            <DialogDescription>
              The current system stock quantities will be snapshotted for this report.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              loading={create.isPending}
              onClick={() =>
                create.mutate(undefined, {
                  onSuccess: (response) => {
                    setCreateOpen(false)
                    setSelected(response.data.id)
                    reload()
                  },
                })
              }
            >
              Create draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="flex max-h-[92vh] max-w-5xl flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {audit?.reference ?? 'Audit report'}
              {audit && <StatusBadge status={audit.status} />}
            </DialogTitle>
            <DialogDescription>
              {audit
                ? `${audit.branch_name ?? 'Branch'} · ${formatDate(audit.audit_date)} · by ${audit.auditor_name ?? '—'}`
                : 'Loading report…'}
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isLoading && <LoadingState rows={5} />}
          {detailQuery.isError && <ErrorState error={detailQuery.error} />}

          {audit && (
            <>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <Kpi label="Counted lines" value={`${audit.summary?.counted_lines ?? 0}/${audit.summary?.line_count ?? 0}`} />
                <Kpi label="Discrepancies" value={formatNumber(audit.summary?.discrepancy_count ?? 0)} tone="text-warning" />
                <Kpi label="Qty variance" value={formatNumber(audit.summary?.variance_qty ?? 0)} tone="text-warning" />
                <Kpi label="Value variance" value={formatCurrency(audit.summary?.variance_value ?? 0)} tone="text-warning" />
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label>General findings</Label>
                  <Input
                    value={findings}
                    disabled={!canRecord || audit.status !== 'draft'}
                    onChange={(event) => setFindings(event.target.value)}
                    placeholder="Auditor observations"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label>Recommendations</Label>
                  <Input
                    value={recommendations}
                    disabled={!canRecord || audit.status !== 'draft'}
                    onChange={(event) => setRecommendations(event.target.value)}
                    placeholder="Recommended actions"
                  />
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead>System qty</TableHead>
                      <TableHead>Counted qty</TableHead>
                      <TableHead>Variance</TableHead>
                      <TableHead>Value variance</TableHead>
                      <TableHead>Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(audit.lines ?? []).map((line) => (
                      <TableRow key={line.id}>
                        <TableCell>
                          <p className="font-medium">{line.product_name}</p>
                          <p className="font-mono text-[10px] text-muted-foreground">{line.sku ?? '—'}</p>
                        </TableCell>
                        <TableCell className="font-mono">{formatNumber(line.system_qty)}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min={0}
                            step="0.001"
                            value={counted[line.id] ?? ''}
                            disabled={!canRecord || audit.status !== 'draft'}
                            onChange={(event) =>
                              setCounted((prev) => ({ ...prev, [line.id]: event.target.value }))
                            }
                            className="h-8 w-24 font-mono text-xs"
                          />
                        </TableCell>
                        <TableCell className={cn('font-mono', line.variance_qty !== 0 && 'text-warning')}>
                          {formatNumber(line.variance_qty)}
                        </TableCell>
                        <TableCell className="font-mono">{formatCurrency(line.variance_value)}</TableCell>
                        <TableCell>
                          <Input
                            value={notes[line.id] ?? ''}
                            disabled={!canRecord || audit.status !== 'draft'}
                            onChange={(event) =>
                              setNotes((prev) => ({ ...prev, [line.id]: event.target.value }))
                            }
                            className="h-8 text-xs"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {audit.executions && audit.executions.length > 0 && (
                <div className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
                  Executed {formatDateTime(audit.executed_at)} by {audit.executed_by_name ?? 'admin'} ·{' '}
                  {audit.executions.length} stock adjustment(s) created.
                </div>
              )}

              {audit.audit_hash && (
                <p className="truncate font-mono text-[10px] text-muted-foreground">
                  Audit hash {audit.audit_hash}
                </p>
              )}
            </>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>Close</Button>
            {audit && (
              <Button variant="outline" onClick={() => void exportReport(audit)}>
                <Download className="h-4 w-4" /> Export
              </Button>
            )}
            {audit?.status === 'draft' && canRecord && (
              <>
                <Button variant="secondary" onClick={() => update.mutate()} loading={update.isPending}>
                  <FileCheck2 className="h-4 w-4" /> Save changes
                </Button>
                <Button variant="outline" onClick={() => submit.mutate(audit.id)} loading={submit.isPending}>
                  <Send className="h-4 w-4" /> Submit
                </Button>
              </>
            )}
            {['draft', 'submitted'].includes(audit?.status ?? '') && (
              <Button variant="ghost" onClick={() => cancel.mutate(audit!.id)} loading={cancel.isPending}>
                <XCircle className="h-4 w-4" /> Cancel
              </Button>
            )}
            {audit?.status === 'submitted' && canExecute && (
              <Button onClick={() => execute.mutate(audit.id)} loading={execute.isPending}>
                <Play className="h-4 w-4" /> Execute
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface-sunken p-3">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
