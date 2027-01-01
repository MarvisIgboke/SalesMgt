import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { CheckCircle2, Download, Eye, FileCheck2, Plus, Send } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { Pagination } from '@/components/common/pagination'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Badge } from '@/components/ui/badge'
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
import {
  FINANCIAL_AUDIT_CATEGORIES,
  financialAuditsApi,
  type FinancialAudit,
  type FinancialAuditCategory,
  type ReviewStatus,
} from '@/lib/api/endpoints/financial-audits'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { saveBlob, cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

const REVIEW_STATUSES: Array<{ value: ReviewStatus; label: string; tone: string }> = [
  { value: 'seen', label: 'Seen on bank statement', tone: 'bg-success/15 text-success' },
  { value: 'confirmed', label: 'Confirmed', tone: 'bg-success/15 text-success' },
  { value: 'mismatch', label: 'Mismatch', tone: 'bg-destructive/15 text-destructive' },
  { value: 'missing_evidence', label: 'Missing evidence', tone: 'bg-warning/15 text-warning' },
  { value: 'disputed', label: 'Disputed', tone: 'bg-warning/15 text-warning' },
  { value: 'not_applicable', label: 'Not applicable', tone: 'bg-muted text-muted-foreground' },
  { value: 'pending', label: 'Pending', tone: 'bg-muted text-muted-foreground' },
]

export function FinancialAuditsPage() {
  const { can } = usePermissions()
  const canRecord = can('finance_audit.record')
  const canFinalize = can('finance_audit.finalize')
  const queryClient = useQueryClient()
  const branches = useAppStore((s) => s.branches)
  const contextBranch = useAppStore((s) => s.context?.branch?.id)

  const [status, setStatus] = useState('all')
  const [branchId, setBranchId] = useState(contextBranch ? String(contextBranch) : 'all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number | null>(null)
  const [lineIndex, setLineIndex] = useState(0)
  const [createOpen, setCreateOpen] = useState(false)
  const [newAudit, setNewAudit] = useState({
    title: '',
    categories: FINANCIAL_AUDIT_CATEGORIES.map((c) => c.key) as FinancialAuditCategory[],
    period_from: new Date().toISOString().slice(0, 10),
    period_to: new Date().toISOString().slice(0, 10),
  })

  const [review, setReview] = useState({
    review_status: 'pending' as ReviewStatus,
    bank_reference: '',
    bank_statement_date: '',
    bank_amount: '',
    comment: '',
  })
  const [evidence, setEvidence] = useState<File | null>(null)

  const listQuery = useQuery({
    queryKey: ['financial-audits', status, branchId, page],
    queryFn: () =>
      financialAuditsApi.list({
        page,
        per_page: LIST_PAGE_SIZE,
        status: status === 'all' ? undefined : status,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
      }),
  })

  const detailQuery = useQuery({
    queryKey: ['financial-audits', 'detail', selected],
    queryFn: () => financialAuditsApi.get(selected!),
    enabled: selected !== null,
  })

  const audit = detailQuery.data?.data
  const line = audit?.lines?.[lineIndex] ?? null

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!line) return
    setReview({
      review_status: line.review_status,
      bank_reference: line.bank_reference ?? '',
      bank_statement_date: line.bank_statement_date ?? '',
      bank_amount: line.bank_amount === null || line.bank_amount === undefined ? '' : String(line.bank_amount),
      comment: line.comment ?? '',
    })
    setEvidence(null)
  }, [line])
  /* eslint-enable react-hooks/set-state-in-effect */

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['financial-audits'] })

  const action = (message: string) => ({
    onSuccess: () => {
      toast.success(message)
      reload()
    },
    onError: (err: unknown) =>
      toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })

  const create = useMutation({
    mutationFn: () =>
      financialAuditsApi.create({
        ...newAudit,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
      }),
    ...action('Financial audit created'),
  })

  const saveReview = useMutation({
    mutationFn: () =>
      financialAuditsApi.review(audit!.id, line!.id, {
        review_status: review.review_status,
        bank_reference: review.bank_reference || undefined,
        bank_statement_date: review.bank_statement_date || undefined,
        bank_amount: review.bank_amount === '' ? undefined : Number(review.bank_amount),
        comment: review.comment || undefined,
        evidence,
      }),
    onSuccess: () => {
      toast.success('Review saved')
      void queryClient.invalidateQueries({ queryKey: ['financial-audits', 'detail', selected] })
      if (lineIndex < (audit?.lines?.length ?? 0) - 1) setLineIndex(lineIndex + 1)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not save review'),
  })

  const markSeen = useMutation({
    mutationFn: (target: { id: number; lineId: number; bank_amount?: number }) =>
      financialAuditsApi.review(target.id, target.lineId, {
        review_status: 'seen',
        bank_amount: target.bank_amount,
      }),
    onSuccess: () => {
      toast.success('Transaction marked seen')
      void queryClient.invalidateQueries({ queryKey: ['financial-audits', 'detail', selected] })
      if (lineIndex < (audit?.lines?.length ?? 0) - 1) setLineIndex(lineIndex + 1)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not mark seen'),
  })

  const submit = useMutation({
    mutationFn: (id: number) => financialAuditsApi.submit(id),
    ...action('Audit submitted for finalization'),
  })
  const finalize = useMutation({
    mutationFn: (id: number) => financialAuditsApi.finalize(id, 'Reviewed and signed off.'),
    ...action('Audit finalized'),
  })
  const cancel = useMutation({
    mutationFn: (id: number) => financialAuditsApi.cancel(id, 'Cancelled by user'),
    ...action('Audit cancelled'),
  })

  const exportAudit = async (item: FinancialAudit) => {
    try {
      const blob = await financialAuditsApi.export(item.id)
      saveBlob(blob, `${item.reference.replace(/-/g, '_')}.csv`)
    } catch {
      toast.error('Could not export the audit')
    }
  }

  const audits = listQuery.data?.data ?? []

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Financial Audits"
        description="Mark every financial dealing seen against the bank statement and post the resulting variance report."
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
                <SelectItem value="finalized">Finalized</SelectItem>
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
        </CardContent>
      </Card>

      {listQuery.isLoading && <LoadingState rows={4} />}
      {listQuery.isError && <ErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />}
      {!listQuery.isLoading && audits.length === 0 && (
        <EmptyState title="No financial audits" description="Create an audit to begin reviewing financial dealings against the bank statement." />
      )}

      {audits.length > 0 && (
        <>
          <CardList>
            {audits.map((item) => (
              <ListCard
                key={item.id}
                title={<span className="font-mono">{item.reference}</span>}
                subtitle={item.title}
                meta={<StatusBadge status={item.status} />}
                fields={[
                  {
                    label: 'Period',
                    value: `${formatDate(item.period_from)} – ${formatDate(item.period_to)}`,
                  },
                  { label: 'Categories', value: `${item.categories?.length ?? 0} selected` },
                  { label: 'Seen', value: `${item.summary?.seen ?? 0}/${item.summary?.lines ?? 0}` },
                  {
                    label: 'Variance posted',
                    value: item.status === 'finalized' ? `${item.summary?.variance_rows_posted ?? 0} rows` : '—',
                  },
                ]}
                actions={
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelected(item.id)
                        setLineIndex(0)
                      }}
                    >
                      Review
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => void exportAudit(item)}
                      aria-label="Export"
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </>
                }
              />
            ))}
          </CardList>
          <Pagination
            page={listQuery.data?.meta.current_page ?? page}
            lastPage={listQuery.data?.meta.last_page ?? 1}
            total={listQuery.data?.meta.total}
            totalLabel="audits"
            isFetching={listQuery.isFetching}
            onPageChange={setPage}
          />
        </>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New financial audit</DialogTitle>
            <DialogDescription>Pick the financial dealings to snapshot for the selected period.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Title</Label>
              <Input value={newAudit.title} onChange={(e) => setNewAudit({ ...newAudit, title: e.target.value })} placeholder="e.g. December financial dealings" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>From</Label>
                <Input type="date" value={newAudit.period_from} onChange={(e) => setNewAudit({ ...newAudit, period_from: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label>To</Label>
                <Input type="date" value={newAudit.period_to} onChange={(e) => setNewAudit({ ...newAudit, period_to: e.target.value })} />
              </div>
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label>What to audit</Label>
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={() => setNewAudit((p) => ({
                    ...p,
                    categories: p.categories.length === FINANCIAL_AUDIT_CATEGORIES.length
                      ? []
                      : FINANCIAL_AUDIT_CATEGORIES.map((c) => c.key),
                  }))}
                >
                  {newAudit.categories.length === FINANCIAL_AUDIT_CATEGORIES.length ? 'Clear all' : 'Select all'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 rounded-xl border border-border/70 bg-surface-sunken/40 p-2.5 sm:grid-cols-2">
                {FINANCIAL_AUDIT_CATEGORIES.map((category) => {
                  const checked = newAudit.categories.includes(category.key)
                  return (
                    <label
                      key={category.key}
                      className={cn(
                        'flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors',
                        checked ? 'bg-primary/10 text-foreground' : 'text-muted-foreground hover:bg-muted/30',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => setNewAudit((p) => ({
                          ...p,
                          categories: checked
                            ? p.categories.filter((c) => c !== category.key)
                            : [...p.categories, category.key],
                        }))}
                        className="h-3.5 w-3.5 rounded accent-primary"
                      />
                      <span>{category.label}</span>
                    </label>
                  )
                })}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {newAudit.categories.length} category{newAudit.categories.length === 1 ? '' : 'ies'} selected.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              loading={create.isPending}
              disabled={!newAudit.title.trim() || newAudit.categories.length === 0}
              onClick={() =>
                create.mutate(undefined, {
                  onSuccess: (response) => {
                    setCreateOpen(false)
                    setSelected(response.data.id)
                    setLineIndex(0)
                    reload()
                  },
                })
              }
            >
              Create audit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {audit?.reference ?? 'Financial audit'}
              {audit && <StatusBadge status={audit.status} />}
            </DialogTitle>
            <DialogDescription>
              {audit
                ? `${audit.title} · ${formatDate(audit.period_from)} – ${formatDate(audit.period_to)} · by ${audit.auditor_name ?? '—'}`
                : 'Loading…'}
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isLoading && <LoadingState rows={4} />}
          {detailQuery.isError && <ErrorState error={detailQuery.error} />}

          {audit && (
            <>
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <Kpi label="Seen / Reviewed" value={`${audit.summary.seen ?? 0} / ${audit.summary.reviewed ?? 0} of ${audit.summary.lines}`} />
                <Kpi label="Bank variance" value={formatCurrency(audit.summary.bank_variance ?? 0)} tone="text-warning" />
                <Kpi label="Mismatches" value={formatNumber(audit.summary.by_status?.mismatch ?? 0)} tone="text-destructive" />
                <Kpi label="Evidence coverage" value={`${audit.summary.evidence_pct ?? 0}%`} />
              </div>

              {line && (
                <div className="space-y-3 rounded-xl border border-border bg-surface-sunken p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="capitalize">{FINANCIAL_AUDIT_CATEGORIES.find((c) => c.key === line.source_type)?.label ?? line.source_type}</Badge>
                        {line.direction && <Badge variant="outline" className={cn('capitalize', line.direction === 'inflow' ? 'text-success' : 'text-destructive')}>{line.direction}</Badge>}
                        {line.seen_at && <Badge variant="success" className="gap-1"><Eye className="h-3 w-3" /> Seen</Badge>}
                      </div>
                      <p className="mt-1.5 font-mono text-xs font-bold text-primary">{line.sale_reference}</p>
                      <p className="text-sm font-semibold text-foreground">{line.counterparty ?? line.customer_name ?? 'Walk-in'}</p>
                      {line.description && <p className="text-xs text-muted-foreground">{line.description}</p>}
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {formatDate(line.sale_date)} · {line.sales_rep ?? '—'} · {line.branch ?? '—'} · {line.payment_method ?? '—'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-lg font-bold text-foreground">{formatCurrency(line.amount)}</p>
                      {line.bank_variance !== null && line.bank_variance !== undefined && (
                        <p className={cn('font-mono text-xs font-semibold', Math.abs(line.bank_variance) > 0.005 ? 'text-destructive' : 'text-success')}>
                          Variance {line.bank_variance > 0 ? '+' : ''}{formatCurrency(line.bank_variance)}
                        </p>
                      )}
                      <Badge variant="outline">{line.review_status.replace(/_/g, ' ')}</Badge>
                    </div>
                  </div>

                  {canRecord && audit.status === 'draft' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2">
                      <span className="text-[11px] text-muted-foreground">Found on bank statement?</span>
                      <Button
                        size="sm"
                        variant="success"
                        loading={markSeen.isPending}
                        onClick={() => markSeen.mutate({
                          id: audit.id,
                          lineId: line.id,
                          bank_amount: review.bank_amount === '' ? undefined : Number(review.bank_amount),
                        })}
                      >
                        <Eye className="h-3.5 w-3.5" /> Mark Seen
                      </Button>
                      <span className="text-[11px] text-muted-foreground">or record bank details / mismatch below</span>
                    </div>
                  )}

                  {canRecord && audit.status === 'draft' ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1.5">
                        <Label>Review status</Label>
                        <Select
                          value={review.review_status}
                          onValueChange={(value) => setReview({ ...review, review_status: value as ReviewStatus })}
                        >
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {REVIEW_STATUSES.map((option) => (
                              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Bank reference</Label>
                        <Input value={review.bank_reference} onChange={(e) => setReview({ ...review, bank_reference: e.target.value })} placeholder="Statement line / TRX ref" />
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Bank statement date</Label>
                        <Input type="date" value={review.bank_statement_date} onChange={(e) => setReview({ ...review, bank_statement_date: e.target.value })} />
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Bank amount</Label>
                        <Input type="number" step="0.01" value={review.bank_amount} onChange={(e) => setReview({ ...review, bank_amount: e.target.value })} />
                      </div>
                      <div className="grid gap-1.5 sm:col-span-2">
                        <Label>Comment</Label>
                        <Input value={review.comment} onChange={(e) => setReview({ ...review, comment: e.target.value })} placeholder="Finding for this sale" />
                      </div>
                      <div className="grid gap-1.5 sm:col-span-2">
                        <Label>Bank evidence (optional)</Label>
                        <Input type="file" accept="image/*,.pdf" onChange={(e) => setEvidence(e.target.files?.[0] ?? null)} />
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-2 text-sm sm:grid-cols-2">
                      <Detail label="Bank reference" value={line.bank_reference ?? '—'} />
                      <Detail label="Bank amount" value={line.bank_amount === null ? '—' : formatCurrency(line.bank_amount)} />
                      <Detail label="Comment" value={line.comment ?? '—'} />
                      <Detail label="Reviewed" value={line.reviewed_at ? formatDateTime(line.reviewed_at) : '—'} />
                      {line.evidence_path && (
                        <a href={line.evidence_path} target="_blank" rel="noreferrer" className="text-primary underline">
                          View evidence
                        </a>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Transaction {lineIndex + 1} of {audit.lines?.length ?? 0}
                    </span>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" disabled={lineIndex === 0} onClick={() => setLineIndex(lineIndex - 1)}>
                        Previous
                      </Button>
                      {canRecord && audit.status === 'draft' && (
                        <Button size="sm" loading={saveReview.isPending} onClick={() => saveReview.mutate()}>
                          Save & next
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={lineIndex >= (audit.lines?.length ?? 0) - 1}
                        onClick={() => setLineIndex(lineIndex + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div className="min-h-0 flex-1 overflow-y-auto">
                <CardList>
                  {(audit.lines ?? []).map((row, index) => (
                    <div
                      key={row.id}
                      className="cursor-pointer"
                      onClick={() => setLineIndex(index)}
                    >
                      <ListCard
                        title={<span className="font-mono">{row.sale_reference}</span>}
                        subtitle={`${FINANCIAL_AUDIT_CATEGORIES.find((c) => c.key === row.source_type)?.label ?? row.source_type} · ${row.counterparty ?? row.customer_name ?? '—'}`}
                        meta={
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 font-mono text-[10px]',
                              REVIEW_STATUSES.find((s) => s.value === row.review_status)?.tone,
                            )}
                          >
                            {row.review_status.replace(/_/g, ' ')}
                          </span>
                        }
                        fields={[
                          { label: 'Date', value: formatDate(row.sale_date) },
                          { label: 'Amount', value: formatCurrency(row.amount), mono: true },
                          ...(row.bank_variance !== null && row.bank_variance !== undefined
                            ? [{ label: 'Variance', value: formatCurrency(row.bank_variance), mono: true }]
                            : []),
                        ]}
                        className={cn(index === lineIndex && 'border-primary/40 bg-primary/5')}
                      />
                    </div>
                  ))}
                </CardList>
              </div>

              {audit.audit_hash && (
                <p className="truncate font-mono text-[10px] text-muted-foreground">Audit hash {audit.audit_hash}</p>
              )}
            </>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>Close</Button>
            {audit?.status === 'draft' && ['draft', 'submitted'].includes(audit?.status ?? '') && (
              <Button variant="ghost" onClick={() => cancel.mutate(audit.id)}>Cancel audit</Button>
            )}
            {audit?.status === 'draft' && canRecord && (
              <Button onClick={() => submit.mutate(audit.id)} loading={submit.isPending}>
                <Send className="h-4 w-4" /> Submit
              </Button>
            )}
            {audit?.status === 'submitted' && canFinalize && (
              <Button onClick={() => finalize.mutate(audit.id)} loading={finalize.isPending}>
                <FileCheck2 className="h-4 w-4" /> Finalize
              </Button>
            )}
            {audit?.status === 'finalized' && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success" className="gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Signed off · {audit.summary?.variance_rows_posted ?? 0} variance rows posted
                </Badge>
                <Button asChild variant="outline" size="sm">
                  <Link to="/sales/variance-report">View Variance Report</Link>
                </Button>
              </div>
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

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-sm text-foreground">{value}</p>
    </div>
  )
}
