import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownLeft, ArrowUpRight, BookOpen, Download, Eye, FileImage,
  Plus, Save, Trash2, Wallet, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LoadingState } from '@/components/common/loading-state'
import { EmptyState } from '@/components/common/empty-state'
import { Pagination } from '@/components/common/pagination'
import { LIST_PAGE_SIZE } from '@/components/common/card-list'
import { businessApi } from '@/lib/api/endpoints/business'
import { customersApi, type CustomerCard, type CustomerLedgerEntry } from '@/lib/api/endpoints/customers'
import {
  customerVirtualLedgerApi,
  type VirtualLedgerLine,
} from '@/lib/api/endpoints/customer-virtual-ledgers'
import {
  computeVirtualLines,
  downloadVirtualLedgerImage,
  downloadVirtualLedgerPdf,
  renderVirtualLedgerPages,
  type VirtualLedgerPrintData,
} from '@/lib/virtual-ledger-document'
import { cn, formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'

type ManualDraft = {
  key: string
  date: string
  type: string
  description: string
  debit: string
  credit: string
}

const today = () => new Date().toISOString().slice(0, 10)

export function VirtualLedgerTab({ customers }: { customers: CustomerCard[] }) {
  const queryClient = useQueryClient()
  const [page, setPage] = useState(1)
  const [customerId, setCustomerId] = useState('')
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pickedIds, setPickedIds] = useState<number[]>([])
  const [manualDrafts, setManualDrafts] = useState<ManualDraft[]>([])
  const [manualDate, setManualDate] = useState(today())
  const [manualDescription, setManualDescription] = useState('')
  const [manualDebit, setManualDebit] = useState('')
  const [manualCredit, setManualCredit] = useState('')
  const [previewDoc, setPreviewDoc] = useState<VirtualLedgerPrintData | null>(null)
  const [previewImages, setPreviewImages] = useState<string[]>([])

  const context = useQuery({ queryKey: ['business', 'context'], queryFn: () => businessApi.getContext() })
  const meta = {
    business_name: context.data?.data.business.name,
    business_address: context.data?.data.business.address,
    business_phone: context.data?.data.business.phone,
    business_email: context.data?.data.business.email,
    logo_url: context.data?.data.business.logo_url ?? undefined,
  }

  const docs = useQuery({
    queryKey: ['customer-virtual-ledgers', page],
    queryFn: () => customerVirtualLedgerApi.list({ page, per_page: LIST_PAGE_SIZE }),
    placeholderData: (prev) => prev,
  })

  const source = useQuery({
    queryKey: ['customer-virtual-ledgers', 'source', customerId, from, to],
    queryFn: () => customersApi.ledger(Number(customerId), {
      from: from || undefined, to: to || undefined, per_page: 200,
    }),
    enabled: !!customerId,
  })

  const sourceRows = source.data?.data ?? []
  const selectedLedgerRows = sourceRows.filter((r) => pickedIds.includes(r.id))

  const draftLines: Array<Omit<VirtualLedgerLine, 'balance_after'>> = [
    ...selectedLedgerRows.map((r) => ({
      source_type: 'ledger' as const,
      source_id: r.id,
      date: r.date,
      type: r.type,
      reference: r.reference,
      description: r.description ?? '',
      debit: Number(r.debit ?? 0),
      credit: Number(r.credit ?? 0),
    })),
    ...manualDrafts.map((m) => ({
      source_type: 'manual' as const,
      source_id: null,
      date: m.date,
      type: 'manual entry',
      reference: null,
      description: m.description,
      debit: Number(m.debit || 0),
      credit: Number(m.credit || 0),
    })),
  ]
  const composed = computeVirtualLines(draftLines)
  const totalDebit = composed.reduce((s, r) => s + r.debit, 0)
  const totalCredit = composed.reduce((s, r) => s + r.credit, 0)
  const closingBalance = composed.at(-1)?.balance_after ?? 0
  const balanceType = closingBalance < 0 ? 'receivable' : closingBalance > 0 ? 'deposit' : 'settled'

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['customer-virtual-ledgers'] })
  }

  const save = useMutation({
    mutationFn: () => customerVirtualLedgerApi.create({
      customer_id: Number(customerId),
      title: title || undefined,
      notes: notes || undefined,
      lines: draftLines,
    }),
    onSuccess: (res) => {
      toast.success(`Virtual ledger ${res.data.reference} saved`)
      setPickedIds([])
      setManualDrafts([])
      setTitle('')
      setNotes('')
      refresh()
      void openPreview(res.data)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not save virtual ledger'),
  })

  const remove = useMutation({
    mutationFn: (id: number) => customerVirtualLedgerApi.remove(id),
    onSuccess: () => { toast.success('Virtual ledger deleted'); refresh() },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not delete virtual ledger'),
  })

  const openPreview = async (doc: VirtualLedgerPrintData) => {
    setPreviewDoc(doc)
    const canvases = await renderVirtualLedgerPages(doc, meta)
    setPreviewImages(canvases.map((c) => c.toDataURL('image/png')))
  }

  const addManualLine = () => {
    const debit = Number(manualDebit || 0)
    const credit = Number(manualCredit || 0)
    if ((debit <= 0 && credit <= 0) || !manualDescription.trim()) {
      toast.error('Enter a description and a positive debit or credit amount')
      return
    }
    setManualDrafts((prev) => [...prev, {
      key: `m-${Date.now()}-${prev.length}`,
      date: manualDate || today(),
      type: 'manual entry',
      description: manualDescription.trim(),
      debit: manualDebit,
      credit: manualCredit,
    }])
    setManualDescription('')
    setManualDebit('')
    setManualCredit('')
  }

  const togglePick = (id: number) => setPickedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">Virtual Ledger</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Build a printable customer ledger from selected debit/credit lines and manual entries — entirely virtual, never posted to customer transactions.
          </p>
        </div>
        <Badge variant="outline">Read-only · no ledger posting</Badge>
      </div>

      {/* Builder */}
      <Card>
        <CardContent className="space-y-4 pt-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Customer</Label>
              <select
                value={customerId}
                onChange={(e) => { setCustomerId(e.target.value); setPickedIds([]) }}
                className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a customer</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="grid flex-1 gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Document title (optional)</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. September reconciliation" className="h-9" />
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">From</Label>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-36" />
            </div>
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-36" />
            </div>
          </div>

          {/* Available ledger entries picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">1 · Pick customer ledger entries</p>
              {sourceRows.length > 0 && (
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setPickedIds(sourceRows.map((r) => r.id))}>Select all</Button>
                  <Button variant="ghost" size="sm" onClick={() => setPickedIds([])}>Clear</Button>
                </div>
              )}
            </div>
            {!customerId && <p className="text-xs text-muted-foreground">Select a customer to load their ledger entries.</p>}
            {customerId && source.isLoading && <LoadingState rows={3} />}
            {customerId && !source.isLoading && sourceRows.length === 0 && (
              <p className="text-xs text-muted-foreground">No ledger entries in this range. You can add manual lines below.</p>
            )}
            {sourceRows.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-xl border border-border/70">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-surface-sunken/90 font-mono text-[9px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2 w-9" />
                      <th className="px-2 py-2">Date</th>
                      <th className="px-2 py-2">Type / Reference</th>
                      <th className="px-2 py-2">Description</th>
                      <th className="px-2 py-2 text-right">Debit</th>
                      <th className="px-2 py-2 text-right">Credit</th>
                      <th className="px-2 py-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sourceRows.map((row: CustomerLedgerEntry) => (
                      <tr key={row.id} className="border-t border-border/50 hover:bg-surface-sunken/40">
                        <td className="px-2 py-1.5">
                          <input type="checkbox" checked={pickedIds.includes(row.id)} onChange={() => togglePick(row.id)} className="accent-primary" aria-label={`Pick ${row.reference ?? row.type}`} />
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[10px] text-muted-foreground">{formatDate(row.date)}</td>
                        <td className="px-2 py-1.5 font-mono text-[10px]">{row.type.replace(/_/g, ' ')}{row.reference ? ` · ${row.reference}` : ''}</td>
                        <td className="px-2 py-1.5 max-w-56 truncate">{row.description}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-warning">{row.debit > 0 ? formatCurrency(row.debit) : '—'}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-success">{row.credit > 0 ? formatCurrency(row.credit) : '—'}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{formatCurrency(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Manual line entry */}
          <div className="space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">2 · Add manual debit / credit lines</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1">
                <Label className="text-[9px] uppercase text-muted-foreground">Date</Label>
                <Input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="h-9 w-36 text-xs" />
              </div>
              <div className="grid flex-1 gap-1">
                <Label className="text-[9px] uppercase text-muted-foreground">Description</Label>
                <Input value={manualDescription} onChange={(e) => setManualDescription(e.target.value)} placeholder="Manual adjustment or memo" className="h-9 text-xs" />
              </div>
              <div className="grid gap-1">
                <Label className="text-[9px] uppercase text-muted-foreground">Debit</Label>
                <Input type="number" min="0" step="0.01" value={manualDebit} onChange={(e) => setManualDebit(e.target.value)} placeholder="0.00" className="h-9 w-28 text-xs" />
              </div>
              <div className="grid gap-1">
                <Label className="text-[9px] uppercase text-muted-foreground">Credit</Label>
                <Input type="number" min="0" step="0.01" value={manualCredit} onChange={(e) => setManualCredit(e.target.value)} placeholder="0.00" className="h-9 w-28 text-xs" />
              </div>
              <Button variant="outline" size="sm" onClick={addManualLine}><Plus className="h-3.5 w-3.5" /> Add line</Button>
            </div>
          </div>

          {/* Composed virtual ledger */}
          <div className="space-y-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">3 · Composed virtual ledger (starts at ₦0.00)</p>
            {composed.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Pick ledger entries or add manual lines to build the virtual ledger.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border/70">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-sunken/70 font-mono text-[9px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-2 py-2">Date</th>
                      <th className="px-2 py-2">Source</th>
                      <th className="px-2 py-2">Description</th>
                      <th className="px-2 py-2 text-right">Debit</th>
                      <th className="px-2 py-2 text-right">Credit</th>
                      <th className="px-2 py-2 text-right">Running balance</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {composed.map((row, idx) => (
                      <tr key={`${row.source_type}-${row.source_id ?? 'm'}-${idx}`} className="border-t border-border/50">
                        <td className="px-2 py-1.5 font-mono text-[10px] text-muted-foreground">{formatDate(row.date)}</td>
                        <td className="px-2 py-1.5 font-mono text-[10px] uppercase">{row.source_type}</td>
                        <td className="px-2 py-1.5 max-w-64 truncate">{row.description || row.type}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-warning">{row.debit > 0 ? formatCurrency(row.debit) : '—'}</td>
                        <td className="px-2 py-1.5 text-right font-mono text-success">{row.credit > 0 ? formatCurrency(row.credit) : '—'}</td>
                        <td className={cn('px-2 py-1.5 text-right font-mono font-bold', row.balance_after < 0 ? 'text-destructive' : row.balance_after > 0 ? 'text-success' : 'text-foreground')}>
                          {formatCurrency(row.balance_after)}
                        </td>
                        <td className="px-1 py-1.5 text-right">
                          <button
                            type="button"
                            aria-label="Remove line"
                            onClick={() => row.source_type === 'ledger' && row.source_id != null
                              ? setPickedIds((prev) => prev.filter((x) => x !== row.source_id))
                              : setManualDrafts((prev) => prev.filter((m) => !(m.description === row.description && m.date === row.date && Number(m.debit || 0) === row.debit && Number(m.credit || 0) === row.credit)))}
                            className="text-muted-foreground hover:text-destructive"
                          ><X className="h-3.5 w-3.5" /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <div className="rounded-xl border border-border/60 bg-surface-sunken/60 p-2.5">
                <p className="font-mono text-[9px] uppercase text-muted-foreground">Overall Credit</p>
                <p className="font-mono text-sm font-bold text-success">{formatCurrency(totalCredit)}</p>
              </div>
              <div className="rounded-xl border border-border/60 bg-surface-sunken/60 p-2.5">
                <p className="font-mono text-[9px] uppercase text-muted-foreground">Overall Debit</p>
                <p className="font-mono text-sm font-bold text-warning">{formatCurrency(totalDebit)}</p>
              </div>
              <div className="rounded-xl border border-border/60 bg-surface-sunken/60 p-2.5">
                <p className="font-mono text-[9px] uppercase text-muted-foreground">Total Receivable</p>
                <p className="font-mono text-sm font-bold text-destructive">{formatCurrency(closingBalance < 0 ? Math.abs(closingBalance) : 0)}</p>
              </div>
              <div className="rounded-xl border border-border/60 bg-surface-sunken/60 p-2.5">
                <p className="font-mono text-[9px] uppercase text-muted-foreground">Total Deposit Balance</p>
                <p className="font-mono text-sm font-bold text-primary">{formatCurrency(closingBalance > 0 ? closingBalance : 0)}</p>
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Document notes (optional)</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes printed below the totals" className="h-9" />
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={composed.length === 0 || !customerId}
                onClick={() => {
                  const customer = customers.find((c) => String(c.id) === customerId)
                  void openPreview({
                    reference: 'PREVIEW',
                    title: title || null,
                    notes: notes || null,
                    created_at: new Date().toISOString(),
                    created_by_name: null,
                    customer_name: customer?.name ?? null,
                    customer_account_code: customer?.account_code ?? null,
                    customer_tier: customer?.tier ?? null,
                    customer_phone: customer?.phone ?? null,
                    customer_address: customer?.address ?? null,
                    lines: composed,
                    total_debit: totalDebit,
                    total_credit: totalCredit,
                    closing_balance: closingBalance,
                    balance_type: balanceType,
                  })
                }}
              ><Eye className="h-3.5 w-3.5" /> Preview document</Button>
              <Button size="sm" disabled={composed.length === 0 || !customerId || save.isPending} onClick={() => save.mutate()}>
                <Save className="h-3.5 w-3.5" /> {save.isPending ? 'Saving…' : 'Save virtual ledger'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Saved virtual ledger documents */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold">Saved Virtual Ledger Documents</h3>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary">
            {formatNumber(docs.data?.meta?.total ?? 0)}
          </span>
        </div>

        {docs.isLoading && <LoadingState rows={3} />}
        {docs.isError && <EmptyState title="Could not load documents" description="Retry to view saved virtual ledgers." icon={<BookOpen className="h-6 w-6" />} />}
        {!docs.isLoading && !docs.isError && (docs.data?.data ?? []).length === 0 && (
          <EmptyState title="No virtual ledgers yet" description="Pick ledger entries or add manual lines above, then save the document." icon={<Wallet className="h-6 w-6" />} />
        )}

        {(docs.data?.data ?? []).map((doc) => (
          <div key={doc.id} className="rounded-2xl border border-border/80 bg-surface-elevated p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-primary">{doc.reference}</span>
                  <Badge variant={doc.balance_type === 'receivable' ? 'destructive' : doc.balance_type === 'deposit' ? 'default' : 'secondary'}>
                    {doc.balance_type === 'receivable' ? 'Receivable' : doc.balance_type === 'deposit' ? 'Deposit balance' : 'Settled'}
                  </Badge>
                </div>
                <p className="mt-1 text-sm font-semibold">{doc.customer_name ?? 'Customer'}{doc.title ? ` · ${doc.title}` : ''}</p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  {doc.created_at ? formatDateTime(doc.created_at) : ''} · {formatNumber(doc.lines.length)} lines{doc.created_by_name ? ` · ${doc.created_by_name}` : ''}
                </p>
              </div>
              <div className="text-right font-mono text-sm font-bold">
                <p className={cn(doc.closing_balance < 0 ? 'text-destructive' : 'text-success')}>{formatCurrency(doc.closing_balance)}</p>
                <p className="mt-0.5 text-[10px] font-normal text-muted-foreground">
                  <ArrowDownLeft className="inline h-3 w-3 text-success" /> {formatCurrency(doc.total_credit)} ·{' '}
                  <ArrowUpRight className="inline h-3 w-3 text-warning" /> {formatCurrency(doc.total_debit)}
                </p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-1 border-t border-border/60 pt-3">
              <Button variant="ghost" size="sm" onClick={() => void openPreview(doc)}><Eye className="h-3.5 w-3.5" /> Open</Button>
              <Button variant="outline" size="sm" onClick={() => void downloadVirtualLedgerPdf(doc, meta)}><Download className="h-3.5 w-3.5" /> PDF</Button>
              <Button variant="outline" size="sm" onClick={() => void downloadVirtualLedgerImage(doc, meta)}><FileImage className="h-3.5 w-3.5" /> Image</Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                disabled={remove.isPending}
                onClick={() => { if (window.confirm(`Delete virtual ledger ${doc.reference}?`)) remove.mutate(doc.id) }}
              ><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
            </div>
          </div>
        ))}

        <Pagination
          page={page}
          lastPage={docs.data?.meta?.last_page ?? 1}
          total={docs.data?.meta?.total}
          totalLabel="documents"
          isFetching={docs.isFetching}
          onPageChange={setPage}
        />
      </div>

      {/* Styled document preview */}
      <Dialog open={!!previewDoc} onOpenChange={(open) => { if (!open) { setPreviewDoc(null); setPreviewImages([]) } }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Virtual Ledger · {previewDoc?.reference}</DialogTitle>
          </DialogHeader>
          {previewDoc && (
            <div className="space-y-3">
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => void downloadVirtualLedgerPdf(previewDoc, meta)}><Download className="h-3.5 w-3.5" /> PDF</Button>
                <Button variant="outline" size="sm" onClick={() => void downloadVirtualLedgerImage(previewDoc, meta)}><FileImage className="h-3.5 w-3.5" /> Image</Button>
              </div>
              <div className="space-y-4 rounded-xl bg-muted/40 p-3">
                {previewImages.map((src, i) => (
                  <img key={i} src={src} alt={`Virtual ledger page ${i + 1}`} className="mx-auto w-full max-w-[620px] rounded-md border shadow-sm" />
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
