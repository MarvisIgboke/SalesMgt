import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, ImageIcon, Lock, Plus, Printer, Unlock, X } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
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
  accountingCoreApi,
  type Account,
  type AccountingPeriod,
  type AccountingPeriodCheck,
  type AccountingPeriodEvent,
  type BalanceSheetLine,
  type JournalEntry,
} from '@/lib/api/endpoints/accounting-core'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { BarChart, ChartCard, PieChart, type ChartDatum } from '@/components/charts/charts'
import { PettyCashPanel } from '@/pages/petty-cash/petty-cash-page'
import { BankReconciliationPanel } from '@/pages/accounting/bank-reconciliation-panel'
import { BudgetPanel } from '@/pages/accounting/budget-panel'
import { FixedAssetsPanel } from '@/pages/accounting/fixed-assets-panel'
import { ReportPackPanel } from '@/pages/accounting/report-pack-panel'
import { AccountingDashboardPanel } from '@/pages/accounting/dashboard-panel'
import {
  accountLedgerLines,
  balanceSheetLines,
  downloadAccountingImage,
  downloadAccountingPdf,
  generalLedgerLines,
  journalEntryLines,
  profitAndLossLines,
  trialBalanceLines,
} from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

type LineInput = { account_id: string; debit: string; credit: string; description: string }

export function JournalPage() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }

  const [entryPage, setEntryPage] = useState(1)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [tbFrom, setTbFrom] = useState('')
  const [tbTo, setTbTo] = useState('')
  const [journalOpen, setJournalOpen] = useState(false)
  const [detail, setDetail] = useState<JournalEntry | null>(null)
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<LineInput[]>([
    { account_id: '', debit: '', credit: '', description: '' },
    { account_id: '', debit: '', credit: '', description: '' },
  ])
  const [ledgerAccount, setLedgerAccount] = useState<Account | null>(null)
  const [asOf, setAsOf] = useState('')
  const [plFrom, setPlFrom] = useState('')
  const [plTo, setPlTo] = useState('')
  const [glFrom, setGlFrom] = useState('')
  const [glTo, setGlTo] = useState('')
  const [selectedPeriod, setSelectedPeriod] = useState<AccountingPeriod | null>(null)
  const [closeNotes, setCloseNotes] = useState('')
  const [reopenReason, setReopenReason] = useState('')

  const accounts = useQuery({ queryKey: ['accounting', 'accounts'], queryFn: () => accountingCoreApi.accounts() })
  const entries = useQuery({
    queryKey: ['accounting', 'journal', entryPage, from, to],
    queryFn: () => accountingCoreApi.entries({ page: entryPage, per_page: LIST_PAGE_SIZE, from: from || undefined, to: to || undefined }),
    placeholderData: (prev) => prev,
  })
  const trial = useQuery({
    queryKey: ['accounting', 'trial-balance', tbFrom, tbTo],
    queryFn: () => accountingCoreApi.trialBalance({ from: tbFrom || undefined, to: tbTo || undefined }),
  })
  const ledger = useQuery({
    queryKey: ['accounting', 'account-ledger', ledgerAccount?.id],
    queryFn: () => accountingCoreApi.accountLedger(ledgerAccount!.id),
    enabled: !!ledgerAccount,
  })
  const balance = useQuery({
    queryKey: ['accounting', 'balance-sheet', asOf],
    queryFn: () => accountingCoreApi.balanceSheet({ as_of: asOf || undefined }),
  })
  const periods = useQuery({
    queryKey: ['accounting', 'periods'],
    queryFn: () => accountingCoreApi.periods(),
  })
  const profit = useQuery({
    queryKey: ['accounting', 'profit-and-loss', plFrom, plTo],
    queryFn: () => accountingCoreApi.profitAndLoss({ from: plFrom || undefined, to: plTo || undefined }),
  })
  const general = useQuery({
    queryKey: ['accounting', 'general-ledger', glFrom, glTo],
    queryFn: () => accountingCoreApi.generalLedger({ from: glFrom || undefined, to: glTo || undefined }),
  })
  const checks = useQuery({
    queryKey: ['accounting', 'period-checks', selectedPeriod?.period],
    queryFn: () => accountingCoreApi.checklist(selectedPeriod!.period),
    enabled: !!selectedPeriod,
  })
  const events = useQuery({
    queryKey: ['accounting', 'period-events', selectedPeriod?.period],
    queryFn: () => accountingCoreApi.events(selectedPeriod!.period),
    enabled: !!selectedPeriod,
  })

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['accounting'] })

  const post = useMutation({
    mutationFn: () => accountingCoreApi.post({
      entry_date: entryDate,
      description: description || undefined,
      lines: lines.map((line) => ({
        account_id: Number(line.account_id),
        debit: Number(line.debit) || 0,
        credit: Number(line.credit) || 0,
        description: line.description || undefined,
      })),
    }),
    onSuccess: () => {
      toast.success('Journal posted')
      setJournalOpen(false)
      setDescription('')
      setLines([
        { account_id: '', debit: '', credit: '', description: '' },
        { account_id: '', debit: '', credit: '', description: '' },
      ])
      reload()
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not post journal'),
  })
  const reverse = useMutation({
    mutationFn: (id: number) => accountingCoreApi.reverse(id),
    onSuccess: () => { toast.success('Journal reversed'); setDetail(null); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reverse journal'),
  })
  const closePeriod = useMutation({
    mutationFn: ({ period, notes }: { period: string; notes?: string }) => accountingCoreApi.closePeriod(period, notes),
    onSuccess: () => { toast.success('Period closed'); setSelectedPeriod(null); setCloseNotes(''); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not close period'),
  })
  const reopenPeriod = useMutation({
    mutationFn: ({ period, reason }: { period: string; reason?: string }) => accountingCoreApi.reopenPeriod(period, reason),
    onSuccess: () => { toast.success('Period reopened'); setSelectedPeriod(null); setReopenReason(''); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reopen period'),
  })
  const completeCheck = useMutation({
    mutationFn: (check: AccountingPeriodCheck) => accountingCoreApi.completeCheck(selectedPeriod!.period, check.code),
    onSuccess: () => { toast.success('Check completed'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not complete check'),
  })
  const reopenCheck = useMutation({
    mutationFn: (check: AccountingPeriodCheck) => accountingCoreApi.reopenCheck(selectedPeriod!.period, check.code),
    onSuccess: () => { toast.success('Check reopened'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not reopen check'),
  })
  const completeAll = useMutation({
    mutationFn: () => accountingCoreApi.completeAllChecks(selectedPeriod!.period),
    onSuccess: () => { toast.success('All checks completed'); reload() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not complete checks'),
  })

  const openDetail = async (id: number) => {
    try {
      const res = await accountingCoreApi.get(id)
      setDetail(res.data)
    } catch {
      toast.error('Could not load journal')
    }
  }

  const printReport = () => {
    const style = document.createElement('style')
    style.id = 'accounting-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .accounting-print, .accounting-print * { visibility: visible !important; }
        .accounting-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('accounting-print-style')?.remove(), 1000)
  }

  const exportImage = async (lines: string[], filename: string) => {
    try {
      await downloadAccountingImage(lines, filename)
      toast.success('Report image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }

  const debitTotal = lines.reduce((sum, line) => sum + (Number(line.debit) || 0), 0)
  const creditTotal = lines.reduce((sum, line) => sum + (Number(line.credit) || 0), 0)
  const balanced = Math.abs(debitTotal - creditTotal) <= 0.01

  const accountList = accounts.data?.data ?? []
  const grouped = ['asset', 'liability', 'equity', 'income', 'expense'].map((type) => ({
    type,
    items: accountList.filter((account) => account.type === type),
  }))

  const assetMix: ChartDatum[] = (balance.data?.data.assets ?? []).map((row) => ({
    label: `${row.code} ${row.name}`,
    value: Math.max(0, row.balance),
  }))
  const incomeBars: ChartDatum[] = (profit.data?.data.income ?? []).map((row) => ({
    label: row.code,
    value: row.balance,
    color: 'hsl(var(--primary))',
  }))
  const expenseBars: ChartDatum[] = (profit.data?.data.expenses ?? []).map((row) => ({
    label: row.code,
    value: row.balance,
    color: 'hsl(var(--destructive))',
  }))

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Accounting Core" description="Chart of accounts, double-entry journal, financial statements, period close and petty cash.">
        {can('journal.post') && (
          <Button size="sm" onClick={() => setJournalOpen(true)}><Plus className="h-4 w-4" /> New journal</Button>
        )}
      </PageHeader>

      <Tabs defaultValue="accounts">
        <div className="visible-x-scrollbar overflow-x-auto">
          <TabsList className="w-max min-w-full justify-start">
            {can('journal.view') && <TabsTrigger value="dashboard">Dashboard</TabsTrigger>}
            <TabsTrigger value="accounts">Chart of Accounts</TabsTrigger>
            <TabsTrigger value="journal">Journal</TabsTrigger>
            <TabsTrigger value="trial">Trial Balance</TabsTrigger>
            <TabsTrigger value="balance">Balance Sheet</TabsTrigger>
            <TabsTrigger value="profit">Profit &amp; Loss</TabsTrigger>
            <TabsTrigger value="ledger">General Ledger</TabsTrigger>
            <TabsTrigger value="periods">Periods</TabsTrigger>
            {can('petty_cash.view') && <TabsTrigger value="petty">Petty Cash</TabsTrigger>}
            {can('bank_reconciliation.view') && <TabsTrigger value="bank">Bank Reconciliation</TabsTrigger>}
            {can('budget.view') && <TabsTrigger value="budget">Budget vs Actual</TabsTrigger>}
            {can('fixed_assets.view') && <TabsTrigger value="assets">Fixed Assets</TabsTrigger>}
            <TabsTrigger value="pack">Report Pack</TabsTrigger>
          </TabsList>
        </div>

        {can('journal.view') && (
          <TabsContent value="dashboard">
            <AccountingDashboardPanel />
          </TabsContent>
        )}

        <TabsContent value="accounts" className="space-y-4">
          {accounts.isLoading && <LoadingState rows={4} />}
          {accounts.isError && <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />}
          {grouped.map((group) => (
            <section key={group.type} className="space-y-2">
              <h2 className="px-1 text-sm font-semibold uppercase tracking-wider text-muted-foreground">{group.type}</h2>
              <CardList>
                {group.items.map((account) => (
                  <ListCard
                    key={account.id}
                    title={`${account.code} · ${account.name}`}
                    subtitle={account.parent_name ?? 'Top-level account'}
                    meta={account.is_system ? <Badge variant="secondary">System</Badge> : <Badge variant="outline">Custom</Badge>}
                    fields={[{ label: 'Status', value: account.is_active ? 'Active' : 'Inactive' }]}
                    actions={
                      <Button variant="ghost" size="sm" onClick={() => setLedgerAccount(account)}>Account ledger</Button>
                    }
                  />
                ))}
              </CardList>
            </section>
          ))}
        </TabsContent>

        <TabsContent value="journal" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setEntryPage(1) }} className="h-9 w-36" /></div>
            <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setEntryPage(1) }} className="h-9 w-36" /></div>
          </div>
          {entries.isLoading && <LoadingState rows={4} />}
          {entries.isError && <ErrorState error={entries.error} onRetry={() => entries.refetch()} />}
          {!entries.isLoading && (entries.data?.data ?? []).length === 0 && (
            <EmptyState title="No journals" description="Post a balanced journal to begin." icon={<FileText className="h-6 w-6" />} />
          )}
          <CardList>
            {(entries.data?.data ?? []).map((entry) => (
              <ListCard
                key={entry.id}
                title={<button type="button" className="text-left hover:text-primary hover:underline" onClick={() => void openDetail(entry.id)}>{entry.reference}</button>}
                subtitle={entry.description ?? formatDate(entry.entry_date)}
                meta={<StatusBadge status={entry.status} />}
                fields={[
                  { label: 'Date', value: formatDate(entry.entry_date) },
                  { label: 'Debit', value: formatCurrency(entry.total_debit), mono: true },
                  { label: 'Credit', value: formatCurrency(entry.total_credit), mono: true },
                  { label: 'Lines', value: String(entry.lines?.length ?? 0), mono: true },
                ]}
                actions={<Button variant="ghost" size="sm" onClick={() => void openDetail(entry.id)}>View</Button>}
              />
            ))}
          </CardList>
          <Pagination page={entryPage} lastPage={entries.data?.meta?.last_page ?? 1} total={entries.data?.meta?.total} totalLabel="entries" isFetching={entries.isFetching} onPageChange={setEntryPage} />
        </TabsContent>

        <TabsContent value="trial" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={tbFrom} onChange={(e) => setTbFrom(e.target.value)} className="h-9 w-36" /></div>
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={tbTo} onChange={(e) => setTbTo(e.target.value)} className="h-9 w-36" /></div>
              {trial.data?.data && (
                <Badge variant={trial.data.data.balanced ? 'success' : 'destructive'} className="mb-1 gap-1">
                  {trial.data.data.balanced ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                  {trial.data.data.balanced ? 'Balanced' : 'Out of balance'}
                </Badge>
              )}
            </div>
            {trial.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(trialBalanceLines(trial.data!.data, meta), 'trial-balance')}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(trialBalanceLines(trial.data!.data, meta), 'trial-balance')}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {trial.isLoading && <LoadingState rows={5} />}
          {trial.isError && <ErrorState error={trial.error} onRetry={() => trial.refetch()} />}
          <div className="accounting-print space-y-3">
            <h2 className="text-lg font-bold">Trial Balance</h2>
            <Card>
              <CardContent className="px-0 pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead><TableHead>Account</TableHead><TableHead>Type</TableHead>
                    <TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(trial.data?.data.rows ?? []).map((row) => (
                    <TableRow key={row.account_id}>
                      <TableCell className="font-mono text-xs">{row.code}</TableCell>
                      <TableCell className="font-medium">{row.account}</TableCell>
                      <TableCell className="capitalize">{row.type}</TableCell>
                      <TableCell className="text-right font-mono">{row.debit > 0 ? formatCurrency(row.debit) : '—'}</TableCell>
                      <TableCell className="text-right font-mono">{row.credit > 0 ? formatCurrency(row.credit) : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="flex justify-end gap-8 border-t border-border px-4 py-3 font-mono text-sm font-bold">
                <span>Total Debit: {formatCurrency(trial.data?.data.total_debit ?? 0)}</span>
                <span>Total Credit: {formatCurrency(trial.data?.data.total_credit ?? 0)}</span>
              </div>
            </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="balance" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">As of</Label><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className="h-9 w-40" /></div>
              {balance.data?.data && (
                <Badge variant={balance.data.data.balanced ? 'success' : 'destructive'} className="mb-1 gap-1">
                  {balance.data.data.balanced ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                  {balance.data.data.balanced ? 'Balanced' : 'Out of balance'}
                </Badge>
              )}
            </div>
            {balance.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(balanceSheetLines(balance.data!.data, meta), 'balance-sheet')}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(balanceSheetLines(balance.data!.data, meta), 'balance-sheet')}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {balance.isLoading && <LoadingState rows={5} />}
          {balance.isError && <ErrorState error={balance.error} onRetry={() => balance.refetch()} />}
          {balance.data?.data && (
            <div className="accounting-print space-y-3">
              <h2 className="text-lg font-bold">Balance Sheet</h2>
              <div className="grid gap-3 lg:grid-cols-2">
                <BalanceLines title="Assets" lines={balance.data.data.assets} total={balance.data.data.total_assets} />
                <div className="space-y-3">
                  <BalanceLines title="Liabilities" lines={balance.data.data.liabilities} total={balance.data.data.total_liabilities} />
                  <BalanceLines title="Equity" lines={balance.data.data.equity} total={balance.data.data.total_equity} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="Net income" value={formatCurrency(balance.data.data.net_income)} />
                <StatCard label="Retained earnings" value={formatCurrency(balance.data.data.retained_earnings)} />
                <StatCard label="Total assets" value={formatCurrency(balance.data.data.total_assets)} />
              </div>
            </div>
          )}
          {assetMix.length > 0 && (
            <ChartCard title="Asset composition" subtitle="Balance by account">
              <PieChart data={assetMix} />
            </ChartCard>
          )}
        </TabsContent>

        <TabsContent value="profit" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={plFrom} onChange={(e) => setPlFrom(e.target.value)} className="h-9 w-36" /></div>
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={plTo} onChange={(e) => setPlTo(e.target.value)} className="h-9 w-36" /></div>
            </div>
            {profit.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(profitAndLossLines(profit.data!.data, meta), 'profit-and-loss')}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(profitAndLossLines(profit.data!.data, meta), 'profit-and-loss')}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {profit.isLoading && <LoadingState rows={5} />}
          {profit.isError && <ErrorState error={profit.error} onRetry={() => profit.refetch()} />}
          {profit.data?.data && (
            <div className="accounting-print space-y-3">
              <h2 className="text-lg font-bold">Profit &amp; Loss Statement</h2>
              <div className="grid gap-3 lg:grid-cols-2">
                <BalanceLines title="Income" lines={profit.data.data.income} total={profit.data.data.total_income} />
                <BalanceLines title="Expenses" lines={profit.data.data.expenses} total={profit.data.data.total_expenses} />
              </div>
              <div className="flex justify-end">
                <StatCard label="Net income" value={formatCurrency(profit.data.data.net_income)} />
              </div>
            </div>
          )}
          {(incomeBars.length > 0 || expenseBars.length > 0) && (
            <div className="grid gap-3 lg:grid-cols-2">
              <ChartCard title="Income by account" action={<Badge variant="success">Income</Badge>}>
                <BarChart data={incomeBars} formatValue={formatCurrency} />
              </ChartCard>
              <ChartCard title="Expenses by account" action={<Badge variant="destructive">Expenses</Badge>}>
                <BarChart data={expenseBars} formatValue={formatCurrency} />
              </ChartCard>
            </div>
          )}
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={glFrom} onChange={(e) => setGlFrom(e.target.value)} className="h-9 w-36" /></div>
              <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={glTo} onChange={(e) => setGlTo(e.target.value)} className="h-9 w-36" /></div>
            </div>
            {general.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(generalLedgerLines(general.data!.data, meta), 'general-ledger')}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(generalLedgerLines(general.data!.data, meta), 'general-ledger')}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {general.isLoading && <LoadingState rows={5} />}
          {general.isError && <ErrorState error={general.error} onRetry={() => general.refetch()} />}
          {general.data?.data && (
            <div className="accounting-print space-y-3">
              <h2 className="text-lg font-bold">General Ledger</h2>
              {general.data.data.accounts.length === 0 && (
                <p className="text-sm text-muted-foreground">No ledger activity for this period.</p>
              )}
              {general.data.data.accounts.map((account) => (
                <Card key={account.account_id}>
                  <CardContent className="px-0 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3">
                      <h3 className="font-semibold">{account.code} · {account.name}</h3>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span className="font-mono">{formatCurrency(account.total_debit)} Dr</span>
                        <span className="font-mono">{formatCurrency(account.total_credit)} Cr</span>
                        <span className="font-mono font-bold text-foreground">{formatCurrency(account.closing_balance)}</span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setLedgerAccount({
                            id: account.account_id,
                            code: account.code,
                            name: account.name,
                            type: account.type as Account['type'],
                            parent_id: null,
                            is_active: true,
                            is_system: false,
                          })}
                        >
                          Details
                        </Button>
                      </div>
                    </div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Date</TableHead><TableHead>Reference</TableHead><TableHead>Description</TableHead>
                          <TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead><TableHead className="text-right">Balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {account.rows.map((row) => (
                          <TableRow key={row.id}>
                            <TableCell className="font-mono text-xs">{formatDate(row.date)}</TableCell>
                            <TableCell className="font-mono text-xs">{row.reference}</TableCell>
                            <TableCell>{row.description ?? '—'}</TableCell>
                            <TableCell className="text-right font-mono">{row.debit > 0 ? formatCurrency(row.debit) : '—'}</TableCell>
                            <TableCell className="text-right font-mono">{row.credit > 0 ? formatCurrency(row.credit) : '—'}</TableCell>
                            <TableCell className="text-right font-mono font-bold">{formatCurrency(row.balance)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="periods" className="space-y-3">
          {periods.isLoading && <LoadingState rows={5} />}
          {periods.isError && <ErrorState error={periods.error} onRetry={() => periods.refetch()} />}
          <CardList>
            {(periods.data?.data ?? []).map((period) => (
              <ListCard
                key={period.period}
                title={period.label}
                subtitle={period.notes ?? (period.status === 'closed' ? `Closed by ${period.closed_by_name ?? 'system'}` : 'Open for posting')}
                meta={<Badge variant={period.status === 'closed' ? 'destructive' : 'success'}>{period.status}</Badge>}
                actions={
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => { setSelectedPeriod(period); setCloseNotes(''); setReopenReason('') }}>Manage</Button>
                    {can('journal.close') && (
                      period.status === 'closed'
                        ? <Button variant="ghost" size="sm" onClick={() => setSelectedPeriod(period)}><Unlock className="h-3.5 w-3.5" /> Reopen</Button>
                        : <Button variant="ghost" size="sm" onClick={() => setSelectedPeriod(period)}><Lock className="h-3.5 w-3.5" /> Close</Button>
                    )}
                  </div>
                }
              />
            ))}
          </CardList>
        </TabsContent>

        {can('petty_cash.view') && (
          <TabsContent value="petty">
            <PettyCashPanel />
          </TabsContent>
        )}
        {can('bank_reconciliation.view') && (
          <TabsContent value="bank">
            <BankReconciliationPanel />
          </TabsContent>
        )}
        {can('budget.view') && (
          <TabsContent value="budget">
            <BudgetPanel />
          </TabsContent>
        )}
        {can('fixed_assets.view') && (
          <TabsContent value="assets">
            <FixedAssetsPanel />
          </TabsContent>
        )}
        <TabsContent value="pack">
          <ReportPackPanel />
        </TabsContent>
      </Tabs>

      <Dialog open={journalOpen} onOpenChange={setJournalOpen}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Post a journal</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Date</Label><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></div>
              <div className="grid gap-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Cash sale" /></div>
            </div>
            <div className="space-y-2">
              {lines.map((line, index) => (
                <div key={index} className="grid grid-cols-[1fr_110px_110px] gap-2">
                  <select value={line.account_id} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, account_id: e.target.value } : l))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                    <option value="">Select account</option>
                    {accountList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
                  </select>
                  <Input type="number" min="0" step="0.01" placeholder="Debit" value={line.debit} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, debit: e.target.value, credit: '' } : l))} />
                  <Input type="number" min="0" step="0.01" placeholder="Credit" value={line.credit} onChange={(e) => setLines((prev) => prev.map((l, i) => i === index ? { ...l, credit: e.target.value, debit: '' } : l))} />
                </div>
              ))}
              <Button variant="ghost" size="sm" onClick={() => setLines((prev) => [...prev, { account_id: '', debit: '', credit: '', description: '' }])}>
                <Plus className="h-3.5 w-3.5" /> Add line
              </Button>
            </div>
            <div className={cn('flex justify-end gap-8 rounded-lg border p-3 font-mono text-sm', balanced ? 'border-success/30 bg-success/5 text-success' : 'border-destructive/30 bg-destructive/5 text-destructive')}>
              <span>Debit {formatCurrency(debitTotal)}</span>
              <span>Credit {formatCurrency(creditTotal)}</span>
              <span>{balanced ? 'Balanced' : 'Not balanced'}</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setJournalOpen(false)}>Cancel</Button>
            <Button loading={post.isPending} disabled={!balanced || lines.some((line) => !line.account_id)} onClick={() => post.mutate()}>Post journal</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={detail !== null} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>{detail?.reference ?? 'Journal'}</DialogTitle></DialogHeader>
          {detail && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs text-muted-foreground">{formatDateTime(detail.created_at ?? '')} · {formatNumber(detail.total_debit)} debit / {formatNumber(detail.total_credit)} credit</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                  <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(journalEntryLines(detail, meta), detail.reference)}><FileText className="h-4 w-4" /> PDF</Button>
                  <Button variant="outline" size="sm" onClick={() => void exportImage(journalEntryLines(detail, meta), detail.reference)}><ImageIcon className="h-4 w-4" /> Image</Button>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">{detail.description ?? 'No description'}</p>
              <div className="accounting-print">
                <CardList className="gap-2">
                  {(detail.lines ?? []).map((line) => (
                    <ListCard
                      key={line.id}
                      title={`${line.account_code} · ${line.account_name}`}
                      subtitle={line.account_type ?? 'Account'}
                      meta={<span className="font-mono text-sm font-bold">{line.debit > 0 ? `Dr ${formatCurrency(line.debit)}` : `Cr ${formatCurrency(line.credit)}`}</span>}
                    />
                  ))}
                </CardList>
              </div>
              {detail.status === 'posted' && can('journal.reverse') && (
                <Button variant="destructive" size="sm" loading={reverse.isPending} onClick={() => reverse.mutate(detail.id)}>Reverse journal</Button>
              )}
            </>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setDetail(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={ledgerAccount !== null} onOpenChange={(open) => !open && setLedgerAccount(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{ledgerAccount?.code} · {ledgerAccount?.name} ledger</DialogTitle></DialogHeader>
          {ledger.isLoading && <LoadingState rows={3} />}
          {ledger.data?.data && (
            <>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="outline" size="sm" onClick={printReport}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(accountLedgerLines(ledger.data!.data, meta), `account-ledger-${ledgerAccount?.code}`)}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(accountLedgerLines(ledger.data!.data, meta), `account-ledger-${ledgerAccount?.code}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
              <div className="accounting-print">
                <CardList className="gap-2">
                  {ledger.data.data.rows.length === 0 ? <p className="text-sm text-muted-foreground">No postings yet.</p> : ledger.data.data.rows.map((row) => (
                    <ListCard
                      key={row.id}
                      title={row.reference}
                      subtitle={`${formatDate(row.date)} · ${row.description ?? ''}`}
                      meta={<span className="font-mono text-sm font-bold">{formatCurrency(row.balance)}</span>}
                      fields={[
                        { label: 'Debit', value: row.debit > 0 ? formatCurrency(row.debit) : '—', mono: true },
                        { label: 'Credit', value: row.credit > 0 ? formatCurrency(row.credit) : '—', mono: true },
                      ]}
                    />
                  ))}
                </CardList>
                <p className="text-right font-mono text-sm font-bold">Closing: {formatCurrency(ledger.data.data.closing_balance)}</p>
              </div>
            </>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setLedgerAccount(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selectedPeriod !== null} onOpenChange={(open) => !open && setSelectedPeriod(null)}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              {selectedPeriod?.label}
              {selectedPeriod && <Badge variant={selectedPeriod.status === 'closed' ? 'destructive' : 'success'}>{selectedPeriod.status}</Badge>}
            </DialogTitle>
          </DialogHeader>

          {selectedPeriod?.snapshot && (
            <div className="space-y-2 rounded-2xl border border-border bg-surface-elevated p-3.5">
              <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Reconciliation snapshot · through {formatDate(selectedPeriod.snapshot.through)}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <StatCard label="Debit" value={formatCurrency(selectedPeriod.snapshot.total_debit)} />
                <StatCard label="Credit" value={formatCurrency(selectedPeriod.snapshot.total_credit)} />
                <StatCard label="Assets" value={formatCurrency(selectedPeriod.snapshot.total_assets)} />
                <StatCard label="Entries" value={formatNumber(selectedPeriod.snapshot.journal_entries)} />
              </div>
              <p className="font-mono text-[10px] text-muted-foreground">
                Trial balance {selectedPeriod.snapshot.trial_balance_balanced ? 'balanced' : 'out of balance'} · Balance sheet {selectedPeriod.snapshot.balance_sheet_balanced ? 'balanced' : 'out of balance'}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Close checklist</h3>
              {can('journal.close') && selectedPeriod?.status === 'open' && (
                <Button variant="ghost" size="sm" loading={completeAll.isPending} onClick={() => completeAll.mutate()}>Complete all</Button>
              )}
            </div>
            {checks.isLoading && <LoadingState rows={3} />}
            <CardList className="gap-2">
              {(checks.data?.data ?? []).map((check: AccountingPeriodCheck) => (
                <ListCard
                  key={check.code}
                  title={check.title}
                  subtitle={check.description ?? undefined}
                  meta={<StatusBadge status={check.status} />}
                  fields={[
                    { label: 'Completed by', value: check.completed_by_name ?? '—' },
                    ...(check.requires_bank_reconciliation
                      ? [{
                          label: 'Bank reconciliation',
                          value: check.bank_reconciliation_satisfied ? 'Reconciled' : 'Required before close',
                        }]
                      : []),
                  ]}
                  actions={can('journal.close') && selectedPeriod?.status === 'open' && (
                    check.status === 'completed'
                      ? <Button variant="ghost" size="sm" loading={reopenCheck.isPending} onClick={() => reopenCheck.mutate(check)}>Undo</Button>
                      : <Button variant="ghost" size="sm" loading={completeCheck.isPending} onClick={() => completeCheck.mutate(check)}>Complete</Button>
                  )}
                />
              ))}
            </CardList>
          </div>

          {can('journal.close') && selectedPeriod && (
            <div className="space-y-2 rounded-2xl border border-border p-3.5">
              {selectedPeriod.status === 'open' ? (
                <>
                  <Input value={closeNotes} onChange={(e) => setCloseNotes(e.target.value)} placeholder="Close notes (optional)" />
                  <Button size="sm" loading={closePeriod.isPending} onClick={() => closePeriod.mutate({ period: selectedPeriod.period, notes: closeNotes || undefined })}><Lock className="h-3.5 w-3.5" /> Close period</Button>
                </>
              ) : (
                <>
                  <Input value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="Reason for reopening (optional)" />
                  <Button variant="outline" size="sm" loading={reopenPeriod.isPending} onClick={() => reopenPeriod.mutate({ period: selectedPeriod.period, reason: reopenReason || undefined })}><Unlock className="h-3.5 w-3.5" /> Reopen period</Button>
                </>
              )}
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Audit trail</h3>
            {events.isLoading && <LoadingState rows={3} />}
            <CardList className="gap-2">
              {(events.data?.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No events recorded yet.</p>}
              {(events.data?.data ?? []).map((event: AccountingPeriodEvent) => (
                <ListCard
                  key={event.id}
                  title={event.event.replace('.', ' ')}
                  subtitle={`${event.actor_name ?? 'System'} · ${formatDateTime(event.created_at ?? '')}`}
                  meta={event.notes ? <span className="text-xs text-muted-foreground">{event.notes}</span> : undefined}
                />
              ))}
            </CardList>
          </div>

          <DialogFooter><Button variant="outline" onClick={() => setSelectedPeriod(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function BalanceLines({ title, lines, total }: { title: string; lines: BalanceSheetLine[]; total: number }) {
  return (
    <Card>
      <CardContent className="px-0 pt-4">
        <h3 className="px-4 pb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
        <Table>
          <TableHeader>
            <TableRow><TableHead>Code</TableHead><TableHead>Account</TableHead><TableHead className="text-right">Balance</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.account_id}>
                <TableCell className="font-mono text-xs">{line.code}</TableCell>
                <TableCell className="font-medium">{line.name}</TableCell>
                <TableCell className="text-right font-mono">{formatCurrency(line.balance)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="flex justify-end border-t border-border px-4 py-3 font-mono text-sm font-bold">Total: {formatCurrency(total)}</div>
      </CardContent>
    </Card>
  )
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}
