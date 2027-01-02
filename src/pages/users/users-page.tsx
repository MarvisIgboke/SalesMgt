import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeDollarSign,
  Building2,
  KeyRound,
  Mail,
  Phone,
  Power,
  PowerOff,
  Search,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react'
import { usersApi, type PlatformUser, type UserStats } from '@/lib/api/endpoints/users'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { LoadingState } from '@/components/common/loading-state'
import { Pagination } from '@/components/common/pagination'
import { ViewSwitch } from '@/components/common/view-switch'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn, formatDateTime, formatNumber, initials } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'

const PER_PAGE = LIST_PAGE_SIZE

const emptyStats: UserStats = { total: 0, business_admin: 0, store_manager: 0, supervisor: 0, sales_rep: 0 }

function roleVariant(role: string) {
  if (role === 'Super Admin') return 'default' as const
  if (role === 'Business Admin') return 'success' as const
  if (role === 'Store Manager' || role === 'Supervisor') return 'warning' as const
  return 'secondary' as const
}

function StatTile({
  label,
  value,
  icon,
  tone,
  glow,
  hint,
}: {
  label: string
  value: string
  icon: ReactNode
  tone: string
  glow: string
  hint?: string
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-surface-elevated to-background p-4 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_rgba(0,0,0,0.55)]">
      <div className={cn('pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent blur-2xl', glow)} />
      <div className="relative flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
        <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-background/80 shadow-sm', tone)}>{icon}</span>
      </div>
      <p className={cn('relative mt-3 font-mono text-2xl font-bold tracking-tight', tone)}>{value}</p>
      {hint ? <p className="relative mt-1 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

const CardSurface = 'group rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-[0_20px_40px_-28px_rgba(0,0,0,0.55)]'
const TableSurface = 'overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]'

export function UsersPage() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [confirmReset, setConfirmReset] = useState<PlatformUser | null>(null)
  const [confirmToggle, setConfirmToggle] = useState<PlatformUser | null>(null)

  const queryClient = useQueryClient()

  const listQuery = useQuery({
    queryKey: ['users', { page, search }],
    queryFn: () => usersApi.list({ page, per_page: PER_PAGE, search: search || undefined }),
    placeholderData: (prev) => prev,
  })

  const meta = listQuery.data?.meta
  const allMembers = listQuery.data?.data ?? []
  const stats = meta?.stats ?? emptyStats
  const members = useMemo(
    () => roleFilter === 'all' ? allMembers : allMembers.filter((m) => m.roles.includes(roleFilter)),
    [allMembers, roleFilter],
  )

  const resetPassword = useMutation({
    mutationFn: (id: number) => usersApi.resetPassword(id),
    onSuccess: (res) => {
      toast.success(res.message || 'Password reset to default')
      setConfirmReset(null)
    },
    onError: (e) => toast.error((e as Error).message || 'Failed to reset password'),
  })

  const toggleActive = useMutation({
    mutationFn: (id: number) => usersApi.toggleActive(id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      toast.success(res.message || 'User updated')
      setConfirmToggle(null)
    },
    onError: (e) => toast.error((e as Error).message || 'Failed to update user'),
  })

  const statCards = [
    { label: 'Total Users', value: stats.total, icon: <Users className="h-4 w-4" />, tone: 'text-primary', glow: 'from-primary/20', hint: 'All login credentials' },
    { label: 'Business Admins', value: stats.business_admin, icon: <ShieldCheck className="h-4 w-4" />, tone: 'text-success', glow: 'from-success/20', hint: 'Tenant administrators' },
    { label: 'Store Managers', value: stats.store_manager, icon: <Store className="h-4 w-4" />, tone: 'text-warning', glow: 'from-warning/20', hint: 'Branch operators' },
    { label: 'Supervisors', value: stats.supervisor, icon: <ShieldCheck className="h-4 w-4" />, tone: 'text-warning', glow: 'from-warning/15', hint: 'Floor & shift oversight' },
    { label: 'Sales Reps', value: stats.sales_rep, icon: <BadgeDollarSign className="h-4 w-4" />, tone: 'text-info', glow: 'from-info/20', hint: 'POS operators' },
  ]

  return (
    <div className="animate-fade-in space-y-5">
      <div className="relative overflow-hidden rounded-3xl border border-border/70 bg-gradient-to-br from-surface-elevated via-background to-surface-sunken/40 p-5 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-1/3 h-32 w-32 rounded-full bg-info/10 blur-3xl" />
        <div className="relative">
          <PageHeader
            title="Users"
            description="Platform credential directory across every business and branch."
            className="mb-0"
          />
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {statCards.map((card) => (
              <StatTile
                key={card.label}
                label={card.label}
                value={formatNumber(card.value)}
                icon={card.icon}
                tone={card.tone}
                glow={card.glow}
                hint={card.hint}
              />
            ))}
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
                  onChange={(e) => { setPage(1); setSearch(e.target.value) }}
                  placeholder="Search name, email or phone..."
                  className="h-9 w-[260px] pl-9"
                  aria-label="Search users"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => { setPage(1); setRoleFilter(e.target.value) }}
                className="h-9 rounded-xl border border-input-border bg-surface-elevated px-3 text-sm text-foreground"
                aria-label="Role filter"
              >
                <option value="all">All roles</option>
                <option value="Super Admin">Super Admin</option>
                <option value="Business Admin">Business Admin</option>
                <option value="Store Manager">Store Manager</option>
                <option value="Supervisor">Supervisor</option>
                <option value="Sales Representative">Sales Representative</option>
                <option value="Finance Officer">Finance Officer</option>
                <option value="Financial Auditor">Financial Auditor</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{formatNumber(members.length)} user{members.length === 1 ? '' : 's'}</span>
              <ViewSwitch value={viewMode} onChange={setViewMode} />
            </div>
          </div>
        </CardContent>
      </Card>

      {listQuery.isLoading && <LoadingState variant="table" rows={6} />}
      {listQuery.isError && <ErrorState error={listQuery.error} onRetry={() => listQuery.refetch()} />}

      {!listQuery.isLoading && !listQuery.isError && members.length === 0 && (
        <EmptyState
          title="No users found"
          description="No login credentials match your search or role filter."
          icon={<Users className="h-6 w-6" />}
        />
      )}

      {!listQuery.isLoading && !listQuery.isError && members.length > 0 && viewMode === 'cards' && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {members.map((m) => (
            <div key={m.id} className={cn(CardSurface, !m.is_active && 'opacity-75')}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/15 bg-primary/10 font-mono text-sm font-bold text-primary">
                    {initials(m.name)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-foreground">{m.name}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{m.email}</p>
                  </div>
                </div>
                <Badge variant={m.is_active ? 'success' : 'destructive'} className="shrink-0 gap-1">
                  <span className={cn('h-1.5 w-1.5 rounded-full', m.is_active ? 'bg-success' : 'bg-destructive')} />
                  {m.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>

              <div className="mt-3 flex flex-wrap gap-1">
                {m.roles.length === 0 && <Badge variant="outline">No role</Badge>}
                {m.roles.map((r) => (
                  <Badge key={r} variant={roleVariant(r)} className="text-[10px] uppercase">{r}</Badge>
                ))}
              </div>

              <div className="mt-3 space-y-1.5 text-[11px] text-muted-foreground">
                {m.phone && <p className="flex items-center gap-1.5 truncate"><Phone className="h-3 w-3 shrink-0" /> {m.phone}</p>}
                {m.business_name && <p className="flex items-center gap-1.5 truncate"><Building2 className="h-3 w-3 shrink-0" /> {m.business_name}</p>}
                {m.last_active_at && <p className="font-mono text-[10px]">Last active {formatDateTime(m.last_active_at)}</p>}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <span className="font-mono text-[10px] text-muted-foreground">
                  Joined {m.created_at ? formatDateTime(m.created_at) : '—'}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => setConfirmReset(m)}>
                    <KeyRound className="h-3.5 w-3.5" /> Reset
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={m.is_active ? 'text-destructive' : 'text-success'}
                    onClick={() => setConfirmToggle(m)}
                  >
                    {m.is_active ? <PowerOff className="h-3.5 w-3.5" /> : <Power className="h-3.5 w-3.5" />}
                    {m.is_active ? 'Disable' : 'Enable'}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {!listQuery.isLoading && !listQuery.isError && members.length > 0 && viewMode === 'table' && (
        <div className={TableSurface}>
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="bg-surface-sunken/70">
              <tr className="border-b border-border/70 text-left">
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">User</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Phone</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Business</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Roles</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Status</th>
                <th className="px-4 py-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Joined</th>
                <th className="px-4 py-3 text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Action</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className={cn('border-b border-border/50 hover:bg-muted/20', !m.is_active && 'opacity-70')}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/15 bg-primary/10 font-mono text-xs font-bold text-primary">{initials(m.name)}</span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{m.name}</p>
                        <p className="flex items-center gap-1 truncate font-mono text-[10px] text-muted-foreground"><Mail className="h-2.5 w-2.5 shrink-0" /> {m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{m.phone ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{m.business_name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {m.roles.length === 0 && <Badge variant="outline">No role</Badge>}
                      {m.roles.map((r) => <Badge key={r} variant={roleVariant(r)} className="text-[10px] uppercase">{r}</Badge>)}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={m.is_active ? 'success' : 'destructive'}>{m.is_active ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">{m.created_at ? formatDateTime(m.created_at) : '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setConfirmReset(m)}>Reset</Button>
                      <Button size="sm" variant="ghost" className={m.is_active ? 'text-destructive' : 'text-success'} onClick={() => setConfirmToggle(m)}>
                        {m.is_active ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {meta && members.length > 0 && (
        <Pagination
          page={meta.current_page}
          lastPage={meta.last_page}
          total={meta.total}
          totalLabel="users"
          isFetching={listQuery.isFetching}
          onPageChange={setPage}
        />
      )}

      <Dialog open={!!confirmReset} onOpenChange={(o) => !o && setConfirmReset(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Reset the password for <strong>{confirmReset?.name}</strong> to <code>password</code>? They
              will be signed out of all sessions.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReset(null)}>Cancel</Button>
            <Button
              variant="destructive"
              loading={resetPassword.isPending}
              onClick={() => confirmReset && resetPassword.mutate(confirmReset.id)}
            >
              Reset password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!confirmToggle} onOpenChange={(o) => !o && setConfirmToggle(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirmToggle?.is_active ? 'Disable user' : 'Enable user'}</DialogTitle>
            <DialogDescription>
              {confirmToggle?.is_active
                ? `Disable ${confirmToggle.name}? They will not be able to sign in.`
                : `Enable ${confirmToggle?.name}? They will be able to sign in again.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmToggle(null)}>Cancel</Button>
            <Button
              variant={confirmToggle?.is_active ? 'destructive' : 'success'}
              loading={toggleActive.isPending}
              onClick={() => confirmToggle && toggleActive.mutate(confirmToggle.id)}
            >
              {confirmToggle?.is_active ? 'Disable' : 'Enable'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
