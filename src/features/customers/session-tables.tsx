import { ArrowUpRight, BookOpen, ReceiptText, X } from 'lucide-react'
import { CardActions } from '@/components/common/card-actions'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ColumnVisibilitySettings,
  useColumnVisibility,
  type ColumnDef,
} from './column-visibility'
import type { CustomerSessionItem } from '@/lib/api/endpoints/customer-sessions'
import type { CustomerDeposit } from '@/lib/api/endpoints/customer-deposits'
import { cn, formatCurrency, formatDate, formatDateTime } from '@/lib/utils'

export interface SessionLedgerRow {
  id: number
  date: string
  description: string
  debit: number
  credit: number
  balance: number
  type: string
}

const TRANSACTION_COLUMNS: ColumnDef[] = [
  { key: 'Reference', label: 'Reference' },
  { key: 'Type', label: 'Type' },
  { key: 'Attached', label: 'Attached' },
  { key: 'Attached by', label: 'Attached by' },
  { key: 'Amount', label: 'Amount' },
]

export function SessionTransactionsTable({
  rows,
  canRemove,
  onRemove,
}: {
  rows: CustomerSessionItem[]
  canRemove: boolean
  onRemove: (itemId: number) => void
}) {
  const visibility = useColumnVisibility('session-transactions', TRANSACTION_COLUMNS)
  const cols = TRANSACTION_COLUMNS.filter((c) => visibility.isVisible(c.key))

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-sunken/70">
            {cols.map((c) => (
              <TableHead
                key={c.key}
                className={cn('whitespace-nowrap font-mono text-[10px] uppercase', c.key === 'Amount' && 'text-right')}
              >
                {c.label}
              </TableHead>
            ))}
            <TableHead className="w-14 text-right">
              <ColumnVisibilitySettings columns={TRANSACTION_COLUMNS} visibility={visibility} />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={cols.length + 1} className="py-10 text-center text-xs text-muted-foreground">
                No transactions in this view.
              </TableCell>
            </TableRow>
          ) : rows.map((item) => (
            <TableRow key={item.id} className="hover:bg-surface-sunken/40">
              {cols.map((c) => (
                <TableCell key={c.key}>
                  {c.key === 'Reference'
                    ? <span className="font-mono text-xs font-bold text-primary">{item.source_reference ?? item.description ?? item.source_type}</span>
                    : c.key === 'Type'
                      ? <Badge variant="outline">{item.transaction_type}</Badge>
                      : c.key === 'Attached'
                        ? <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(item.attached_at)}</span>
                        : c.key === 'Attached by'
                          ? <span className="text-xs text-muted-foreground">{item.attached_by_name ?? 'System'}</span>
                          : c.key === 'Amount'
                            ? <span className={cn('font-mono text-xs font-bold text-right', item.amount >= 0 ? 'text-warning' : 'text-success')}>{formatCurrency(item.amount)}</span>
                            : null}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <CardActions
                  iconOnly
                  actions={canRemove
                    ? [{ label: 'Remove', icon: <X className="h-3.5 w-3.5" />, onClick: () => onRemove(item.id) }]
                    : [{ label: 'Inspect', icon: <ArrowUpRight className="h-3.5 w-3.5" />, onClick: () => undefined }]}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

const LEDGER_COLUMNS: ColumnDef[] = [
  { key: 'Date', label: 'Date' },
  { key: 'Description', label: 'Description' },
  { key: 'Type', label: 'Type' },
  { key: 'Debit', label: 'Debit' },
  { key: 'Credit', label: 'Credit' },
  { key: 'Balance', label: 'Balance' },
]

export function SessionLedgerTable({ rows }: { rows: SessionLedgerRow[] }) {
  const visibility = useColumnVisibility('session-ledger', LEDGER_COLUMNS)
  const cols = LEDGER_COLUMNS.filter((c) => visibility.isVisible(c.key))

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-sunken/70">
            {cols.map((c) => (
              <TableHead
                key={c.key}
                className={cn('whitespace-nowrap font-mono text-[10px] uppercase', /debit|credit|balance/i.test(c.key) && 'text-right')}
              >
                {c.label}
              </TableHead>
            ))}
            <TableHead className="w-14 text-right">
              <ColumnVisibilitySettings columns={LEDGER_COLUMNS} visibility={visibility} />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={cols.length + 1} className="py-10 text-center text-xs text-muted-foreground">
                No ledger entries in this view.
              </TableCell>
            </TableRow>
          ) : rows.map((row) => (
            <TableRow key={row.id} className="hover:bg-surface-sunken/40">
              {cols.map((c) => (
                <TableCell key={c.key}>
                  {c.key === 'Date'
                    ? <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(row.date)}</span>
                    : c.key === 'Description'
                      ? <span className="text-xs font-bold">{row.description}</span>
                      : c.key === 'Type'
                        ? <Badge variant="outline">{row.type.replace(/_/g, ' ')}</Badge>
                        : c.key === 'Debit'
                          ? <span className={cn('font-mono text-xs font-bold text-right', row.debit > 0 ? 'text-warning' : 'text-muted-foreground/40')}>{row.debit > 0 ? formatCurrency(row.debit) : '—'}</span>
                          : c.key === 'Credit'
                            ? <span className={cn('font-mono text-xs font-bold text-right', row.credit > 0 ? 'text-success' : 'text-muted-foreground/40')}>{row.credit > 0 ? formatCurrency(row.credit) : '—'}</span>
                            : c.key === 'Balance'
                              ? <span className={cn('font-mono text-xs font-bold text-right', row.balance < 0 ? 'text-warning' : 'text-success')}>{formatCurrency(row.balance)}</span>
                              : null}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <CardActions
                  iconOnly
                  actions={[{ label: 'View transaction', icon: <BookOpen className="h-3.5 w-3.5" />, onClick: () => undefined }]}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

const DEPOSIT_COLUMNS: ColumnDef[] = [
  { key: 'Reference', label: 'Reference' },
  { key: 'Method', label: 'Method' },
  { key: 'Date', label: 'Date' },
  { key: 'Deposited', label: 'Deposited' },
  { key: 'Available', label: 'Available' },
  { key: 'Status', label: 'Status' },
]

export function SessionDepositsTable({
  rows,
  onGenerateReceipt,
}: {
  rows: CustomerDeposit[]
  onGenerateReceipt: (deposit: CustomerDeposit) => void
}) {
  const visibility = useColumnVisibility('session-deposits', DEPOSIT_COLUMNS)
  const cols = DEPOSIT_COLUMNS.filter((c) => visibility.isVisible(c.key))

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/80 bg-surface-elevated">
      <Table>
        <TableHeader>
          <TableRow className="bg-surface-sunken/70">
            {cols.map((c) => (
              <TableHead
                key={c.key}
                className={cn('whitespace-nowrap font-mono text-[10px] uppercase', /deposited|available/i.test(c.key) && 'text-right')}
              >
                {c.label}
              </TableHead>
            ))}
            <TableHead className="w-14 text-right">
              <ColumnVisibilitySettings columns={DEPOSIT_COLUMNS} visibility={visibility} />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={cols.length + 1} className="py-10 text-center text-xs text-muted-foreground">
                No deposits in this view.
              </TableCell>
            </TableRow>
          ) : rows.map((deposit) => (
            <TableRow key={deposit.id} className="hover:bg-surface-sunken/40">
              {cols.map((c) => (
                <TableCell key={c.key}>
                  {c.key === 'Reference'
                    ? <span className="font-mono text-xs font-bold text-primary">{deposit.reference}</span>
                    : c.key === 'Method'
                      ? <span className="font-mono text-[10px] uppercase text-muted-foreground">{deposit.method ?? 'cash'}</span>
                      : c.key === 'Date'
                        ? <span className="font-mono text-[10px] text-muted-foreground">{formatDate(deposit.created_at)}</span>
                        : c.key === 'Deposited'
                          ? <span className="font-mono text-xs text-right">{formatCurrency(deposit.amount)}</span>
                          : c.key === 'Available'
                                ? <span className="font-mono text-xs font-bold text-right text-success">{formatCurrency(deposit.available_balance)}</span>
                                : c.key === 'Status'
                                  ? <Badge variant="outline">{deposit.status.replace(/_/g, ' ')}</Badge>
                                  : null}
                </TableCell>
              ))}
              <TableCell className="text-right">
                <CardActions
                  iconOnly
                  actions={[{ label: 'Generate receipt', icon: <ReceiptText className="h-3.5 w-3.5" />, onClick: () => onGenerateReceipt(deposit) }]}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
