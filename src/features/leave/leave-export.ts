import { downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import type { HrLeaveRequest, HrLeaveSummary } from '@/lib/api/endpoints/hr'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/utils'

export interface LeaveExportFilters {
  from: string
  to: string
  staffName: string
  status: string
}

function businessName(): string {
  return useAppStore.getState().context?.business?.name ?? 'SalesMgt'
}

function filterLabel(filters: LeaveExportFilters): string {
  return `${filters.from || 'Start'} to ${filters.to || 'Today'} · Staff: ${filters.staffName} · Status: ${filters.status || 'All'}`
}

/** Monospaced branded PDF matching the app's accounting document template. */
export function exportLeavePdf(
  rows: HrLeaveRequest[],
  summary: HrLeaveSummary,
  filters: LeaveExportFilters,
): void {
  const line = (text: string) => text.slice(0, 96)
  const center = (text: string, width = 96) => text.padStart(Math.floor((width + text.length) / 2)).slice(0, width)
  const header = 'STAFF'.padEnd(20) + 'TYPE'.padEnd(16) + 'FROM'.padEnd(13) + 'TO'.padEnd(13) + 'DAYS'.padEnd(7) + 'ALLOWANCE'.padEnd(14) + 'STATUS'.padEnd(10) + 'REASON'
  const lines: string[] = [
    center(businessName()),
    center('LEAVE REQUESTS'),
    center(`Generated ${formatDateTime(new Date().toISOString())}`),
    '-'.repeat(96),
    line(`Filters: ${filterLabel(filters)}`),
    `Active: ${formatNumber(summary.total_active_leave)}   Pending: ${formatNumber(summary.total_pending_leave_requests)}   Approved: ${formatNumber(summary.total_approved_leave)}   Rejected: ${formatNumber(summary.total_rejected_leave_request)}`,
    '-'.repeat(96),
    line(header),
    '-'.repeat(96),
  ]

  for (const r of rows) {
    lines.push(line(
      (r.user_name ?? '—').slice(0, 19).padEnd(20) +
      (r.leave_type ?? '—').slice(0, 15).padEnd(16) +
      (r.from_date ? formatDate(r.from_date) : '—').slice(0, 12).padEnd(13) +
      (r.to_date ? formatDate(r.to_date) : '—').slice(0, 12).padEnd(13) +
      formatNumber(r.days).padEnd(7) +
      formatCurrency(r.allowance_amount ?? 0).slice(0, 13).padEnd(14) +
      (r.status ?? '').slice(0, 9).padEnd(10) +
      (r.reason ?? '').replace(/\s+/g, ' '),
    ))
  }

  lines.push('-'.repeat(96), `Total records: ${formatNumber(rows.length)}`, `End of report · ${businessName()}`)
  downloadAccountingPdf(lines, 'leave-requests')
}

/** Real .xlsx workbook with Leave Requests and Summary sheets. */
export async function exportLeaveExcel(
  rows: HrLeaveRequest[],
  summary: HrLeaveSummary,
  filters: LeaveExportFilters,
): Promise<void> {
  const XLSX = await import('xlsx')
  const records = rows.map((r) => ({
    Staff: r.user_name ?? '',
    'Leave Type': r.leave_type ?? '',
    'From Date': r.from_date ? formatDate(r.from_date) : '',
    'To Date': r.to_date ? formatDate(r.to_date) : '',
    Days: Number(r.days ?? 0),
    'Allowance Amount': Number(r.allowance_amount ?? 0),
    Status: r.status ?? '',
    Reason: r.reason ?? '',
    'Approved By': r.approved_by_name ?? '',
    'Decision Note': r.decision_note ?? '',
    'Documents': r.documents?.map((d) => d.original_name).join(', ') ?? '',
  }))

  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.json_to_sheet(records)
  sheet['!cols'] = [
    { wch: 22 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 8 },
    { wch: 18 }, { wch: 12 }, { wch: 40 }, { wch: 20 }, { wch: 26 }, { wch: 30 },
  ]
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: records.length, c: 10 } }) }
  XLSX.utils.book_append_sheet(workbook, sheet, 'Leave Requests')

  const summarySheet = XLSX.utils.aoa_to_sheet([
    [businessName()],
    ['LEAVE REQUESTS SUMMARY'],
    ['Generated', formatDateTime(new Date().toISOString())],
    ['Filters', filterLabel(filters)],
    [],
    ['Metric', 'Value'],
    ['Total Active Leave', summary.total_active_leave],
    ['Total Pending Leave Requests', summary.total_pending_leave_requests],
    ['Total Approved Leave', summary.total_approved_leave],
    ['Total Rejected Leave Request', summary.total_rejected_leave_request],
  ])
  summarySheet['!cols'] = [{ wch: 32 }, { wch: 40 }]
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary')

  XLSX.writeFile(workbook, 'leave-requests.xlsx')
}

/** Print a clean, styled report of the currently filtered leave requests. */
export function printLeaveRecords(
  rows: HrLeaveRequest[],
  summary: HrLeaveSummary,
  filters: LeaveExportFilters,
): void {
  const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c] ?? c)

  const html = `
    <h1>${escape(businessName())}</h1>
    <h2>Leave Requests</h2>
    <p class="meta">${escape(filterLabel(filters))} · Generated ${escape(formatDateTime(new Date().toISOString()))}</p>
    <div class="stats">
      <div><span>Total Active Leave</span><strong>${formatNumber(summary.total_active_leave)}</strong></div>
      <div><span>Total Pending Leave Requests</span><strong>${formatNumber(summary.total_pending_leave_requests)}</strong></div>
      <div><span>Total Approved Leave</span><strong>${formatNumber(summary.total_approved_leave)}</strong></div>
      <div><span>Total Rejected Leave Request</span><strong>${formatNumber(summary.total_rejected_leave_request)}</strong></div>
    </div>
    <table>
      <thead><tr><th>Staff</th><th>Leave Type</th><th>From</th><th>To</th><th>Days</th><th>Allowance</th><th>Status</th><th>Reason</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${escape(r.user_name ?? '—')}</td>
        <td>${escape(r.leave_type ?? '—')}</td>
        <td>${escape(r.from_date ? formatDate(r.from_date) : '—')}</td>
        <td>${escape(r.to_date ? formatDate(r.to_date) : '—')}</td>
        <td>${escape(formatNumber(r.days))}</td>
        <td>${escape(formatCurrency(r.allowance_amount ?? 0))}</td>
        <td>${escape(r.status ?? '')}</td>
        <td>${escape(r.reason ?? '—')}</td>
      </tr>`).join('')}</tbody>
    </table>
  `

  let container = document.getElementById('leave-print-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'leave-print-container'
    container.className = 'leave-print'
    document.body.appendChild(container)
  }
  container.innerHTML = html
  container.setAttribute('style', 'display:none')

  const style = document.createElement('style')
  style.id = 'leave-print-style'
  style.innerHTML = `
    @media print {
      body * { visibility: hidden !important; }
      .leave-print, .leave-print * { visibility: visible !important; }
      .leave-print { display: block !important; position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
      .leave-print h1 { font-size: 18px; margin: 0; }
      .leave-print h2 { font-size: 13px; margin: 2px 0 8px; text-transform: uppercase; letter-spacing: .08em; }
      .leave-print .meta { font-size: 10px; color: #555; margin: 0 0 12px; }
      .leave-print .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
      .leave-print .stats div { border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
      .leave-print .stats span { display: block; font-size: 9px; text-transform: uppercase; color: #666; }
      .leave-print .stats strong { display: block; font-size: 16px; margin-top: 3px; }
      .leave-print table { width: 100%; border-collapse: collapse; font-size: 10px; }
      .leave-print th, .leave-print td { border: 1px solid #ddd; padding: 5px 6px; text-align: left; }
      .leave-print th { background: #f2f2f2; font-size: 9px; text-transform: uppercase; }
      @page { margin: 12mm; }
    }
  `
  document.head.appendChild(style)
  window.print()
  window.setTimeout(() => {
    style.remove()
    container?.remove()
  }, 1000)
}
