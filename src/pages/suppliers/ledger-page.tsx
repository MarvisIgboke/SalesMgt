import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { BookOpen, Download, FileText, Image as ImageIcon, Printer } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { SupplierDocumentView } from '@/components/suppliers/supplier-document-view'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import { supplierPayableApi, type SupplierStatement } from '@/lib/api/endpoints/supplier-payables'
import { suppliersApi } from '@/lib/api/endpoints/suppliers'
import { downloadSupplierDocumentImage, downloadSupplierDocumentPdf } from '@/features/suppliers/supplier-document'
import { useAuthStore } from '@/stores/auth'
import { useAppStore } from '@/stores/app'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function SupplierLedgerPage() {
  const [searchParams] = useSearchParams()
  const [supplierId, setSupplierId] = useState(searchParams.get('supplier_id') ?? '')
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [showStatement, setShowStatement] = useState(false)
  const user = useAuthStore((s) => s.session?.user)
  const business = useAppStore((s) => s.context?.business)

  const suppliers = useQuery({ queryKey: ['suppliers', 'picker'], queryFn: () => suppliersApi.list({ per_page: 100 }) })
  const ledger = useQuery({
    queryKey: ['supplier', 'ledger', supplierId, from, to, page],
    queryFn: () => supplierPayableApi.ledger(Number(supplierId), { page, per_page: LIST_PAGE_SIZE, from: from || undefined, to: to || undefined }),
    enabled: !!supplierId,
    placeholderData: (prev) => prev,
  })
  const statement = useQuery({
    queryKey: ['supplier', 'statement', supplierId, from, to],
    queryFn: () => supplierPayableApi.statement(Number(supplierId), { from: from || undefined, to: to || undefined }),
    enabled: showStatement && !!supplierId,
  })

  const docData = statement.data?.data ? toStatementDocument(statement.data.data, user?.name, user?.roles[0], business) : null

  const print = () => {
    const style = window.document.createElement('style')
    style.id = 'supplier-print-style'
    style.innerHTML = `@media print { body * { visibility: hidden !important; } .supplier-print, .supplier-print * { visibility: visible !important; } .supplier-print { position: absolute !important; left: 0; top: 0; width: 100%; } @page { margin: 12mm; } }`
    window.document.head.appendChild(style)
    window.print()
    window.setTimeout(() => window.document.getElementById('supplier-print-style')?.remove(), 1000)
  }

  const rows = ledger.data?.data ?? []

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Supplier Ledger" description="Append-only running-balance record of invoices, payments and credit notes.">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowStatement(true)} disabled={!supplierId}><FileText className="h-4 w-4" /> Statement</Button>
          <Button variant="outline" size="sm" onClick={() => void print()} disabled={!docData}><Printer className="h-4 w-4" /> Print</Button>
          <Button variant="outline" size="sm" onClick={() => docData && downloadSupplierDocumentPdf(docData, `statement-${supplierId}`)} disabled={!docData}><Download className="h-4 w-4" /> PDF</Button>
          <Button variant="outline" size="sm" onClick={async () => { if (docData) { try { await downloadSupplierDocumentImage(docData, `statement-${supplierId}`) } catch { /* ignore */ } } }} disabled={!docData}><ImageIcon className="h-4 w-4" /> Image</Button>
        </div>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Supplier</Label>
            <select value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setPage(1) }} className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">Select a supplier</option>
              {(suppliers.data?.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1.5"><Label className="text-[10px] uppercase tracking-wider text-muted-foreground">From</Label><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} className="h-9 w-36" /></div>
          <div className="grid gap-1.5"><Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} className="h-9 w-36" /></div>
        </CardContent>
      </Card>

      {!supplierId && <EmptyState title="Select a supplier" description="Choose a supplier to view their ledger." icon={<BookOpen className="h-6 w-6" />} />}
      {supplierId && ledger.isLoading && <LoadingState rows={4} />}
      {supplierId && ledger.isError && <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />}
      {supplierId && !ledger.isLoading && rows.length === 0 && <EmptyState title="No ledger entries" description="Invoices and payments will appear here." />}

      {rows.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Tile label="Charges (page)" value={formatCurrency(rows.reduce((n, r) => n + r.debit, 0))} tone="text-warning" />
            <Tile label="Payments (page)" value={formatCurrency(rows.reduce((n, r) => n + r.credit, 0))} tone="text-success" />
            <Tile label="Latest balance" value={formatCurrency(rows[rows.length - 1]?.balance ?? 0)} tone="text-primary" />
            <Tile label="Entries" value={formatNumber(rows.length)} />
          </div>
          <CardList>
            {rows.map((row) => (
              <ListCard
                key={row.id}
                title={row.reference ?? row.type.replace(/_/g, ' ')}
                subtitle={`${formatDate(row.date)} · ${row.description ?? row.type.replace(/_/g, ' ')}`}
                meta={<span className="font-mono text-sm font-bold">{formatCurrency(row.balance)}</span>}
                fields={[
                  { label: 'Debit', value: row.debit > 0 ? formatCurrency(row.debit) : '—', mono: true, tone: 'text-warning' },
                  { label: 'Credit', value: row.credit > 0 ? formatCurrency(row.credit) : '—', mono: true, tone: 'text-success' },
                  { label: 'Recorded by', value: row.created_by ?? '—' },
                ]}
              />
            ))}
          </CardList>
          <Pagination page={page} lastPage={ledger.data?.meta?.last_page ?? 1} total={ledger.data?.meta?.total} totalLabel="entries" isFetching={ledger.isFetching} onPageChange={setPage} />
        </>
      )}

      {docData && showStatement && <SupplierDocumentView document={docData} />}
    </div>
  )
}

function toStatementDocument(
  data: SupplierStatement,
  userName?: string,
  position?: string,
  business?: { name?: string | null; address?: string | null } | null,
) {
  return {
    document_name: 'Supplier Statement',
    reference: `${data.supplier.name ?? 'Supplier'} statement`,
    date: data.period_to ?? new Date().toISOString().slice(0, 10),
    business_name: business?.name,
    business_address: business?.address,
    user_name: userName,
    user_position: position,
    supplier: data.supplier,
    fields: [
      { label: 'Period from', value: data.period_from ?? '—' },
      { label: 'Period to', value: data.period_to ?? '—' },
      { label: 'Opening balance', value: data.opening_balance },
      { label: 'Account balance', value: data.account_balance },
      { label: 'Unapplied credit', value: data.credit_balance },
    ],
    columns: ['Date', 'Type', 'Reference', 'Description', 'Debit', 'Credit', 'Balance'],
    rows: data.entries.map((entry) => ({
      Date: entry.date, Type: entry.type, Reference: entry.reference ?? '—',
      Description: entry.description ?? '—', Debit: entry.debit, Credit: entry.credit, Balance: entry.balance,
    })),
    totals: [
      { label: 'Charges', value: data.charges },
      { label: 'Payments', value: data.payments },
      { label: 'Closing balance', value: data.closing_balance },
    ],
  }
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
