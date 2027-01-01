import type { ReactNode } from 'react'
import {
  Activity,
  BadgeCheck,
  Package,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ViewSwitch } from '@/components/common/view-switch'
import { EmptyState } from '@/components/common/empty-state'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'
import type { StaffDashboard } from '@/lib/api/endpoints/staff'

type StaffPerfRow = NonNullable<StaffDashboard['performance']>[number]
type DeptPerfRow = NonNullable<StaffDashboard['department_performance']>[number]

interface PerformanceSectionProps {
  title: string
  subtitle?: string
  viewMode: 'cards' | 'table'
  onViewModeChange: (mode: 'cards' | 'table') => void
  children?: ReactNode
}

/** Shared premium section shell with the Cards / Table switch. */
function PerformanceSectionShell({ title, subtitle, viewMode, onViewModeChange, children }: PerformanceSectionProps) {
  return (
    <div className="space-y-3 rounded-2xl border border-border/70 bg-surface-elevated p-4 shadow-[0_14px_40px_-30px_rgba(0,0,0,0.45)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p> : null}
        </div>
        <ViewSwitch value={viewMode} onChange={onViewModeChange} />
      </div>
      {children}
    </div>
  )
}

function initials(name: string): string {
  const parts = name.split(' ').map((part) => part[0]).filter(Boolean)
  return (parts.slice(0, 2).join('') || '?').toUpperCase()
}

interface MetricTileProps {
  label: string
  value: string
  icon: LucideIcon
  tone?: string
  hint?: string
}

function MetricTile({ label, value, icon: Icon, tone, hint }: MetricTileProps) {
  return (
    <div className="rounded-xl border border-border/60 bg-surface-sunken/40 p-2.5">
      <div className="flex items-center justify-between gap-1">
        <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
        <Icon className="h-3 w-3 text-muted-foreground" />
      </div>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone)}>{value}</p>
      {hint ? <p className="mt-0.5 truncate font-mono text-[9px] text-muted-foreground" title={hint}>{hint}</p> : null}
    </div>
  )
}

function PremiumCardSurface({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'group relative flex flex-col gap-4 overflow-hidden rounded-2xl border border-border/70 bg-card p-4 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_18px_45px_-25px_rgba(0,0,0,0.55)]',
        className,
      )}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/70 via-primary/20 to-transparent" />
      {children}
    </div>
  )
}

interface StaffPerformanceCardProps {
  row: StaffPerfRow
  onOpen?: () => void
}

function StaffPerformanceCard({ row, onOpen }: StaffPerformanceCardProps) {
  return (
    <PremiumCardSurface>
      <div className="flex items-start gap-3">
        <Avatar className="h-10 w-10">
          <AvatarFallback>{initials(row.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-foreground">{row.name}</span>
            {row.on_duty ? <Badge variant="success">On duty</Badge> : null}
            {!row.is_active ? <Badge variant="muted">Inactive</Badge> : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{row.department || 'No department'}</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <MetricTile label="Sales" value={formatCurrency(row.sales)} icon={Wallet} tone="text-success" hint="Total sales in range" />
        <MetricTile label="Orders" value={formatNumber(row.orders)} icon={Activity} hint="Completed orders" />
        <MetricTile label="Shifts" value={formatNumber(row.shifts)} icon={BadgeCheck} hint="Shifts assigned" />
      </div>

      {onOpen ? (
        <div className="mt-auto border-t border-border/60 pt-3">
          <Button variant="outline" size="sm" className="w-full" onClick={onOpen}>Open profile</Button>
        </div>
      ) : null}
    </PremiumCardSurface>
  )
}

interface DepartmentPerformanceCardProps {
  row: DeptPerfRow
  totalSales: number
}

function DepartmentPerformanceCard({ row, totalSales }: DepartmentPerformanceCardProps) {
  const share = totalSales > 0 ? Math.min(100, (row.sales / totalSales) * 100) : 0
  return (
    <PremiumCardSurface>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="truncate text-sm font-semibold text-foreground">{row.name}</span>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">Department node</p>
        </div>
        <Badge variant={row.is_active ? 'success' : 'muted'}>{row.is_active ? 'Active' : 'Inactive'}</Badge>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <MetricTile label="Staff" value={formatNumber(row.staff_count)} icon={Users} hint={`${row.staff_count ?? 0} staff`} />
        <MetricTile label="Items" value={formatNumber(row.items_sold)} icon={Package} hint={`${row.product_count ?? 0} products`} />
        <MetricTile label="Sales" value={formatCurrency(row.sales)} icon={Wallet} tone="text-success" hint="Total sales in range" />
      </div>

      <div className="mt-auto space-y-1.5 border-t border-border/60 pt-3">
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
          <div
            className="h-full rounded-full bg-gradient-to-r from-primary/80 via-primary/40 to-transparent"
            style={{ width: `${share}%` }}
          />
        </div>
        <p className="font-mono text-[9px] text-muted-foreground">Sales share of total: {share.toFixed(0)}%</p>
      </div>
    </PremiumCardSurface>
  )
}

interface StaffPerformanceTableProps {
  rows: StaffPerfRow[]
}

function StaffPerformanceTable({ rows }: StaffPerformanceTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/80 bg-surface-sunken/40">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-sunken/70">
            <TableHead className="whitespace-nowrap font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Staff</TableHead>
            <TableHead className="whitespace-nowrap font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Dept</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Sales</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Orders</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Shifts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <span className="font-medium">{row.name}</span>
                {row.on_duty ? <Badge variant="success" className="ml-2">On duty</Badge> : null}
              </TableCell>
              <TableCell>{row.department || '—'}</TableCell>
              <TableCell className="text-right font-mono">{formatCurrency(row.sales)}</TableCell>
              <TableCell className="text-right font-mono">{formatNumber(row.orders)}</TableCell>
              <TableCell className="text-right font-mono">{formatNumber(row.shifts)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

interface DeptPerformanceTableProps {
  rows: DeptPerfRow[]
}

function DeptPerformanceTable({ rows }: DeptPerformanceTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border/80 bg-surface-sunken/40">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-sunken/70">
            <TableHead className="whitespace-nowrap font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Department</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Staff</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Items</TableHead>
            <TableHead className="whitespace-nowrap text-right font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Sales</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell>
                <span className="font-medium">{row.name}</span>
                {!row.is_active ? <Badge variant="muted" className="ml-2">Inactive</Badge> : null}
              </TableCell>
              <TableCell className="text-right font-mono">{formatNumber(row.staff_count)}</TableCell>
              <TableCell className="text-right font-mono">{formatNumber(row.items_sold)}</TableCell>
              <TableCell className="text-right font-mono">{formatCurrency(row.sales)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export interface StaffPerformanceCardsProps {
  title: string
  subtitle?: string
  rows: StaffPerfRow[]
  viewMode: 'cards' | 'table'
  onViewModeChange: (mode: 'cards' | 'table') => void
  onOpenStaff?: (id: number) => void
}

/** Premium "Staff performance" card grid for the Staff & Departments hub. */
export function StaffPerformanceCards({
  title,
  subtitle,
  rows,
  viewMode,
  onViewModeChange,
  onOpenStaff,
}: StaffPerformanceCardsProps) {
  return (
    <PerformanceSectionShell title={title} subtitle={subtitle} viewMode={viewMode} onViewModeChange={onViewModeChange}>
      {rows.length === 0 ? (
        <EmptyState title="No performance records" description="Adjust the date range to load more." />
      ) : viewMode === 'cards' ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <StaffPerformanceCard key={row.id} row={row} onOpen={onOpenStaff ? () => onOpenStaff(row.id) : undefined} />
          ))}
        </div>
      ) : (
        <StaffPerformanceTable rows={rows} />
      )}
    </PerformanceSectionShell>
  )
}

export interface DepartmentPerformanceCardsProps {
  title: string
  subtitle?: string
  rows: DeptPerfRow[]
  viewMode: 'cards' | 'table'
  onViewModeChange: (mode: 'cards' | 'table') => void
}

/** Premium "Department performance" card grid for the Staff & Departments hub. */
export function DepartmentPerformanceCards({
  title,
  subtitle,
  rows,
  viewMode,
  onViewModeChange,
}: DepartmentPerformanceCardsProps) {
  const totalSales = rows.reduce((sum, row) => sum + row.sales, 0)
  return (
    <PerformanceSectionShell title={title} subtitle={subtitle} viewMode={viewMode} onViewModeChange={onViewModeChange}>
      {rows.length === 0 ? (
        <EmptyState title="No performance records" description="Adjust the date range to load more." />
      ) : viewMode === 'cards' ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <DepartmentPerformanceCard key={row.id} row={row} totalSales={totalSales} />
          ))}
        </div>
      ) : (
        <DeptPerformanceTable rows={rows} />
      )}
    </PerformanceSectionShell>
  )
}
