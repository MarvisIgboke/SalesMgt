import { downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import type { HrAttendance } from '@/lib/api/endpoints/hr'
import { formatDate, formatDateTime, formatNumber } from '@/lib/utils'

export interface AttendanceExportFilters {
  from: string
  to: string
  staffName: string
}

export interface AttendanceExportSummary {
  total_records: number
  total_duty_hours: number
  total_late_clock_in: number
  total_early_clock_out: number
}

const timeOnly = (value: string | null): string => (value ? value.slice(11, 16) : '—')

export function attendanceStatus(row: HrAttendance): string {
  const flags: string[] = []
  if (row.is_late) flags.push(`Late ${row.late_minutes ?? 0}m`)
  if (row.is_early_out) flags.push(`Early out ${row.early_out_minutes ?? 0}m`)
  return flags.length ? flags.join(' · ') : 'On time'
}

function businessName(): string {
  return useAppStore.getState().context?.business?.name ?? 'SalesMgt'
}

function filterLabel(filters: AttendanceExportFilters): string {
  return `${filters.from || 'Start'} to ${filters.to || 'Today'} · Staff: ${filters.staffName}`
}

/** Monospaced branded PDF matching the app's accounting document template. */
export function exportAttendancePdf(
  rows: HrAttendance[],
  summary: AttendanceExportSummary,
  filters: AttendanceExportFilters,
): void {
  const line = (text: string) => text.slice(0, 96)
  const center = (text: string, width = 96) => text.padStart(Math.floor((width + text.length) / 2)).slice(0, width)
  const header = 'DATE'.padEnd(12) + 'STAFF'.padEnd(20) + 'TIME PLAN'.padEnd(18) + 'IN'.padEnd(7) + 'OUT'.padEnd(7) + 'HRS'.padEnd(7) + 'STATUS'
  const lines: string[] = [
    center(businessName()),
    center('ATTENDANCE RECORDS'),
    center(`Generated ${formatDateTime(new Date().toISOString())}`),
    '-'.repeat(96),
    `Range: ${filterLabel(filters)}`.slice(0, 96),
    `Records: ${formatNumber(summary.total_records)}   Duty hours: ${formatNumber(summary.total_duty_hours)}h   Late IN: ${formatNumber(summary.total_late_clock_in)}   Early OUT: ${formatNumber(summary.total_early_clock_out)}`,
    '-'.repeat(96),
    line(header),
    '-'.repeat(96),
  ]

  for (const r of rows) {
    lines.push(line(
      (r.date ? formatDate(r.date) : '—').slice(0, 11).padEnd(12) +
      (r.user_name ?? '—').slice(0, 19).padEnd(20) +
      (r.time_plan_name ?? '—').slice(0, 17).padEnd(18) +
      timeOnly(r.check_in).padEnd(7) +
      timeOnly(r.check_out).padEnd(7) +
      `${formatNumber(r.hours)}h`.padEnd(7) +
      attendanceStatus(r),
    ))
  }

  lines.push('-'.repeat(96), `Total duty hours: ${formatNumber(summary.total_duty_hours)}h`, `End of report · ${businessName()}`)
  downloadAccountingPdf(lines, 'attendance-records')
}

/** Real .xlsx workbook with a Records sheet and a Summary sheet. */
export async function exportAttendanceExcel(
  rows: HrAttendance[],
  summary: AttendanceExportSummary,
  filters: AttendanceExportFilters,
): Promise<void> {
  const XLSX = await import('xlsx')
  const records = rows.map((r) => ({
    Date: r.date ? formatDate(r.date) : '',
    Staff: r.user_name ?? '',
    'Time Plan': r.time_plan_name ?? '',
    'Check In': r.check_in ?? '',
    'Check Out': r.check_out ?? '',
    'Hours Worked': Number(r.hours ?? 0),
    'Expected Hours': r.expected_hours ?? '',
    'Hours Variance': r.hours_variance ?? '',
    'Late Clock-IN': r.is_late ? 'Yes' : 'No',
    'Late Minutes': Number(r.late_minutes ?? 0),
    'Early Clock-OUT': r.is_early_out ? 'Yes' : 'No',
    'Early Minutes': Number(r.early_out_minutes ?? 0),
    Status: attendanceStatus(r),
    'GPS Latitude': r.check_in_location?.lat ?? '',
    'GPS Longitude': r.check_in_location?.lng ?? '',
    Note: r.note ?? '',
  }))

  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.json_to_sheet(records)
  sheet['!cols'] = [
    { wch: 14 }, { wch: 22 }, { wch: 20 }, { wch: 22 }, { wch: 22 },
    { wch: 13 }, { wch: 15 }, { wch: 15 }, { wch: 14 }, { wch: 13 },
    { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 13 }, { wch: 13 }, { wch: 26 },
  ]
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: records.length, c: 15 } }) }
  XLSX.utils.book_append_sheet(workbook, sheet, 'Attendance Records')

  const summarySheet = XLSX.utils.aoa_to_sheet([
    [businessName()],
    ['ATTENDANCE RECORDS SUMMARY'],
    ['Generated', formatDateTime(new Date().toISOString())],
    ['Date range', `${filters.from || 'Start'} to ${filters.to || 'Today'}`],
    ['Staff', filters.staffName],
    [],
    ['Metric', 'Value'],
    ['Total Attendance Record', summary.total_records],
    ['Total Duty Hours', summary.total_duty_hours],
    ['Total Late Clock-IN', summary.total_late_clock_in],
    ['Total Early Clock-OUT', summary.total_early_clock_out],
  ])
  summarySheet['!cols'] = [{ wch: 28 }, { wch: 26 }]
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary')

  XLSX.writeFile(workbook, 'attendance-records.xlsx')
}

/** Print a clean, styled report of the currently filtered attendance records. */
export function printAttendanceRecords(
  rows: HrAttendance[],
  summary: AttendanceExportSummary,
  filters: AttendanceExportFilters,
): void {
  const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c] ?? c)

  const html = `
    <h1>${escape(businessName())}</h1>
    <h2>Attendance Records</h2>
    <p class="meta">${escape(filterLabel(filters))} · Generated ${escape(formatDateTime(new Date().toISOString()))}</p>
    <div class="stats">
      <div><span>Total Attendance Record</span><strong>${formatNumber(summary.total_records)}</strong></div>
      <div><span>Total Duty Hours</span><strong>${formatNumber(summary.total_duty_hours)}h</strong></div>
      <div><span>Total Late Clock-IN</span><strong>${formatNumber(summary.total_late_clock_in)}</strong></div>
      <div><span>Total Early Clock-OUT</span><strong>${formatNumber(summary.total_early_clock_out)}</strong></div>
    </div>
    <table>
      <thead><tr><th>Date</th><th>Staff</th><th>Time Plan</th><th>Check In</th><th>Check Out</th><th>Hours</th><th>Expected</th><th>Status</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${escape(r.date ? formatDate(r.date) : '—')}</td>
        <td>${escape(r.user_name ?? '—')}</td>
        <td>${escape(r.time_plan_name ?? '—')}</td>
        <td>${escape(timeOnly(r.check_in))}</td>
        <td>${escape(timeOnly(r.check_out))}</td>
        <td>${escape(`${formatNumber(r.hours)}h`)}</td>
        <td>${escape(r.expected_hours == null ? '—' : `${formatNumber(r.expected_hours)}h`)}</td>
        <td>${escape(attendanceStatus(r))}</td>
      </tr>`).join('')}</tbody>
    </table>
  `

  let container = document.getElementById('attendance-print-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'attendance-print-container'
    container.className = 'attendance-print'
    document.body.appendChild(container)
  }
  container.innerHTML = html
  container.setAttribute('style', 'display:none')

  const style = document.createElement('style')
  style.id = 'attendance-print-style'
  style.innerHTML = `
    @media print {
      body * { visibility: hidden !important; }
      .attendance-print, .attendance-print * { visibility: visible !important; }
      .attendance-print { display: block !important; position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
      .attendance-print h1 { font-size: 18px; margin: 0; }
      .attendance-print h2 { font-size: 13px; margin: 2px 0 8px; text-transform: uppercase; letter-spacing: .08em; }
      .attendance-print .meta { font-size: 10px; color: #555; margin: 0 0 12px; }
      .attendance-print .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
      .attendance-print .stats div { border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
      .attendance-print .stats span { display: block; font-size: 9px; text-transform: uppercase; color: #666; }
      .attendance-print .stats strong { display: block; font-size: 16px; margin-top: 3px; }
      .attendance-print table { width: 100%; border-collapse: collapse; font-size: 10px; }
      .attendance-print th, .attendance-print td { border: 1px solid #ddd; padding: 5px 6px; text-align: left; }
      .attendance-print th { background: #f2f2f2; font-size: 9px; text-transform: uppercase; }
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
