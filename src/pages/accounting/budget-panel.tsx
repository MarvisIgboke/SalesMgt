import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, ImageIcon, Plus, Printer, X } from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { BarChart, ChartCard, type ChartDatum } from '@/components/charts/charts'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { budgetApi, type BudgetReportRow } from '@/lib/api/endpoints/budgets'
import { accountingCoreApi, type Account } from '@/lib/api/endpoints/accounting-core'
import {
  budgetReportLines,
  downloadAccountingImage,
  downloadAccountingPdf,
} from '@/features/accounting/accounting-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

export function BudgetPanel() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }

  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7))
  const [dialogOpen, setDialogOpen] = useState(false)
  const [accountId, setAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [notes, setNotes] = useState('')

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['budgets'] })

  const report = useQuery({
    queryKey: ['budgets', 'report', period],
    queryFn: () => budgetApi.report(period),
  })
  const periods = useQuery({ queryKey: ['budgets', 'periods'], queryFn: () => budgetApi.periods() })
  const accounts = useQuery({
    queryKey: ['budgets', 'accounts'],
    queryFn: () => accountingCoreApi.accounts(),
    enabled: dialogOpen,
  })

  const save = useMutation({
    mutationFn: () => budgetApi.save({
      period,
      account_id: Number(accountId),
      amount: Number(amount),
      notes: notes || undefined,
    }),
    onSuccess: () => { toast.success('Budget saved'); closeDialog(); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not save budget'),
  })
  const remove = useMutation({
    mutationFn: (row: BudgetReportRow) => budgetApi.remove(row.budget_id!),
    onSuccess: () => { toast.success('Budget removed'); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not remove budget'),
  })

  const closeDialog = () => { setDialogOpen(false); setAccountId(''); setAmount(''); setNotes('') }
  const openEdit = (row: BudgetReportRow) => {
    setAccountId(String(row.account_id))
    setAmount(String(row.budget))
    setNotes(row.notes ?? '')
    setDialogOpen(true)
  }

  const exportImage = async (filename: string) => {
    if (!report.data?.data) return
    try {
      await downloadAccountingImage(budgetReportLines(report.data.data, meta), filename)
      toast.success('Report image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }
  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'budget-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .budget-print, .budget-print * { visibility: visible !important; }
        .budget-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('budget-print-style')?.remove(), 1000)
  }

  const data = report.data?.data
  const plAccounts = (accounts.data?.data ?? []).filter((account: Account) => ['income', 'expense'].includes(account.type))
  const budgetBars: ChartDatum[] = (data?.rows ?? []).map((row) => ({
    label: row.code, value: row.budget, color: 'hsl(var(--primary))',
  }))
  const actualBars: ChartDatum[] = (data?.rows ?? []).map((row) => ({
    label: row.code, value: row.actual, color: 'hsl(var(--success))',
  }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Set monthly budgets and compare them with posted actuals.</p>
        {can('budget.manage') && (
          <Button size="sm" onClick={() => { closeDialog(); setDialogOpen(true) }}><Plus className="h-4 w-4" /> Set budget</Button>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1.5">
          <Label className="text-[10px] uppercase text-muted-foreground">Period</Label>
          <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="h-9 w-40" />
        </div>
        {(periods.data?.data ?? []).length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pb-1">
            {(periods.data?.data ?? []).slice(0, 6).map((item) => (
              <Button
                key={item}
                variant={item.slice(0, 7) === period ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setPeriod(item.slice(0, 7))}
              >
                {formatDate(item)}
              </Button>
            ))}
          </div>
        )}
        {data && (
          <div className="flex flex-wrap items-center gap-2 pb-1">
            <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
            <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(budgetReportLines(data, meta), `budget-vs-actual-${period}`)}><FileText className="h-4 w-4" /> PDF</Button>
            <Button variant="outline" size="sm" onClick={() => void exportImage(`budget-vs-actual-${period}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
          </div>
        )}
      </div>

      {report.isLoading && <LoadingState rows={5} />}
      {report.isError && <ErrorState error={report.error} onRetry={() => report.refetch()} />}
      {data && (
        <div className="budget-print space-y-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <BudgetStat label="Total budget" value={formatCurrency(data.total_budget)} />
            <BudgetStat label="Total actual" value={formatCurrency(data.total_actual)} />
            <BudgetStat label="Variance" value={formatCurrency(data.total_variance)} negative={data.total_variance < 0} />
            <BudgetStat label="Favourable items" value={`${data.favourable_count} / ${data.rows.length}`} />
          </div>

          <Card>
            <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead><TableHead>Account</TableHead><TableHead>Type</TableHead>
                    <TableHead className="text-right">Budget</TableHead><TableHead className="text-right">Actual</TableHead>
                    <TableHead className="text-right">Variance</TableHead><TableHead className="text-right">Status</TableHead>
                    {can('budget.manage') && <TableHead className="w-24" />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.rows.length === 0 && (
                    <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">No budget or activity for this period.</TableCell></TableRow>
                  )}
                  {data.rows.map((row) => (
                    <TableRow key={row.account_id}>
                      <TableCell className="font-mono text-xs">{row.code}</TableCell>
                      <TableCell className="font-medium">{row.account}</TableCell>
                      <TableCell className="capitalize">{row.type}</TableCell>
                      <TableCell className="text-right font-mono">{row.has_budget ? formatCurrency(row.budget) : '—'}</TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(row.actual)}</TableCell>
                      <TableCell className={cn('text-right font-mono', row.variance > 0 ? 'text-primary' : 'text-muted-foreground')}>{formatCurrency(row.variance)}</TableCell>
                      <TableCell className="text-right">
                        {row.favourable === null
                          ? <Badge variant="outline">—</Badge>
                          : <Badge variant={row.favourable ? 'success' : 'destructive'} className="gap-1">
                              {row.favourable ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                              {row.favourable ? 'Favourable' : 'Over'}
                            </Badge>}
                      </TableCell>
                      {can('budget.manage') && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="sm" onClick={() => openEdit(row)}>Edit</Button>
                            {row.has_budget && (
                              <Button variant="ghost" size="sm" loading={remove.isPending} onClick={() => remove.mutate(row)}>Delete</Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex flex-wrap justify-end gap-6 border-t border-border px-4 py-3 font-mono text-sm font-bold">
                <span>Budget: {formatCurrency(data.total_budget)}</span>
                <span>Actual: {formatCurrency(data.total_actual)}</span>
                <span>Variance: {formatCurrency(data.total_variance)}</span>
              </div>
            </CardContent>
          </Card>
          {budgetBars.length > 0 && (
            <div className="grid gap-3 lg:grid-cols-2">
              <ChartCard title="Budget by account" action={<Badge variant="outline">Budget</Badge>}>
                <BarChart data={budgetBars} formatValue={formatCurrency} />
              </ChartCard>
              <ChartCard title="Actual by account" action={<Badge variant="success">Actual</Badge>}>
                <BarChart data={actualBars} formatValue={formatCurrency} />
              </ChartCard>
            </div>
          )}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Set budget · {period}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Account</Label>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Select income or expense account</option>
                {plAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5"><Label>Amount</Label><Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label>Notes</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            <Button loading={save.isPending} disabled={!accountId || !amount} onClick={() => save.mutate()}>Save budget</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function BudgetStat({ label, value, negative = false }: { label: string; value: string; negative?: boolean }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold text-foreground', negative && 'text-destructive')}>{value}</p>
    </div>
  )
}
