import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgePercent,
  Download,
  Image as ImageIcon,
  Package,
  Printer,
  Search,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { downloadAccountingImage, downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { PageHeader } from '@/components/common/page-header'
import { CardActions } from '@/components/common/card-actions'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { BarChart, ChartCard, LineChart, PieChart } from '@/components/charts/charts'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CardList, ListCard } from '@/components/common/card-list'
import { profitAnalysisApi, type ProductProfitAnalysis, type ProductProfitRow } from '@/lib/api/endpoints/profit-analysis'
import { cn, formatCurrency, formatDate, formatNumber, triggerDownload } from '@/lib/utils'

export function ProductProfitAnalysisPage() {
  const today = new Date()
  const [from, setFrom] = useState(new Date(today.getFullYear(), today.getMonth() - 5, 1).toISOString().slice(0, 10))
  const [to, setTo] = useState(today.toISOString().slice(0, 10))
  const [productId, setProductId] = useState('all')
  const [departmentId, setDepartmentId] = useState('all')
  const [search, setSearch] = useState('')

  const query = useQuery({
    queryKey: ['sales', 'profit-analysis', from, to, productId, departmentId],
    queryFn: () => profitAnalysisApi.get({
      from,
      to,
      product_id: productId === 'all' ? undefined : Number(productId),
      department_id: departmentId === 'all' ? undefined : Number(departmentId),
    }),
    placeholderData: (prev) => prev,
  })

  const data = query.data?.data
  const rows = (data?.products ?? []).filter((row) => {
    const term = search.trim().toLowerCase()
    return !term || `${row.product_name} ${row.sku ?? ''} ${row.department_name}`.toLowerCase().includes(term)
  })

  const exportCsv = () => {
    if (rows.length === 0) return
    const lines = [
      'SKU,Product,Department,Units Sold,Revenue,Cost,Profit,Margin %,Current Cost,Current Retail,Last Sold',
      ...rows.map((row) => [
        row.sku ?? '', row.product_name, row.department_name, row.units_sold,
        row.revenue, row.cost, row.profit, row.margin_pct, row.current_cost_price,
        row.current_selling_price, row.last_sold_at ?? '',
      ].map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')),
    ]
    triggerDownload(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }), 'product-profit-analysis.csv')
  }

  const exportLines = buildExportLines(data, rows)
  const actions = [
    { label: 'Print', icon: <Printer className="h-3.5 w-3.5" />, onClick: () => window.print() },
    { label: 'PDF', icon: <Download className="h-3.5 w-3.5" />, onClick: () => downloadAccountingPdf(exportLines, 'product-profit-analysis') },
    { label: 'Image', icon: <ImageIcon className="h-3.5 w-3.5" />, onClick: () => void downloadAccountingImage(exportLines, 'product-profit-analysis') },
    { label: 'CSV', icon: <Download className="h-3.5 w-3.5" />, onClick: exportCsv },
  ]

  return (
    <div className="animate-fade-in space-y-5">
      <PageHeader
        eyebrow="Sales Mgt"
        title="Product Profit Analysis"
        description="Revenue, cost and net profit per product based on actual sale cost and retail pricing."
      >
        <CardActions actions={actions} />
      </PageHeader>

      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface-elevated p-4">
        <div className="grid gap-1">
          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">From</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36 font-mono text-xs" />
        </div>
        <div className="grid gap-1">
          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">To</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36 font-mono text-xs" />
        </div>
        <div className="grid min-w-44 flex-1 gap-1">
          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Product</Label>
          <Select value={productId} onValueChange={setProductId}>
            <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All products</SelectItem>
              {(data?.products_list ?? []).map((product) => (
                <SelectItem key={product.id} value={String(product.id)}>
                  {product.name}{product.sku ? ` · ${product.sku}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid min-w-40 gap-1">
          <Label className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Department</Label>
          <Select value={departmentId} onValueChange={setDepartmentId}>
            <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All departments</SelectItem>
              {(data?.departments_list ?? []).map((dept) => (
                <SelectItem key={dept.id} value={String(dept.id)}>{dept.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="relative min-w-48 flex-1">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="h-9 pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search profit list…" />
        </div>
      </div>

      {query.isLoading && <LoadingState rows={4} />}
      {query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <StatTile label="Total Revenue" value={formatCurrency(data.stats.total_revenue)} icon={Wallet} tone="text-primary" />
            <StatTile label="Total Cost" value={formatCurrency(data.stats.total_cost)} icon={ArrowDownRight} tone="text-destructive" />
            <StatTile label="Total Profit" value={formatCurrency(data.stats.total_profit)} icon={TrendingUp} tone="text-success" />
            <StatTile label="Profit Margin" value={`${data.stats.profit_margin_pct}%`} icon={BadgePercent} tone="text-warning" />
            <StatTile label="Units Sold" value={formatNumber(data.stats.units_sold)} icon={Package} tone="text-foreground" />
            <StatTile label="Products Sold" value={formatNumber(data.stats.products_sold)} icon={Package} tone="text-foreground" />
            <StatTile label="Avg Profit / Unit" value={formatCurrency(data.stats.avg_profit_per_unit)} icon={ArrowUpRight} tone="text-success" />
            <StatTile
              label="Top Product"
              value={data.stats.top_product?.product_name ?? '—'}
              icon={TrendingUp}
              tone="text-primary"
              sub={data.stats.top_product ? formatCurrency(data.stats.top_product.profit) : undefined}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <ChartCard title="Profit Share by Department" subtitle="Net profit contribution">
              <div className="flex items-center justify-center gap-4">
                <PieChart data={data.charts.profit_share} size={165} />
                <div className="space-y-2 text-xs">
                  {data.charts.profit_share.map((slice) => (
                    <div key={slice.label} className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: slice.color }} />
                      <span className="text-muted-foreground">{slice.label}</span>
                      <span className="ml-auto font-mono font-semibold text-foreground">{formatCurrency(slice.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </ChartCard>

            <ChartCard title="Revenue vs Profit" subtitle="Monthly sales value and net profit">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-primary">Revenue</p>
                  <BarChart data={data.charts.monthly_revenue} height={165} formatValue={formatCurrency} />
                </div>
                <div>
                  <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-success">Profit</p>
                  <BarChart data={data.charts.monthly_profit} height={165} formatValue={formatCurrency} />
                </div>
              </div>
            </ChartCard>

            <ChartCard title="Profit Margin Trend" subtitle="Monthly margin percentage">
              <LineChart points={data.charts.margin_trend} height={185} formatValue={(v) => `${v}%`} />
            </ChartCard>
          </div>

          <ChartCard title="Top Products by Profit" subtitle="Highest net profit contributors">
            <BarChart data={data.charts.top_products} height={200} formatValue={formatCurrency} />
          </ChartCard>

          <ChartCard title="Product Profit Breakdown" subtitle={`${rows.length} product${rows.length === 1 ? '' : 's'} · cost vs retail performance`}>
            {rows.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">No product sales in this period.</p>
            ) : (
              <CardList>
                {rows.map((row: ProductProfitRow) => (
                  <ListCard
                    key={`${row.product_id ?? 'na'}-${row.sku ?? row.product_name}`}
                    title={row.product_name}
                    subtitle={`${row.sku ?? '—'} · ${row.department_name} · Last sold ${row.last_sold_at ? formatDate(row.last_sold_at) : '—'}`}
                    meta={
                      <span className={cn('font-mono text-sm font-bold', row.profit >= 0 ? 'text-success' : 'text-destructive')}>
                        {formatCurrency(row.profit)}
                      </span>
                    }
                    fields={[
                      { label: 'Units', value: formatNumber(row.units_sold), mono: true },
                      { label: 'Unit cost', value: formatCurrency(row.current_cost_price), mono: true },
                      { label: 'Unit retail', value: formatCurrency(row.current_selling_price), mono: true },
                      { label: 'Revenue', value: formatCurrency(row.revenue), mono: true },
                      { label: 'Cost', value: formatCurrency(row.cost), mono: true },
                      { label: 'Margin', value: `${row.margin_pct}%`, mono: true },
                    ]}
                  />
                ))}
              </CardList>
            )}
          </ChartCard>
        </>
      )}
    </div>
  )
}

function buildExportLines(data?: ProductProfitAnalysis, rows: ProductProfitRow[] = []): string[] {
  if (! data) return ['PRODUCT PROFIT ANALYSIS', 'No data available.']
  return [
    'PRODUCT PROFIT ANALYSIS',
    `Period: ${formatDate(data.filters.from)} - ${formatDate(data.filters.to)}`,
    '',
    `Total Revenue: ${formatCurrency(data.stats.total_revenue)}`,
    `Total Cost: ${formatCurrency(data.stats.total_cost)}`,
    `Total Profit: ${formatCurrency(data.stats.total_profit)}`,
    `Profit Margin: ${data.stats.profit_margin_pct}%`,
    `Units Sold: ${formatNumber(data.stats.units_sold)} | Products: ${formatNumber(data.stats.products_sold)}`,
    `Avg Profit / Unit: ${formatCurrency(data.stats.avg_profit_per_unit)}`,
    '',
    'PROFIT BY DEPARTMENT',
    ...data.departments.map((dept) => `${dept.label}: profit ${formatCurrency(dept.profit)} | revenue ${formatCurrency(dept.revenue)} | cost ${formatCurrency(dept.cost)}`),
    '',
    'PRODUCT BREAKDOWN',
    ...rows.map((row) => `${row.sku ?? '—'} ${row.product_name} (${row.department_name}): ${formatNumber(row.units_sold)} units | revenue ${formatCurrency(row.revenue)} | cost ${formatCurrency(row.cost)} | profit ${formatCurrency(row.profit)} | margin ${row.margin_pct}%`),
  ]
}

function StatTile({
  label, value, icon: Icon, tone, sub,
}: {
  label: string
  value: string
  icon: typeof Wallet
  tone: string
  sub?: string
}) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</span>
        <Icon className={cn('h-4 w-4', tone)} />
      </div>
      <p className={cn('mt-2 truncate font-mono text-lg font-bold', tone)}>{value}</p>
      {sub && <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{sub}</p>}
    </div>
  )
}
