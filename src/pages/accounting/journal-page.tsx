import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, FileText, Plus, Scale, X } from 'lucide-react'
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
import { accountingCoreApi, type Account, type JournalEntry } from '@/lib/api/endpoints/accounting-core'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

type LineInput = { account_id: string; debit: string; credit: string; description: string }

export function JournalPage() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()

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

  const openDetail = async (id: number) => {
    try {
      const res = await accountingCoreApi.get(id)
      setDetail(res.data)
    } catch {
      toast.error('Could not load journal')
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

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Accounting Core" description="Chart of accounts, double-entry journal and trial balance.">
        {can('journal.post') && (
          <Button size="sm" onClick={() => setJournalOpen(true)}><Plus className="h-4 w-4" /> New journal</Button>
        )}
      </PageHeader>

      <Tabs defaultValue="accounts">
        <TabsList>
          <TabsTrigger value="accounts">Chart of Accounts</TabsTrigger>
          <TabsTrigger value="journal">Journal</TabsTrigger>
          <TabsTrigger value="trial">Trial Balance</TabsTrigger>
        </TabsList>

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
          {trial.isLoading && <LoadingState rows={5} />}
          {trial.isError && <ErrorState error={trial.error} onRetry={() => trial.refetch()} />}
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
              <p className="text-sm text-muted-foreground">{detail.description ?? 'No description'}</p>
              <p className="font-mono text-xs text-muted-foreground">{formatDateTime(detail.created_at ?? '')} · {formatNumber(detail.total_debit)} debit / {formatNumber(detail.total_credit)} credit</p>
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
            </>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setLedgerAccount(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm font-bold text-foreground">{value}</p>
    </div>
  )
}
