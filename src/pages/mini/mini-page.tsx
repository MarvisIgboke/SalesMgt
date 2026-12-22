import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, ClipboardList, Package, ReceiptText, ShoppingCart, Users, Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { CardList, ListCard } from '@/components/common/card-list'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { dashboardApi } from '@/lib/api/endpoints/dashboard'
import { useAppStore } from '@/stores/app'
import { usePermissions } from '@/lib/use-permissions'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

export function MiniPage() {
  const navigate = useNavigate()
  const { can, canAny } = usePermissions()
  const context = useAppStore((s) => s.context)

  const dashboard = useQuery({
    queryKey: ['dashboard', 'mini', context?.branch?.id],
    queryFn: () => dashboardApi.get({ period: 'today', branch_id: context?.branch?.id }),
    enabled: !!context,
  })

  const d = dashboard.data?.data
  const k = d?.kpis
  const cashAmount = (k?.payment_breakdown ?? [])
    .filter((entry) => entry.method.toLowerCase().includes('cash'))
    .reduce((sum, entry) => sum + entry.amount, 0)

  const actions = [
    { label: 'Sell / Scan', to: '/sales/pos', icon: ShoppingCart, tone: 'text-primary', allowed: can('sales.create') },
    { label: 'Products', to: '/stock/products', icon: Package, tone: 'text-info', allowed: can('products.view') },
    { label: 'Vaults', to: '/stock/vaults', icon: ClipboardList, tone: 'text-warning', allowed: canAny('vault.view', 'inventory.view') },
    { label: 'Customers', to: '/customers', icon: Users, tone: 'text-success', allowed: can('customers.view') },
    { label: 'Expenses', to: '/accounting/expenses', icon: Wallet, tone: 'text-destructive', allowed: can('expenses.create') },
    { label: 'End of Day', to: '/reports/end-of-day', icon: ReceiptText, tone: 'text-primary', allowed: can('reports.view') },
  ].filter((item) => item.allowed)

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Store Home" description="Everything you need to run the store today.">
        <Badge variant="outline" className="font-mono text-[10px]">Mini store mode</Badge>
      </PageHeader>

      {dashboard.isLoading && <LoadingState rows={4} />}
      {dashboard.isError && <ErrorState error={dashboard.error} onRetry={() => dashboard.refetch()} />}

      {k && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Tile label="Sales today" value={formatCurrency(k.sales.amount, k.sales.currency)} tone="text-primary" />
            <Tile label="Transactions" value={formatNumber(k.transaction_count)} />
            <Tile label="Cash" value={formatCurrency(cashAmount, k.sales.currency)} tone="text-success" />
            <Tile label="Credit" value={formatCurrency(k.customer_credit.amount, k.sales.currency)} tone="text-warning" />
          </div>

          <section className="space-y-2">
            <h2 className="px-1 text-sm font-semibold">Quick actions</h2>
            <CardList>
              {actions.map((action) => (
                <ListCard
                  key={action.to}
                  title={
                    <button type="button" className="flex w-full items-center gap-2 text-left hover:text-primary" onClick={() => navigate(action.to)}>
                      <action.icon className={cn('h-4 w-4', action.tone)} />
                      {action.label}
                    </button>
                  }
                  subtitle="Open module"
                  actions={
                    <Button variant="ghost" size="sm" onClick={() => navigate(action.to)}>
                      Go <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  }
                />
              ))}
            </CardList>
          </section>

          <Card className="border-primary/25 bg-primary/5">
            <CardContent className="pt-4">
              <p className="font-mono text-[10px] uppercase tracking-wider text-primary">Mini store workflow</p>
              <div className="mt-2 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <p><strong className="text-foreground">1. Receive stock</strong> — add products and update quantities in Inventory.</p>
                <p><strong className="text-foreground">2. Sell</strong> — use POS/Sell, print a receipt for each sale.</p>
                <p><strong className="text-foreground">3. Close the day</strong> — generate the End of Day report and hand it in.</p>
              </div>
              <p className="mt-3 text-[10px] text-muted-foreground">
                Advanced finance, audit and supplier modules are hidden. Switch back to full management mode in Settings.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-4">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Today at a glance</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                <Info label="Gross profit" value={formatCurrency(k.gross_profit.amount, k.sales.currency)} />
                <Info label="Expenses" value={formatCurrency(k.expenses.amount, k.sales.currency)} />
                <Info label="Net estimate" value={formatCurrency(k.gross_profit.amount - k.expenses.amount, k.sales.currency)} />
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-4">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-lg font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}
