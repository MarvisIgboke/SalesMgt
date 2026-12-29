import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FileText, Plus } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { LoadingState } from '@/components/common/loading-state'
import { ErrorState } from '@/components/common/error-state'
import { EmptyState } from '@/components/common/empty-state'
import { StatusBadge } from '@/components/common/status-badge'
import { CardList, ListCard, LIST_PAGE_SIZE } from '@/components/common/card-list'
import { Pagination } from '@/components/common/pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { customerInvoiceApi } from '@/lib/api/endpoints/customer-invoices'
import type { CustomerSessionEligibleItem } from '@/lib/api/endpoints/customer-sessions'
import { customersApi } from '@/lib/api/endpoints/customers'
import { usePermissions } from '@/lib/use-permissions'
import { toast } from '@/components/ui/sonner'
import { ApiError } from '@/lib/api/errors'
import { formatCurrency, formatDate, formatNumber } from '@/lib/utils'

export function CustomerInvoicesPage() {
  const navigate = useNavigate()
  const { can } = usePermissions()
  const canIssue = can('customer_invoice.issue')
  const queryClient = useQueryClient()
  const [params] = useSearchParams()

  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [customerFilter, setCustomerFilter] = useState(params.get('customer_id') ?? '')
  const [open, setOpen] = useState(false)
  const [customerId, setCustomerId] = useState('')
  const [selected, setSelected] = useState<number[]>([])
  const [dueDate, setDueDate] = useState('')

  const invoices = useQuery({
    queryKey: ['customer-invoices', page, status, customerFilter],
    queryFn: () => customerInvoiceApi.list({
      page,
      per_page: LIST_PAGE_SIZE,
      status: status || undefined,
      customer_id: customerFilter ? Number(customerFilter) : undefined,
    }),
    placeholderData: (prev) => prev,
  })
  const customers = useQuery({ queryKey: ['customers', 'picker'], queryFn: () => customersApi.list({ per_page: 100 }) })
  const eligible = useQuery({
    queryKey: ['customer-invoices', 'eligible', customerId],
    queryFn: () => customerInvoiceApi.eligibleCredits(Number(customerId)),
    enabled: !!customerId,
  })

  const create = useMutation({
    mutationFn: () => customerInvoiceApi.create({
      customer_id: Number(customerId),
      items: selected.map((id) => ({ source_type: 'sale', source_id: id })),
      due_date: dueDate || undefined,
    }),
    onSuccess: (res) => {
      toast.success('Credit invoice issued')
      setOpen(false)
      setCustomerId('')
      setSelected([])
      setDueDate('')
      void queryClient.invalidateQueries({ queryKey: ['customer-invoices'] })
      navigate(`/customers/invoices/${res.data.id}`)
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Could not issue invoice'),
  })

  const toggle = (item: CustomerSessionEligibleItem) => {
    const id = item.source_id ?? item.id
    setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  }
  const selectedTotal = (eligible.data?.data ?? [])
    .filter((item) => selected.includes(item.source_id ?? item.id))
    .reduce((sum, item) => sum + item.amount, 0)

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader title="Customer Invoices" description="Issue credit invoices from outstanding sales and track settlement.">
        {canIssue && <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New credit invoice</Button>}
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4">
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Status</Label>
            <select
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1) }}
              className="h-9 w-40 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="issued">Issued</option>
              <option value="partially_paid">Part paid</option>
              <option value="paid">Paid</option>
              <option value="voided">Voided</option>
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Customer</Label>
            <select
              value={customerFilter}
              onChange={(e) => { setCustomerFilter(e.target.value); setPage(1) }}
              className="h-9 w-52 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">All customers</option>
              {(customers.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </CardContent>
      </Card>

      {invoices.isLoading && <LoadingState rows={4} />}
      {invoices.isError && <ErrorState error={invoices.error} onRetry={() => invoices.refetch()} />}
      {!invoices.isLoading && (invoices.data?.data ?? []).length === 0 && (
        <EmptyState title="No invoices" description="Issue a credit invoice to get started." icon={<FileText className="h-6 w-6" />} />
      )}

      <CardList>
        {(invoices.data?.data ?? []).map((invoice) => (
          <ListCard
            key={invoice.id}
            title={
              <button type="button" className="text-left hover:text-primary hover:underline" onClick={() => navigate(`/customers/invoices/${invoice.id}`)}>
                {invoice.reference}
              </button>
            }
            subtitle={`${invoice.customer_name ?? 'Customer'} · ${formatDate(invoice.issue_date)}`}
            meta={<StatusBadge status={invoice.status} />}
            fields={[
              { label: 'Total', value: formatCurrency(invoice.total), mono: true },
              { label: 'Paid', value: formatCurrency(invoice.amount_paid), mono: true },
              { label: 'Balance', value: formatCurrency(invoice.balance_due), mono: true },
              { label: 'Due', value: invoice.due_date ? formatDate(invoice.due_date) : '—' },
            ]}
            actions={<Button variant="ghost" size="sm" onClick={() => navigate(`/customers/invoices/${invoice.id}`)}>View invoice</Button>}
          />
        ))}
      </CardList>

      <Pagination
        page={page}
        lastPage={invoices.data?.meta?.last_page ?? 1}
        total={invoices.data?.meta?.total}
        totalLabel="invoices"
        isFetching={invoices.isFetching}
        onPageChange={setPage}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>Issue credit invoice</DialogTitle></DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              <Label>Customer</Label>
              <select
                value={customerId}
                onChange={(e) => { setCustomerId(e.target.value); setSelected([]) }}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">Select a customer</option>
                {(customers.data?.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Due date (optional)</Label>
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            {customerId && (
              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Select outstanding credit items</p>
                {eligible.isLoading && <LoadingState rows={3} />}
                {(eligible.data?.data ?? []).map((item) => {
                  const id = item.source_id ?? item.id
                  const checked = selected.includes(id)
                  return (
                    <label
                      key={`${item.reference}-${id}`}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 text-sm ${checked ? 'border-primary bg-primary/10' : 'border-border bg-surface'}`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input type="checkbox" checked={checked} onChange={() => toggle(item)} className="accent-primary" />
                        <span className="min-w-0">
                          <span className="block truncate font-mono text-xs">{item.reference}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">{item.description}</span>
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-xs font-semibold">{formatCurrency(item.amount)}</span>
                    </label>
                  )
                })}
                {eligible.data?.data.length === 0 && <p className="text-sm text-muted-foreground">No outstanding credit items.</p>}
              </div>
            )}
            <p className="text-right font-mono text-sm font-bold">Selected: {formatCurrency(selectedTotal)} · {formatNumber(selected.length)} items</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={create.isPending} disabled={!customerId || selected.length === 0} onClick={() => create.mutate()}>
              Issue invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
