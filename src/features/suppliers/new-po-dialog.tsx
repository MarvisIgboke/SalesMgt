import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Boxes,
  Calendar,
  Check,
  Download,
  FileText,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { productsApi } from '@/lib/api/endpoints/products'
import { productUnitsApi } from '@/lib/api/endpoints/product-units'
import { purchasingApi } from '@/lib/api/endpoints/purchasing'
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import { downloadPoImportTemplate } from '@/features/suppliers/po-import-template'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

interface PoLine {
  key: number
  productId: string
  unitId: string
  quantity: string
  unitCost: string
  expiryDate: string
  freshnessDate: string
}

const newLine = (): PoLine => ({
  key: Date.now() + Math.random(), productId: '', unitId: '',
  quantity: '1', unitCost: '', expiryDate: '', freshnessDate: '',
})

const VAULTS = [
  {
    key: 'pos_sale',
    label: 'POS / SALE Vault',
    description: 'Stock lands directly in the POS/SALE vault when the PO is approved.',
    icon: ShoppingBag,
  },
  {
    key: 'store',
    label: 'Store Vault',
    description: 'Stock lands in the Store vault after central store acceptance.',
    icon: Boxes,
  },
] as const

export function NewPoDialog({
  open,
  onOpenChange,
  supplierId,
  supplierName,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  supplierId?: number
  supplierName?: string
  onCreated?: () => void
}) {
  const queryClient = useQueryClient()
  const branches = useAppStore((s) => s.branches)
  const defaultBranchId = useAppStore((s) => s.context?.branch?.id)

  const [mode, setMode] = useState<'manual' | 'import'>('manual')
  const [selectedSupplier, setSelectedSupplier] = useState(supplierId ? String(supplierId) : '')
  const [branchId, setBranchId] = useState(defaultBranchId ? String(defaultBranchId) : '')
  const [destination, setDestination] = useState<'pos_sale' | 'store'>('pos_sale')
  const [expectedAt, setExpectedAt] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<PoLine[]>([newLine()])
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importResult, setImportResult] = useState<{ imported: number; failed: number; errors: string[] } | null>(null)

  const products = useQuery({
    queryKey: ['supplier-profile', 'po-products'],
    queryFn: () => productsApi.list({ per_page: 100 }),
    enabled: open,
  })
  const suppliers = useQuery({
    queryKey: ['supplier-profile', 'po-suppliers'],
    queryFn: () => suppliersApi.list({ per_page: 100 }),
    enabled: open && !supplierId,
  })

  const estimatedTotal = lines.reduce((sum, line) =>
    sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0)

  const create = useMutation({
    mutationFn: () => purchasingApi.createOrder({
      supplier_id: Number(supplierId ?? selectedSupplier) || undefined,
      branch_id: Number(branchId || defaultBranchId || 0),
      destination: destination === 'pos_sale' ? 'direct' : destination,
      expected_at: expectedAt || undefined,
      notes: notes || undefined,
      items: lines.filter((line) => line.productId).map((line) => ({
        product_id: Number(line.productId),
        product_unit_id: line.unitId ? Number(line.unitId) : undefined,
        quantity: Number(line.quantity) || 1,
        unit_cost: line.unitCost ? Number(line.unitCost) : undefined,
        expiry_date: line.expiryDate || undefined,
        freshness_date: line.freshnessDate || undefined,
      })),
    }),
    onSuccess: (res) => {
      toast.success(`Purchase order ${res.data.reference} created`)
      onOpenChange(false)
      setLines([newLine()]); setExpectedAt(''); setNotes(''); setDestination('pos_sale')
      void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
      void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
      void queryClient.invalidateQueries({ queryKey: ['purchasing'] })
      void queryClient.invalidateQueries({ queryKey: ['vaults'] })
      onCreated?.()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not create purchase order'),
  })

  const importOrders = useMutation({
    mutationFn: () => purchasingApi.importOrders(importFile!, branchId ? Number(branchId) : undefined),
    onSuccess: (res) => {
      setImportResult(res.data)
      if (res.data.imported > 0) {
        toast.success(`${res.data.imported} purchase order${res.data.imported === 1 ? '' : 's'} imported`)
        onOpenChange(false)
        setImportFile(null); setImportResult(null); setMode('manual')
        void queryClient.invalidateQueries({ queryKey: ['supplier-profile'] })
        void queryClient.invalidateQueries({ queryKey: ['supplier-hub'] })
        void queryClient.invalidateQueries({ queryKey: ['purchasing'] })
        void queryClient.invalidateQueries({ queryKey: ['vaults'] })
        onCreated?.()
      } else {
        toast.error('No orders imported — check the file and quantities')
      }
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not import purchase orders'),
  })

  const updateLine = (key: number, patch: Partial<PoLine>) =>
    setLines((prev) => prev.map((line) => line.key === key ? { ...line, ...patch } : line))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto p-0">
        <div className="h-1 bg-gradient-to-r from-primary via-info to-success" />
        <div className="space-y-5 p-6">
          <DialogHeader>
            <div className="flex items-center gap-3.5">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
                <Package className="h-6 w-6" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold tracking-tight">New Purchase Order</DialogTitle>
                <DialogDescription className="mt-0.5">
                  {supplierName
                    ? `Raise an order for ${supplierName} and assign its destination vault.`
                    : 'Raise an order, choose the destination vault and auto-generate batch numbers.'}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex gap-2 rounded-xl bg-surface-sunken p-1">
            {(['manual', 'import'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn(
                  'flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                  mode === m ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'manual' ? 'Manual entry' : 'Import CSV / Excel'}
              </button>
            ))}
          </div>

          {mode === 'manual' && (
          <>
          {/* Setup */}
          <div className="space-y-4 rounded-2xl border border-border/70 bg-surface-sunken/50 p-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Order setup</h3>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {!supplierId && (
                <div className="grid gap-1.5">
                  <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Supplier</Label>
                  <select
                    value={selectedSupplier}
                    onChange={(e) => setSelectedSupplier(e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Select supplier</option>
                    {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              <div className="grid gap-1.5">
                <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Branch</Label>
                <select
                  value={branchId || String(defaultBranchId ?? '')}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select branch</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </div>
              <div className="grid gap-1.5">
                <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Expected date</Label>
                <div className="relative">
                  <Calendar className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} className="pl-9" />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Notes (optional)</Label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery remark" />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Destination vault (3-vault system)</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                {VAULTS.map((vault) => {
                  const active = destination === vault.key
                  return (
                    <button
                      key={vault.key}
                      type="button"
                      onClick={() => setDestination(vault.key)}
                      className={cn(
                        'relative flex items-start gap-3 rounded-2xl border p-4 text-left transition-all',
                        active
                          ? 'border-primary bg-primary/10 shadow-[0_10px_30px_-20px_rgba(0,0,0,0.4)]'
                          : 'border-border/80 bg-surface-elevated hover:border-primary/40',
                      )}
                    >
                      <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', active ? 'bg-primary text-primary-foreground' : 'bg-surface-sunken text-primary')}>
                        <vault.icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 pr-4">
                        <p className="text-sm font-semibold text-foreground">{vault.label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{vault.description}</p>
                      </div>
                      {active && <Check className="absolute right-3 top-3 h-4 w-4 text-primary" />}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Items */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Order items</h3>
                <p className="font-mono text-[10px] text-muted-foreground">
                  Batch No (BAT-YYYYMMDD-####), expiry and freshness are auto-generated per PO item.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setLines((prev) => [...prev, newLine()])}>
                <Plus className="h-3.5 w-3.5" /> Add line
              </Button>
            </div>

            <div className="hidden grid-cols-[1.2fr_110px_70px_85px_120px_120px_32px] gap-2 px-2 font-mono text-[9px] uppercase tracking-wider text-muted-foreground md:grid">
              <span>Product</span><span>Unit</span><span>Qty</span><span>Cost / unit</span><span>Expiry date</span><span>Freshness date</span><span />
            </div>
            {lines.map((line, index) => (
              <div key={line.key} className="grid gap-2 rounded-2xl border border-border/80 bg-surface-elevated p-3 md:grid-cols-[1.2fr_110px_70px_85px_120px_120px_32px]">
                <select
                  value={line.productId}
                  onChange={(e) => updateLine(line.key, { productId: e.target.value, unitId: '' })}
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">Select product</option>
                  {(products.data?.data ?? []).map((product) => (
                    <option key={product.id} value={product.id}>{product.name}</option>
                  ))}
                </select>
                <LineUnits productId={line.productId} value={line.unitId} onChange={(unitId) => updateLine(line.key, { unitId })} />
                <Input type="number" min="0.001" step="0.001" value={line.quantity} placeholder="Qty"
                  onChange={(e) => updateLine(line.key, { quantity: e.target.value })} />
                <Input type="number" min="0" step="0.01" value={line.unitCost} placeholder="Cost"
                  onChange={(e) => updateLine(line.key, { unitCost: e.target.value })} />
                <Input type="date" value={line.expiryDate} aria-label={`Expiry date line ${index + 1}`}
                  onChange={(e) => updateLine(line.key, { expiryDate: e.target.value })} className="text-xs" />
                <Input type="date" value={line.freshnessDate} aria-label={`Freshness date line ${index + 1}`}
                  onChange={(e) => updateLine(line.key, { freshnessDate: e.target.value })} className="text-xs" />
                <Button variant="ghost" size="icon-sm" aria-label="Remove line" disabled={lines.length === 1}
                  onClick={() => setLines((prev) => prev.filter((item) => item.key !== line.key))}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>

          {/* Summary ribbon */}
          <div className="grid grid-cols-3 divide-x divide-border/70 rounded-2xl border border-border/70 bg-surface-sunken/70 px-4 py-3">
            <div className="flex items-center justify-center gap-2 px-2">
              <FileText className="h-3.5 w-3.5 text-primary" />
              <div className="text-center">
                <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Lines</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-foreground">{formatNumber(lines.filter((l) => l.productId).length)}</p>
              </div>
            </div>
            <div className="flex items-center justify-center gap-2 px-2">
              <Boxes className="h-3.5 w-3.5 text-info" />
              <div className="text-center">
                <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Vault</p>
                <p className="mt-0.5 truncate font-mono text-sm font-bold text-foreground">
                  {destination === 'store' ? 'Store Vault' : 'POS / SALE Vault'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-center gap-2 px-2">
              <Wallet className="h-3.5 w-3.5 text-success" />
              <div className="text-center">
                <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Estimated total</p>
                <p className="mt-0.5 truncate font-mono text-sm font-bold text-primary">{formatCurrency(estimatedTotal)}</p>
              </div>
            </div>
          </div>
          </>
          )}

          {mode === 'import' && (
            <div className="space-y-4 rounded-2xl border border-border/70 bg-surface-sunken/50 p-4">
              <p className="text-xs text-muted-foreground">
                Download the pre-filled template with all products, costs, expiry, branch and supplier auto-filled.
                Enter quantities for the products you want, then upload it back. Any product with a blank or 0 quantity is ignored.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  loading={products.isLoading}
                  disabled={!products.data?.data.length}
                  onClick={() => downloadPoImportTemplate({
                    products: products.data?.data ?? [],
                    branchName: branches.find((b) => String(b.id) === (branchId || String(defaultBranchId ?? '')))?.name ?? branches[0]?.name ?? '',
                    supplierName,
                    expectedAt,
                    notes,
                  })}
                >
                  <Download className="h-4 w-4" /> Download pre-filled template
                </Button>
                <div className="grid gap-1.5">
                  <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Default branch (optional)</Label>
                  <select
                    value={branchId || String(defaultBranchId ?? '')}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="h-9 w-48 rounded-lg border border-input bg-background px-3 text-xs"
                  >
                    <option value="">Use branch column from file</option>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Upload filled template</Label>
                <Input
                  type="file"
                  accept=".csv,.txt,.xlsx,.xlsm"
                  onChange={(e) => { setImportFile(e.target.files?.[0] ?? null); setImportResult(null) }}
                />
                {importFile && <p className="font-mono text-[10px] text-primary">{importFile.name}</p>}
              </div>
              {importResult && (
                <div className="rounded-xl border border-border bg-surface p-3 text-xs">
                  <p>Imported: <strong>{importResult.imported}</strong> · Failed: <strong>{importResult.failed}</strong></p>
                  {importResult.errors.length > 0 && (
                    <ul className="mt-2 max-h-28 space-y-1 overflow-y-auto font-mono text-[10px] text-destructive">
                      {importResult.errors.map((error, index) => <li key={index}>{error}</li>)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter className="border-t border-border/70 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          {mode === 'manual' ? (
            <Button
              loading={create.isPending}
              disabled={(!supplierId && !selectedSupplier) || (!branchId && !defaultBranchId) || !lines.some((line) => line.productId)}
              onClick={() => create.mutate()}
            >
              <Package className="h-4 w-4" /> Create purchase order
            </Button>
          ) : (
            <Button loading={importOrders.isPending} disabled={!importFile} onClick={() => importOrders.mutate()}>
              <Upload className="h-4 w-4" /> Import orders
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LineUnits({ productId, value, onChange }: {
  productId: string
  value: string
  onChange: (unitId: string) => void
}) {
  const units = useQuery({
    queryKey: ['supplier-profile', 'po-units', productId],
    queryFn: () => productUnitsApi.list(Number(productId)),
    enabled: !!productId,
  })
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 w-full rounded-lg border border-input bg-background px-2 text-xs"
    >
      <option value="">Base unit</option>
      {(units.data?.data ?? []).filter((unit) => !unit.is_base).map((unit) => (
        <option key={unit.id} value={unit.id}>{unit.name} (×{unit.conversion_factor})</option>
      ))}
    </select>
  )
}
