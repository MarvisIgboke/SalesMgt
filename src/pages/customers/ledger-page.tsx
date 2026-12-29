import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BookOpen } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { Pagination } from '@/components/common/pagination'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { customersApi } from '@/lib/api/endpoints/customers'
import { customerSessionApi } from '@/lib/api/endpoints/customer-sessions'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { cn, formatCurrency, formatDateTime, formatNumber } from '@/lib/utils'

export function CustomerLedgerPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const [customerId, setCustomerId] = useState(params.get('customer_id') ?? '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [type, setType] = useState(params.get('type') ?? '')
  const sessionGroup = params.get('group') === 'session'
  const [sessionId, setSessionId] = useState(params.get('session_id') ?? '')

  const customers = useQuery({ queryKey: ['customers', 'picker'], queryFn: () => customersApi.list({ per_page: 100 }) })
  const sessions = useQuery({
    queryKey: ['customer-ledger', 'sessions', customerId],
    queryFn: () => customerSessionApi.list({ customer_id: Number(customerId), per_page: 100 }),
    enabled: sessionGroup && !!customerId,
  })
  const ledger = useQuery({
    queryKey: ['customer-ledger', customerId, from, to, type, sessionId, page],
    queryFn: () => customersApi.ledger(Number(customerId), {
      page, per_page: LIST_PAGE_SIZE,
      from: from || undefined, to: to || undefined, type: type || undefined,
      customer_session_id: sessionId ? Number(sessionId) : undefined,
    }),
    enabled: !!customerId,
    placeholderData: (prev) => prev,
  })

  const rows = ledger.data?.data ?? []
  const charges = rows.reduce((sum, row) => sum + row.debit, 0)
  const payments = rows.reduce((sum, row) => sum + row.credit, 0)
  const lastBalance = rows.length > 0 ? rows[0].balance : 0

  const exportCsv = () => {
    const lines = [
      'DATE,TYPE,REFERENCE,DESCRIPTION,DEBIT,CREDIT,BALANCE,SESSION,INVOICE',
      ...rows.map((row) =>
        `"${row.date}","${row.type}","${row.reference ?? ''}","${row.description ?? ''}","${row.debit}","${row.credit}","${row.balance}","${row.customer_session_id ?? ''}","${row.invoice_id ?? ''}"`,
      ),
    ]
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `customer-ledger-${customerId}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Customer Ledger" description="Append-only running-balance record by customer, session or ungrouped transactions.">
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>Export CSV</Button>
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Customer</Label>
            <select
              value={customerId}
              onChange={(e) => { setCustomerId(e.target.value); setPage(1) }}
              className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">Select a customer</option>
              {(customers.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Type</Label>
            <select
              value={type}
              onChange={(e) => { setType(e.target.value); setPage(1) }}
              className="h-9 w-36 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">All entries</option>
              <option value="charge">Charges</option>
              <option value="payment">Payments</option>
              <option value="refund">Refunds</option>
              <option value="reversal">Reversals</option>
              <option value="deposit">Deposits</option>
              <option value="deposit_refund">Deposit refunds</option>
              <option value="debit_customer_charge">Debit · Charge</option>
              <option value="debit_customer_refund">Debit · Refund</option>
            </select>
          </div>
          {sessionGroup && (
            <div className="grid gap-1.5">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Session ledger</Label>
              <select
                value={sessionId}
                onChange={(e) => { setSessionId(e.target.value); setPage(1) }}
                className="h-9 w-56 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">All entries (no session filter)</option>
                {(sessions.data?.data ?? []).map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.reference} · {session.status}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">From</Label>
            <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} className="h-9 w-36" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">To</Label>
            <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} className="h-9 w-36" />
          </div>
        </CardContent>
      </Card>

      {!customerId && <EmptyState title="Select a customer" description="Choose a customer to view their running ledger." icon={<BookOpen className="h-6 w-6" />} />}
      {customerId && ledger.isLoading && <LoadingState rows={5} />}
      {customerId && ledger.isError && <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} />}
      {customerId && !ledger.isLoading && rows.length === 0 && <EmptyState title="No ledger entries" description="Charges, payments and refunds will appear here." />}

      {rows.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Tile label="Shown entries" value={formatNumber(rows.length)} />
            <Tile label="Charges (page)" value={formatCurrency(charges)} tone="text-warning" />
            <Tile label="Payments (page)" value={formatCurrency(payments)} tone="text-success" />
            <Tile label={lastBalance > 0 ? 'Latest deposit balance' : lastBalance < 0 ? 'Latest receivable' : 'Latest balance'} value={formatCurrency(Math.abs(lastBalance))} tone={lastBalance < 0 ? 'text-warning' : 'text-success'} />
          </div>

          <CardList>
            {rows.map((row) => (
              <ListCard
                key={row.id}
                title={row.reference ?? row.type.replace(/_/g, ' ')}
                subtitle={`${formatDateTime(row.date)} · ${row.description}`}
                meta={<span className="font-mono text-sm font-bold text-foreground">{formatCurrency(row.balance)}</span>}
                fields={[
                  { label: 'Type', value: row.type.replace(/_/g, ' '), mono: true },
                  { label: 'Debit', value: row.debit > 0 ? formatCurrency(row.debit) : '—', mono: true, tone: row.debit > 0 ? 'text-warning' : undefined },
                  { label: 'Credit', value: row.credit > 0 ? formatCurrency(row.credit) : '—', mono: true, tone: row.credit > 0 ? 'text-success' : undefined },
                ]}
                actions={
                  <div className="flex gap-2">
                    {row.customer_session_id && (
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/sessions/${row.customer_session_id}`)}>
                        Session
                      </Button>
                    )}
                    {row.invoice_id && (
                      <Button variant="ghost" size="sm" onClick={() => navigate(`/customers/invoices/${row.invoice_id}`)}>
                        Invoice
                      </Button>
                    )}
                  </div>
                }
              />
            ))}
          </CardList>

          <Pagination
            page={page}
            lastPage={ledger.data?.meta?.last_page ?? 1}
            total={ledger.data?.meta?.total}
            totalLabel="entries"
            isFetching={ledger.isFetching}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  )
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-elevated p-3.5">
      <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-mono text-sm font-bold', tone ?? 'text-foreground')}>{value}</p>
    </div>
  )
}
