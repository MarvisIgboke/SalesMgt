import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, FileText, ImageIcon, Printer, X } from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { reportPackApi } from '@/lib/api/endpoints/report-pack'
import {
  downloadAccountingImage,
  downloadAccountingPdf,
  reportPackLines,
} from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

export function ReportPackPanel() {
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7))

  const pack = useQuery({
    queryKey: ['report-pack', period],
    queryFn: () => reportPackApi.get(period),
  })

  const printPack = () => {
    const style = document.createElement('style')
    style.id = 'report-pack-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .report-pack-print, .report-pack-print * { visibility: visible !important; }
        .report-pack-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('report-pack-print-style')?.remove(), 1000)
  }

  const exportImage = async (filename: string) => {
    if (!pack.data?.data) return
    try {
      await downloadAccountingImage(reportPackLines(pack.data.data, meta), filename)
      toast.success('Report pack image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  const data = pack.data?.data
  const completedChecks = data?.checklist.filter((item) => item.status === 'completed').length ?? 0
  const bankVariance = (data?.bank_reconciliations ?? []).reduce((sum, item) => sum + item.variance, 0)
  const depreciationCharge = (data?.depreciation ?? []).reduce((sum, row) => sum + row.amount, 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">One print-ready bundle of every period-end report.</p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase text-muted-foreground">Period</Label>
            <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 w-40" />
          </div>
          {data && (
            <>
              <Button variant="outline" size="sm" onClick={printPack}><Printer className="h-4 w-4" /> Print</Button>
              <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(reportPackLines(data, meta), `report-pack-${period}`)}><FileText className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={() => void exportImage(`report-pack-${period}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
            </>
          )}
        </div>
      </div>

      {pack.isLoading && <LoadingState rows={5} />}
      {pack.isError && <ErrorState error={pack.error} onRetry={() => pack.refetch()} />}
      {data && (
        <div className="report-pack-print space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <PackStat label="Net income" value={formatCurrency(data.profit_and_loss.net_income)} />
            <PackStat label="Total assets" value={formatCurrency(data.balance_sheet.total_assets)} />
            <PackStat label="Budget variance" value={formatCurrency(data.budget.total_variance)} negative={data.budget.total_variance < 0} />
            <PackStat label="Depreciation charge" value={formatCurrency(depreciationCharge)} />
          </div>

          <Card>
            <CardContent className="px-0 pt-4">
              <div className="divide-y divide-border">
                <PackRow
                  label="Trial balance"
                  detail={`${formatCurrency(data.trial_balance.total_debit)} debit / ${formatCurrency(data.trial_balance.total_credit)} credit`}
                  ok={data.trial_balance.balanced}
                />
                <PackRow
                  label="Balance sheet"
                  detail={`Assets ${formatCurrency(data.balance_sheet.total_assets)} vs liabilities + equity ${formatCurrency(data.balance_sheet.total_liabilities + data.balance_sheet.total_equity)}`}
                  ok={data.balance_sheet.balanced}
                />
                <PackRow
                  label="Profit & loss"
                  detail={`Income ${formatCurrency(data.profit_and_loss.total_income)} · Expenses ${formatCurrency(data.profit_and_loss.total_expenses)}`}
                  ok={data.profit_and_loss.net_income >= 0}
                />
                <PackRow
                  label="Budget vs actual"
                  detail={`Budget ${formatCurrency(data.budget.total_budget)} · Actual ${formatCurrency(data.budget.total_actual)}`}
                  ok={data.budget.total_variance >= 0}
                />
                <PackRow
                  label="Bank reconciliation"
                  detail={`${data.bank_reconciliations.length} account(s) · aggregate variance ${formatCurrency(bankVariance)}`}
                  ok={Math.abs(bankVariance) <= 0.01}
                />
                <PackRow
                  label="Depreciation schedule"
                  detail={`${data.depreciation.length} asset(s) · ${formatCurrency(depreciationCharge)} charge`}
                  ok={true}
                />
                <PackRow
                  label="Period close"
                  detail={`${data.close?.status ?? 'open'} · ${completedChecks} / ${data.checklist.length} checks complete`}
                  ok={data.close?.status === 'closed'}
                />
              </div>
            </CardContent>
          </Card>

          <p className="text-right font-mono text-xs text-muted-foreground">
            Generated {formatDate(data.generated_at.slice(0, 10))}
          </p>
        </div>
      )}
    </div>
  )
}

function PackStat({ label, value, negative = false }: { label: string; value: string; negative?: boolean }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold text-foreground', negative && 'text-destructive')}>{value}</p>
    </div>
  )
}

function PackRow({ label, detail, ok }: { label: string; detail: string; ok: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      <Badge variant={ok ? 'success' : 'destructive'} className="gap-1">
        {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
        {ok ? 'OK' : 'Review'}
      </Badge>
    </div>
  )
}
