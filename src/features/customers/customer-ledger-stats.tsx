import { useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Banknote, Wallet } from 'lucide-react'
import { customerRecordsApi, type CustomerLedgerStats } from '@/lib/api/endpoints/customer-records'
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
}: {
  stats?: CustomerLedgerStats | null
  customerId?: number | null
  branchId?: number | null
  currency?: string
  loading?: boolean
}) {
  const query = useQuery({
    queryKey: ['customers', 'ledger-stats', customerId ?? null, branchId ?? null],
    queryFn: () => customerRecordsApi.ledgerStats({
      customer_id: customerId ?? undefined,
      branch_id: branchId ?? undefined,
    }),
    enabled: stats === undefined,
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
          label: 'Total Deposits',
          value: value(data?.total_deposits),
          icon: Banknote, tone: 'text-primary',
          hint: 'Positive ledger balances',
        },
      ]}
    />
  )
}
