import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, ImageIcon, Plus, Printer, Unlink } from 'lucide-react'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  bankReconciliationApi,
  type BankAccount,
  type BankStatementLine,
  type BankSummary,
} from '@/lib/api/endpoints/bank-reconciliation'
import { accountingCoreApi } from '@/lib/api/endpoints/accounting-core'
import {
  bankSummaryLines,
  downloadAccountingImage,
  downloadAccountingPdf,
} from '@/features/accounting/accounting-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

type BankAction = 'line' | 'summary' | 'reconcile' | null

export function BankReconciliationPanel() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }

  const [linePage, setLinePage] = useState(1)
  const [recPage, setRecPage] = useState(1)
  const [lineAccount, setLineAccount] = useState('')
  const [lineStatus, setLineStatus] = useState('')
  const [recAccount, setRecAccount] = useState('')
  const [accountOpen, setAccountOpen] = useState(false)
  const [selected, setSelected] = useState<BankAccount | null>(null)
  const [action, setAction] = useState<BankAction>(null)
  const [accountForm, setAccountForm] = useState({ code: '', name: '', account_number: '', chart_account_id: '', opening_balance: '' })
  const [lineForm, setLineForm] = useState({ date: new Date().toISOString().slice(0, 10), description: '', reference: '', amount: '' })
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10))
  const [notes, setNotes] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['bank-reconciliation'] })

  const accounts = useQuery({ queryKey: ['bank-reconciliation', 'accounts'], queryFn: () => bankReconciliationApi.accounts() })
  const chartAccounts = useQuery({
    queryKey: ['bank-reconciliation', 'chart-accounts'],
    queryFn: () => accountingCoreApi.accounts(),
    enabled: accountOpen,
  })
  const lines = useQuery({
    queryKey: ['bank-reconciliation', 'lines', linePage, lineAccount, lineStatus],
    queryFn: () => bankReconciliationApi.statementLines({
      page: linePage, per_page: LIST_PAGE_SIZE,
      account_id: lineAccount ? Number(lineAccount) : undefined,
      status: lineStatus || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const records = useQuery({
    queryKey: ['bank-reconciliation', 'records', recPage, recAccount],
    queryFn: () => bankReconciliationApi.reconciliations({
      page: recPage, per_page: LIST_PAGE_SIZE,
      account_id: recAccount ? Number(recAccount) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const summary = useQuery({
    queryKey: ['bank-reconciliation', 'summary', selected?.id, asOf],
    queryFn: () => bankReconciliationApi.summary(selected!.id, asOf),
    enabled: action === 'summary' && !!selected,
  })

  const feedback = (message: string) => ({
    onSuccess: () => { toast.success(message); closeDialog(); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })
  const closeDialog = () => { setSelected(null); setAction(null); setNotes('') }

  const createAccount = useMutation({
    mutationFn: () => bankReconciliationApi.createAccount({
      code: accountForm.code,
      name: accountForm.name,
      account_number: accountForm.account_number || undefined,
      chart_account_id: accountForm.chart_account_id ? Number(accountForm.chart_account_id) : undefined,
      opening_balance: Number(accountForm.opening_balance) || 0,
    }),
    onSuccess: () => {
      toast.success('Bank account registered')
      setAccountOpen(false)
      setAccountForm({ code: '', name: '', account_number: '', chart_account_id: '', opening_balance: '' })
      reload()
    },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not register account'),
  })
  const addLine = useMutation({
    mutationFn: () => bankReconciliationApi.addLine(selected!.id, {
      date: lineForm.date,
      description: lineForm.description,
      reference: lineForm.reference || undefined,
      amount: Number(lineForm.amount),
    }),
    ...feedback('Statement line added'),
  })
  const match = useMutation({
    mutationFn: (line: BankStatementLine) => bankReconciliationApi.match(line.id),
    onSuccess: () => { toast.success('Line matched'); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not match line'),
  })
  const unmatch = useMutation({
    mutationFn: (line: BankStatementLine) => bankReconciliationApi.unmatch(line.id),
    onSuccess: () => { toast.success('Line unmatched'); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not unmatch line'),
  })
  const reconcile = useMutation({
    mutationFn: () => bankReconciliationApi.reconcile(selected!.id, { date: asOf, notes: notes || undefined }),
    ...feedback('Bank reconciliation recorded'),
  })
  const importCsv = useMutation({
    mutationFn: ({ accountId, file }: { accountId: number; file: File }) => bankReconciliationApi.importCsv(accountId, file),
    onSuccess: (response) => {
      const result = response.data
      toast.success(`Imported ${result.imported} line(s)${result.skipped ? `, skipped ${result.skipped}` : ''}`)
      reload()
    },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not import CSV'),
  })

  const downloadTemplate = () => {
    const csv = 'date,description,reference,amount\n2026-12-18,Customer deposit,DEP-1,1000\n2026-12-18,Bank charge,,-50\n'
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'bank-statement-template.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const exportImage = async (report: BankSummary, filename: string) => {
    try {
      await downloadAccountingImage(bankSummaryLines(report, meta), filename)
      toast.success('Report image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }
  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'bank-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .bank-print, .bank-print * { visibility: visible !important; }
        .bank-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('bank-print-style')?.remove(), 1000)
  }

  const accountList = accounts.data?.data ?? []
  const chartList = chartAccounts.data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Match statement lines to bank postings and reconcile balances.</p>
        {can('bank_reconciliation.manage') && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={downloadTemplate}><FileText className="h-4 w-4" /> Template</Button>
            <Button variant="outline" size="sm" loading={importCsv.isPending} onClick={() => fileInput.current?.click()}><FileText className="h-4 w-4" /> Import CSV</Button>
            <Button size="sm" onClick={() => setAccountOpen(true)}><Plus className="h-4 w-4" /> Register account</Button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                const accountId = accountList.find((account) => account.status === 'active')?.id
                if (file && accountId) importCsv.mutate({ accountId, file })
                event.target.value = ''
              }}
            />
          </div>
        )}
      </div>
      {can('bank_reconciliation.manage') && (
        <p className="text-xs text-muted-foreground">CSV columns: date, description, reference, amount. Money in is positive, money out is negative. Import targets the first active account; use Add line on a specific account otherwise.</p>
      )}

      <Tabs defaultValue="accounts">
        <div className="visible-x-scrollbar overflow-x-auto">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="accounts">Accounts</TabsTrigger>
            <TabsTrigger value="lines">Statement Lines</TabsTrigger>
            <TabsTrigger value="records">Reconciliations</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="accounts" className="space-y-3">
          {accounts.isLoading && <LoadingState rows={4} />}
          {accounts.isError && <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />}
          {!accounts.isLoading && accountList.length === 0 && (
            <EmptyState title="No bank accounts" description="Register an account to start reconciling." icon={<FileText className="h-6 w-6" />} />
          )}
          <CardList>
            {accountList.map((account) => (
              <ListCard
                key={account.id}
                title={`${account.code} · ${account.name}`}
                subtitle={account.account_number ?? account.chart_account_code ?? 'Bank account'}
                meta={<StatusBadge status={account.status} />}
                fields={[
                  { label: 'System', value: formatCurrency(account.system_balance ?? 0), mono: true },
                  { label: 'Statement', value: formatCurrency(account.statement_balance ?? 0), mono: true },
                  { label: 'Variance', value: formatCurrency((account.statement_balance ?? 0) - (account.system_balance ?? 0)), mono: true },
                ]}
                actions={can('bank_reconciliation.manage') && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('line'); setLineForm({ ...lineForm, description: '' }) }}>Add line</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('summary') }}>Summary</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('reconcile'); setNotes('') }}>Reconcile</Button>
                  </div>
                )}
              />
            ))}
          </CardList>
        </TabsContent>

        <TabsContent value="lines" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Account</Label>
              <select value={lineAccount} onChange={(e) => { setLineAccount(e.target.value); setLinePage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All accounts</option>
                {accountList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Status</Label>
              <select value={lineStatus} onChange={(e) => { setLineStatus(e.target.value); setLinePage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All</option>
                <option value="unmatched">Unmatched</option>
                <option value="matched">Matched</option>
              </select>
            </div>
          </div>
          {lines.isLoading && <LoadingState rows={4} />}
          {lines.isError && <ErrorState error={lines.error} onRetry={() => lines.refetch()} />}
          <CardList>
            {(lines.data?.data ?? []).map((line) => (
              <ListCard
                key={line.id}
                title={line.description}
                subtitle={`${line.account_code ?? ''} · ${formatDate(line.date)}${line.reference ? ` · ${line.reference}` : ''}`}
                meta={<Badge variant={line.status === 'matched' ? 'success' : 'outline'}>{line.status}</Badge>}
                fields={[
                  { label: 'Amount', value: formatCurrency(line.amount), mono: true },
                  { label: 'Matched', value: line.matched_reference ?? '—' },
                ]}
                actions={can('bank_reconciliation.manage') && (
                  line.status === 'matched'
                    ? <Button variant="ghost" size="sm" loading={unmatch.isPending} onClick={() => unmatch.mutate(line)}><Unlink className="h-3.5 w-3.5" /> Unmatch</Button>
                    : <Button variant="ghost" size="sm" loading={match.isPending} onClick={() => match.mutate(line)}><Check className="h-3.5 w-3.5" /> Match</Button>
                )}
              />
            ))}
          </CardList>
          <Pagination page={linePage} lastPage={lines.data?.meta?.last_page ?? 1} total={lines.data?.meta?.total} totalLabel="lines" isFetching={lines.isFetching} onPageChange={setLinePage} />
        </TabsContent>

        <TabsContent value="records" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Account</Label>
              <select value={recAccount} onChange={(e) => { setRecAccount(e.target.value); setRecPage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All accounts</option>
                {accountList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
          </div>
          {records.isLoading && <LoadingState rows={4} />}
          {records.isError && <ErrorState error={records.error} onRetry={() => records.refetch()} />}
          <CardList>
            {(records.data?.data ?? []).map((record) => (
              <ListCard
                key={record.id}
                title={`${record.account_code ?? ''} · ${formatDate(record.date)}`}
                subtitle={record.notes ?? `Reconciled by ${record.reconciled_by_name ?? 'system'}`}
                meta={<span className={cn('font-mono text-sm font-bold', Math.abs(record.variance) <= 0.01 ? 'text-success' : 'text-destructive')}>{formatCurrency(record.variance)}</span>}
                fields={[
                  { label: 'System', value: formatCurrency(record.system_balance), mono: true },
                  { label: 'Statement', value: formatCurrency(record.statement_balance), mono: true },
                  { label: 'Matched / outstanding', value: `${record.matched_count} / ${record.unmatched_count}`, mono: true },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={recPage} lastPage={records.data?.meta?.last_page ?? 1} total={records.data?.meta?.total} totalLabel="reconciliations" isFetching={records.isFetching} onPageChange={setRecPage} />
        </TabsContent>
      </Tabs>

      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Register bank account</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Code</Label><Input value={accountForm.code} onChange={(e) => setAccountForm({ ...accountForm, code: e.target.value })} placeholder="BANK-MAIN" /></div>
              <div className="grid gap-1.5"><Label>Name</Label><Input value={accountForm.name} onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Account number</Label><Input value={accountForm.account_number} onChange={(e) => setAccountForm({ ...accountForm, account_number: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Opening balance</Label><Input type="number" step="0.01" value={accountForm.opening_balance} onChange={(e) => setAccountForm({ ...accountForm, opening_balance: e.target.value })} /></div>
            </div>
            <div className="grid gap-1.5">
              <Label>Chart of accounts account</Label>
              <select value={accountForm.chart_account_id} onChange={(e) => setAccountForm({ ...accountForm, chart_account_id: e.target.value })} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Default (1200 Bank)</option>
                {chartList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAccountOpen(false)}>Cancel</Button>
            <Button loading={createAccount.isPending} disabled={!accountForm.code || !accountForm.name} onClick={() => createAccount.mutate()}>Register</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null && action === 'line'} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add statement line · {selected?.code}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">Money in is positive, money out is negative.</p>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Date</Label><Input type="date" value={lineForm.date} onChange={(e) => setLineForm({ ...lineForm, date: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Amount</Label><Input type="number" step="0.01" value={lineForm.amount} onChange={(e) => setLineForm({ ...lineForm, amount: e.target.value })} placeholder="1000 or -50" /></div>
            </div>
            <div className="grid gap-1.5"><Label>Description</Label><Input value={lineForm.description} onChange={(e) => setLineForm({ ...lineForm, description: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label>Reference</Label><Input value={lineForm.reference} onChange={(e) => setLineForm({ ...lineForm, reference: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            <Button loading={addLine.isPending} disabled={!lineForm.description || !lineForm.amount} onClick={() => addLine.mutate()}>Add line</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null && action === 'reconcile'} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reconcile · {selected?.code}</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label>As of</Label><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></div>
            <div className="grid gap-1.5"><Label>Notes</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Bank charge pending" /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            <Button loading={reconcile.isPending} onClick={() => reconcile.mutate()}>Reconcile</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null && action === 'summary'} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{selected?.code} · {selected?.name} reconciliation</DialogTitle></DialogHeader>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">As of</Label><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-9 w-40" /></div>
            {summary.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(bankSummaryLines(summary.data!.data, meta), `bank-reconciliation-${selected?.code}`)}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(summary.data!.data, `bank-reconciliation-${selected?.code}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {summary.isLoading && <LoadingState rows={4} />}
          {summary.data?.data && (
            <div className="bank-print space-y-3">
              <Card>
                <CardContent className="px-0 pt-4">
                  <Table>
                    <TableHeader>
                      <TableRow><TableHead>Date</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead></TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.data.data.unmatched_lines.length === 0 && (
                        <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">No outstanding items</TableCell></TableRow>
                      )}
                      {summary.data.data.unmatched_lines.map((line) => (
                        <TableRow key={line.id}>
                          <TableCell className="font-mono text-xs">{formatDate(line.date)}</TableCell>
                          <TableCell>{line.description}</TableCell>
                          <TableCell className={cn('text-right font-mono', line.amount > 0 ? 'text-success' : 'text-destructive')}>{formatCurrency(line.amount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="flex flex-wrap justify-end gap-6 border-t border-border px-4 py-3 font-mono text-sm font-bold">
                    <span>System: {formatCurrency(summary.data.data.system_balance)}</span>
                    <span>Statement: {formatCurrency(summary.data.data.statement_balance)}</span>
                    <span className={Math.abs(summary.data.data.variance) <= 0.01 ? 'text-success' : 'text-destructive'}>Variance: {formatCurrency(summary.data.data.variance)}</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={closeDialog}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
