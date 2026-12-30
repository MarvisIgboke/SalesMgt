import { BadgeDollarSign, Clock4, ReceiptText, Wallet } from 'lucide-react'
import { cn, formatCurrency, formatNumber } from '@/lib/utils'

export interface StaffRibbonData {
  sales: number
  shifts: number
  hours: number
  payroll: number
  currency?: string
}

/** 4-card analytics ribbon shared across the Staff module: Sales · Shifts · Hours · Payroll. */
export function StaffRibbonStats({ data, loading = false }: { data?: StaffRibbonData | null; loading?: boolean }) {
  const currency = data?.currency ?? 'NGN'
  const cards = [
    {
      label: 'Total Sales',
      value: formatCurrency(data?.sales ?? 0, currency),
      hint: 'Verified & completed sales',
      icon: ReceiptText, tone: 'text-success',
    },
    {
      label: 'Total Shifts',
      value: formatNumber(data?.shifts ?? 0),
      hint: 'Shifts & sale sessions',
      icon: Clock4, tone: 'text-primary',
    },
    {
      label: 'Total Hours',
      value: `${formatNumber(data?.hours ?? 0)}h`,
      hint: 'Attendance hours logged',
      icon: BadgeDollarSign, tone: 'text-info',
    },
    {
      label: 'Total Payroll',
      value: formatCurrency(data?.payroll ?? 0, currency),
      hint: 'Net pay, bonus & deductions',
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
