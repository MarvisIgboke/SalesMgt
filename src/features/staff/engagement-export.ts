import { downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import type { StaffEngagementItem } from '@/lib/api/endpoints/staff'
import { formatDateTime, formatNumber } from '@/lib/utils'

export interface EngagementExportConfig {
  title: string
  filename: string
  sheetName: string
  filters: Array<{ label: string; value: string }>
  stats: Array<{ label: string; value: number | string }>
  headers: string[]
  rowValues: (row: StaffEngagementItem) => string[]
}

function businessName(): string {
  return useAppStore.getState().context?.business?.name ?? 'SalesMgt'
}

function filterLine(config: EngagementExportConfig): string {
  return config.filters.map((f) => `${f.label}: ${f.value}`).join(' · ')
}

export function exportEngagementPdf(rows: StaffEngagementItem[], config: EngagementExportConfig): void {
  const center = (text: string, width = 96) => text.padStart(Math.floor((width + text.length) / 2)).slice(0, width)
  const width = Math.max(96, config.headers.length * 16)
  const colWidth = Math.floor(width / config.headers.length)
  const pad = (values: string[]) => values.map((v, i) => (
    i === values.length - 1 ? v.slice(0, width - colWidth * (values.length - 1)) : v.slice(0, colWidth - 1).padEnd(colWidth)
  )).join('')
  const lines = [
    center(businessName(), width),
    center(config.title.toUpperCase(), width),
    center(`Generated ${formatDateTime(new Date().toISOString())}`, width),
    '-'.repeat(width),
    filterLine(config).slice(0, width),
    config.stats.map((s) => `${s.label}: ${typeof s.value === 'number' ? formatNumber(s.value) : s.value}`).join('   ').slice(0, width),
    '-'.repeat(width),
    pad(config.headers),
    '-'.repeat(width),
    ...rows.map((r) => pad(config.rowValues(r))),
    '-'.repeat(width),
    `Total records: ${formatNumber(rows.length)}`,
    `End of report · ${businessName()}`,
  ]
  downloadAccountingPdf(lines, config.filename)
}

export async function exportEngagementExcel(rows: StaffEngagementItem[], config: EngagementExportConfig): Promise<void> {
  const XLSX = await import('xlsx')
  const records = rows.map((r) => Object.fromEntries(config.headers.map((h, i) => [h, config.rowValues(r)[i] ?? ''])))
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.json_to_sheet(records)
  sheet['!cols'] = config.headers.map((h) => ({ wch: Math.max(14, h.length + 6) }))
  sheet['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: records.length, c: config.headers.length - 1 } }) }
  XLSX.utils.book_append_sheet(workbook, sheet, config.sheetName)

  const summary = XLSX.utils.aoa_to_sheet([
    [businessName()], [config.title.toUpperCase()],
    ['Generated', formatDateTime(new Date().toISOString())],
    ...config.filters.map((f): Array<string> => [f.label, f.value]),
    [], ['Metric', 'Value'],
    ...config.stats.map((s): Array<string | number> => [s.label, s.value]),
  ])
  summary['!cols'] = [{ wch: 30 }, { wch: 42 }]
  XLSX.utils.book_append_sheet(workbook, summary, 'Summary')
  XLSX.writeFile(workbook, `${config.filename}.xlsx`)
}

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c] ?? c)

export function printEngagementReport(rows: StaffEngagementItem[], config: EngagementExportConfig): void {
  const html = `
    <h1>${escape(businessName())}</h1>
    <h2>${escape(config.title)}</h2>
    <p class="meta">${escape(filterLine(config))} · Generated ${escape(formatDateTime(new Date().toISOString()))}</p>
    <div class="stats">${config.stats.map((s) => `<div><span>${escape(s.label)}</span><strong>${escape(typeof s.value === 'number' ? formatNumber(s.value) : s.value)}</strong></div>`).join('')}</div>
    <table>
      <thead><tr>${config.headers.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${config.rowValues(r).map((v) => `<td>${escape(v)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
  `
  let container = document.getElementById('engagement-print-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'engagement-print-container'
    container.className = 'engagement-print'
    document.body.appendChild(container)
  }
  container.innerHTML = html
  container.setAttribute('style', 'display:none')

  const style = document.createElement('style')
  style.id = 'engagement-print-style'
  style.innerHTML = `
    @media print {
      body * { visibility: hidden !important; }
      .engagement-print, .engagement-print * { visibility: visible !important; }
      .engagement-print { display: block !important; position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
      .engagement-print h1 { font-size: 18px; margin: 0; }
      .engagement-print h2 { font-size: 13px; margin: 2px 0 8px; text-transform: uppercase; letter-spacing: .08em; }
      .engagement-print .meta { font-size: 10px; color: #555; margin: 0 0 12px; }
      .engagement-print .stats { display: grid; grid-template-columns: repeat(${Math.min(config.stats.length, 4)}, 1fr); gap: 8px; margin-bottom: 14px; }
      .engagement-print .stats div { border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
      .engagement-print .stats span { display: block; font-size: 9px; text-transform: uppercase; color: #666; }
      .engagement-print .stats strong { display: block; font-size: 16px; margin-top: 3px; }
      .engagement-print table { width: 100%; border-collapse: collapse; font-size: 10px; }
      .engagement-print th, .engagement-print td { border: 1px solid #ddd; padding: 5px 6px; text-align: left; }
      .engagement-print th { background: #f2f2f2; font-size: 9px; text-transform: uppercase; }
      @page { margin: 12mm; }
    }
  `
  document.head.appendChild(style)
  window.print()
  window.setTimeout(() => { style.remove(); container?.remove() }, 1000)
}
