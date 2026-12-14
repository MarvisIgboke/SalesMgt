import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Check, FileBarChart, Play, RotateCcw, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { reportRunApi, type ReportDefinition } from '@/lib/api/endpoints/report-runs'
import { customersApi } from '@/lib/api/endpoints/customers'
import { useAppStore } from '@/stores/app'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatDate, formatDateTime } from '@/lib/utils'

export function ReportHubPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const branches = useAppStore((s) => s.branches)
  const canGenerate = can('report.generate')
  const canAcknowledge = can('report.acknowledge')
  const queryClient = useQueryClient()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [generate, setGenerate] = useState<ReportDefinition | null>(null)
  const [branchId, setBranchId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [reason, setReason] = useState('')

  const catalogue = useQuery({ queryKey: ['reports', 'catalogue'], queryFn: () => reportRunApi.catalogue() })
  const runs = useQuery({
    queryKey: ['reports', 'runs', page, status],
    queryFn: () => reportRunApi.list({ page, per_page: LIST_PAGE_SIZE, status: status || undefined }),
    placeholderData: (prev) => prev,
  })
  const inbox = useQuery({
    queryKey: ['reports', 'inbox'],
    queryFn: () => reportRunApi.inbox({ per_page: LIST_PAGE_SIZE }),
    enabled: canAcknowledge,
  })
  const customers = useQuery({
    queryKey: ['customers', 'picker'],
    queryFn: () => customersApi.list({ per_page: 100 }),
    enabled: generate?.key === 'customer_ledger',
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['reports'] })

  const create = useMutation({
    mutationFn: () => reportRunApi.create({
      report_type: generate!.key,
      branch_id: branchId === '' ? null : Number(branchId),
      from: from || undefined,
      to: to || undefined,
      customer_id: customerId ? Number(customerId) : undefined,
    }),
    onSuccess: (res) => {
      toast.success('Report generated and frozen')
      setGenerate(null)
      setBranchId('')
      setFrom('')
      setTo('')
      setCustomerId('')
      reload()
      navigate(`/reports/runs/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not generate report'),
  })
  const acknowledge = useMutation({
    mutationFn: (id: number) => reportRunApi.acknowledge(id),
    onSuccess: () => { toast.success('Report acknowledged'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not acknowledge'),
  })
  const reject = useMutation({
    mutationFn: (id: number) => reportRunApi.reject(id, reason),
    onSuccess: () => { toast.success('Report rejected'); setReason(''); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reject'),
  })

  const groups = Array.from(new Set((catalogue.data?.data ?? []).map((item) => item.group)))

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Management Reports" description="Generate, review and submit frozen reports for management." />

      <Tabs defaultValue="catalogue">
        <TabsList>
          <TabsTrigger value="catalogue">Report catalogue</TabsTrigger>
          <TabsTrigger value="runs">Report runs</TabsTrigger>
          {canAcknowledge && <TabsTrigger value="inbox">Submission inbox</TabsTrigger>}
        </TabsList>

        <TabsContent value="catalogue" className="space-y-4">
          {catalogue.isLoading && <LoadingState rows={4} />}
          {catalogue.isError && <ErrorState error={catalogue.error} onRetry={() => catalogue.refetch()} />}
          {groups.map((group) => (
            <section key={group} className="space-y-2">
              <h2 className="px-1 text-sm font-semibold uppercase tracking-wider text-muted-foreground">{group}</h2>
              <CardList>
                {(catalogue.data?.data ?? []).filter((item) => item.group === group).map((item) => (
                  <ListCard
                    key={item.key}
                    title={item.label}
                    subtitle={`${item.builder === 'end_of_day' ? 'Daily unit report' : 'Dataset report'} · ${item.unit_scoped ? 'Unit scoped' : 'Business scoped'}`}
                    meta={<Badge variant="outline" className="font-mono text-[9px]">{item.key}</Badge>}
                    actions={canGenerate ? (
                      <Button size="sm" variant="ghost" onClick={() => setGenerate(item)}>
                        <Play className="h-3.5 w-3.5" /> Generate
                      </Button>
                    ) : undefined}
                  />
                ))}
              </CardList>
            </section>
          ))}
        </TabsContent>

        <TabsContent value="runs" className="space-y-3">
          <Card>
            <CardContent className="pt-4">
              <select
                value={status}
                onChange={(e) => { setStatus(e.target.value); setPage(1) }}
                className="h-9 w-44 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">All statuses</option>
                <option value="generated">Generated</option>
                <option value="verified">Verified</option>
                <option value="submitted">Submitted</option>
                <option value="final">Final</option>
                <option value="rejected">Rejected</option>
              </select>
            </CardContent>
          </Card>

          {runs.isLoading && <LoadingState rows={4} />}
          {runs.isError && <ErrorState error={runs.error} onRetry={() => runs.refetch()} />}
          {!runs.isLoading && (runs.data?.data ?? []).length === 0 && (
            <EmptyState title="No report runs" description="Generate a report from the catalogue to begin." icon={<FileBarChart className="h-6 w-6" />} />
          )}

          <CardList>
            {(runs.data?.data ?? []).map((run) => (
              <ListCard
                key={run.id}
                title={
                  <button type="button" className="text-left hover:text-primary hover:underline" onClick={() => navigate(`/reports/runs/${run.id}`)}>
                    {run.reference}
                  </button>
                }
                subtitle={`${run.report_name} · ${run.branch_name}`}
                meta={<StatusBadge status={run.status} />}
                fields={[
                  { label: 'Period', value: `${run.period_from} → ${run.period_to}` },
                  { label: 'Revision', value: `#${run.revision}`, mono: true },
                  { label: 'Prepared by', value: run.generated_by_name ?? '—' },
                  { label: 'Generated', value: formatDateTime(run.created_at ?? ''), mono: true },
                ]}
                actions={<Button variant="ghost" size="sm" onClick={() => navigate(`/reports/runs/${run.id}`)}>Open report</Button>}
              />
            ))}
          </CardList>

          <Pagination
            page={page}
            lastPage={runs.data?.meta?.last_page ?? 1}
            total={runs.data?.meta?.total}
            totalLabel="runs"
            isFetching={runs.isFetching}
            onPageChange={setPage}
          />
        </TabsContent>

        {canAcknowledge && (
          <TabsContent value="inbox" className="space-y-3">
            {inbox.isLoading && <LoadingState rows={3} />}
            {inbox.isError && <ErrorState error={inbox.error} onRetry={() => inbox.refetch()} />}
            {!inbox.isLoading && (inbox.data?.data ?? []).length === 0 && (
              <EmptyState title="Inbox clear" description="No reports awaiting your acknowledgement." icon={<Check className="h-6 w-6" />} />
            )}
            <CardList>
              {(inbox.data?.data ?? []).map((submission) => (
                <ListCard
                  key={submission.id}
                  title={`Report #${submission.report_run_id}`}
                  subtitle={`Submitted ${formatDateTime(submission.acted_at ?? '')}`}
                  meta={<Badge variant="warning">Pending</Badge>}
                  fields={[{ label: 'Recipient', value: submission.recipient_name ?? '—' }]}
                  actions={
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => acknowledge.mutate(submission.report_run_id)} loading={acknowledge.isPending}>
                        <Check className="h-3.5 w-3.5" /> Acknowledge
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => {
                        const next = window.prompt('Reason for rejection')
                        if (next) { setReason(next); reject.mutate(submission.report_run_id) }
                      }}>
                        <X className="h-3.5 w-3.5" /> Reject
                      </Button>
                    </div>
                  }
                />
              ))}
            </CardList>
          </TabsContent>
        )}
      </Tabs>

      <Dialog open={generate !== null} onOpenChange={(open) => !open && setGenerate(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Generate {generate?.label}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Branch</Label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">All branches (consolidated)</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>From</Label>
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label>To</Label>
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
            {generate?.key === 'customer_ledger' && (
              <div className="grid gap-1.5">
                <Label>Customer</Label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select a customer</option>
                  {(customers.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            <p className="font-mono text-[10px] text-muted-foreground">
              Defaults: today for daily reports, last 30 days for dataset reports.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGenerate(null)}>Cancel</Button>
            <Button
              loading={create.isPending}
              disabled={generate?.key === 'customer_ledger' && !customerId}
              onClick={() => create.mutate()}
            >
              Generate &amp; freeze
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
