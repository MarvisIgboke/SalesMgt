import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Badge } from '@/components/ui/badge'
import { BarChart, ChartCard, LineChart, PieChart, type ChartDatum } from '@/components/charts/charts'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { accountingDashboardApi } from '@/lib/api/endpoints/accounting-dashboard'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

export function AccountingDashboardPanel() {
  const [asOf, setAsOf] = useState(() => new Date().toISOString().slice(0, 10))
  const dashboard = useQuery({
    queryKey: ['accounting-dashboard', asOf],
    queryFn: () => accountingDashboardApi.get(asOf),
  })

  const data = dashboard.data?.data
  const incomeBars: ChartDatum[] = (data?.trend ?? []).map((row) => ({ label: row.month, value: row.income, color: 'hsl(var(--primary))' }))
  const expenseBars: ChartDatum[] = (data?.trend ?? []).map((row) => ({ label: row.month, value: row.expenses, color: 'hsl(var(--destructive))' }))
  const netLine: ChartDatum[] = (data?.trend ?? []).map((row) => ({ label: row.month, value: row.income - row.expenses }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <p className="text-sm text-muted-foreground">A snapshot of cash, performance, budget utilisation and close readiness.</p>
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase text-muted-foreground">As of</Label>
          <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-9 w-40" />
        </div>
      </div>

      {dashboard.isLoading && <LoadingState rows={5} />}
      {dashboard.isError && <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />}
      {data && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <DashCard label="Cash & bank" value={formatCurrency(data.cash_and_bank)} />
            <DashCard label="Receivables" value={formatCurrency(data.receivables)} />
            <DashCard label="Payables" value={formatCurrency(data.payables)} />
            <DashCard label="Income this month" value={formatCurrency(data.income_mtd)} />
            <DashCard label="Expenses this month" value={formatCurrency(data.expenses_mtd)} />
            <DashCard
              label="Net income this month"
              value={formatCurrency(data.net_income_mtd)}
              tone={data.net_income_mtd >= 0 ? 'positive' : 'negative'}
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardContent className="space-y-4 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Budget utilisation</h3>
                  <Badge variant={data.budget.utilisation_pct !== null && data.budget.utilisation_pct <= 100 ? 'success' : 'destructive'}>
                    {data.budget.utilisation_pct === null ? 'No budget' : `${data.budget.utilisation_pct}%`}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="font-mono text-[9px] uppercase text-muted-foreground">Budget</p>
                    <p className="font-mono text-sm font-bold">{formatCurrency(data.budget.total_budget)}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase text-muted-foreground">Actual</p>
                    <p className="font-mono text-sm font-bold">{formatCurrency(data.budget.total_actual)}</p>
                  </div>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn('h-full rounded-full', data.budget.utilisation_pct !== null && data.budget.utilisation_pct > 100 ? 'bg-destructive' : 'bg-primary')}
                    style={{ width: `${Math.min(100, data.budget.utilisation_pct ?? 0)}%` }}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-3 pt-4">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Period close</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={data.close.status === 'closed' ? 'success' : 'outline'}>{data.close.status}</Badge>
                  <span className="text-sm text-muted-foreground">
                    {data.close.checks_completed} / {data.close.checks_total} checks complete
                  </span>
                  {data.close.checks_completed === data.close.checks_total && data.close.checks_total > 0
                    ? <Check className="h-4 w-4 text-success" />
                    : <X className="h-4 w-4 text-muted-foreground" />}
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div>
                    <p className="font-mono text-[9px] uppercase text-muted-foreground">Posted journals</p>
                    <p className="font-mono text-sm font-bold">{data.journals.posted}</p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase text-muted-foreground">Reversed</p>
                    <p className="font-mono text-sm font-bold">{data.journals.reversed}</p>
                  </div>
                </div>
                <p className="font-mono text-[10px] text-muted-foreground">
                  Last entry: {data.journals.last_entry_date ? formatDate(data.journals.last_entry_date) : '—'}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <ChartCard title="Income by month" subtitle="Last 6 months" action={<Badge variant="success">Income</Badge>}>
              <BarChart data={incomeBars} formatValue={formatCurrency} />
            </ChartCard>
            <ChartCard title="Expenses by month" subtitle="Last 6 months" action={<Badge variant="destructive">Expenses</Badge>}>
              <BarChart data={expenseBars} formatValue={formatCurrency} />
            </ChartCard>
          </div>

          <ChartCard title="Net income trend" subtitle="Income less expenses, last 6 months">
            <LineChart points={netLine} formatValue={formatCurrency} labelFormatter={(label) => label} />
          </ChartCard>

          <div className="grid gap-3 lg:grid-cols-2">
            <ChartCard title="Income composition" subtitle="This month by account">
              <PieChart data={data.income_breakdown} />
            </ChartCard>
            <ChartCard title="Expense composition" subtitle="This month by account">
              <PieChart data={data.expense_breakdown} />
            </ChartCard>
          </div>
        </div>
      )}
    </div>
  )
}

function DashCard({ label, value, tone }: { label: string; value: string; tone?: 'positive' | 'negative' }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn(
        'mt-1 font-mono text-sm font-bold text-foreground',
        tone === 'positive' && 'text-success',
        tone === 'negative' && 'text-destructive',
      )}>{value}</p>
    </div>
  )
}
