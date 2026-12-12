import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Award, Boxes, Building2, RefreshCw, Users } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAppStore } from '@/stores/app'
import { BarChart, ChartCard, LineChart, PieChart } from '@/components/charts/charts'
import { performanceApi, type PerformanceRank } from '@/lib/api/endpoints/performance'
import { departmentsApi } from '@/lib/api/endpoints/departments'
import { staffApi } from '@/lib/api/endpoints/staff'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom'

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'custom', label: 'Custom' },
]

export function PerformancePage() {
  const branches = useAppStore((s) => s.branches)
  const contextBranch = useAppStore((s) => s.context?.branch?.id)
  const [period, setPeriod] = useState<Period>('month')
  const [branchId, setBranchId] = useState(contextBranch ? String(contextBranch) : 'all')
  const [departmentId, setDepartmentId] = useState('all')
  const [userId, setUserId] = useState('all')
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10))
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10))

  const departmentsQuery = useQuery({
    queryKey: ['departments', { with_counts: false }],
    queryFn: () => departmentsApi.list(),
  })
  const staffQuery = useQuery({
    queryKey: ['staff', 'summary'],
    queryFn: () => staffApi.summary(),
  })

  const reportQuery = useQuery({
    queryKey: ['performance', period, branchId, departmentId, userId, from, to],
    queryFn: () =>
      performanceApi.get({
        period,
        branch_id: branchId === 'all' ? undefined : Number(branchId),
        department_id: departmentId === 'all' ? undefined : Number(departmentId),
        user_id: userId === 'all' ? undefined : Number(userId),
        from: period === 'custom' ? from : undefined,
        to: period === 'custom' ? to : undefined,
      }),
  })

  const report = reportQuery.data?.data

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader
        title="Performance Analysis"
        description="Compare the best-selling products, departments, staff and branches over the same period."
      >
        <Badge variant="outline" className="font-mono">
          {report?.period.label ?? 'Loading'}
        </Badge>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          <Filter label="Period">
            <Select value={period} onValueChange={(value) => setPeriod(value as Period)}>
              <SelectTrigger className="h-9 w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PERIODS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Filter>
          {period === 'custom' && (
            <>
              <Filter label="From">
                <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" />
              </Filter>
              <Filter label="To">
                <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" />
              </Filter>
            </>
          )}
          <Filter label="Branch">
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All branches</SelectItem>
                {branches.map((branch) => (
                  <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Filter>
          <Filter label="Department">
            <Select value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All departments</SelectItem>
                {(departmentsQuery.data?.data ?? []).map((department) => (
                  <SelectItem key={department.id} value={String(department.id)}>{department.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Filter>
          <Filter label="Staff">
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All staff</SelectItem>
                {(staffQuery.data?.data.members ?? []).map((member) => (
                  <SelectItem key={member.id} value={String(member.id)}>{member.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Filter>
          <Button variant="ghost" size="icon-sm" onClick={() => void reportQuery.refetch()} disabled={reportQuery.isFetching}>
            <RefreshCw className={cn('h-4 w-4', reportQuery.isFetching && 'animate-spin')} />
          </Button>
        </CardContent>
      </Card>

      {reportQuery.isLoading && <LoadingState rows={6} />}
      {reportQuery.isError && <ErrorState error={reportQuery.error} onRetry={() => void reportQuery.refetch()} />}

      {report && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Gross Sales" value={formatCurrency(report.summary.gross_sales)} />
            <Kpi label="Orders" value={formatNumber(report.summary.orders)} />
            <Kpi label="Units Sold" value={formatNumber(report.summary.units_sold)} />
            <Kpi label="Avg Basket" value={formatCurrency(report.summary.average_basket)} />
            <Kpi label="Discounts" value={formatCurrency(report.summary.discounts)} />
            <Kpi label="Refunds" value={formatCurrency(report.summary.refunds)} />
          </div>

          {report.summary.orders === 0 && (
            <EmptyState
              title="No sales in this period"
              description="Adjust the filters or choose a different date range."
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Podium title="Top Product" name={report.products[0]?.name} value={report.products[0]?.revenue} icon={<Boxes className="h-4 w-4" />} />
            <Podium title="Top Department" name={report.departments[0]?.name} value={report.departments[0]?.revenue} icon={<Building2 className="h-4 w-4" />} />
            <Podium title="Top Staff" name={report.staff[0]?.name} value={report.staff[0]?.revenue} icon={<Users className="h-4 w-4" />} />
            <Podium title="Top Branch" name={report.branches[0]?.name} value={report.branches[0]?.revenue} icon={<Award className="h-4 w-4" />} />
          </div>

          <div className="grid gap-3 xl:grid-cols-2">
            <ChartCard title="Revenue share by department" subtitle="Pie chart of current ranking">
              <PieChart
                data={report.departments.map((row) => ({
                  label: row.name,
                  value: row.revenue,
                }))}
              />
            </ChartCard>
            <ChartCard title="Top products by revenue" subtitle="Bar chart of the top 8">
              <BarChart
                data={report.products.slice(0, 8).map((row) => ({
                  label: row.name.slice(0, 12),
                  value: row.revenue,
                }))}
                formatValue={formatCurrency}
              />
            </ChartCard>
            <ChartCard title="Staff revenue" subtitle="Bar chart of all ranked staff">
              <BarChart
                data={report.staff.map((row) => ({
                  label: row.name.split(' ')[0],
                  value: row.revenue,
                }))}
                formatValue={formatCurrency}
              />
            </ChartCard>
            <ChartCard title="Branch revenue" subtitle="Bar chart of all ranked branches">
              <BarChart
                data={report.branches.map((row) => ({
                  label: String(row.code ?? row.name).slice(0, 10),
                  value: row.revenue,
                }))}
                formatValue={formatCurrency}
              />
            </ChartCard>
          </div>

          <RankTable
            title="Best Selling Products"
            rows={report.products}
            columns={['Product', 'Department', 'Qty', 'Revenue', 'Share']}
            render={(row) => (
              <>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{String(row.department ?? '—')}</TableCell>
                <TableCell>{formatNumber(Number(row.quantity ?? 0))}</TableCell>
                <TableCell className="font-mono">{formatCurrency(row.revenue)}</TableCell>
                <Share value={row.share_pct} />
              </>
            )}
          />

          <RankTable
            title="Best Selling Departments"
            rows={report.departments}
            columns={['Department', 'Orders', 'Qty', 'Revenue', 'Share']}
            render={(row) => (
              <>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{formatNumber(Number(row.orders ?? 0))}</TableCell>
                <TableCell>{formatNumber(Number(row.quantity ?? 0))}</TableCell>
                <TableCell className="font-mono">{formatCurrency(row.revenue)}</TableCell>
                <Share value={row.share_pct} />
              </>
            )}
          />

          <RankTable
            title="Staff Performance"
            rows={report.staff}
            columns={['Staff', 'Role', 'Orders', 'Revenue', 'Share']}
            render={(row) => (
              <>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{String(row.role ?? '—')}</TableCell>
                <TableCell>{formatNumber(Number(row.orders ?? 0))}</TableCell>
                <TableCell className="font-mono">{formatCurrency(row.revenue)}</TableCell>
                <Share value={row.share_pct} />
              </>
            )}
          />

          <RankTable
            title="Branch Performance"
            rows={report.branches}
            columns={['Branch', 'Orders', 'Open Tills', 'Revenue', 'Share']}
            render={(row) => (
              <>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell>{formatNumber(Number(row.orders ?? 0))}</TableCell>
                <TableCell>{formatNumber(Number(row.open_tills ?? 0))}</TableCell>
                <TableCell className="font-mono">{formatCurrency(row.revenue)}</TableCell>
                <Share value={row.share_pct} />
              </>
            )}
          />

          {report.trend.length > 0 && (
            <ChartCard title="Sales Trend" subtitle="Line chart of daily revenue">
              <LineChart
                points={report.trend.map((point) => ({ label: point.date, value: point.value }))}
                formatValue={formatCurrency}
              />
            </ChartCard>
          )}
        </>
      )}
    </div>
  )
}

function Filter({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}

function Podium({
  title,
  name,
  value,
  icon,
}: {
  title: string
  name?: string | null
  value?: number
  icon: ReactNode
}) {
  return (
    <Card className="border-primary/20 bg-primary/[0.03]">
      <CardContent className="pt-4">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
          <span className="text-primary">{icon}</span>
        </div>
        <p className="mt-2 truncate text-sm font-bold text-foreground">{name ?? '—'}</p>
        <p className="mt-1 font-mono text-lg font-bold text-primary">{formatCurrency(value ?? 0)}</p>
      </CardContent>
    </Card>
  )
}

function Share({ value }: { value: number }) {
  return (
    <TableCell>
      <div className="flex items-center gap-2">
        <div className="h-1.5 w-16 rounded-full bg-surface-sunken">
          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(value, 100)}%` }} />
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">{value}%</span>
      </div>
    </TableCell>
  )
}

function RankTable({
  title,
  rows,
  columns,
  render,
}: {
  title: string
  rows: PerformanceRank[]
  columns: string[]
  render: (row: PerformanceRank) => ReactNode
}) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-sm">{title}</CardTitle>
        <span className="font-mono text-[10px] text-muted-foreground">{rows.length} ranked</span>
      </CardHeader>
      <CardContent className="px-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                {columns.map((column) => (
                  <TableHead key={column}>{column}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={columns.length + 1} className="text-center text-sm text-muted-foreground">
                    No data for this period.
                  </TableCell>
                </TableRow>
              )}
              {rows.map((row) => (
                <TableRow key={`${row.rank}-${row.name}-${row.id}`}>
                  <TableCell className="font-mono text-xs font-bold text-primary">{row.rank}</TableCell>
                  {render(row)}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}
