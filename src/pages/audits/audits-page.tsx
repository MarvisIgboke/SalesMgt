import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileCheck2, Play, Plus, Send, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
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
  const [vault, setVault] = useState('all')
  const [createVault, setCreateVault] = useState('pos_sale')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [findings, setFindings] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [counted, setCounted] = useState<Record<number, string>>({})
  const [notes, setNotes] = useState<Record<number, string>>({})

  const listQuery = useQuery({
    queryKey: ['audits', status, branchId, vault, page],
    queryFn: () =>
      auditsApi.list({
        page,
        per_page: LIST_PAGE_SIZE,
        status: status === 'all' ? undefined : status,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
        vault: vault === 'all' ? undefined : vault,
      }),
  })

  const detailQuery = useQuery({
    queryKey: ['audits', 'detail', selected],
    queryFn: () => auditsApi.get(selected!),
    enabled: selected !== null,
  })

  const audit = detailQuery.data?.data

  /* eslint-disable react-hooks/set-state-in-effect */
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
  }, [audit])
  /* eslint-enable react-hooks/set-state-in-effect */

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
        vault: createVault,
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
      const blob = await auditsApi.export(audit.id)
      saveBlob(blob, `${audit.reference.replace(/-/g, '_')}.csv`)
    } catch {
      toast.error('Could not export the report')
    }
  }

  const audits = listQuery.data?.data ?? []
  const auditsMeta = listQuery.data?.meta

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Auditor Reports"
        description="Record vault-based physical stock counts, review batch variances and execute approved adjustments."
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
            <Select
              value={status}
              onValueChange={(value) => {
                setPage(1)
                setStatus(value)
              }}
            >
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
            <Select
              value={branchId}
              onValueChange={(value) => {
                setPage(1)
                setBranchId(value)
              }}
            >
              <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Vault</span>
            <Select
              value={vault}
              onValueChange={(value) => {
                setPage(1)
                setVault(value)
              }}
            >
              <SelectTrigger className="h-9 w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All vaults</SelectItem>
                <SelectItem value="pos_sale">POS / SALE Vault</SelectItem>
                <SelectItem value="store">Store Vault</SelectItem>
                <SelectItem value="expired_damaged">Expired / Damaged / Others Vault</SelectItem>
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
          <CardContent className="pt-4">
            <CardList>
              {audits.map((item) => (
                <ListCard
                  key={item.id}
                  title={item.reference}
                  subtitle={`${formatDate(item.audit_date)} · ${item.vault_label ?? 'POS / SALE Vault'} · ${item.branch_name ?? '—'}`}
                  meta={<StatusBadge status={item.status} />}
                  fields={[
                    { label: 'Auditor', value: item.auditor_name ?? '—' },
                    {
                      label: 'Lines',
                      value: `${item.summary?.counted_lines ?? 0}/${item.summary?.line_count ?? 0}`,
                      mono: true,
                    },
                    {
                      label: 'Variance',
                      value: formatNumber(item.summary?.variance_qty ?? 0),
                      mono: true,
                      tone: (item.summary?.variance_qty ?? 0) !== 0 ? 'text-warning' : undefined,
                    },
                  ]}
                  actions={
                    <Button variant="outline" size="sm" onClick={() => setSelected(item.id)}>
                      Open
                    </Button>
                  }
                />
              ))}
            </CardList>
            <Pagination
              page={auditsMeta?.current_page ?? page}
              lastPage={auditsMeta?.last_page ?? 1}
              total={auditsMeta?.total}
              totalLabel="audits"
              isFetching={listQuery.isFetching}
              onPageChange={setPage}
            />
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New vault stock audit</DialogTitle>
            <DialogDescription>
              Current batch quantities in the selected vault will be snapshotted for this report.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5 py-2">
            <Label>Vault</Label>
            <Select value={createVault} onValueChange={setCreateVault}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pos_sale">POS / SALE Vault</SelectItem>
                <SelectItem value="store">Store Vault</SelectItem>
                <SelectItem value="expired_damaged">Expired / Damaged / Others Vault</SelectItem>
              </SelectContent>
            </Select>
          </div>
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
                ? `${audit.vault_label ?? 'POS / SALE Vault'} · ${audit.branch_name ?? 'Branch'} · ${formatDate(audit.audit_date)} · by ${audit.auditor_name ?? '—'}`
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
                <CardList>
                  {(audit.lines ?? []).map((line) => (
                    <ListCard
                      key={line.id}
                      title={line.product_name}
                      subtitle={`${line.sku ?? '—'}${line.batch_number ? ` · Batch ${line.batch_number}` : ''}${line.expiry_date ? ` · Exp ${formatDate(line.expiry_date)}` : ''}${line.freshness_date ? ` · Fresh ${formatDate(line.freshness_date)}` : ''}`}
                      fields={[
                        { label: 'System qty', value: formatNumber(line.system_qty), mono: true },
                        {
                          label: 'Variance',
                          value: formatNumber(line.variance_qty),
                          mono: true,
                          tone: line.variance_qty !== 0 ? 'text-warning' : undefined,
                        },
                        { label: 'Value variance', value: formatCurrency(line.variance_value), mono: true },
                      ]}
                    >
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-3">
                        <div className="grid gap-1.5">
                          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                            Counted qty
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            step="0.001"
                            value={counted[line.id] ?? ''}
                            disabled={!canRecord || audit.status !== 'draft'}
                            onChange={(event) =>
                              setCounted((prev) => ({ ...prev, [line.id]: event.target.value }))
                            }
                            className="h-8 w-full font-mono text-xs"
                          />
                        </div>
                        <div className="grid gap-1.5">
                          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                            Note
                          </Label>
                          <Input
                            value={notes[line.id] ?? ''}
                            disabled={!canRecord || audit.status !== 'draft'}
                            onChange={(event) =>
                              setNotes((prev) => ({ ...prev, [line.id]: event.target.value }))
                            }
                            className="h-8 w-full text-xs"
                          />
                        </div>
                      </div>
                    </ListCard>
                  ))}
                </CardList>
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
