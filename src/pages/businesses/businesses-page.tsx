import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  Building2,
  CheckCircle2,
  Clock4,
  Gem,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { Pagination } from '@/components/common/pagination'
import { ViewSwitch } from '@/components/common/view-switch'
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
import {
  businessApi,
  subscriptionApi,
  type Business,
} from '@/lib/api/endpoints/business'
import { useAuthStore } from '@/stores/auth'
import { cn, formatDate, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

const PER_PAGE = 15

function StatTile({
  label,
  value,
  icon: Icon,
  tone,
  glow,
  hint,
}: {
  label: string
  value: string
  icon: typeof Building2
  tone: string
  glow: string
  hint?: string
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-surface-elevated to-background p-4 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_rgba(0,0,0,0.55)]">
      <div className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent blur-2xl', glow)} />
      <div className="relative flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-background/80 shadow-sm', tone)}><Icon className="h-4 w-4" /></span>
      </div>
      <p className={cn('relative mt-3 font-mono text-2xl font-bold tracking-tight', tone)}>{value}</p>
      {hint ? <p className="relative mt-1 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

const CardSurface = 'group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]'
const TableSurface = 'overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]'

export function BusinessesPage() {
  const queryClient = useQueryClient()
  const isSuperAdmin = useAuthStore((s) => s.session?.user.roles.includes('Super Admin') ?? false)
  const [createOpen, setCreateOpen] = useState(false)
  const [assigning, setAssigning] = useState<Business | null>(null)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')

  const businesses = useQuery({
    queryKey: ['businesses'],
    queryFn: () => businessApi.listBusinesses(),
    enabled: isSuperAdmin,
    placeholderData: (prev) => prev,
  })

  if (!isSuperAdmin) {
    return (
      <div className="animate-fade-in max-w-3xl">
        <PageHeader title="Businesses" description="Platform tenant management." />
        <EmptyState
          title="Super Admin only"
          description="Creating and managing businesses is restricted to the platform Super Admin."
          icon={<ShieldAlert className="h-6 w-6" />}
        />
      </div>
    )
  }

  const allRows = businesses.data?.data ?? []
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return allRows.filter((b) => {
      if (statusFilter !== 'all' && b.subscription.status !== statusFilter) return false
      if (needle) {
        const hay = `${b.name} ${b.slug ?? ''} ${b.email ?? ''} ${b.phone ?? ''} ${b.subscription.plan}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
  }, [allRows, search, statusFilter])

  const stats = {
    total: allRows.length,
    active: allRows.filter((b) => b.subscription.status === 'active').length,
    trial: allRows.filter((b) => b.subscription.status === 'trial').length,
    suspended: allRows.filter((b) => ['suspended', 'expired'].includes(b.subscription.status)).length,
  }

  const lastPage = Math.max(1, Math.ceil(rows.length / PER_PAGE))
  const safePage = Math.min(page, lastPage)
  const pageRows = rows.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE)

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['businesses'] })

  return (
    <div className="animate-fade-in space-y-5">
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-surface-elevated via-background to-surface-sunken/40 p-5 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-1/3 h-32 w-32 rounded-full bg-success/10 blur-3xl" />
        <div className="relative">
          <PageHeader
            title="Businesses"
            description="Platform tenant directory — register businesses and manage subscription plans."
            className="mb-0"
          >
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> New business
            </Button>
          </PageHeader>

          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Total Businesses" value={formatNumber(stats.total)} icon={Building2} tone="text-primary" glow="from-primary/20" hint="Registered tenants" />
            <StatTile label="Active" value={formatNumber(stats.active)} icon={CheckCircle2} tone="text-success" glow="from-success/20" hint="Live subscriptions" />
            <StatTile label="On Trial" value={formatNumber(stats.trial)} icon={Clock4} tone="text-warning" glow="from-warning/20" hint="Trial period" />
            <StatTile label="Suspended / Expired" value={formatNumber(stats.suspended)} icon={Ban} tone="text-destructive" glow="from-destructive/20" hint="Require attention" />
          </div>
        </div>
      </div>

      <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1) }}
                  placeholder="Search name, slug, email, plan..."
                  className="h-9 w-[260px] pl-9"
                  aria-label="Search businesses"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1) }}
                className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground"
                aria-label="Subscription status"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="trial">Trial</option>
                <option value="suspended">Suspended</option>
                <option value="expired">Expired</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{formatNumber(rows.length)} tenant{rows.length === 1 ? '' : 's'}</span>
              <ViewSwitch value={viewMode} onChange={setViewMode} />
            </div>
          </div>
        </CardContent>
      </Card>

      {businesses.isLoading && <LoadingState variant="table" rows={6} />}
      {businesses.isError && <ErrorState error={businesses.error} onRetry={() => businesses.refetch()} />}

      {!businesses.isLoading && !businesses.isError && pageRows.length === 0 && (
        <EmptyState
          title={allRows.length === 0 ? 'No businesses yet' : 'No matching businesses'}
          description={allRows.length === 0 ? 'Register your first business to get started.' : 'Try adjusting your search or status filter.'}
          icon={allRows.length === 0 ? <Building2 className="h-6 w-6" /> : <Search className="h-6 w-6" />}
          action={allRows.length === 0 ? (
            <Button variant="outline" size="sm" onClick={() => setCreateOpen(true)}>New business</Button>
          ) : undefined}
        />
      )}

      {!businesses.isLoading && !businesses.isError && pageRows.length > 0 && viewMode === 'cards' && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {pageRows.map((business) => (
            <div key={business.id} className={CardSurface}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/15 bg-primary/10 text-primary">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">{business.name}</p>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">/{business.slug}</p>
                  </div>
                </div>
                <StatusBadge status={business.subscription.status} label={business.subscription.status} />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Plan</p>
                  <p className="mt-1 truncate font-semibold text-foreground">{business.subscription.plan}</p>
                </div>
                <div className="rounded-xl border border-border/60 bg-surface-sunken/50 px-3 py-2">
                  <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Currency</p>
                  <p className="mt-1 font-mono font-semibold text-foreground">{business.currency}</p>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-[11px] text-muted-foreground">
                {business.email && <p className="flex items-center gap-1.5 truncate"><Mail className="h-3 w-3 shrink-0" /> {business.email}</p>}
                {business.phone && <p className="flex items-center gap-1.5 truncate"><Phone className="h-3 w-3 shrink-0" /> {business.phone}</p>}
                {business.address && <p className="flex items-center gap-1.5 truncate"><MapPin className="h-3 w-3 shrink-0" /> {business.address}</p>}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <span className="font-mono text-[10px] text-muted-foreground">
                  {business.subscription.expiry_date ? `Expiry ${formatDate(business.subscription.expiry_date)}` : 'No expiry set'}
                </span>
                <Button variant="outline" size="sm" onClick={() => setAssigning(business)}>
                  <Gem className="h-3.5 w-3.5" /> Assign plan
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!businesses.isLoading && !businesses.isError && pageRows.length > 0 && viewMode === 'table' && (
        <div className={TableSurface}>
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-surface-sunken/70">
              <tr className="border-b border-border/70 text-left">
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Business</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Contact</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Plan</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Currency</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Expiry</th>
                <th className="px-4 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((business) => (
                <tr key={business.id} className="border-b border-border/50 hover:bg-muted/20">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/15 bg-primary/10 text-primary"><Building2 className="h-4 w-4" /></span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{business.name}</p>
                        <p className="truncate font-mono text-[10px] text-muted-foreground">/{business.slug}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    <p className="truncate">{business.email ?? '—'}</p>
                    {business.phone && <p className="truncate font-mono text-[11px]">{business.phone}</p>}
                  </td>
                  <td className="px-4 py-3"><Badge variant="outline">{business.subscription.plan}</Badge></td>
                  <td className="px-4 py-3"><StatusBadge status={business.subscription.status} label={business.subscription.status} /></td>
                  <td className="px-4 py-3 font-mono text-xs text-foreground">{business.currency}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{business.subscription.expiry_date ? formatDate(business.subscription.expiry_date) : '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="outline" size="sm" onClick={() => setAssigning(business)}>
                      <Gem className="h-3.5 w-3.5" /> Assign plan
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > PER_PAGE && (
        <Pagination
          page={safePage}
          lastPage={lastPage}
          total={rows.length}
          totalLabel="businesses"
          onPageChange={setPage}
        />
      )}

      {createOpen && <CreateBusinessDialog onClose={() => setCreateOpen(false)} onSaved={reload} />}
      {assigning && (
        <AssignPlanDialog business={assigning} onClose={() => setAssigning(null)} onSaved={reload} />
      )}
    </div>
  )
}

function CreateBusinessDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    name: '',
    slug: '',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    address: '',
    email: '',
    phone: '',
    plan_id: '',
  })

  const plans = useQuery({
    queryKey: ['subscription', 'plans'],
    queryFn: () => subscriptionApi.plans(),
    placeholderData: (prev) => prev,
  })

  const create = useMutation({
    mutationFn: () =>
      businessApi.createBusiness({
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        currency: form.currency.trim() || 'NGN',
        timezone: form.timezone.trim() || 'Africa/Lagos',
        address: form.address.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        plan_id: form.plan_id ? Number(form.plan_id) : undefined,
      }),
    onSuccess: () => {
      toast.success('Business created')
      onSaved()
      onClose()
    },
    onError: (err) => {
      toast.error('Could not create business', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Register a business</DialogTitle>
          <DialogDescription>
            Creates a new tenant with its own wallet and a 30-day trial if a plan is selected.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="biz-name">Business name</Label>
            <Input
              id="biz-name"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Acme Stores"
              autoFocus
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-slug">Slug</Label>
            <Input
              id="biz-slug"
              value={form.slug}
              onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value }))}
              placeholder="auto from name"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-plan">Initial plan</Label>
            <Select
              value={form.plan_id}
              onValueChange={(v) => setForm((p) => ({ ...p, plan_id: v }))}
            >
              <SelectTrigger id="biz-plan">
                <SelectValue placeholder="Starter (default)" />
              </SelectTrigger>
              <SelectContent>
                {(plans.data?.data ?? []).map((plan) => (
                  <SelectItem key={plan.id} value={String(plan.id)}>
                    {plan.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-currency">Currency</Label>
            <Input
              id="biz-currency"
              value={form.currency}
              onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-timezone">Timezone</Label>
            <Input
              id="biz-timezone"
              value={form.timezone}
              onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value }))}
            />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="biz-email">Email</Label>
            <Input
              id="biz-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              placeholder="owner@business.com"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-phone">Phone</Label>
            <Input
              id="biz-phone"
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
              placeholder="+234 800 000 0000"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-address">Address</Label>
            <Input
              id="biz-address"
              value={form.address}
              onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              placeholder="Street, city"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            size="sm"
            loading={create.isPending}
            disabled={!form.name.trim()}
            onClick={() => create.mutate()}
          >
            Create business
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AssignPlanDialog({
  business,
  onClose,
  onSaved,
}: {
  business: Business
  onClose: () => void
  onSaved: () => void
}) {
  const [planId, setPlanId] = useState('')
  const [status, setStatus] = useState<'active' | 'trial' | 'expired' | 'suspended'>('active')
  const [expiresAt, setExpiresAt] = useState('')

  const plans = useQuery({
    queryKey: ['subscription', 'plans'],
    queryFn: () => subscriptionApi.plans(),
    placeholderData: (prev) => prev,
  })

  const assign = useMutation({
    mutationFn: () =>
      businessApi.assignPlan(business.id, {
        plan_id: Number(planId),
        status,
        expires_at: expiresAt || undefined,
      }),
    onSuccess: () => {
      toast.success('Plan assigned')
      onSaved()
      onClose()
    },
    onError: (err) => {
      toast.error('Could not assign plan', {
        description: err instanceof ApiError ? err.message : undefined,
      })
    },
  })

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Assign plan · {business.name}</DialogTitle>
          <DialogDescription>
            Current plan: <span className="text-foreground">{business.subscription.plan}</span> (
            {business.subscription.status})
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label>Plan</Label>
            <Select value={planId} onValueChange={setPlanId}>
              <SelectTrigger>
                <SelectValue placeholder="Select a plan" />
              </SelectTrigger>
              <SelectContent>
                {(plans.data?.data ?? []).map((plan) => (
                  <SelectItem key={plan.id} value={String(plan.id)}>
                    {plan.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="trial">Trial</SelectItem>
                <SelectItem value="expired">Expired</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="biz-expires">Expires on</Label>
            <Input
              id="biz-expires"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button
            size="sm"
            loading={assign.isPending}
            disabled={!planId}
            onClick={() => assign.mutate()}
          >
            Assign plan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
