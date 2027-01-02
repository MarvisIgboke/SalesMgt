import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Download,
  FileSpreadsheet,
  Printer,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { EmptyState } from '@/components/common/empty-state'
import { ErrorState } from '@/components/common/error-state'
import { LoadingState } from '@/components/common/loading-state'
import { ViewSwitch } from '@/components/common/view-switch'
import { staffBankAccountsApi, type BankPaymentInstruction } from '@/lib/api/endpoints/staff-bank-accounts'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'
import { cn, formatCurrency, formatDateTime, formatNumber, triggerDownload } from '@/lib/utils'

const Surface = 'rounded-2xl border border-border/70 bg-gradient-to-b from-card to-surface-elevated/40 p-4 shadow-[0_12px_30px_-24px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/20'
const TableSurface = 'overflow-x-auto rounded-2xl border border-border/70 bg-card/90 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]'

function currentMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function StatTile({ label, value, hint, icon, tone }: {
  label: string
  value: string
  hint: string
  icon: React.ReactNode
  tone: string
}) {
  return (
    <div className={Surface}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
        <span className={cn('grid h-8 w-8 place-items-center rounded-xl border border-border/60 bg-background/80', tone)}>{icon}</span>
      </div>
      <p className="relative mt-2 font-mono text-xl font-bold tracking-tight text-foreground">{value}</p>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{hint}</p>
    </div>
  )
}

function BankDocument({ doc, onClose }: { doc: BankPaymentInstruction; onClose?: () => void }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          <p className="text-sm font-semibold text-foreground">Bank Payment Instruction</p>
          <p className="text-xs text-muted-foreground">{doc.month_label} · {doc.reference}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / Save PDF</Button>
          {onClose && <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>}
        </div>
      </div>

      <div className="bank-instruction-print rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
        <div className="border-b border-border/70 pb-4 text-center">
          <h2 className="text-lg font-black uppercase tracking-wider text-foreground">{doc.business.name ?? 'SalesMgt'}</h2>
          {doc.business.address && <p className="text-xs text-muted-foreground">{doc.business.address}</p>}
          {doc.business.phone && <p className="text-xs text-muted-foreground">{doc.business.phone}</p>}
          <p className="mt-3 text-sm font-bold uppercase tracking-[0.18em] text-primary">Monthly Bank Payment Instruction</p>
          <p className="mt-1 font-mono text-xs text-muted-foreground">
            Payroll month: {doc.month_label} &nbsp;·&nbsp; Ref: {doc.reference} &nbsp;·&nbsp; Payroll: {doc.payroll_reference}
          </p>
        </div>

        <p className="mt-4 text-xs text-muted-foreground">
          Please pay the following staff salaries for <span className="font-semibold text-foreground">{doc.month_label}</span> to the accounts stated below.
        </p>

        <div className="mt-3 overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[900px] text-xs">
            <thead className="bg-surface-sunken/80">
              <tr className="border-b border-border/70 text-left font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                <th className="px-2.5 py-2.5">Staff name</th>
                <th className="px-2.5 py-2.5">Dept</th>
                <th className="px-2.5 py-2.5">Role</th>
                <th className="px-2.5 py-2.5 text-right">Salary</th>
                <th className="px-2.5 py-2.5 text-right">Deduction</th>
                <th className="px-2.5 py-2.5 text-right">Bonus</th>
                <th className="px-2.5 py-2.5 text-right">Payable</th>
                <th className="px-2.5 py-2.5">Account name</th>
                <th className="px-2.5 py-2.5">Account number</th>
                <th className="px-2.5 py-2.5">Bank</th>
              </tr>
            </thead>
            <tbody>
              {doc.rows.map((r) => (
                <tr key={r.user_id} className="border-b border-border/50">
                  <td className="whitespace-nowrap px-2.5 py-2 font-semibold text-foreground">{r.staff_name}</td>
                  <td className="px-2.5 py-2 text-muted-foreground">{r.department}</td>
                  <td className="px-2.5 py-2 text-muted-foreground">{r.role}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{formatCurrency(r.salary)}</td>
                  <td className="px-2.5 py-2 text-right font-mono text-destructive">{formatCurrency(r.deduction)}</td>
                  <td className="px-2.5 py-2 text-right font-mono text-success">{formatCurrency(r.bonus)}</td>
                  <td className="px-2.5 py-2 text-right font-mono font-bold text-primary">{formatCurrency(r.payable)}</td>
                  <td className="whitespace-nowrap px-2.5 py-2">{r.account_name}</td>
                  <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold">{r.account_number}</td>
                  <td className="whitespace-nowrap px-2.5 py-2">{r.bank_name}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-primary/5 font-bold">
                <td className="px-2.5 py-2.5" colSpan={3}>TOTAL ({formatNumber(doc.totals.staff_count)} staff)</td>
                <td className="px-2.5 py-2.5 text-right font-mono">{formatCurrency(doc.totals.salary)}</td>
                <td className="px-2.5 py-2.5 text-right font-mono">{formatCurrency(doc.totals.deduction)}</td>
                <td className="px-2.5 py-2.5 text-right font-mono">{formatCurrency(doc.totals.bonus)}</td>
                <td className="px-2.5 py-2.5 text-right font-mono text-primary">{formatCurrency(doc.totals.payable)}</td>
                <td className="px-2.5 py-2.5" colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>

        {doc.exceptions.length > 0 && (
          <div className="mt-4 rounded-xl border border-warning/40 bg-warning/5 p-3">
            <p className="text-xs font-bold text-warning">
              Exclusions — {doc.exceptions.length} staff without a verified bank account (not included above)
            </p>
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
              {doc.exceptions.map((e) => (
                <li key={e.user_id}>{e.staff_name} · {e.department} · {formatCurrency(e.payable)} — {e.reason}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 grid grid-cols-3 gap-6 text-[10px] text-muted-foreground">
          <div className="border-t border-border/70 pt-2">Prepared by / signature</div>
          <div className="border-t border-border/70 pt-2">Checked by / signature</div>
          <div className="border-t border-border/70 pt-2">Authorised by / signature</div>
        </div>
        <p className="mt-4 text-center font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
          Generated by SalesMgt · {formatDateTime(doc.generated_at)}
        </p>
      </div>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .bank-instruction-print, .bank-instruction-print * { visibility: visible !important; }
          .bank-instruction-print { position: absolute !important; left: 0; top: 0; width: 100%; box-shadow: none !important; border: 0 !important; }
          @page { margin: 10mm; size: landscape; }
        }
      `}</style>
    </div>
  )
}

export function BankPaymentInstructionPanel() {
  const queryClient = useQueryClient()
  const [month, setMonth] = useState(currentMonth)
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('table')
  const [doc, setDoc] = useState<BankPaymentInstruction | null>(null)

  const query = useQuery({
    queryKey: ['staff-bank-instruction', month],
    queryFn: () => staffBankAccountsApi.instruction(month),
    enabled: /^\d{4}-\d{2}$/.test(month),
    retry: false,
  })

  const exports = useQuery({
    queryKey: ['staff-bank-instruction', 'exports'],
    queryFn: () => staffBankAccountsApi.exports(),
  })

  const download = useMutation({
    mutationFn: () => staffBankAccountsApi.instructionExcel(month),
    onSuccess: (blob) => {
      triggerDownload(blob, `bank-payment-instruction-${month}.xlsx`)
      toast.success('Bank payment instruction Excel downloaded')
      void queryClient.invalidateQueries({ queryKey: ['staff-bank-instruction', 'exports'] })
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not download Excel'),
  })

  const instruction = query.data?.data

  return (
    <div className="space-y-4">
      <Card className="border-border/70 bg-gradient-to-b from-surface-elevated to-background shadow-[0_10px_30px_-24px_rgba(0,0,0,0.45)]">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">Monthly Bank Payment Instruction</p>
              <p className="truncate text-xs text-muted-foreground">
                Generated from the approved payroll run · verified staff bank accounts only
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-9 items-center gap-2 rounded-xl border border-border/70 bg-background/70 px-3">
              <CalendarDays className="h-3.5 w-3.5 text-primary" />
              <input
                type="month"
                aria-label="Payroll month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="border-0 bg-transparent text-xs font-semibold text-foreground outline-none"
              />
            </div>
            <Button
              size="sm"
              loading={download.isPending}
              disabled={!instruction}
              onClick={() => download.mutate()}
            >
              <Download className="h-4 w-4" /> Excel (.xlsx)
            </Button>
            <Button size="sm" variant="outline" disabled={!instruction} onClick={() => instruction && setDoc(instruction)}>
              <Printer className="h-4 w-4" /> Print / PDF
            </Button>
          </div>
        </CardContent>
      </Card>

      {query.isLoading && <LoadingState rows={5} />}
      {query.isError && (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      )}

      {!query.isLoading && !query.isError && instruction && (
        <>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              label="Total payable"
              value={formatCurrency(instruction.totals.payable)}
              hint={`Payroll ${instruction.payroll_reference}`}
              icon={<Wallet className="h-4 w-4 text-primary" />}
              tone="text-primary"
            />
            <StatTile
              label="Bank-ready staff"
              value={formatNumber(instruction.totals.staff_count)}
              hint="Active & finance-verified accounts"
              icon={<ShieldCheck className="h-4 w-4 text-success" />}
              tone="text-success"
            />
            <StatTile
              label="Exceptions"
              value={formatNumber(instruction.totals.exception_count)}
              hint="Excluded — missing / unverified bank"
              icon={<AlertTriangle className="h-4 w-4 text-warning" />}
              tone="text-warning"
            />
            <StatTile
              label="Instruction ref"
              value={instruction.reference}
              hint={instruction.month_label}
              icon={<Building2 className="h-4 w-4 text-info" />}
              tone="text-info"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Payment schedule
              </span>
              <Badge variant="outline">{instruction.month_label}</Badge>
            </div>
            <ViewSwitch value={viewMode} onChange={setViewMode} />
          </div>

          {instruction.rows.length === 0 ? (
            <EmptyState
              icon={<FileSpreadsheet className="h-6 w-6" />}
              title="No bank-ready rows"
              description="Attach and verify staff bank accounts to include staff on the bank instruction."
            />
          ) : viewMode === 'table' ? (
            <div className={TableSurface}>
              <table className="w-full min-w-[1050px] text-xs">
                <thead className="bg-surface-sunken/70">
                  <tr className="border-b border-border/70 text-left font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
                    <th className="px-3 py-3">Staff name</th>
                    <th className="px-3 py-3">Dept</th>
                    <th className="px-3 py-3">Role</th>
                    <th className="px-3 py-3 text-right">Salary</th>
                    <th className="px-3 py-3 text-right">Deduction</th>
                    <th className="px-3 py-3 text-right">Bonus</th>
                    <th className="px-3 py-3 text-right">Payable</th>
                    <th className="px-3 py-3">Account name</th>
                    <th className="px-3 py-3">Account number</th>
                    <th className="px-3 py-3">Bank</th>
                  </tr>
                </thead>
                <tbody>
                  {instruction.rows.map((r) => (
                    <tr key={r.user_id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-foreground">{r.staff_name}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{r.department}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{r.role}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(r.salary)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-destructive">{formatCurrency(r.deduction)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-success">{formatCurrency(r.bonus)}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-primary">{formatCurrency(r.payable)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">{r.account_name}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-semibold">{r.account_number}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">{r.bank_name}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-primary/5 font-bold text-foreground">
                    <td className="px-3 py-3" colSpan={3}>TOTAL ({formatNumber(instruction.totals.staff_count)} staff)</td>
                    <td className="px-3 py-3 text-right font-mono">{formatCurrency(instruction.totals.salary)}</td>
                    <td className="px-3 py-3 text-right font-mono">{formatCurrency(instruction.totals.deduction)}</td>
                    <td className="px-3 py-3 text-right font-mono">{formatCurrency(instruction.totals.bonus)}</td>
                    <td className="px-3 py-3 text-right font-mono text-primary">{formatCurrency(instruction.totals.payable)}</td>
                    <td className="px-3 py-3" colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {instruction.rows.map((r) => (
                <div key={r.user_id} className={Surface}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">{r.staff_name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{r.department} · {r.role}</p>
                    </div>
                    <p className="font-mono text-sm font-bold text-primary">{formatCurrency(r.payable)}</p>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10px]">
                    <div className="rounded-lg bg-surface-sunken/60 px-2 py-1.5"><span className="text-muted-foreground">Salary</span><p className="font-mono font-semibold">{formatCurrency(r.salary)}</p></div>
                    <div className="rounded-lg bg-surface-sunken/60 px-2 py-1.5"><span className="text-muted-foreground">Deduction</span><p className="font-mono font-semibold text-destructive">{formatCurrency(r.deduction)}</p></div>
                    <div className="rounded-lg bg-surface-sunken/60 px-2 py-1.5"><span className="text-muted-foreground">Bonus</span><p className="font-mono font-semibold text-success">{formatCurrency(r.bonus)}</p></div>
                  </div>
                  <div className="mt-2 rounded-lg border border-border/60 px-2.5 py-2 text-[11px]">
                    <p className="font-semibold text-foreground">{r.account_name}</p>
                    <p className="font-mono text-muted-foreground">{r.account_number} · {r.bank_name}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {instruction.exceptions.length > 0 && (
            <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4">
              <div className="flex items-center gap-2 text-warning">
                <XCircle className="h-4 w-4" />
                <p className="text-xs font-bold uppercase tracking-wider">
                  Exceptions — {instruction.exceptions.length} staff excluded from this instruction
                </p>
              </div>
              <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {instruction.exceptions.map((e) => (
                  <div key={e.user_id} className="rounded-xl border border-warning/30 bg-card/70 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{e.staff_name}</span>
                      <span className="font-mono font-bold text-foreground">{formatCurrency(e.payable)}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">{e.department} · {e.role}</p>
                    <p className="mt-1 text-[10px] font-medium text-warning">{e.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {(exports.data?.data?.length ?? 0) > 0 && (
        <div className="rounded-2xl border border-border/70 bg-surface-elevated/60 p-4">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Recent instruction exports
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {(exports.data?.data ?? []).map((e) => (
              <Badge key={e.id} variant="outline" className="font-mono text-[10px]">
                {e.reference} · {e.row_count} staff · {formatCurrency(e.total_payable)}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <Dialog open={doc !== null} onOpenChange={(o) => !o && setDoc(null)}>
        <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
          {doc && <BankDocument doc={doc} onClose={() => setDoc(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}
