import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  Check,
  ClipboardList,
  Download,
  ImageIcon,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { CardActions, type CardAction } from '@/components/common/card-actions'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { StatusBadge } from '@/components/common/status-badge'
import { BarChart, ChartCard, LineChart, PieChart } from '@/components/charts/charts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { downloadAccountingImage, downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { businessApi } from '@/lib/api/endpoints/business'
import { productsApi } from '@/lib/api/endpoints/products'
import { vaultApi, type VaultBatchRow, type VaultDashboard, type VaultKey, type VaultTransfer } from '@/lib/api/endpoints/vaults'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { formatCurrency, formatDate, formatNumber, triggerDownload } from '@/lib/utils'

const VAULT_ORDER: VaultKey[] = ['pos_sale', 'store', 'expired_damaged']
const VAULT_LABELS: Record<VaultKey, string> = {
  pos_sale: 'POS / SALE Vault',
  store: 'Store Vault',
  expired_damaged: 'Expired / Damaged / Others Vault',
}

type TransferLine = { product_id: string; batch_id: string; quantity: string }

export function VaultDashboardPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can, canAny } = usePermissions()

  const today = new Date()
  const defaultFrom = new Date(today.getFullYear(), today.getMonth() - 5, 1).toISOString().slice(0, 10)
  const [from, setFrom] = useState(defaultFrom)
  const [to, setTo] = useState(today.toISOString().slice(0, 10))
  const [branchId, setBranchId] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [transferOpen, setTransferOpen] = useState(false)
  const [rejecting, setRejecting] = useState<VaultTransfer | null>(null)
  const [rejectNotes, setRejectNotes] = useState('')

  const [fromVault, setFromVault] = useState<VaultKey>('store')
  const [toVault, setToVault] = useState<VaultKey>('pos_sale')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<TransferLine[]>([{ product_id: '', batch_id: '', quantity: '' }])

  const branches = useQuery({
    queryKey: ['branches'],
    queryFn: () => businessApi.listBranches({ per_page: 100 }),
  })
  const products = useQuery({
    queryKey: ['products', 'all'],
    queryFn: () => productsApi.list({ per_page: 200 }),
    enabled: transferOpen,
  })

  const dashboard = useQuery({
    queryKey: ['vaults', 'dashboard', from, to, branchId],
    queryFn: () => vaultApi.dashboard({
      from,
      to,
      branch_id: branchId === 'all' ? undefined : Number(branchId),
    }),
  })

  const data = dashboard.data?.data
  const sourceBatches = useMemo(() => data?.vault_lists[fromVault] ?? [], [data, fromVault])
  const canRequest = canAny('vault.transfer.request', 'inventory.transfer')
  const canApprove = can('vault.approve')

  const transferMutation = useMutation({
    mutationFn: () => vaultApi.requestTransfer({
      branch_id: branchId === 'all' ? undefined : Number(branchId),
      from_vault: fromVault,
      to_vault: toVault,
      reason: reason || undefined,
      notes: notes || undefined,
      items: lines
        .filter((line) => line.product_id && Number(line.quantity) > 0)
        .map((line) => ({
          product_id: Number(line.product_id),
          batch_id: line.batch_id ? Number(line.batch_id) : undefined,
          quantity: Number(line.quantity),
        })),
    }),
    onSuccess: () => {
      toast.success('Transfer request submitted for approval.')
      setTransferOpen(false)
      setLines([{ product_id: '', batch_id: '', quantity: '' }])
      setReason('')
      setNotes('')
      queryClient.invalidateQueries({ queryKey: ['vaults'] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const decideMutation = useMutation({
    mutationFn: ({ id, decision, notes: decisionNotes }: { id: number; decision: 'approved' | 'rejected'; notes?: string }) =>
      vaultApi.decideTransfer(id, decision, decisionNotes),
    onSuccess: (_result, variables) => {
      toast.success(variables.decision === 'approved' ? 'Transfer approved and stock moved.' : 'Transfer rejected.')
      setRejecting(null)
      setRejectNotes('')
      queryClient.invalidateQueries({ queryKey: ['vaults'] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const exportLines = useMemo(() => buildExportLines(data), [data])

  const headerActions: CardAction[] = [
    { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
    { label: 'PDF', icon: <Download className="h-3.5 w-3.5" />, onClick: () => downloadAccountingPdf(exportLines, 'three-vault-stock-dashboard') },
    { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void downloadAccountingImage(exportLines, 'three-vault-stock-dashboard') },
    { label: 'CSV', icon: <ClipboardList className="h-3.5 w-3.5" />, onClick: () => exportCsv(data) },
  ]

  if (dashboard.isLoading) return <LoadingState />
  if (dashboard.isError) return <ErrorState error={dashboard.error} onRetry={() => void dashboard.refetch()} />

  const matchesSearch = (text: string) => search.trim() === '' || text.toLowerCase().includes(search.trim().toLowerCase())
  const filteredVaultRows = (key: VaultKey) =>
    (data?.vault_lists[key] ?? []).filter((row) => matchesSearch(`${row.product_name} ${row.sku} ${row.batch_number ?? ''}`))
  const filteredAllRows = () =>
    (data?.all_products ?? []).filter((row) => matchesSearch(`${row.product_name} ${row.sku}`))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Three-Vault Stock Dashboard"
        description="POS/SALE, Store and Expired/Damaged/Others vaults with batch-level expiry tracking and approved transfers."
      >
        <Button variant="outline" onClick={() => navigate('/stock/products')}>
          <Plus className="h-4 w-4" /> New Product
        </Button>
        {canRequest && (
          <Button onClick={() => setTransferOpen(true)}>
            <ArrowLeftRight className="h-4 w-4" /> Initiate Transfer
          </Button>
        )}
        <CardActions actions={headerActions} />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface-elevated p-3.5">
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">From</Label>
          <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="w-40" />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label>
          <Input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="w-40" />
        </div>
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Branch</Label>
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All branches</SelectItem>
              {(branches.data?.data ?? []).map((branch) => (
                <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid min-w-48 flex-1 gap-1.5">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Search products / batches</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, SKU or batch no" />
          </div>
        </div>
      </div>

      {data && (
        <>
          <section className="grid gap-3 md:grid-cols-3">
            {VAULT_ORDER.map((key) => {
              const stat = data.stats[key]
              return (
                <Card key={key} className="overflow-hidden">
                  <div className="h-1" style={{ background: stat.color }} />
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{stat.owner}</p>
                        <h3 className="mt-0.5 text-sm font-semibold text-foreground">{stat.label}</h3>
                      </div>
                      <Boxes className="h-4 w-4 text-primary" />
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <VaultMetric label="Qty" value={formatNumber(stat.quantity)} />
                      <VaultMetric label="Amount" value={formatCurrency(stat.amount)} />
                      <VaultMetric label="Products" value={formatNumber(stat.product_count)} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <span className="rounded-md bg-surface-sunken px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {stat.batches} batch{stat.batches === 1 ? '' : 'es'}
                      </span>
                      {stat.expiring_batches > 0 && (
                        <span className="rounded-md bg-warning/10 px-2 py-0.5 font-mono text-[10px] text-warning">
                          {stat.expiring_batches} expiring · {formatNumber(stat.expiring_qty)} qty
                        </span>
                      )}
                      {stat.expired_batches > 0 && (
                        <span className="rounded-md bg-destructive/10 px-2 py-0.5 font-mono text-[10px] text-destructive">
                          {stat.expired_batches} expired · {formatNumber(stat.expired_qty)} qty
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </section>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <ShieldCheck className="h-4 w-4 text-primary" /> Pending Transfer Requests
                <span className="ml-auto rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary">
                  {data.pending_transfers.length} pending
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.pending_transfers.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">No transfer requests awaiting approval.</p>
              ) : (
                <div className="space-y-2">
                  {data.pending_transfers.map((transfer) => (
                    <div key={transfer.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">{transfer.reference}</span>
                          <StatusBadge status={transfer.status} />
                          {transfer.reason && <span className="text-xs text-muted-foreground">· {transfer.reason}</span>}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {transfer.from_label} → {transfer.to_label} · {transfer.requested_by_name ?? 'Staff'} ·{' '}
                          {formatDate(transfer.created_at)}
                        </p>
                        <p className="text-xs text-foreground">
                          {transfer.items.map((item) => `${item.product_name ?? 'Product'} (${item.batch_number ?? '—'}) × ${formatNumber(item.quantity)}`).join(' · ')}
                        </p>
                      </div>
                      {canApprove && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button size="sm" loading={decideMutation.isPending} onClick={() => decideMutation.mutate({ id: transfer.id, decision: 'approved' })}>
                            <Check className="h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setRejecting(transfer); setRejectNotes('') }}>
                            <X className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <section className="grid gap-4 lg:grid-cols-3">
            <ChartCard title="Vault Value Share" subtitle="Amount held in each vault">
              <div className="flex items-center justify-center gap-6">
                <PieChart data={data.charts.value_share} size={170} />
                <div className="space-y-2 text-xs">
                  {data.charts.value_share.map((slice) => (
                    <div key={slice.label} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: slice.color }} />
                      <span className="text-muted-foreground">{slice.label}</span>
                      <span className="ml-auto font-mono font-semibold text-foreground">{formatCurrency(slice.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </ChartCard>

            <ChartCard title="Monthly IN / OUT" subtitle="Units moved in and out of all vaults">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-success">IN</p>
                  <BarChart data={data.charts.monthly_in} height={175} formatValue={formatNumber} />
                </div>
                <div>
                  <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-destructive">OUT</p>
                  <BarChart data={data.charts.monthly_out} height={175} formatValue={formatNumber} />
                </div>
              </div>
            </ChartCard>

            <ChartCard title="Net Movement Trend" subtitle="IN minus OUT units by month">
              <LineChart points={data.charts.net_movement} height={190} formatValue={formatNumber} />
            </ChartCard>
          </section>

          <ChartCard title="Vault IN / OUT Performance Analysis" subtitle={`Movement performance from ${formatDate(data.filters.from)} to ${formatDate(data.filters.to)}`}>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vault</TableHead>
                    <TableHead className="text-right">IN Qty</TableHead>
                    <TableHead className="text-right">IN Amount</TableHead>
                    <TableHead className="text-right">OUT Qty</TableHead>
                    <TableHead className="text-right">OUT Amount</TableHead>
                    <TableHead className="text-right">Net Qty</TableHead>
                    <TableHead className="text-right">Transactions</TableHead>
                    <TableHead className="text-right">Turnover</TableHead>
                    <TableHead className="text-right">Expiry Risk</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.performance.map((row) => (
                    <TableRow key={row.vault}>
                      <TableCell className="font-medium">{row.label}</TableCell>
                      <TableCell className="text-right font-mono text-success">+{formatNumber(row.in_qty)}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(row.in_amount)}</TableCell>
                      <TableCell className="text-right font-mono text-destructive">-{formatNumber(row.out_qty)}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(row.out_amount)}</TableCell>
                      <TableCell className="text-right font-mono">{formatNumber(row.net_qty)}</TableCell>
                      <TableCell className="text-right font-mono">{row.transactions}</TableCell>
                      <TableCell className="text-right font-mono">{(row.turnover * 100).toFixed(1)}%</TableCell>
                      <TableCell className="text-right font-mono">{row.expiry_risk_pct.toFixed(1)}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </ChartCard>

          <Card>
            <Tabs defaultValue="pos_sale">
              <div className="visible-x-scrollbar overflow-x-auto border-b border-border px-3 pt-3">
                <TabsList className="w-max min-w-full justify-start">
                  {VAULT_ORDER.map((key) => (
                    <TabsTrigger key={key} value={key}>
                      {VAULT_LABELS[key]}
                      <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {filteredVaultRows(key).length}
                      </span>
                    </TabsTrigger>
                  ))}
                  <TabsTrigger value="all">
                    All Products
                    <span className="ml-1.5 rounded-full bg-surface-sunken px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {filteredAllRows().length}
                    </span>
                  </TabsTrigger>
                </TabsList>
              </div>

              {VAULT_ORDER.map((key) => {
                const rows = filteredVaultRows(key)
                return (
                  <TabsContent key={key} value={key} className="m-0 p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">{VAULT_LABELS[key]} · Batch-level products with expiry / freshness</p>
                      <span className="font-mono text-[10px] text-muted-foreground">{rows.length} batch line{rows.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Product</TableHead>
                            <TableHead>SKU</TableHead>
                            <TableHead>Batch No</TableHead>
                            <TableHead>Exp / Fresh</TableHead>
                            <TableHead className="text-right">Qty</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.length === 0 ? (
                            <TableRow><TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">No stock in this vault.</TableCell></TableRow>
                          ) : rows.map((row) => (
                            <TableRow key={row.batch_id}>
                              <TableCell className="font-medium">{row.product_name}{row.variant_name ? ` · ${row.variant_name}` : ''}</TableCell>
                              <TableCell className="font-mono text-[10px] text-muted-foreground">{row.sku}</TableCell>
                              <TableCell className="font-mono text-[10px]">{row.batch_number ?? '—'}</TableCell>
                              <TableCell className="font-mono text-[10px]">
                                {row.expiry_date ? `Exp ${formatDate(row.expiry_date)}` : row.freshness_date ? `Fresh ${formatDate(row.freshness_date)}` : '—'}
                                {row.expiry_status !== 'healthy' && (
                                  <span className={`ml-1 font-semibold ${row.expiry_status === 'expired' ? 'text-destructive' : 'text-warning'}`}>
                                    · {row.expiry_status}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-right font-mono text-xs">{formatNumber(row.quantity)}</TableCell>
                              <TableCell className="text-right font-mono text-xs">{formatCurrency(row.amount)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </TabsContent>
                )
              })}

              <TabsContent value="all" className="m-0 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">Aggregated stock across the three vaults</p>
                  <span className="font-mono text-[10px] text-muted-foreground">{filteredAllRows().length} product{filteredAllRows().length === 1 ? '' : 's'}</span>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>SKU</TableHead>
                        <TableHead className="text-right">POS / SALE</TableHead>
                        <TableHead className="text-right">Store</TableHead>
                        <TableHead className="text-right">Expired / Damaged</TableHead>
                        <TableHead className="text-right">Total Qty</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Batches</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAllRows().map((row) => (
                        <TableRow key={`${row.product_id}-${row.variant_id ?? 0}`}>
                          <TableCell className="font-medium">{row.product_name}{row.variant_name ? ` · ${row.variant_name}` : ''}</TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">{row.sku}</TableCell>
                          <TableCell className="text-right font-mono">{formatNumber(row.by_vault.pos_sale)}</TableCell>
                          <TableCell className="text-right font-mono">{formatNumber(row.by_vault.store)}</TableCell>
                          <TableCell className="text-right font-mono">{formatNumber(row.by_vault.expired_damaged)}</TableCell>
                          <TableCell className="text-right font-mono font-semibold">{formatNumber(row.quantity)}</TableCell>
                          <TableCell className="text-right font-mono">{formatCurrency(row.amount)}</TableCell>
                          <TableCell className="text-right font-mono">{row.batches}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            </Tabs>
          </Card>
        </>
      )}

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Initiate Vault Transfer</DialogTitle>
            <DialogDescription>Move batch-level quantities between vaults. Approved by Business Admin or a permitted staff member.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label>From vault</Label>
                <Select value={fromVault} onValueChange={(value) => { setFromVault(value as VaultKey); setLines([{ product_id: '', batch_id: '', quantity: '' }]) }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{VAULT_ORDER.map((key) => <SelectItem key={key} value={key}>{VAULT_LABELS[key]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label>To vault</Label>
                <Select value={toVault} onValueChange={(value) => setToVault(value as VaultKey)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{VAULT_ORDER.map((key) => <SelectItem key={key} value={key}>{VAULT_LABELS[key]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>

            {(fromVault === 'expired_damaged' || toVault === 'expired_damaged') && (
              <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>A reason is required when moving stock to or from the Expired / Damaged / Others vault.</span>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label>Reason {fromVault === 'expired_damaged' || toVault === 'expired_damaged' ? '*' : '(optional)'}</Label>
              <Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Replenish POS shelf, expired stock quarantine" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Items</Label>
                <Button variant="ghost" size="sm" onClick={() => setLines((prev) => [...prev, { product_id: '', batch_id: '', quantity: '' }])}>
                  <Plus className="h-3.5 w-3.5" /> Add line
                </Button>
              </div>
              {lines.map((line, index) => {
                const availableBatches = sourceBatches.filter((batch) => !line.product_id || batch.product_id === Number(line.product_id))
                return (
                  <div key={index} className="grid gap-2 rounded-xl border border-border p-3 md:grid-cols-[1.4fr_1.4fr_100px_32px]">
                    <Select value={line.product_id} onValueChange={(value) => setLines((prev) => prev.map((item, i) => i === index ? { ...item, product_id: value, batch_id: '' } : item))}>
                      <SelectTrigger><SelectValue placeholder="Product" /></SelectTrigger>
                      <SelectContent>
                        {(products.data?.data ?? []).map((product) => (
                          <SelectItem key={product.id} value={String(product.id)}>{product.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={line.batch_id || 'auto'} onValueChange={(value) => setLines((prev) => prev.map((item, i) => i === index ? { ...item, batch_id: value === 'auto' ? '' : value } : item))}>
                      <SelectTrigger><SelectValue placeholder="Batch" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto (FEFO)</SelectItem>
                        {availableBatches.map((batch) => (
                          <SelectItem key={batch.batch_id} value={String(batch.batch_id)}>
                            {batch.batch_number} · {formatNumber(batch.quantity)} qty
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input type="number" min="0.001" step="0.001" placeholder="Qty" value={line.quantity} onChange={(event) => setLines((prev) => prev.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} />
                    <Button variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}>
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                )
              })}
            </div>

            <div className="grid gap-1.5">
              <Label>Notes (optional)</Label>
              <Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Additional context for the approver" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button
              loading={transferMutation.isPending}
              disabled={fromVault === toVault || !lines.some((line) => line.product_id && Number(line.quantity) > 0)}
              onClick={() => transferMutation.mutate()}
            >
              Submit for approval
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejecting !== null} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject transfer {rejecting?.reference}</DialogTitle>
            <DialogDescription>Optionally provide a reason for the requester.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label>Rejection reason</Label>
            <Input value={rejectNotes} onChange={(event) => setRejectNotes(event.target.value)} placeholder="e.g. Not enough stock approved" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button variant="destructive" loading={decideMutation.isPending} onClick={() => rejecting && decideMutation.mutate({ id: rejecting.id, decision: 'rejected', notes: rejectNotes || undefined })}>
              Reject transfer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function VaultMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-sunken p-2.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 truncate font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}

function buildExportLines(data?: VaultDashboard): string[] {
  if (!data) return ['Three-Vault Stock Dashboard', 'No data available.']
  const lines = [
    'THREE-VAULT STOCK DASHBOARD',
    `Period: ${formatDate(data.filters.from)} - ${formatDate(data.filters.to)}`,
    `Total Qty: ${formatNumber(data.totals.quantity)} | Total Amount: ${formatCurrency(data.totals.amount)} | Products: ${data.totals.product_count}`,
    '',
    'VAULT SUMMARY',
    ...VAULT_ORDER.map((key) => {
      const stat = data.stats[key]
      return `${stat.label} (${stat.owner}): Qty ${formatNumber(stat.quantity)} | Amount ${formatCurrency(stat.amount)} | Products ${stat.product_count} | Batches ${stat.batches}`
    }),
    '',
    'IN / OUT PERFORMANCE',
    ...data.performance.map((row) => `${row.label}: IN ${formatNumber(row.in_qty)} (${formatCurrency(row.in_amount)}) | OUT ${formatNumber(row.out_qty)} (${formatCurrency(row.out_amount)}) | Net ${formatNumber(row.net_qty)}`),
    '',
    'BATCH LISTS',
    ...VAULT_ORDER.flatMap((key) => [
      `-- ${VAULT_LABELS[key]} --`,
      ...data.vault_lists[key].map((row: VaultBatchRow) => `${row.product_name} (${row.sku}) | ${row.batch_number ?? '—'} | Exp ${row.expiry_date ?? '—'} | Fresh ${row.freshness_date ?? '—'} | Qty ${formatNumber(row.quantity)} | ${formatCurrency(row.amount)}`),
    ]),
  ]
  return lines
}

function exportCsv(data?: VaultDashboard) {
  if (!data) return
  const rows: string[][] = [
    ['Vault', 'Product', 'SKU', 'Batch No', 'Expiry Date', 'Freshness Date', 'Qty', 'Unit Cost', 'Amount'],
    ...VAULT_ORDER.flatMap((key) => data.vault_lists[key].map((row) => [
      VAULT_LABELS[key], row.product_name, row.sku, row.batch_number ?? '',
      row.expiry_date ?? '', row.freshness_date ?? '', String(row.quantity),
      String(row.cost_price), String(row.amount),
    ])),
  ]
  const csv = rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n')
  triggerDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), 'three-vault-stock.csv')
}
