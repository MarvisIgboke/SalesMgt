import { BadgeCheck, Layers, Users, Wallet } from 'lucide-react'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

export interface StaffHubRibbonData {
  total_staff?: number
  total_departments?: number
  on_duty?: number
  active_shift_sales?: number
  currency?: string
}

/** 4-card analytics ribbon for the Staff & Departments hub page. */
export function StaffHubRibbonStats({ data, loading = false }: { data?: StaffHubRibbonData | null; loading?: boolean }) {
  const currency = data?.currency ?? 'NGN'
  const cards = [
    {
      label: 'Total Staffs',
      value: formatNumber(data?.total_staff ?? 0),
      hint: 'Workforce profiles',
      icon: Users, tone: 'text-primary',
    },
    {
      label: 'Total Departments',
      value: formatNumber(data?.total_departments ?? 0),
      hint: 'Department nodes',
      icon: Layers, tone: 'text-info',
    },
    {
      label: 'Total Active Staffs on Duty',
      value: formatNumber(data?.on_duty ?? 0),
      hint: 'Currently on an open shift',
      icon: BadgeCheck, tone: 'text-success',
    },
    {
      label: 'Active Shift Sales Amount',
      value: formatCurrency(data?.active_shift_sales ?? 0, currency),
      hint: 'Approved sales in open shifts',
      icon: Wallet, tone: 'text-warning',
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {cards.map((card) => (
        <div key={card.label} className="rounded-2xl border border-border bg-surface-elevated p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{card.label}</span>
            <card.icon className={cn('h-4 w-4', card.tone)} />
          </div>
          <p className={cn('mt-2 truncate font-mono text-xl font-bold', card.tone)}>
            {loading ? '—' : card.value}
          </p>
          <p className="mt-1 truncate font-mono text-[9px] text-muted-foreground">{card.hint}</p>
        </div>
      ))}
    </div>
  )
}
