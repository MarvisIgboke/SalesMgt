import { useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Banknote, Wallet } from 'lucide-react'
import { customerDepositApi } from '@/lib/api/endpoints/customer-deposits'
import { customerRecordsApi, type CustomerLedgerStats } from '@/lib/api/endpoints/customer-records'
import { usePermissions } from '@/lib/use-permissions'
import { formatCurrency } from '@/lib/utils'
import { CustomerStatCards } from './customer-stat-cards'

/**
 * Shared 4-card ledger stats used across the entire customers module:
 * Total Credit (deposits + payments), Total Debit (sales + refunds + charges),
 * Total Receivable (negative ledger balances), Total Deposits (positive ledger balances).
 */
export function CustomerLedgerStats({
  stats,
  customerId,
  branchId,
  currency = 'NGN',
  loading = false,
  depositBalance = false,
}: {
  stats?: CustomerLedgerStats | null
  customerId?: number | null
  branchId?: number | null
  currency?: string
  loading?: boolean
  /** Show the available customer deposit balance as the fourth stat instead of the positive ledger balance. */
  depositBalance?: boolean
}) {
  const { can } = usePermissions()
  const query = useQuery({
    queryKey: ['customers', 'ledger-stats', customerId ?? null, branchId ?? null],
    queryFn: () => customerRecordsApi.ledgerStats({
      customer_id: customerId ?? undefined,
      branch_id: branchId ?? undefined,
    }),
    enabled: stats === undefined,
  })
  const depositSummary = useQuery({
    queryKey: ['customer-deposits', 'summary', 'ribbon', customerId ?? null, branchId ?? null],
    queryFn: () => customerDepositApi.summary({
      customer_id: customerId ?? undefined,
      branch_id: branchId ?? undefined,
    }),
    enabled: depositBalance && can('customer_deposit.view'),
  })

  const data = stats ?? query.data?.data
  const value = (n: number | undefined) => (loading ? '—' : formatCurrency(n ?? 0, currency))

  return (
    <CustomerStatCards
      stats={[
        {
          label: 'Total Credit',
          value: value(data?.total_credit),
          icon: ArrowDownLeft, tone: 'text-success',
          hint: 'Deposits and payments',
        },
        {
          label: 'Total Debit',
          value: value(data?.total_debit),
          icon: ArrowUpRight, tone: 'text-warning',
          hint: 'Sales, refunds and charges',
        },
        {
          label: 'Total Receivable',
          value: value(data?.total_receivable),
          icon: Wallet, tone: 'text-destructive',
          hint: 'Negative ledger balances',
        },
        {
          label: depositBalance ? 'Total Deposit Balance' : 'Total Deposits',
          value: depositBalance
            ? (loading || depositSummary.isLoading ? '—' : value(depositSummary.data?.data.available_balance ?? 0))
            : value(data?.total_deposits),
          icon: Banknote, tone: 'text-primary',
          hint: depositBalance ? 'Available customer deposit balance' : 'Positive ledger balances',
        },
      ]}
    />
  )
}
