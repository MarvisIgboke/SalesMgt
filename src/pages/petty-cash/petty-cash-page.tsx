import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Coins, FileText, ImageIcon, Plus, Printer, Receipt } from 'lucide-react'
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
  pettyCashApi,
  type PettyCashAccount,
  type PettyCashStatement,
  type PettyCashTransaction,
} from '@/lib/api/endpoints/petty-cash'
import { staffApi } from '@/lib/api/endpoints/staff'
import {
  downloadAccountingImage,
  downloadAccountingPdf,
  pettyCashStatementLines,
} from '@/features/accounting/accounting-document'
import { usePermissions } from '@/lib/use-permissions'
import { useAppStore } from '@/stores/app'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

type FloatAction = 'topup' | 'disburse' | 'reconcile' | 'statement' | null

export function PettyCashPanel() {
  const { can } = usePermissions()
  const queryClient = useQueryClient()
  const business = useAppStore((s) => s.context?.business)
  const meta = {
    business_name: business?.name,
    business_address: business?.address,
    business_phone: business?.phone,
    business_email: business?.email,
  }

  const [txPage, setTxPage] = useState(1)
  const [recPage, setRecPage] = useState(1)
  const [txAccount, setTxAccount] = useState('')
  const [txType, setTxType] = useState('')
  const [recAccount, setRecAccount] = useState('')
  const [floatOpen, setFloatOpen] = useState(false)
  const [selected, setSelected] = useState<PettyCashAccount | null>(null)
  const [action, setAction] = useState<FloatAction>(null)
  const [floatForm, setFloatForm] = useState({ code: '', name: '', custodian_id: '', opening_balance: '', float_limit: '' })
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [payee, setPayee] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState('')
  const [stmtFrom, setStmtFrom] = useState('')
  const [stmtTo, setStmtTo] = useState('')

  const reload = () => void queryClient.invalidateQueries({ queryKey: ['petty-cash'] })

  const accounts = useQuery({ queryKey: ['petty-cash', 'accounts'], queryFn: () => pettyCashApi.accounts() })
  const staff = useQuery({
    queryKey: ['petty-cash', 'staff'],
    queryFn: () => staffApi.list({ per_page: 100 }),
    enabled: floatOpen,
  })
  const transactions = useQuery({
    queryKey: ['petty-cash', 'transactions', txPage, txAccount, txType],
    queryFn: () => pettyCashApi.transactions({
      page: txPage, per_page: LIST_PAGE_SIZE,
      account_id: txAccount ? Number(txAccount) : undefined,
      type: txType || undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const reconciliations = useQuery({
    queryKey: ['petty-cash', 'reconciliations', recPage, recAccount],
    queryFn: () => pettyCashApi.reconciliations({
      page: recPage, per_page: LIST_PAGE_SIZE,
      account_id: recAccount ? Number(recAccount) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const statement = useQuery({
    queryKey: ['petty-cash', 'statement', selected?.id, stmtFrom, stmtTo],
    queryFn: () => pettyCashApi.statement(selected!.id, {
      from: stmtFrom || undefined,
      to: stmtTo || undefined,
    }),
    enabled: action === 'statement' && !!selected,
  })

  const resetForm = () => {
    setAmount(''); setDescription(''); setCategory(''); setPayee(''); setReceipt(null)
    setCounted(''); setNotes(''); setStmtFrom(''); setStmtTo('')
  }
  const closeDialog = () => { setSelected(null); setAction(null); resetForm() }

  const mutationFeedback = (message: string) => ({
    onSuccess: () => { toast.success(message); closeDialog(); reload() },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Action failed'),
  })

  const createFloat = useMutation({
    mutationFn: () => pettyCashApi.createAccount({
      code: floatForm.code,
      name: floatForm.name,
      custodian_id: floatForm.custodian_id ? Number(floatForm.custodian_id) : undefined,
      opening_balance: Number(floatForm.opening_balance) || 0,
      float_limit: floatForm.float_limit ? Number(floatForm.float_limit) : undefined,
    }),
    onSuccess: () => {
      toast.success('Petty cash float created')
      setFloatOpen(false)
      setFloatForm({ code: '', name: '', custodian_id: '', opening_balance: '', float_limit: '' })
      reload()
    },
    onError: (err: unknown) => toast.error(err instanceof ApiError ? err.message : 'Could not create float'),
  })
  const topUp = useMutation({
    mutationFn: () => pettyCashApi.topUp(selected!.id, {
      amount: Number(amount), date, description: description || undefined,
    }),
    ...mutationFeedback('Float topped up'),
  })
  const disburse = useMutation({
    mutationFn: () => pettyCashApi.disburse(selected!.id, {
      amount: Number(amount), date,
      category: category || undefined,
      payee: payee || undefined,
      description: description || undefined,
      receipt: receipt ?? undefined,
    }),
    ...mutationFeedback('Disbursement recorded'),
  })
  const reconcile = useMutation({
    mutationFn: () => pettyCashApi.reconcile(selected!.id, {
      counted_amount: Number(counted), date, notes: notes || undefined,
    }),
    ...mutationFeedback('Reconciliation recorded'),
  })

  const exportImage = async (stmt: PettyCashStatement, filename: string) => {
    try {
      await downloadAccountingImage(pettyCashStatementLines(stmt, meta), filename)
      toast.success('Statement image downloaded')
    } catch {
      toast.error('Could not export image')
    }
  }
  const printStatement = () => {
    const style = document.createElement('style')
    style.id = 'petty-cash-print-style'
    style.innerHTML = `
      @media print {
        body * { visibility: hidden !important; }
        .petty-cash-print, .petty-cash-print * { visibility: visible !important; }
        .petty-cash-print { position: absolute !important; left: 0; top: 0; width: 100%; }
        @page { margin: 12mm; }
      }
    `
    document.head.appendChild(style)
    window.print()
    window.setTimeout(() => document.getElementById('petty-cash-print-style')?.remove(), 1000)
  }

  const accountList = accounts.data?.data ?? []
  const staffList = staff.data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Manage floats, disbursements and cash reconciliation.</p>
        {can('petty_cash.manage') && (
          <Button size="sm" onClick={() => setFloatOpen(true)}><Plus className="h-4 w-4" /> New float</Button>
        )}
      </div>

      <Tabs defaultValue="floats">
        <div className="visible-x-scrollbar overflow-x-auto">
          <TabsList className="w-max min-w-full justify-start">
            <TabsTrigger value="floats">Floats</TabsTrigger>
            <TabsTrigger value="transactions">Transactions</TabsTrigger>
            <TabsTrigger value="reconciliations">Reconciliations</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="floats" className="space-y-3">
          {accounts.isLoading && <LoadingState rows={4} />}
          {accounts.isError && <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />}
          {!accounts.isLoading && accountList.length === 0 && (
            <EmptyState title="No petty cash floats" description="Create a float to start tracking cash." icon={<Coins className="h-6 w-6" />} />
          )}
          <CardList>
            {accountList.map((account) => (
              <ListCard
                key={account.id}
                title={`${account.code} · ${account.name}`}
                subtitle={`Custodian: ${account.custodian_name ?? 'Unassigned'}`}
                meta={<StatusBadge status={account.status} />}
                fields={[
                  { label: 'Balance', value: formatCurrency(account.balance ?? 0), mono: true },
                  { label: 'Opening', value: formatCurrency(account.opening_balance), mono: true },
                  { label: 'Limit', value: account.float_limit === null ? 'None' : formatCurrency(account.float_limit), mono: true },
                ]}
                actions={can('petty_cash.manage') && account.status === 'active' && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('topup'); resetForm() }}>Top up</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('disburse'); resetForm() }}>Spend</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('reconcile'); resetForm() }}>Reconcile</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setSelected(account); setAction('statement'); resetForm() }}>Statement</Button>
                  </div>
                )}
              />
            ))}
          </CardList>
        </TabsContent>

        <TabsContent value="transactions" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Float</Label>
              <select value={txAccount} onChange={(e) => { setTxAccount(e.target.value); setTxPage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All floats</option>
                {accountList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Type</Label>
              <select value={txType} onChange={(e) => { setTxType(e.target.value); setTxPage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All</option>
                <option value="topup">Top up</option>
                <option value="disbursement">Disbursement</option>
              </select>
            </div>
          </div>
          {transactions.isLoading && <LoadingState rows={4} />}
          {transactions.isError && <ErrorState error={transactions.error} onRetry={() => transactions.refetch()} />}
          {!transactions.isLoading && (transactions.data?.data ?? []).length === 0 && (
            <EmptyState title="No movements" description="Top up a float or record a disbursement." icon={<Receipt className="h-6 w-6" />} />
          )}
          <CardList>
            {(transactions.data?.data ?? []).map((tx) => (
              <ListCard
                key={tx.id}
                title={tx.reference}
                subtitle={`${tx.account_code ?? ''} · ${tx.payee ?? tx.description ?? tx.category ?? 'Petty cash'}`}
                meta={<Badge variant={tx.type === 'topup' ? 'success' : 'outline'}>{tx.type}</Badge>}
                fields={[
                  { label: 'Date', value: formatDate(tx.date) },
                  { label: 'Amount', value: formatCurrency(tx.amount), mono: true },
                  { label: 'By', value: tx.created_by_name ?? '—' },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={txPage} lastPage={transactions.data?.meta?.last_page ?? 1} total={transactions.data?.meta?.total} totalLabel="movements" isFetching={transactions.isFetching} onPageChange={setTxPage} />
        </TabsContent>

        <TabsContent value="reconciliations" className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase text-muted-foreground">Float</Label>
              <select value={recAccount} onChange={(e) => { setRecAccount(e.target.value); setRecPage(1) }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All floats</option>
                {accountList.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
              </select>
            </div>
          </div>
          {reconciliations.isLoading && <LoadingState rows={4} />}
          {reconciliations.isError && <ErrorState error={reconciliations.error} onRetry={() => reconciliations.refetch()} />}
          <CardList>
            {(reconciliations.data?.data ?? []).map((record) => (
              <ListCard
                key={record.id}
                title={`${record.account_code ?? ''} · ${formatDate(record.date)}`}
                subtitle={record.notes ?? `Reconciled by ${record.reconciled_by_name ?? 'system'}`}
                meta={
                  <span className={cn('font-mono text-sm font-bold', Math.abs(record.variance) <= 0.01 ? 'text-success' : 'text-destructive')}>
                    {formatCurrency(record.variance)}
                  </span>
                }
                fields={[
                  { label: 'Counted', value: formatCurrency(record.counted_amount), mono: true },
                  { label: 'System', value: formatCurrency(record.system_amount), mono: true },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={recPage} lastPage={reconciliations.data?.meta?.last_page ?? 1} total={reconciliations.data?.meta?.total} totalLabel="reconciliations" isFetching={reconciliations.isFetching} onPageChange={setRecPage} />
        </TabsContent>
      </Tabs>

      <Dialog open={floatOpen} onOpenChange={setFloatOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New petty cash float</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Code</Label><Input value={floatForm.code} onChange={(e) => setFloatForm({ ...floatForm, code: e.target.value })} placeholder="PC-MAIN" /></div>
              <div className="grid gap-1.5"><Label>Name</Label><Input value={floatForm.name} onChange={(e) => setFloatForm({ ...floatForm, name: e.target.value })} placeholder="Main float" /></div>
            </div>
            <div className="grid gap-1.5">
              <Label>Custodian</Label>
              <select value={floatForm.custodian_id} onChange={(e) => setFloatForm({ ...floatForm, custodian_id: e.target.value })} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">Unassigned</option>
                {staffList.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label>Opening balance</Label><Input type="number" min="0" step="0.01" value={floatForm.opening_balance} onChange={(e) => setFloatForm({ ...floatForm, opening_balance: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label>Float limit</Label><Input type="number" min="0" step="0.01" value={floatForm.float_limit} onChange={(e) => setFloatForm({ ...floatForm, float_limit: e.target.value })} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFloatOpen(false)}>Cancel</Button>
            <Button loading={createFloat.isPending} disabled={!floatForm.code || !floatForm.name} onClick={() => createFloat.mutate()}>Create float</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null && (action === 'topup' || action === 'disburse' || action === 'reconcile')} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="capitalize">
              {action === 'topup' ? 'Top up float' : action === 'disburse' ? 'Record disbursement' : 'Reconcile float'}
            </DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="grid gap-3">
              <p className="text-sm text-muted-foreground">{selected.code} · {selected.name} · Balance {formatCurrency(selected.balance ?? 0)}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label>{action === 'reconcile' ? 'Counted amount' : 'Amount'}</Label>
                  <Input type="number" min="0" step="0.01" value={action === 'reconcile' ? counted : amount} onChange={(e) => action === 'reconcile' ? setCounted(e.target.value) : setAmount(e.target.value)} />
                </div>
                <div className="grid gap-1.5"><Label>Date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
              </div>
              {action === 'disburse' && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5"><Label>Category</Label><Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Transport" /></div>
                    <div className="grid gap-1.5"><Label>Payee</Label><Input value={payee} onChange={(e) => setPayee(e.target.value)} /></div>
                  </div>
                  <div className="grid gap-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} /></div>
                  <div className="grid gap-1.5"><Label>Receipt</Label><Input type="file" accept="image/*,application/pdf" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} /></div>
                </>
              )}
              {action === 'topup' && (
                <div className="grid gap-1.5"><Label>Description</Label><Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Monthly top-up" /></div>
              )}
              {action === 'reconcile' && (
                <div className="grid gap-1.5"><Label>Notes</Label><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Short by 20" /></div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={closeDialog}>Cancel</Button>
            {action === 'topup' && <Button loading={topUp.isPending} disabled={!amount} onClick={() => topUp.mutate()}>Top up</Button>}
            {action === 'disburse' && <Button loading={disburse.isPending} disabled={!amount} onClick={() => disburse.mutate()}>Record spend</Button>}
            {action === 'reconcile' && <Button loading={reconcile.isPending} disabled={!counted} onClick={() => reconcile.mutate()}>Reconcile</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selected !== null && action === 'statement'} onOpenChange={(open) => !open && closeDialog()}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{selected?.code} · {selected?.name} statement</DialogTitle></DialogHeader>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">From</Label><Input type="date" value={stmtFrom} onChange={(e) => setStmtFrom(e.target.value)} className="h-9 w-36" /></div>
            <div className="grid gap-1.5"><Label className="text-[10px] uppercase text-muted-foreground">To</Label><Input type="date" value={stmtTo} onChange={(e) => setStmtTo(e.target.value)} className="h-9 w-36" /></div>
            {statement.data?.data && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={printStatement}><Printer className="h-4 w-4" /> Print</Button>
                <Button variant="outline" size="sm" onClick={() => downloadAccountingPdf(pettyCashStatementLines(statement.data!.data, meta), `petty-cash-${selected?.code}`)}><FileText className="h-4 w-4" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void exportImage(statement.data!.data, `petty-cash-${selected?.code}`)}><ImageIcon className="h-4 w-4" /> Image</Button>
              </div>
            )}
          </div>
          {statement.isLoading && <LoadingState rows={4} />}
          {statement.data?.data && (
            <div className="petty-cash-print space-y-3">
              <Card>
                <CardContent className="px-0 pt-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead><TableHead>Reference</TableHead><TableHead>Type</TableHead>
                        <TableHead>Details</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Balance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {statement.data.data.rows.map((row: PettyCashTransaction) => (
                        <TableRow key={row.id}>
                          <TableCell className="font-mono text-xs">{formatDate(row.date)}</TableCell>
                          <TableCell className="font-mono text-xs">{row.reference}</TableCell>
                          <TableCell className="capitalize">{row.type}</TableCell>
                          <TableCell>{row.payee ?? row.description ?? row.category ?? '—'}</TableCell>
                          <TableCell className={cn('text-right font-mono', row.type === 'topup' ? 'text-success' : 'text-destructive')}>
                            {row.type === 'topup' ? '+' : '-'}{formatCurrency(row.amount)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold">{formatCurrency(row.balance ?? 0)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="flex flex-wrap justify-end gap-6 border-t border-border px-4 py-3 font-mono text-sm font-bold">
                    <span>Opening: {formatCurrency(statement.data.data.opening_balance)}</span>
                    <span>Top-ups: {formatCurrency(statement.data.data.total_topups)}</span>
                    <span>Spend: {formatCurrency(statement.data.data.total_spend)}</span>
                    <span>Closing: {formatCurrency(statement.data.data.closing_balance)}</span>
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
