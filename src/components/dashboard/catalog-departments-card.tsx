import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Layers3, Package, Sparkles, Users } from 'lucide-react'
import { catalogApi } from '@/lib/api/endpoints/products'
import { departmentsApi } from '@/lib/api/endpoints/departments'
import { Card, CardContent } from '@/components/ui/card'
import { cn, formatNumber } from '@/lib/utils'

/**
 * Premium overview card that surfaces every product category and department
 * on the dashboard. Items wrap naturally on narrow screens.
 */
export function CatalogDepartmentsCard({ branchId }: { branchId?: number }) {
  const catalog = useQuery({
    queryKey: ['catalog', 'overview', 'dashboard', branchId],
    queryFn: () => catalogApi.overview({ branch_id: branchId }),
  })

  const departments = useQuery({
    queryKey: ['departments', 'dashboard', branchId],
    queryFn: () => departmentsApi.list({ with_counts: true }),
  })

  const categories = catalog.data?.data.categories ?? []
  const teams = departments.data?.data ?? []
  const loading = catalog.isLoading || departments.isLoading
  const totalSkus = categories.reduce((sum, item) => sum + item.sku_count, 0)

  return (
    <Card className="relative overflow-hidden border-primary/25 bg-[linear-gradient(135deg,#1b0f47_0%,#2c1564_52%,#12082e_100%)] text-white shadow-[0_18px_50px_-24px_rgba(76,29,149,0.9)]">
      <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-primary/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-fuchsia-500/20 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.12),transparent_55%)]" />

      <CardContent className="relative z-10 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/10 shadow-inner backdrop-blur">
              <Sparkles className="h-5 w-5 text-amber-300" />
            </span>
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-violet-200/80">
                Catalogue intelligence
              </p>
              <h2 className="text-base font-semibold tracking-tight text-white">
                Categories &amp; Departments
              </h2>
              <p className="mt-0.5 text-xs text-violet-200/70">
                Every assortment and team in your business
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <StatPill icon={<Package className="h-3.5 w-3.5" />} value={categories.length} label="categories" />
            <StatPill icon={<Users className="h-3.5 w-3.5" />} value={teams.length} label="departments" />
            <StatPill icon={<Layers3 className="h-3.5 w-3.5" />} value={formatNumber(totalSkus)} label="SKUs" />
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <GlassPanel
            icon={<Package className="h-4 w-4 text-amber-300" />}
            title="Product categories"
            count={categories.length}
          >
            {loading ? (
              <SkeletonChips />
            ) : categories.length === 0 ? (
              <EmptyHint>No categories yet</EmptyHint>
            ) : (
              <div className="flex flex-wrap gap-2">
                {categories.map((category) => (
                  <span
                    key={category.id}
                    className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/10 py-1 pl-1 pr-2.5 text-xs text-white/90 backdrop-blur transition-colors hover:bg-white/20"
                  >
                    {category.image_url ? (
                      <img
                        src={category.image_url}
                        alt=""
                        className="h-6 w-6 shrink-0 rounded-full object-cover ring-1 ring-white/20"
                      />
                    ) : (
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/15">
                        <Package className="h-3 w-3" />
                      </span>
                    )}
                    <span className="truncate font-medium">{category.name}</span>
                    <span className="rounded-full bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-100/90">
                      {formatNumber(category.sku_count)}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </GlassPanel>

          <GlassPanel
            icon={<Layers3 className="h-4 w-4 text-emerald-300" />}
            title="Departments"
            count={teams.length}
          >
            {loading ? (
              <SkeletonChips />
            ) : teams.length === 0 ? (
              <EmptyHint>No departments yet</EmptyHint>
            ) : (
              <div className="flex flex-wrap gap-2">
                {teams.map((team) => (
                  <span
                    key={team.id}
                    className={cn(
                      'inline-flex max-w-full items-center gap-2 rounded-full border py-1 pl-1.5 pr-2.5 text-xs backdrop-blur transition-colors',
                      team.is_active
                        ? 'border-emerald-300/25 bg-emerald-300/10 text-white/90 hover:bg-emerald-300/20'
                        : 'border-white/10 bg-white/5 text-white/50',
                    )}
                  >
                    <span className="rounded-full bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide">
                      {team.code}
                    </span>
                    <span className="truncate font-medium">{team.name}</span>
                    {(team.products_count !== undefined || team.staff_count !== undefined) && (
                      <span className="flex items-center gap-1 font-mono text-[10px] text-violet-100/80">
                        {team.products_count !== undefined && (
                          <span title="Products">{formatNumber(team.products_count)}p</span>
                        )}
                        {team.staff_count !== undefined && (
                          <span title="Staff">{formatNumber(team.staff_count)}s</span>
                        )}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </GlassPanel>
        </div>
      </CardContent>
    </Card>
  )
}

function StatPill({
  icon,
  value,
  label,
}: {
  icon: ReactNode
  value: string | number
  label: string
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-xs backdrop-blur">
      <span className="text-violet-200">{icon}</span>
      <span className="font-mono font-bold text-white">{value}</span>
      <span className="text-violet-200/70">{label}</span>
    </span>
  )
}

function GlassPanel({
  icon,
  title,
  count,
  children,
}: {
  icon: ReactNode
  title: string
  count: number
  children: ReactNode
}) {
  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-3.5 backdrop-blur-md">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {icon}
          <span className="text-xs font-semibold uppercase tracking-wider text-white/85">{title}</span>
        </div>
        <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] text-white/80">
          {count}
        </span>
      </div>
      {children}
    </div>
  )
}

function SkeletonChips() {
  return (
    <div className="flex flex-wrap gap-2">
      {[70, 92, 64, 84, 76].map((width) => (
        <span
          key={width}
          className="h-7 animate-pulse rounded-full bg-white/15"
          style={{ width }}
        />
      ))}
    </div>
  )
}

function EmptyHint({ children }: { children: ReactNode }) {
  return <p className="text-xs text-violet-200/60">{children}</p>
}
