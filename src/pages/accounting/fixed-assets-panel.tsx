import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, ImageIcon, Plus, Printer } from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  fixedAssetsApi, type DepreciationRow, type FixedAsset,
} from '@/lib/api/endpoints/fixed-assets'
import {
  depreciationScheduleLines,
  downloadAccountingImage,
  downloadAccountingPdf,
} from '@/features/accounting/accounting-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function FixedAssetsPanel() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }

  const [runPage, setRunPage] = useState(1)
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7))
  const [assetOpen, setAssetOpen] = useState(false)
  const [disposeAsset, setDisposeAsset] = useState<FixedAsset | null>(null)
  const [assetForm, setAssetForm] = useState({
    asset_code: '', name: '', category: '', acquisition_date: new Date().toISOString().slice(0, 10),
    cost: '', residual_value: '', useful_life_months: '12',
  })
  const [proceeds, setProceeds] = useState('')

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['fixed-assets'] })

  const assets = useQuery({ queryKey: ['fixed-assets', 'assets'], queryFn: () => fixedAssetsApi.assets() })
  const preview = useQuery({
    queryKey: ['fixed-assets', 'preview', period],
    queryFn: () => fixedAssetsApi.preview(period),
  })
  const runs = useQuery({
    queryKey: ['fixed-assets', 'runs', runPage],
    queryFn: () => fixedAssetsApi.runs({ page: runPage, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })

  const createAsset = useMutation({
    mutationFn: () => fixedAssetsApi.create({
      asset_code: assetForm.asset_code,
      name: assetForm.name,
      category: assetForm.category || undefined,
      acquisition_date: assetForm.acquisition_date,
      cost: Number(assetForm.cost),
      residual_value: Number(assetForm.residual_value) || 0,
      useful_life_months: Number(assetForm.useful_life_months),
    }),
    onSuccess: () => {
      toast.success('Fixed asset registered')
      setAssetOpen(false)
      setAssetForm({ asset_code: '', name: '', category: '', acquisition_date: new Date().toISOString().slice(0, 10), cost: '', residual_value: '', useful_life_months: '12' })
      reload()
    },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not register asset'),
  })
  const dispose = useMutation({
    mutationFn: () => fixedAssetsApi.dispose(disposeAsset!.id, { proceeds: Number(proceeds) || 0 }),
    onSuccess: () => { toast.success('Asset disposed'); setDisposeAsset(null); setProceeds(''); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not dispose asset'),
  })
  const runDepreciation = useMutation({
    mutationFn: () => fixedAssetsApi.run(period),
    onSuccess: (response) => { toast.success(`Depreciation of ${formatCurrency(response.data.total_amount)} posted`); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not post depreciation'),
  })

  const schedule = preview.data?.data ?? []
  const totalCharge = schedule.reduce((sum, row) => sum + row.amount, 0)

  const exportImage = async (filename: string) => {
    try {
      await downloadAccountingImage(depreciationScheduleLines(schedule, period, meta), filename)
      toast.success('Schedule image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }
  const printSchedule = () => {
    const style = document.createElement('style')
    style.id = 'depreciation-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .depreciation-print, .depreciation-print * { visibility: visible !important; }
        .depreciation-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('depreciation-print-style')?.remove(), 1000)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Track assets and post straight-line depreciation to the journal.</p>
        {can('fixed_assets.manage') && (
          <Button size="sm" onClick={() => setAssetOpen(true)}><Plus className="h-4 w-4" /> Register asset</Button>
        )}
      </div>

      <Tabs defaultValue="assets">
        <div className="visible-x-scrollbar overflow-x-auto">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="assets">Assets</TabsTrigger>
            <TabsTrigger value="depreciation">Depreciation</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="assets" className="space-y-3">
          {assets.isLoading && <LoadingState rows={4} />}
          {assets.isError && <ErrorState error={assets.error} onRetry={() => assets.refetch()} />}
          {!assets.isLoading && (assets.data?.data ?? []).length === 0 && (
            <EmptyState title="No fixed assets" description="Register an asset to begin." icon={<FileText className="h-6 w-6" />} />
          )}
          <CardList>
            {(assets.data?.data ?? []).map((asset) => (
              <ListCard
                key={asset.id}
                title={`${asset.code} · ${asset.name}`}
                subtitle={`${asset.category ?? 'Uncategorised'} · ${asset.chart_account_code ?? ''}`}
                meta={<StatusBadge status={asset.status} />}
                fields={[
                  { label: 'Cost', value: formatCurrency(asset.cost), mono: true },
                  { label: 'Acc. depreciation', value: formatCurrency(asset.accumulated_depreciation), mono: true },
                  { label: 'Net book value', value: formatCurrency(asset.net_book_value), mono: true },
                  { label: 'Monthly charge', value: formatCurrency(asset.monthly_depreciation), mono: true },
                ]}
                actions={can('fixed_assets.manage') && asset.status === 'active' && (
                  <Button variant="ghost" size="sm" onClick={() => { setDisposeAsset(asset); setProceeds('') }}>Dispose</Button>
                )}
              />
            ))}
          </CardList>
        </TabsContent>

        <TabsContent value="depreciation" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Period</Label>
              <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 w-40" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {schedule.length > 0 && (
                <>
                  <Button variant="outline" size="sm" onClick={printSchedule}><Printer className="h-4 w-4" /> Print</Button>
                  <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(depreciationScheduleLines(schedule, period, meta), `depreciation-${period}`)}><FileText className="h-4 w-4" /> PDF</Button>
                  <Button variant="outline" size="sm" onClick={() => void exportImage(`depreciation-${period}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
                </>
              )}
              {can('fixed_assets.manage') && (
                <Button size="sm" loading={runDepreciation.isPending} disabled={schedule.length === 0} onClick={() => runDepreciation.mutate()}>Run depreciation</Button>
              )}
            </div>
          </div>

          {preview.isLoading && <LoadingState rows={4} />}
          {preview.isError && <ErrorState error={preview.error} onRetry={() => preview.refetch()} />}
          {schedule.length === 0 && !preview.isLoading && (
            <EmptyState title="Nothing to depreciate" description="No active assets require depreciation this period." icon={<FileText className="h-6 w-6" />} />
          )}
          {schedule.length > 0 && (
            <div className="depreciation-print">
              <Card>
                <CardContent className="px-0 pt-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Code</TableHead><TableHead>Asset</TableHead>
                        <TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Acc. dep.</TableHead>
                        <TableHead className="text-right">NBV</TableHead><TableHead className="text-right">Charge</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {schedule.map((row: DepreciationRow) => (
                        <TableRow key={row.id}>
                          <TableCell className="font-mono text-xs">{row.code}</TableCell>
                          <TableCell className="font-medium">{row.name}</TableCell>
                          <TableCell className="text-right font-mono">{formatCurrency(row.cost)}</TableCell>
                          <TableCell className="text-right font-mono">{formatCurrency(row.accumulated_depreciation)}</TableCell>
                          <TableCell className="text-right font-mono">{formatCurrency(row.net_book_value)}</TableCell>
                          <TableCell className="text-right font-mono font-bold">{formatCurrency(row.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="flex justify-end gap-6 border-t border-border px-4 py-3 font-mono text-sm font-bold">
                    <span>Total charge: {formatCurrency(totalCharge)}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <div className="space-y-2 pt-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Posted runs</h3>
            {runs.isLoading && <LoadingState rows={3} />}
            <CardList>
              {(runs.data?.data ?? []).map((run) => (
                <ListCard
                  key={run.id}
                  title={formatDate(run.period)}
                  subtitle={`Posted by ${run.created_by_name ?? 'system'}`}
                  meta={<span className="font-mono text-sm font-bold">{formatCurrency(run.total_amount)}</span>}
                  fields={[{ label: 'Assets', value: formatNumber(run.asset_count), mono: true }]}
                />
              ))}
            </CardList>
            <Pagination page={runPage} lastPage={runs.data?.meta?.last_page ?? 1} total={runs.data?.meta?.total} totalLabel="runs" isFetching={runs.isFetching} onPageChange={setRunPage} />
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={assetOpen} onOpenChange={setAssetOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Register fixed asset</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Asset code</Label><Input value={assetForm.asset_code} onChange={(e) => setAssetForm({ ...assetForm, asset_code: e.target.value })} placeholder="FA-001" /></div>
              <div className="grid gap-1.5"><Label>Name</Label><Input value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Category</Label><Input value={assetForm.category} onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })} placeholder="Vehicles" /></div>
              <div className="grid gap-1.5"><Label>Acquisition date</Label><Input type="date" value={assetForm.acquisition_date} onChange={(e) => setAssetForm({ ...assetForm, acquisition_date: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="grid gap-1.5"><Label>Cost</Label><Input type="number" min="0" step="0.01" value={assetForm.cost} onChange={(e) => setAssetForm({ ...assetForm, cost: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Residual value</Label><Input type="number" min="0" step="0.01" value={assetForm.residual_value} onChange={(e) => setAssetForm({ ...assetForm, residual_value: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Life (months)</Label><Input type="number" min="1" value={assetForm.useful_life_months} onChange={(e) => setAssetForm({ ...assetForm, useful_life_months: e.target.value })} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssetOpen(false)}>Cancel</Button>
            <Button loading={createAsset.isPending} disabled={!assetForm.asset_code || !assetForm.name || !assetForm.cost} onClick={() => createAsset.mutate()}>Register</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={disposeAsset !== null} onOpenChange={(open) => !open && setDisposeAsset(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Dispose · {disposeAsset?.name}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">Net book value: {formatCurrency(disposeAsset?.net_book_value ?? 0)}</p>
            <div className="grid gap-1.5"><Label>Proceeds</Label><Input type="number" min="0" step="0.01" value={proceeds} onChange={(e) => setProceeds(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisposeAsset(null)}>Cancel</Button>
            <Button variant="destructive" loading={dispose.isPending} onClick={() => dispose.mutate()}>Dispose asset</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
