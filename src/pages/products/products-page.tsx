import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BadgeDollarSign,
  Barcode,
  Boxes,
  CheckCircle2,
  CheckSquare,
  FileDown,
  History,
  Hourglass,
  Loader2,
  MoreHorizontal,
  PackagePlus,
  PackageX,
  Pencil,
  Plus,
  ScanLine,
  Search,
  SlidersHorizontal,
  Snowflake,
  Square,
  Trash2,
  TrendingDown,
  Upload,
  Warehouse,
  X,
} from 'lucide-react'
import {
  catalogApi,
  productsApi,
  type Product,
  type ProductInput,
} from '@/lib/api/endpoints/products'
import { departmentsApi } from '@/lib/api/endpoints/departments'
import {
  vaultApi,
  type VaultAllProductRow,
  type VaultBatchRow,
  type VaultKey,
  type VaultStat,
} from '@/lib/api/endpoints/vaults'
import { inventoryApi } from '@/lib/api/endpoints/inventory'
import { ScannerDialog } from '@/features/pos/scanner-dialog'
import { useAppStore } from '@/stores/app'
import { Pagination } from '@/components/common/pagination'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { productUnitsApi, type ProductUnit } from '@/lib/api/endpoints/product-units'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { formatCurrency, formatDate, formatDateTime, formatNumber, cn, debounce } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { usePermissions } from '@/lib/use-permissions'

type CatalogView = 'catalog' | 'categories' | 'brands'

const VAULT_TABS: Array<{ key: VaultKey; short: string }> = [
  { key: 'pos_sale', short: 'POS / SALE' },
  { key: 'store', short: 'Store' },
  { key: 'expired_damaged', short: 'Expired / Damaged' },
]

interface ProductFormState {
  name: string
  type: 'product' | 'service'
  sku: string
  brand: string
  category: string
  unit: string
  department_id: number | null
  cost_price: string
  selling_price: string
  tax_rate: string
  low_stock_threshold: string
  requires_expiry: boolean
  expiry_date: string
  freshness_days: string
  is_active: boolean
  barcodes: string
  image: File | null
}

const EMPTY_FORM: ProductFormState = {
  name: '',
  type: 'product',
  sku: '',
  brand: '',
  category: '',
  unit: '',
  department_id: null,
  cost_price: '',
  selling_price: '',
  tax_rate: '',
  low_stock_threshold: '',
  requires_expiry: false,
  expiry_date: '',
  freshness_days: '',
  is_active: true,
  barcodes: '',
  image: null,
}

function toForm(product: Product): ProductFormState {
  return {
    name: product.name,
    type: product.type === 'service' || product.is_service ? 'service' : 'product',
    sku: product.sku ?? '',
    brand: product.brand ?? '',
    category: product.category ?? '',
    unit: product.unit ?? '',
    department_id: product.department_id ?? null,
    cost_price: product.cost_price ? String(product.cost_price) : '',
    selling_price: product.selling_price ? String(product.selling_price) : '',
    tax_rate: product.tax_rate != null ? String(product.tax_rate) : '',
    low_stock_threshold:
      product.low_stock_threshold != null ? String(product.low_stock_threshold) : '',
    requires_expiry: product.requires_expiry,
    expiry_date: product.expiry_date ? product.expiry_date.slice(0, 10) : '',
    freshness_days: product.freshness_days ? String(product.freshness_days) : '',
    is_active: product.is_active,
    barcodes: '',
    image: null,
  }
}

function parseBarcodes(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,]+/)
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  )
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function csvCell(value: string | number): string {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function downloadCsv(rows: Product[]) {
  const header = [
    'Name',
    'SKU',
    'Brand',
    'Category',
    'Unit',
    'Cost',
    'Price',
    'Tax %',
    'Active',
    'Stock',
    'Status',
  ]
  const lines = rows.map((product) =>
    [
      product.name,
      product.sku,
      product.brand ?? '',
      product.category ?? '',
      product.unit ?? '',
      product.cost_price,
      product.selling_price,
      product.tax_rate ?? '',
      product.is_active ? 'yes' : 'no',
      product.stock_tracked ? product.stock_qty ?? 0 : '',
      product.stock_status ?? '',
    ]
      .map(csvCell)
      .join(','),
  )
  const blob = new Blob([[header.join(','), ...lines].join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `products-${Date.now()}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function ProductsPage() {
  const queryClient = useQueryClient()
  const branchId = useAppStore((s) => s.context?.branch?.id)
  const branchName = useAppStore((s) => s.context?.branch?.name)
  const { can } = usePermissions()
  const canCreate = can('products.create')
  const canEdit = can('products.edit')
  const canDelete = can('products.delete')
  const canAdjust = can('inventory.adjust')

  const [view, setView] = useState<CatalogView>('catalog')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [departmentFilter, setDepartmentFilter] = useState<number | null>(null)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [scannerOpen, setScannerOpen] = useState(false)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM)
  const [deleting, setDeleting] = useState<Product | null>(null)
  const [barcoding, setBarcoding] = useState<Product | null>(null)
  const [unitsProduct, setUnitsProduct] = useState<Product | null>(null)
  const [traceProduct, setTraceProduct] = useState<Product | null>(null)
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null)
  const [priceProduct, setPriceProduct] = useState<Product | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importDepartment, setImportDepartment] = useState('')
  const [importResult, setImportResult] = useState<{ imported: number; failed: number; errors: string[] } | null>(null)

  const [vaultFilter, setVaultFilter] = useState<VaultKey>('pos_sale')

  const vaultDashboard = useQuery({
    queryKey: ['vaults', 'dashboard', { branchId }],
    queryFn: () => vaultApi.dashboard({ branch_id: branchId }),
    placeholderData: (prev) => prev,
  })

  const departmentsList = useQuery({
    queryKey: ['departments', { with_counts: false }],
    queryFn: () => departmentsApi.list(),
    staleTime: 60_000,
  })

  const { data, isFetching, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['products', { search, page, branchId, category, departmentFilter }],
    queryFn: () =>
      productsApi.list({
        search: search || undefined,
        category: category ?? undefined,
        department_id: departmentFilter ?? undefined,
        page,
        per_page: LIST_PAGE_SIZE,
        branch_id: branchId,
      }),
    placeholderData: (prev) => prev,
  })

  const categories = useQuery({
    queryKey: ['products', 'categories'],
    queryFn: () => catalogApi.categories(),
    placeholderData: (prev) => prev,
  })

  const brands = useQuery({
    queryKey: ['products', 'brands'],
    queryFn: () => catalogApi.brands(),
    placeholderData: (prev) => prev,
  })

  const rows = useMemo(() => data?.data ?? [], [data])
  const meta = data?.meta
  const vaultStats = vaultDashboard.data?.data.stats[vaultFilter]
  const vaultProducts = useMemo(() => vaultDashboard.data?.data.all_products ?? [], [vaultDashboard.data])
  const vaultQtysByProduct = useMemo(() => {
    const map = new Map<number, Record<VaultKey, number>>()
    for (const row of vaultProducts) {
      const current = map.get(row.product_id) ?? { pos_sale: 0, store: 0, expired_damaged: 0 }
      current.pos_sale += row.by_vault.pos_sale ?? 0
      current.store += row.by_vault.store ?? 0
      current.expired_damaged += row.by_vault.expired_damaged ?? 0
      map.set(row.product_id, current)
    }
    return map
  }, [vaultProducts])

  const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected])

  const remove = useMutation({
    mutationFn: (id: number) => productsApi.remove(id),
    onSuccess: () => {
      toast.success('Product deleted')
      setDeleting(null)
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['inventory'] })
    },
    onError: (err) => {
      toast.error('Could not delete product', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const importProducts = useMutation({
    mutationFn: () => productsApi.import(
      importFile!,
      importDepartment && importDepartment !== 'none' ? Number(importDepartment) : undefined,
    ),
    onSuccess: (response) => {
      setImportResult(response.data)
      toast.success(`Imported ${response.data.imported} product(s)`)
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
    onError: (err) => {
      toast.error('Could not import products', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const bulkStatus = useMutation({
    mutationFn: async ({ ids, is_active }: { ids: number[]; is_active: boolean }) => {
      for (const id of ids) {
        await productsApi.update(id, { is_active })
      }
      return ids.length
    },
    onSuccess: (count, variables) => {
      toast.success(
        `${count} ${count === 1 ? 'product' : 'products'} ${variables.is_active ? 'activated' : 'deactivated'}`,
      )
      setSelected(new Set())
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
    onError: (err) => {
      toast.error('Bulk update failed', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm({ ...EMPTY_FORM, department_id: departmentsList.data?.data?.[0]?.id ?? null })
    setEditorOpen(true)
  }

  const openEdit = (product: Product) => {
    setEditing(product)
    setForm(toForm(product))
    setEditorOpen(true)
  }

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setSelected((prev) => {
      const all = rows.length > 0 && rows.every((row) => prev.has(row.id))
      return all ? new Set() : new Set(rows.map((row) => row.id))
    })
  }

  const closeDialogs = () => {
    setEditorOpen(false)
    setBarcoding(null)
    setDeleting(null)
  }

  return (
    <div className="animate-fade-in space-y-4">
      <CatalogHeader
        branchName={branchName}
        canAdd={canCreate}
        onAdd={openCreate}
        onImport={() => { setImportResult(null); setImportOpen(true) }}
        onExport={() => {
          if (rows.length === 0) {
            toast.error('Nothing to export')
            return
          }
          downloadCsv(rows)
        }}
      />

      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border bg-surface-elevated p-1">
        {(
          [
            { value: 'catalog', label: 'Catalog' },
            { value: 'categories', label: 'Categories' },
            { value: 'brands', label: 'Brands' },
          ] as { value: CatalogView; label: string }[]
        ).map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setView(item.value)}
            className={cn(
              'rounded-xl px-3.5 py-1.5 text-xs font-medium transition-colors',
              view === item.value
                ? 'bg-primary/15 text-primary'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {view === 'catalog' && (
        <>
          <CatalogStats
            vault={vaultFilter}
            onVaultChange={setVaultFilter}
            stats={vaultStats}
            products={vaultProducts}
            loading={vaultDashboard.isLoading}
            errored={vaultDashboard.isError}
          />

          <CatalogSearch
            onSearch={(value) => {
              setPage(1)
              setSearch(value)
            }}
            onScan={() => setScannerOpen(true)}
          />

          <CategoryChips
            categories={categories.data?.data ?? []}
            active={category}
            total={meta?.total}
            onChange={(value) => {
              setPage(1)
              setCategory(value)
            }}
          />

          <div className="flex items-center gap-2 px-1">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Department
            </span>
            <Select
              value={departmentFilter != null ? String(departmentFilter) : 'all'}
              onValueChange={(value) => {
                setPage(1)
                setDepartmentFilter(value === 'all' ? null : Number(value))
              }}
            >
              <SelectTrigger className="h-9 w-[200px]">
                <SelectValue placeholder="All departments" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All departments</SelectItem>
                {(departmentsList.data?.data ?? []).map((department) => (
                  <SelectItem key={department.id} value={String(department.id)}>
                    {department.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleAll}
                role="checkbox"
                aria-checked={selected.size > 0 && selected.size === rows.length}
                aria-label="Select all"
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                {rows.length > 0 && selected.size === rows.length ? (
                  <CheckSquare className="h-4 w-4 text-primary" />
                ) : (
                  <Square className="h-4 w-4" />
                )}
              </button>
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Select all on screen
              </span>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              {rows.length} / {formatNumber(meta?.total ?? 0)} shown
            </span>
          </div>

          {isLoading && <LoadingState rows={6} />}
          {isError && <ErrorState error={error} onRetry={() => refetch()} />}

          {!isLoading && !isError && rows.length === 0 && (
            <EmptyState
              title="No products found"
              description="Try adjusting your search or filters, or add a product."
              icon={<PackagePlus className="h-6 w-6" />}
              action={
                canCreate ? (
                  <Button variant="outline" size="sm" onClick={openCreate}>
                    New product
                  </Button>
                ) : undefined
              }
            />
          )}

          {!isLoading && !isError && rows.length > 0 && (
            <>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
                {rows.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    vaultQtys={vaultQtysByProduct.get(product.id)}
                    selected={selected.has(product.id)}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    canAdjust={canAdjust}
                    onToggle={() => toggle(product.id)}
                    onEdit={() => openEdit(product)}
                    onTrace={() => setTraceProduct(product)}
                    onAdjust={() => setAdjustProduct(product)}
                    onAdjustPrice={() => setPriceProduct(product)}
                    onUnits={() => setUnitsProduct(product)}
                    onBarcodes={() => setBarcoding(product)}
                    onDelete={() => setDeleting(product)}
                  />
                ))}
              </div>

              <Pagination
                page={meta?.current_page ?? page}
                lastPage={meta?.last_page ?? 1}
                total={meta?.total}
                totalLabel="products"
                isFetching={isFetching}
                onPageChange={setPage}
              />
            </>
          )}

          {isFetching && !isLoading && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-56 w-full rounded-2xl" />
              ))}
            </div>
          )}
        </>
      )}

      {view === 'categories' && (
        <TagPanel
          query={categories}
          title="No categories yet"
          description="Categories are created automatically when you tag a product."
          variant="secondary"
        />
      )}

      {view === 'brands' && (
        <TagPanel
          query={brands}
          title="No brands yet"
          description="Brands are created automatically when you tag a product."
          variant="outline"
        />
      )}

      {selectedRows.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-30 px-3 lg:bottom-4">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-2xl border border-border bg-card/95 p-3 shadow-card backdrop-blur">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 font-mono text-xs font-bold text-primary">
                {selectedRows.length}
              </span>
              <span className="text-xs font-medium text-foreground">selected</span>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                Clear
              </Button>
              {canEdit && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={bulkStatus.isPending}
                    onClick={() => bulkStatus.mutate({ ids: [...selected], is_active: false })}
                  >
                    <PackageX /> Deactivate
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={bulkStatus.isPending}
                    onClick={() => bulkStatus.mutate({ ids: [...selected], is_active: true })}
                  >
                    <CheckCircle2 /> Activate
                  </Button>
                </>
              )}
              <Button variant="success" size="sm" onClick={() => downloadCsv(selectedRows)}>
                <FileDown /> Export
              </Button>
            </div>
          </div>
        </div>
      )}

      {selectedRows.length > 0 && <div className="h-20" />}

      <ScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onBarcode={(barcode) => {
          setScannerOpen(false)
          setPage(1)
          setCategory(null)
          setSearch(barcode)
        }}
      />

      {editorOpen && (
        <ProductEditorDialog
          product={editing}
          form={form}
          onChange={setForm}
          categories={categories.data?.data ?? []}
          brands={brands.data?.data ?? []}
          onClose={closeDialogs}
        />
      )}

      {barcoding && <BarcodesDialog product={barcoding} onClose={closeDialogs} />}
      {unitsProduct && <ProductUnitsDialog product={unitsProduct} onClose={() => setUnitsProduct(null)} />}

      {traceProduct && (
        <ProductQtyTraceDialog
          product={traceProduct}
          vaultQtys={vaultQtysByProduct.get(traceProduct.id)}
          branchId={branchId}
          onClose={() => setTraceProduct(null)}
        />
      )}

      {adjustProduct && (
        <AdjustProductQtyDialog
          product={adjustProduct}
          vaultQtys={vaultQtysByProduct.get(adjustProduct.id)}
          vaultBatches={vaultDashboard.data?.data.vault_lists}
          branchId={branchId}
          onClose={() => setAdjustProduct(null)}
        />
      )}

      {priceProduct && (
        <AdjustPriceDialog
          product={priceProduct}
          onClose={() => setPriceProduct(null)}
        />
      )}

      {deleting && (
        <Dialog open onOpenChange={closeDialogs}>
          <DialogContent className="max-h-[90vh] max-w-sm overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Delete product</DialogTitle>
              <DialogDescription>
                <span className="font-medium text-foreground">{deleting.name}</span> will be
                permanently removed. History may keep references to it.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={closeDialogs}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                loading={remove.isPending}
                onClick={() => remove.mutate(deleting.id)}
              >
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import products</DialogTitle>
            <DialogDescription>Upload a CSV or Excel (.xlsx) file to add multiple products at once.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label>File</Label>
              <Input
                type="file"
                accept=".csv,.txt,.xlsx,.xlsm"
                onChange={(event) => setImportFile(event.target.files?.[0] ?? null)}
              />
              {importFile && <p className="font-mono text-[10px] text-muted-foreground">{importFile.name}</p>}
            </div>
            <div className="grid gap-1.5">
              <Label>Default department (optional)</Label>
              <Select
                value={importDepartment || 'none'}
                onValueChange={(value) => setImportDepartment(value === 'none' ? '' : value)}
              >
                <SelectTrigger><SelectValue placeholder="Use department column from file" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Use department column from file</SelectItem>
                  {(departmentsList.data?.data ?? []).map((department) => (
                    <SelectItem key={department.id} value={String(department.id)}>{department.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold">Required file format</p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const csv = 'name,type,sku,barcode,category,brand,unit,department,cost_price,selling_price,tax_rate,low_stock_threshold,requires_expiry,expiry_date,freshness_days,is_active\n'
                      + 'Example Notebook,product,NB-100,1234567890123,Stationery,Acme,pcs,Main Store,150,300,0,5,no,,0,yes\n'
                      + 'Home Delivery,service,SRV-001,,Services,Acme,job,Main Store,0,1500,0,,,no,,yes\n'
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
                    const url = URL.createObjectURL(blob)
                    const link = document.createElement('a')
                    link.href = url
                    link.download = 'product-import-template.csv'
                    document.body.appendChild(link)
                    link.click()
                    link.remove()
                    URL.revokeObjectURL(url)
                  }}
                >
                  <FileDown className="h-3.5 w-3.5" /> Template
                </Button>
              </div>
              <p className="font-mono text-[10px] leading-5 text-muted-foreground">
                name, sku, barcode, category, brand, unit, department, cost_price, selling_price,
                tax_rate, low_stock_threshold, requires_expiry, expiry_date, freshness_days, is_active
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Only <strong>name</strong> and <strong>department</strong> are required (or choose a default above).
                Categories, brands and units are created automatically. Money-in fields accept numbers only.
              </p>
            </div>
            {importResult && (
              <div className="rounded-xl border border-border p-3 text-sm">
                <p>Imported: <strong>{importResult.imported}</strong> · Failed: <strong>{importResult.failed}</strong></p>
                {importResult.errors.length > 0 && (
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto font-mono text-[10px] text-destructive">
                    {importResult.errors.map((error, index) => <li key={index}>{error}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button loading={importProducts.isPending} disabled={!importFile} onClick={() => importProducts.mutate()}>
              Import products
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CatalogHeader({
  branchName,
  canAdd,
  onAdd,
  onImport,
  onExport,
}: {
  branchName?: string | null
  canAdd: boolean
  onAdd: () => void
  onImport: () => void
  onExport: () => void
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse" />
            <span className="font-mono text-[10px] uppercase tracking-wider text-success">
              Catalogue
            </span>
          </div>
          <h1 className="text-lg font-bold tracking-tight text-foreground sm:text-xl">
            Products Catalog
          </h1>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Warehouse className="h-3.5 w-3.5 shrink-0 text-primary" />
            Branch: <span className="truncate text-foreground">{branchName ?? 'All branches'}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onExport}>
            <FileDown /> CSV
          </Button>
          {canAdd && (
            <Button variant="outline" size="sm" onClick={onImport}>
              <Upload /> Import
            </Button>
          )}
          {canAdd && (
            <Button size="sm" onClick={onAdd}>
              <Plus /> Add Product
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function CatalogStats({
  vault,
  onVaultChange,
  stats,
  products,
  loading,
  errored,
}: {
  vault: VaultKey
  onVaultChange: (vault: VaultKey) => void
  stats?: VaultStat
  products: VaultAllProductRow[]
  loading: boolean
  errored: boolean
}) {
  const totalSku = stats?.product_count ?? 0
  const low = products.filter((row) => {
    const qty = row.by_vault[vault] ?? 0
    return qty > 0 && row.low_stock_threshold != null && qty <= row.low_stock_threshold
  }).length
  const out = products.filter((row) => (row.by_vault[vault] ?? 0) <= 0).length
  const inStock = Math.max(0, totalSku - low - out)
  const inStockPct = totalSku > 0 ? Math.round((inStock / totalSku) * 100) : 0

  const value = (n: number, format: (v: number) => string) =>
    loading ? '—' : errored ? 'n/a' : format(n)

  const tiles = [
    { label: 'Products', value: value(totalSku, formatNumber), tone: 'text-foreground' },
    { label: 'Units', value: value(stats?.quantity ?? 0, formatNumber), tone: 'text-warning' },
    { label: 'Valuation', value: value(stats?.amount ?? 0, formatCurrency), tone: 'text-primary' },
  ]

  const kpis = [
    {
      icon: CheckCircle2,
      tone: 'text-success',
      value: loading ? '—' : errored ? 'n/a' : `${inStockPct}%`,
      sub: loading ? '' : `${formatNumber(inStock)} in stock`,
      label: 'In Stock',
    },
    {
      icon: TrendingDown,
      tone: 'text-warning',
      value: value(low, formatNumber),
      sub: 'Reorder',
      label: 'Low Level',
    },
    {
      icon: PackageX,
      tone: 'text-destructive',
      value: value(out, formatNumber),
      sub: 'Stockout',
      label: 'Zero',
    },
    {
      icon: Hourglass,
      tone: 'text-warning',
      value: value(stats?.expiring_batches ?? 0, formatNumber),
      sub: `${formatNumber(stats?.expiring_qty ?? 0)} units`,
      label: '< 30d',
    },
  ]

  return (
    <div className="space-y-3 rounded-2xl border border-border bg-surface-sunken p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          <Boxes className="h-3.5 w-3.5 text-primary" /> Inventory health
        </span>
        <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-success">
          <span className="h-2 w-2 rounded-full bg-success" /> Ledger synced
        </span>
      </div>

      <div className="visible-x-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {VAULT_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => onVaultChange(tab.key)}
            className={cn(
              'shrink-0 rounded-lg px-2.5 py-1 font-mono text-[10px] transition-colors',
              vault === tab.key
                ? 'bg-primary text-primary-foreground'
                : 'bg-surface hover:bg-surface-sunken text-muted-foreground',
            )}
          >
            {tab.short}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-lg bg-surface p-2.5">
            <span className="block font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              {tile.label}
            </span>
            <span className={cn('mt-0.5 block truncate text-sm font-bold tabular-nums', tile.tone)}>
              {tile.value}
            </span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="flex flex-col items-center rounded-lg bg-surface p-2 text-center"
          >
            <span className={cn('flex items-center gap-1 font-mono text-[9px]', kpi.tone)}>
              <kpi.icon className="h-3.5 w-3.5" />
              {kpi.label}
            </span>
            <span className={cn('mt-0.5 text-sm font-bold tabular-nums', kpi.tone)}>{kpi.value}</span>
            {kpi.sub && (
              <span className="mt-0.5 truncate text-[9px] text-muted-foreground">{kpi.sub}</span>
            )}
          </div>
        ))}
      </div>

      {errored && (
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-warning" />
          Inventory insights need the inventory.view permission.
        </p>
      )}
    </div>
  )
}

function CatalogSearch({
  onSearch,
  onScan,
}: {
  onSearch: (value: string) => void
  onScan: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const debounced = useRef(debounce((value: string) => onSearch(value), 350))

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'F2' || (event.key === '/' && !isTypingTarget(event.target))) {
        event.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={inputRef}
        placeholder="Search SKU, barcode, name, brand… [F2]"
        className="h-12 rounded-xl pl-10 pr-28"
        onChange={(event) => debounced.current(event.target.value)}
      />
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
        <kbd className="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex">
          F2
        </kbd>
        <Button variant="outline" size="sm" onClick={onScan}>
          <ScanLine /> Scan
        </Button>
      </div>
    </div>
  )
}

function CategoryChips({
  categories,
  active,
  total,
  onChange,
}: {
  categories: Array<{ id: number; name: string }>
  active: string | null
  total?: number
  onChange: (value: string | null) => void
}) {
  const chip = (label: string, value: string | null, count?: number) => {
    const isActive = active === value
    return (
      <button
        key={value ?? 'all'}
        type="button"
        onClick={() => onChange(value)}
        className={cn(
          'flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
          isActive
            ? 'bg-primary text-primary-foreground'
            : 'bg-surface-elevated text-muted-foreground hover:text-foreground',
        )}
      >
        {label}
        {count !== undefined && (
          <span
            className={cn(
              'rounded-full px-1.5 text-[10px] tabular-nums',
              isActive ? 'bg-primary-foreground/20' : 'bg-muted',
            )}
          >
            {count}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-1">
      {chip('All SKUs', null, total)}
      {categories.map((category) => chip(category.name, category.name))}
    </div>
  )
}

function ProductCard({
  product,
  vaultQtys,
  selected,
  canEdit,
  canDelete,
  canAdjust,
  onToggle,
  onEdit,
  onTrace,
  onAdjust,
  onAdjustPrice,
  onUnits,
  onBarcodes,
  onDelete,
}: {
  product: Product
  vaultQtys?: Record<VaultKey, number>
  selected: boolean
  canEdit: boolean
  canDelete: boolean
  canAdjust: boolean
  onToggle: () => void
  onEdit: () => void
  onTrace: () => void
  onAdjust: () => void
  onAdjustPrice: () => void
  onUnits: () => void
  onBarcodes: () => void
  onDelete: () => void
}) {
  const threshold = product.low_stock_threshold ?? null
  const margin =
    product.selling_price > 0
      ? ((product.selling_price - product.cost_price) / product.selling_price) * 100
      : null
  const barcode = product.barcodes[0]

  return (
    <Card
      className={cn(
        'flex flex-col gap-3 p-4 transition-shadow hover:shadow-card-hover',
        selected && 'ring-1 ring-primary/50',
      )}
    >
      <div className="flex items-start gap-3">
        <div className="relative shrink-0">
          <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-lg border border-border/70 bg-surface text-lg font-semibold text-muted-foreground">
            {product.image_url || product.category_image_url ? (
              <img
                src={product.image_url || product.category_image_url || ''}
                alt={product.name}
                className="h-full w-full object-cover"
                loading="lazy"
              />
            ) : (
              product.name.charAt(0).toUpperCase()
            )}
          </div>
          {product.requires_expiry && (
            <span className="absolute -bottom-1 -right-1 rounded bg-surface-sunken p-0.5" title="Expiry tracked">
              <Snowflake className="h-3.5 w-3.5 text-info" />
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-mono text-[11px] text-primary">
              {product.sku || `#${product.id}`}
            </span>
            {(product.type === 'service' || product.is_service) && (
              <span className="shrink-0 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-info">
                Service · No stock
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-sm font-semibold text-foreground">{product.name}</p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {barcode && (
              <>
                <span className="truncate font-mono">EAN {barcode}</span>
                <span>•</span>
              </>
            )}
            <span className="truncate">
              {product.category ?? 'Uncategorised'}
              {product.brand ? ` · ${product.brand}` : ''}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggle}
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${product.name}`}
          className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
        >
          {selected ? <CheckSquare className="h-5 w-5 text-primary" /> : <Square className="h-5 w-5" />}
        </button>
      </div>

      {(product.type === 'service' || product.is_service) ? (
        <div className="rounded-lg border border-info/25 bg-info/5 p-3">
          <p className="font-mono text-[9px] uppercase tracking-wider text-info">Service item</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Billable by quantity with no stock deduction. Never appears in vault counts, expiry or variance reports.
          </p>
        </div>
      ) : (
      <div className="rounded-lg bg-surface-sunken p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            Inventory by vault · {product.unit ?? 'units'}
          </span>
          <span className="shrink-0 text-[10px] text-muted-foreground">
            Reorder: {threshold ?? '—'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {VAULT_TABS.map((tab) => (
            <div key={tab.key} className="rounded-md bg-surface p-2 text-center">
              <span className="block truncate font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                {tab.short}
              </span>
              <span
                className={cn(
                  'mt-0.5 block font-mono text-xs font-bold tabular-nums',
                  tab.key === 'pos_sale' ? 'text-primary' : tab.key === 'store' ? 'text-success' : 'text-warning',
                )}
              >
                {formatNumber(vaultQtys?.[tab.key] ?? 0)}
              </span>
            </div>
          ))}
        </div>
      </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-muted p-2 text-center">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            Retail
          </span>
          <span className="text-xs font-semibold text-foreground">
            {formatCurrency(product.selling_price)}
          </span>
        </div>
        <div className="rounded-lg bg-muted p-2 text-center">
          <span className="block font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
            Cost
          </span>
          <span className="text-xs font-semibold text-foreground">
            {formatCurrency(product.cost_price)}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">
          Tax: {product.tax_rate ? `${product.tax_rate}%` : '—'}
          {product.has_variants ? ` · ${product.variants?.length ?? 0} variants` : ''}
          {product.expiry_date ? ` · Exp ${formatDate(product.expiry_date)}` : ''}
        </span>
        {margin !== null && (
          <span className={cn('font-semibold', margin >= 0 ? 'text-success' : 'text-destructive')}>
            Margin: {margin.toFixed(1)}%
          </span>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1.5 border-t border-border/60 pt-3">
        {canEdit ? (
          <>
            <Button
              variant="secondary"
              size="sm"
              className="h-9 gap-1 px-1 text-[11px]"
              onClick={onEdit}
            >
              <Pencil /> Edit
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="h-9 gap-1 px-1 text-[11px]"
              onClick={onBarcodes}
            >
              <Barcode /> Codes
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            className="col-span-3 h-9 gap-1 px-1 text-[11px]"
            onClick={onTrace}
          >
            <History /> Qty trace
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="h-9 px-1 text-[11px]">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onTrace}>
              <History className="h-4 w-4" />
              Product qty trace
            </DropdownMenuItem>
            {canAdjust && (
              <DropdownMenuItem onClick={onAdjust}>
                <SlidersHorizontal className="h-4 w-4" />
                Adjust product qty
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onClick={onAdjustPrice}>
                <BadgeDollarSign className="h-4 w-4" />
                Adjust price
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onClick={onUnits}>
                <Boxes className="h-4 w-4" />
                Product units
              </DropdownMenuItem>
            )}
            {barcode && (
              <DropdownMenuItem
                onClick={() => {
                  void navigator.clipboard?.writeText(barcode)
                  toast.success('Barcode copied')
                }}
              >
                <Barcode className="h-4 w-4" />
                Copy barcode
              </DropdownMenuItem>
            )}
            {canDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={onDelete}
                  className="!text-destructive focus:!bg-destructive/10 focus:!text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </Card>
  )
}

function TagPanel({
  query,
  title,
  description,
  variant,
}: {
  query: {
    isLoading: boolean
    isError: boolean
    error: unknown
    data?: { data: Array<{ id: number; name: string }> }
    refetch: () => void
  }
  title: string
  description: string
  variant: 'secondary' | 'outline'
}) {
  if (query.isLoading) return <LoadingState rows={4} />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  const items = query.data?.data ?? []
  if (items.length === 0) return <EmptyState title={title} description={description} />
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <Badge key={item.id} variant={variant} className="px-3 py-1.5 text-sm">
          {item.name}
        </Badge>
      ))}
    </div>
  )
}

function ProductEditorDialog({
  product,
  form,
  onChange,
  categories,
  brands,
  onClose,
}: {
  product: Product | null
  form: ProductFormState
  onChange: (form: ProductFormState) => void
  categories: Array<{ id: number; name: string }>
  brands: Array<{ id: number; name: string }>
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const set = (patch: Partial<ProductFormState>) => onChange({ ...form, ...patch })

  const departmentsQuery = useQuery({
    queryKey: ['departments', { with_counts: false }],
    queryFn: () => departmentsApi.list(),
  })
  const departmentOptions = departmentsQuery.data?.data ?? []

  const save = useMutation({
    mutationFn: (input: ProductInput | FormData) =>
      product ? productsApi.update(product.id, input) : productsApi.create(input),
    onSuccess: () => {
      toast.success(product ? 'Product updated' : 'Product created')
      onClose()
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['pos'] })
    },
    onError: (err) => {
      toast.error('Could not save product', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const categoryOptions = uniqueOptions(form.category, categories)
  const brandOptions = uniqueOptions(form.brand, brands)
  const valid = form.name.trim().length > 0

  const submit = () => {
    const input: ProductInput = {
      name: form.name.trim(),
      type: form.type,
      sku: form.sku.trim() || undefined,
      brand: form.brand || undefined,
      category: form.category || undefined,
      unit: form.unit.trim() || undefined,
      department_id: form.department_id,
      cost_price: form.cost_price ? Number(form.cost_price) : undefined,
      selling_price: form.selling_price ? Number(form.selling_price) : undefined,
      tax_rate: form.tax_rate ? Number(form.tax_rate) : null,
      low_stock_threshold:
        form.low_stock_threshold !== '' ? Number(form.low_stock_threshold) : null,
      requires_expiry: form.requires_expiry,
      expiry_date: form.expiry_date || null,
      freshness_days: form.freshness_days ? Number(form.freshness_days) : null,
      is_active: form.is_active,
    }
    if (!product) input.barcodes = parseBarcodes(form.barcodes)

    if (!form.image) {
      save.mutate(input)
      return
    }

    const data = new FormData()
    Object.entries(input).forEach(([key, value]) => {
      if (value === null || value === undefined) return
      if (Array.isArray(value)) {
        value.forEach((item) => data.append(`${key}[]`, String(item)))
        return
      }
      data.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
    })
    data.append('image', form.image)
    save.mutate(data)
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{product ? 'Edit product' : 'New product'}</DialogTitle>
          <DialogDescription>
            Catalogue data lives on the backend. Pricing, tax and barcode validation are enforced
            by Laravel.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="product-name">Name</Label>
            <Input
              id="product-name"
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder="e.g. Peak Milk 850g"
              autoFocus
            />
          </div>

          <div className="grid gap-2">
            <Label>Item type</Label>
            <div className="grid grid-cols-2 gap-2">
              {(['product', 'service'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => set({ type: kind })}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-left transition-colors',
                    form.type === kind
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  <p className="text-xs font-semibold capitalize">{kind}</p>
                  <p className="mt-0.5 text-[10px] opacity-80">
                    {kind === 'product' ? 'Stock tracked & deducted' : 'No stock · sellable anytime'}
                  </p>
                </button>
              ))}
            </div>
            {form.type === 'service' && (
              <p className="text-xs text-muted-foreground">
                Services are sold without quantity deduction. Set an optional direct cost below to reflect delivery cost in profit reports.
              </p>
            )}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="product-image">Product image</Label>
            {product?.image_url && (
              <img
                src={product.image_url}
                alt={product.name}
                className="h-24 w-full rounded-lg border border-border object-cover"
              />
            )}
            <Input
              id="product-image"
              type="file"
              accept="image/*"
              onChange={(e) => set({ image: e.target.files?.[0] ?? null })}
            />
            <p className="text-xs text-muted-foreground">
              Leave empty to use the category image on catalog and POS cards.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="product-sku">SKU</Label>
              <Input
                id="product-sku"
                value={form.sku}
                onChange={(e) => set({ sku: e.target.value })}
                placeholder="Auto if empty"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="product-unit">Unit</Label>
              <Input
                id="product-unit"
                value={form.unit}
                onChange={(e) => set({ unit: e.target.value })}
                placeholder="e.g. pack, kg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label>Category</Label>
              <Select
                value={form.category}
                onValueChange={(v) => set({ category: v === '__none' ? '' : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">None</SelectItem>
                  {categoryOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label>Brand</Label>
              <Select
                value={form.brand}
                onValueChange={(v) => set({ brand: v === '__none' ? '' : v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">None</SelectItem>
                  {brandOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-2">
            <Label>Department</Label>
            <Select
              value={form.department_id != null ? String(form.department_id) : ''}
              onValueChange={(v) => set({ department_id: Number(v) })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a department" />
              </SelectTrigger>
              <SelectContent>
                {departmentOptions.map((option) => (
                  <SelectItem key={option.id} value={String(option.id)}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Sales reps can only sell products filed under their own department.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="product-cost">Cost (₦)</Label>
              <Input
                id="product-cost"
                type="number"
                min={0}
                step="0.01"
                value={form.cost_price}
                onChange={(e) => set({ cost_price: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="product-price">Selling (₦)</Label>
              <Input
                id="product-price"
                type="number"
                min={0}
                step="0.01"
                value={form.selling_price}
                onChange={(e) => set({ selling_price: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="product-tax">Tax rate %</Label>
              <Input
                id="product-tax"
                type="number"
                min={0}
                step="0.01"
                value={form.tax_rate}
                onChange={(e) => set({ tax_rate: e.target.value })}
                placeholder="e.g. 7.5"
              />
            </div>
          </div>

          {form.type === 'product' && (
          <div className="grid gap-2">
            <Label htmlFor="product-low-stock">Low stock threshold</Label>
            <Input
              id="product-low-stock"
              type="number"
              min={0}
              step="1"
              value={form.low_stock_threshold}
              onChange={(e) => set({ low_stock_threshold: e.target.value })}
              placeholder="e.g. 5"
            />
            <p className="text-xs text-muted-foreground">
              Alert when stock on hand reaches this level. Each product keeps its own threshold —
              leave blank to disable low stock alerts for this product.
            </p>
          </div>
          )}

          <div className="space-y-3">
            {form.type === 'product' && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-foreground">Requires expiry tracking</p>
                <p className="text-xs text-muted-foreground">Batch/expiry enforced by the backend.</p>
              </div>
              <Switch
                checked={form.requires_expiry}
                onCheckedChange={(next) => set({ requires_expiry: next })}
              />
            </div>
            )}
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-foreground">Active</p>
                <p className="text-xs text-muted-foreground">Hidden from POS when inactive.</p>
              </div>
              <Switch checked={form.is_active} onCheckedChange={(next) => set({ is_active: next })} />
            </div>
          </div>

          {!product && (
            <div className="grid gap-2">
              <Label htmlFor="product-barcodes">Barcodes</Label>
              <Input
                id="product-barcodes"
                value={form.barcodes}
                onChange={(e) => set({ barcodes: e.target.value })}
                placeholder="One per line or comma separated"
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" loading={save.isPending} disabled={!valid} onClick={submit}>
            {product ? 'Save changes' : 'Create product'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function BarcodesDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [barcode, setBarcode] = useState('')

  const add = useMutation({
    mutationFn: (value: string) => productsApi.addBarcode(product.id, value),
    onSuccess: () => {
      toast.success('Barcode added')
      setBarcode('')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
    onError: (err) => {
      toast.error('Could not add barcode', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const remove = useMutation({
    mutationFn: (barcode: string | number) => productsApi.removeBarcode(product.id, barcode),
    onSuccess: () => {
      toast.success('Barcode removed')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
    },
    onError: (err) => {
      toast.error('Could not remove barcode', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  const submit = () => {
    const value = barcode.trim()
    if (!value) return
    add.mutate(value)
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Barcodes — {product.name}</DialogTitle>
          <DialogDescription>Scan codes that map to this product in the backend.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {product.barcodes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/70 px-4 py-6 text-center text-sm text-muted-foreground">
              No barcodes yet.
            </p>
          ) : (
            product.barcodes.map((code) => (
              <div
                key={code}
                className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-4 py-2.5"
              >
                <span className="font-mono text-sm text-foreground">{code}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => remove.mutate(code)}
                  disabled={remove.isPending}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}

          <div className="flex items-center gap-2">
            <Input
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Scan or type a barcode"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <Button size="icon" onClick={submit} disabled={add.isPending || !barcode.trim()}>
              {add.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function uniqueOptions(current: string, options: Array<{ id: number; name: string }>) {
  const seen = new Set<string>()
  const result: Array<{ value: string; label: string }> = []
  const push = (value: string) => {
    const trimmed = value.trim()
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed)
      result.push({ value: trimmed, label: trimmed })
    }
  }
  if (current && current !== '__none') push(current)
  for (const option of options) push(option.name)
  return result
}

function VaultPicker({
  value,
  onChange,
  qtys,
}: {
  value: VaultKey
  onChange: (vault: VaultKey) => void
  qtys?: Record<VaultKey, number>
}) {
  return (
    <div className="visible-x-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
      {VAULT_TABS.map((tab) => (
        <button
          key={tab.key}
          type="button"
          onClick={() => onChange(tab.key)}
          className={cn(
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-[10px] transition-colors',
            value === tab.key
              ? 'bg-primary text-primary-foreground'
              : 'bg-surface-sunken text-muted-foreground hover:text-foreground',
          )}
        >
          {tab.short}
          {qtys && <span className="rounded-full bg-background/20 px-1.5 py-0.5">{formatNumber(qtys[tab.key] ?? 0)}</span>}
        </button>
      ))}
    </div>
  )
}

function ProductQtyTraceDialog({
  product,
  vaultQtys,
  branchId,
  onClose,
}: {
  product: Product
  vaultQtys?: Record<VaultKey, number>
  branchId?: number
  onClose: () => void
}) {
  const [vault, setVault] = useState<VaultKey>('pos_sale')
  const trace = useQuery({
    queryKey: ['product-vault-trace', product.id, vault, branchId],
    queryFn: () => inventoryApi.trace(product.id, { branch_id: branchId, vault }),
  })
  const data = trace.data?.data
  const batches = data?.vault_batches ?? []
  const movements = data?.vault_movements ?? []

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Product qty trace — {product.name}</DialogTitle>
          <DialogDescription>Vault-based batch quantities and movement history for {product.sku || `#${product.id}`}.</DialogDescription>
        </DialogHeader>

        <VaultPicker value={vault} onChange={setVault} qtys={vaultQtys} />

        <div className="rounded-xl border border-border bg-surface-sunken p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono uppercase tracking-wider text-muted-foreground">{data?.vault_label ?? VAULT_TABS.find((t) => t.key === vault)?.short} on hand</span>
            <span className="font-mono text-base font-bold text-primary">
              {trace.isLoading ? '—' : `${formatNumber(data?.on_hand ?? 0)} ${product.unit ?? 'units'}`}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Batches in vault</p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Batch No</TableHead>
                  <TableHead>Expiry / Freshness</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.length === 0 ? (
                  <TableRow><TableCell colSpan={4} className="py-4 text-center text-xs text-muted-foreground">No batches in this vault.</TableCell></TableRow>
                ) : batches.map((batch) => (
                  <TableRow key={batch.batch_id}>
                    <TableCell className="font-mono text-[11px]">{batch.batch_number ?? '—'}</TableCell>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">
                      {batch.expiry_date ? `Exp ${formatDate(batch.expiry_date)}` : batch.freshness_date ? `Fresh ${formatDate(batch.freshness_date)}` : '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">{formatNumber(batch.quantity_available)}</TableCell>
                    <TableCell className="text-right font-mono text-xs">{formatCurrency(batch.cost_price)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Vault movements</p>
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Batch / Reference</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.length === 0 ? (
                  <TableRow><TableCell colSpan={5} className="py-4 text-center text-xs text-muted-foreground">No movements in this vault.</TableCell></TableRow>
                ) : movements.map((movement) => (
                  <TableRow key={movement.id}>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">{formatDateTime(movement.happened_at)}</TableCell>
                    <TableCell className="font-mono text-[10px]">{movement.type}</TableCell>
                    <TableCell className="font-mono text-[10px] text-muted-foreground">
                      {movement.batch_number ? `${movement.batch_number} · ` : ''}{movement.reference ?? '—'}
                    </TableCell>
                    <TableCell className="text-xs">{movement.staff_name ?? '—'}</TableCell>
                    <TableCell className={cn('text-right font-mono text-xs', movement.quantity >= 0 ? 'text-success' : 'text-destructive')}>
                      {movement.quantity >= 0 ? '+' : ''}{formatNumber(movement.quantity)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AdjustPriceDialog({
  product,
  onClose,
}: {
  product: Product
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [costPrice, setCostPrice] = useState(String(product.cost_price ?? ''))
  const [sellingPrice, setSellingPrice] = useState(String(product.selling_price ?? ''))
  const [reason, setReason] = useState('')

  const currentCost = Number(product.cost_price ?? 0)
  const currentPrice = Number(product.selling_price ?? 0)
  const currentMargin = currentPrice > 0 ? ((currentPrice - currentCost) / currentPrice) * 100 : null
  const newCost = Number(costPrice || 0)
  const newPrice = Number(sellingPrice || 0)
  const newMargin = newPrice > 0 ? ((newPrice - newCost) / newPrice) * 100 : null

  const submit = useMutation({
    mutationFn: () =>
      productsApi.requestPriceChange(product.id, {
        cost_price: newCost,
        selling_price: newPrice,
        reason: reason.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Price change request sent to finance for approval')
      void queryClient.invalidateQueries({ queryKey: ['products'] })
      void queryClient.invalidateQueries({ queryKey: ['finance'] })
      onClose()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not submit price request'),
  })

  const unchanged = newCost === currentCost && newPrice === currentPrice
  const invalid = !costPrice || !sellingPrice || newCost < 0 || newPrice < 0

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Adjust Price</DialogTitle>
          <DialogDescription>
            Submit a price/cost change for <span className="font-medium text-foreground">{product.name}</span>. Finance approval is required before it takes effect.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border/70 bg-surface-sunken/40 p-3">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Current cost</p>
              <p className="mt-1 text-sm font-semibold">{formatCurrency(currentCost)}</p>
            </div>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Current price</p>
              <p className="mt-1 text-sm font-semibold">{formatCurrency(currentPrice)}</p>
            </div>
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Current margin</p>
              <p className={`mt-1 text-sm font-semibold ${currentMargin != null && currentMargin < 0 ? 'text-destructive' : 'text-success'}`}>
                {currentMargin == null ? '—' : `${currentMargin.toFixed(1)}%`}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="new-cost">New cost price</Label>
              <Input id="new-cost" type="number" min="0" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-price">New selling price</Label>
              <Input id="new-price" type="number" min="0" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-surface-elevated p-3">
            <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">New margin</p>
            <p className={`mt-1 text-sm font-semibold ${newMargin != null && newMargin < 0 ? 'text-destructive' : 'text-foreground'}`}>
              {newMargin == null ? '—' : `${newMargin.toFixed(1)}%`}
            </p>
            {newMargin != null && newMargin < 0 && <p className="mt-1 text-[11px] text-destructive">Warning: selling price is below cost.</p>}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="price-reason">Reason (optional)</Label>
            <Input id="price-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for price change" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={invalid || unchanged} loading={submit.isPending} onClick={() => submit.mutate()}>
            Submit for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AdjustProductQtyDialog({
  product,
  vaultQtys,
  vaultBatches,
  branchId,
  onClose,
}: {
  product: Product
  vaultQtys?: Record<VaultKey, number>
  vaultBatches?: Record<VaultKey, VaultBatchRow[]>
  branchId?: number
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [vault, setVault] = useState<VaultKey>('pos_sale')
  const [batchId, setBatchId] = useState('auto')
  const [quantity, setQuantity] = useState('')
  const [reason, setReason] = useState('')

  const available = vaultQtys?.[vault] ?? 0
  const batches = (vaultBatches?.[vault] ?? []).filter((row) => row.product_id === product.id)
  const selectedBatch = batchId === 'auto' ? null : batches.find((row) => String(row.batch_id) === batchId)
  const maxQty = selectedBatch ? selectedBatch.quantity : available
  const qty = Number(quantity)

  const adjust = useMutation({
    mutationFn: () => inventoryApi.adjust({
      product_id: product.id,
      branch_id: branchId ?? 0,
      vault,
      batch_id: selectedBatch?.batch_id,
      quantity: -qty,
      reason: reason.trim() || undefined,
    }),
    onSuccess: () => {
      toast.success('Adjustment submitted for Business Admin approval.')
      queryClient.invalidateQueries({ queryKey: ['vaults'] })
      queryClient.invalidateQueries({ queryKey: ['inventory'] })
      onClose()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Adjust product qty — {product.name}</DialogTitle>
          <DialogDescription>
            Vault-based stock reductions are submitted for Business Admin approval before they take effect.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <VaultPicker
            value={vault}
            onChange={(next) => { setVault(next); setBatchId('auto'); setQuantity('') }}
            qtys={vaultQtys}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-sunken p-3">
            <div>
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                Current qty · {VAULT_TABS.find((tab) => tab.key === vault)?.short}
              </p>
              <p className="mt-0.5 font-mono text-lg font-bold text-foreground">
                {formatNumber(available)}{' '}
                <span className="text-xs font-normal text-muted-foreground">{product.unit ?? 'units'}</span>
              </p>
            </div>
            {selectedBatch && (
              <div className="text-right">
                <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                  Selected batch · {selectedBatch.batch_number ?? '—'}
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-primary">
                  {formatNumber(selectedBatch.quantity)} {product.unit ?? 'units'}
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label>Batch</Label>
            <Select value={batchId} onValueChange={setBatchId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Auto (FEFO across vault)</SelectItem>
                {batches.map((batch) => (
                  <SelectItem key={batch.batch_id} value={String(batch.batch_id)}>
                    {batch.batch_number ?? '—'} · {formatNumber(batch.quantity)} qty
                    {batch.expiry_date ? ` · Exp ${formatDate(batch.expiry_date)}` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label>Reduction qty ({product.unit ?? 'units'})</Label>
              <Input
                type="number"
                min="0.001"
                max={maxQty}
                step="0.001"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                placeholder={`Max ${formatNumber(maxQty)}`}
              />
              <p className="text-[10px] text-muted-foreground">Available in selection: {formatNumber(maxQty)}</p>
            </div>
            <div className="grid gap-1.5">
              <Label>Reason</Label>
              <Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Damaged, expired, count variance" />
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            loading={adjust.isPending}
            disabled={!Number.isFinite(qty) || qty <= 0 || qty > maxQty + 0.0001 || !branchId}
            onClick={() => adjust.mutate()}
          >
            Submit adjustment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ProductUnitsDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [factor, setFactor] = useState('')
  const [costPrice, setCostPrice] = useState('')
  const [sellingPrice, setSellingPrice] = useState('')

  const units = useQuery({
    queryKey: ['product-units', product.id],
    queryFn: () => productUnitsApi.list(product.id),
  })

  const create = useMutation({
    mutationFn: () => productUnitsApi.create(product.id, {
      name: name.trim(),
      conversion_factor: Number(factor),
      cost_price: costPrice ? Number(costPrice) : undefined,
      selling_price: sellingPrice ? Number(sellingPrice) : undefined,
    }),
    onSuccess: () => {
      toast.success('Product unit added')
      setName(''); setFactor(''); setCostPrice(''); setSellingPrice('')
      void queryClient.invalidateQueries({ queryKey: ['product-units', product.id] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deactivate = useMutation({
    mutationFn: (unitId: number) => productUnitsApi.deactivate(product.id, unitId),
    onSuccess: () => {
      toast.success('Unit deactivated')
      void queryClient.invalidateQueries({ queryKey: ['product-units', product.id] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const rows: ProductUnit[] = units.data?.data ?? []

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Product units — {product.name}</DialogTitle>
          <DialogDescription>
            Define larger units and how many base pieces each one contains. Base stock stays in {product.unit ?? 'pieces'}.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Unit</TableHead>
                  <TableHead className="text-right">Pieces per unit</TableHead>
                  <TableHead className="text-right">Cost / unit</TableHead>
                  <TableHead className="text-right">Sell / unit</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((unit) => (
                  <TableRow key={unit.id}>
                    <TableCell className="font-medium">
                      {unit.name}
                      {unit.is_base && <Badge variant="outline" className="ml-2">Base</Badge>}
                      {!unit.is_active && <Badge variant="muted" className="ml-2">Inactive</Badge>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{formatNumber(unit.conversion_factor)}</TableCell>
                    <TableCell className="text-right font-mono">{unit.cost_price == null ? '—' : formatCurrency(unit.cost_price)}</TableCell>
                    <TableCell className="text-right font-mono">{unit.selling_price == null ? '—' : formatCurrency(unit.selling_price)}</TableCell>
                    <TableCell className="text-right">
                      {!unit.is_base && unit.is_active && (
                        <Button variant="ghost" size="sm" loading={deactivate.isPending} onClick={() => deactivate.mutate(unit.id)}>
                          Remove
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">No units yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <div className="rounded-xl border border-border bg-surface-sunken p-3.5">
            <p className="mb-2 text-xs font-semibold text-foreground">Add a larger unit</p>
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="grid gap-1">
                <Label className="text-[10px]">Unit name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bag" />
              </div>
              <div className="grid gap-1">
                <Label className="text-[10px]">Pieces inside</Label>
                <Input type="number" min="0.001" step="0.001" value={factor} onChange={(e) => setFactor(e.target.value)} placeholder="e.g. 20" />
              </div>
              <div className="grid gap-1">
                <Label className="text-[10px]">Cost / unit</Label>
                <Input type="number" min="0" step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} placeholder="Optional" />
              </div>
              <div className="grid gap-1">
                <Label className="text-[10px]">Sell / unit</Label>
                <Input type="number" min="0" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} placeholder="Optional" />
              </div>
            </div>
            <div className="mt-2 flex justify-end">
              <Button size="sm" loading={create.isPending} disabled={!name.trim() || Number(factor) <= 0} onClick={() => create.mutate()}>
                <Plus className="h-3.5 w-3.5" /> Add unit
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
