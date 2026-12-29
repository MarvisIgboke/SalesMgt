import { ArrowUpRight, BookOpen, CalendarClock, CreditCard, Eye, FileText, Receipt } from 'lucide-react'
import { CardActions } from '@/components/common/card-actions'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  ColumnVisibilitySettings,
  useColumnVisibility,
  type ColumnDef,
} from './column-visibility'
import type { CustomerCard } from '@/lib/api/endpoints/customers'
import type { CustomerSession } from '@/lib/api/endpoints/customer-sessions'
import { cn, formatCurrency, formatDate, formatNumber } from '@/lib/utils'

const CUSTOMER_COLUMNS: ColumnDef[] = [
  { key: 'Name', label: 'Customer' },
  { key: 'Account', label: 'Account' },
  { key: 'Tier', label: 'Tier' },
  { key: 'Contact', label: 'Phone / Email' },
  { key: 'Orders', label: 'Orders' },
  { key: 'Lifetime spend', label: 'Lifetime spend' },
  { key: 'Credit limit', label: 'Credit limit' },
  { key: 'Outstanding', label: 'Outstanding' },
  { key: 'Utilisation', label: 'Utilisation' },
  { key: 'Status', label: 'Status' },
]

export function CustomersTable({
  rows,
  currency,
  onProfile,
  onSessions,
  onSales,
  onInvoices,
  onLedger,
  onPayment,
  onEdit,
  canCredit = false,
  canEdit = false,
}: {
  rows: CustomerCard[]
  currency: string
  onProfile: (card: CustomerCard) => void
  onSessions: (card: CustomerCard) => void
  onSales: (card: CustomerCard) => void
  onInvoices: (card: CustomerCard) => void
  onLedger: (card: CustomerCard) => void
  onPayment: (card: CustomerCard) => void
  canCredit?: boolean
  canEdit?: boolean
  onEdit: (card: CustomerCard) => void
}) {
  const visibility = useColumnVisibility('customers-directory', CUSTOMER_COLUMNS)
  const cols = CUSTOMER_COLUMNS.filter((c) => visibility.isVisible(c.key))

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          {cols.map((c) => (
            <TableHead key={c.key} className={cn('whitespace-nowrap font-mono text-[10px] uppercase', /spend|limit|outstanding/i.test(c.key) && 'text-right')}>
              {c.label}
            </TableHead>
          ))}
          <TableHead className="w-14 text-right">
            <ColumnVisibilitySettings columns={CUSTOMER_COLUMNS} visibility={visibility} />
          </TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow><TableCell colSpan={cols.length + 1} className="py-10 text-center text-xs text-muted-foreground">No customers in this view.</TableCell></TableRow>
          ) : rows.map((card) => (
            <TableRow key={card.id} className="hover:bg-surface-sunken/40">
              {cols.map((c) => (
                <TableCell key={c.key}>
                  {c.key === 'Name' ? <button type="button" onClick={() => onProfile(card)} className="text-left text-xs font-bold text-primary hover:underline">{card.name}</button>
                    : c.key === 'Account' ? <span className="font-mono text-[10px] text-muted-foreground">{card.account_code}</span>
                    : c.key === 'Tier' ? <Badge variant="outline">{card.tier}</Badge>
                    : c.key === 'Contact' ? <span className="text-xs text-muted-foreground">{card.phone ?? card.email ?? '—'}</span>
                    : c.key === 'Orders' ? <span className="font-mono text-xs font-bold">{formatNumber(card.orders_total)}</span>
                    : c.key === 'Lifetime spend' ? <span className="font-mono text-xs font-bold text-right">{formatCurrency(card.lifetime_spend, currency)}</span>
                    : c.key === 'Credit limit' ? <span className="font-mono text-xs text-right">{card.credit_limit == null ? '—' : formatCurrency(card.credit_limit, currency)}</span>
                    : c.key === 'Outstanding' ? <span className={cn('font-mono text-xs font-bold text-right', card.outstanding_balance > 0 && 'text-warning')}>{formatCurrency(card.outstanding_balance, currency)}</span>
                    : c.key === 'Utilisation' ? <span className="font-mono text-xs text-muted-foreground">{formatNumber(card.utilisation_pct)}%</span>
                    : c.key === 'Status' ? <Badge variant={card.over_limit ? 'destructive' : 'success'}>{card.over_limit ? 'Over limit' : 'Active'}</Badge>
                    : null}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <CardActions iconOnly actions={[
                  { label: 'Profile', icon: <Eye className="h-3.5 w-3.5" />, onClick: () => onProfile(card) },
                  { label: 'Sales', icon: <Receipt className="h-3.5 w-3.5" />, onClick: () => onSales(card) },
                  { label: 'Invoices', icon: <FileText className="h-3.5 w-3.5" />, onClick: () => onInvoices(card) },
                  { label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: () => onLedger(card) },
                  { label: 'Sessions', icon: <CalendarClock className="h-3.5 w-3.5" />, onClick: () => onSessions(card) },
                  ...(canCredit ? [{ label: 'Record payment', icon: <CreditCard className="h-3.5 w-3.5" />, onClick: () => onPayment(card) }] : []),
                  ...(canEdit ? [{ label: 'Edit customer', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => onEdit(card) }] : []),
                ]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

const SESSION_COLUMNS: ColumnDef[] = [
  { key: 'Reference', label: 'Reference' },
  { key: 'Customer', label: 'Customer' },
  { key: 'Branch', label: 'Branch' },
  { key: 'Opened', label: 'Opened' },
  { key: 'Tx', label: 'Tx' },
  { key: 'Sales', label: 'Sales' },
  { key: 'Net', label: 'Net' },
  { key: 'Sale limit', label: 'Sale limit' },
  { key: 'Status', label: 'Status' },
]

export function CustomerSessionsTable({
  rows,
  onOpen,
  onLedger,
  onCustomerSessions,
}: {
  rows: CustomerSession[]
  onOpen: (id: number) => void
  onLedger: (customerId: number) => void
  onCustomerSessions: (customerId: number) => void
}) {
  const visibility = useColumnVisibility('customers-sessions', SESSION_COLUMNS)
  const cols = SESSION_COLUMNS.filter((c) => visibility.isVisible(c.key))

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader><TableRow className="bg-surface-sunken/70">
          {cols.map((c) => (
            <TableHead key={c.key} className={cn('whitespace-nowrap font-mono text-[10px] uppercase', /sales|net|limit/i.test(c.key) && 'text-right')}>
              {c.label}
            </TableHead>
          ))}
          <TableHead className="w-14 text-right">
            <ColumnVisibilitySettings columns={SESSION_COLUMNS} visibility={visibility} />
          </TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow><TableCell colSpan={cols.length + 1} className="py-10 text-center text-xs text-muted-foreground">No sessions in this view.</TableCell></TableRow>
          ) : rows.map((session) => (
            <TableRow key={session.id} className="hover:bg-surface-sunken/40">
              {cols.map((c) => (
                <TableCell key={c.key}>
                  {c.key === 'Reference' ? <button type="button" onClick={() => onOpen(session.id)} className="font-mono text-xs font-bold text-primary hover:underline">{session.reference}</button>
                    : c.key === 'Customer' ? <span className="text-xs">{session.customer_name ?? '—'}</span>
                    : c.key === 'Branch' ? <span className="text-xs text-muted-foreground">{session.branch_name ?? '—'}</span>
                    : c.key === 'Opened' ? <span className="font-mono text-[10px] text-muted-foreground">{formatDate(session.opened_at)}</span>
                    : c.key === 'Tx' ? <span className="font-mono text-xs">{formatNumber(session.total_transactions)}</span>
                    : c.key === 'Sales' ? <span className="font-mono text-xs text-right">{formatCurrency(session.total_sales)}</span>
                    : c.key === 'Net' ? <span className="font-mono text-xs font-bold text-right">{formatCurrency(session.net_position)}</span>
                    : c.key === 'Sale limit' ? <span className="font-mono text-xs text-right">{session.sale_limit == null ? '—' : formatCurrency(session.sale_limit)}</span>
                    : c.key === 'Status' ? <Badge variant={session.status === 'open' ? 'success' : 'outline'}>{session.status.replace(/_/g, ' ')}</Badge>
                    : null}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <CardActions iconOnly actions={[
                  { label: 'Open session', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => onOpen(session.id) },
                  { label: 'Customer sessions', icon: <CalendarClock className="h-3.5 w-3.5" />, onClick: () => onCustomerSessions(session.customer_id) },
                  { label: 'Ledger', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: () => onLedger(session.customer_id) },
                ]} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
