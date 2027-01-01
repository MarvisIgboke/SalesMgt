import { downloadAccountingPdf } from '@/features/accounting/accounting-document'
import { useAppStore } from '@/stores/app'
import { formatDateTime, formatNumber } from '@/lib/utils'

export interface ActivityExportSection {
  title: string
  headers: string[]
  rows: string[][]
}

export interface ActivityExportConfig {
  title: string
  filename: string
  filters: Array<{ label: string; value: string }>
  stats: Array<{ label: string; value: string | number }>
  sections: ActivityExportSection[]
}

function businessName(): string {
  return useAppStore.getState().context?.business?.name ?? 'SalesMgt'
}

function filterLine(config: ActivityExportConfig): string {
  return config.filters.map((f) => `${f.label}: ${f.value}`).join(' · ')
}

export function exportActivityPdf(config: ActivityExportConfig): void {
  const width = 96
  const center = (text: string) => text.padStart(Math.floor((width + text.length) / 2)).slice(0, width)
  const lines = [
    center(businessName()),
    center(config.title.toUpperCase()),
    center(`Generated ${formatDateTime(new Date().toISOString())}`),
    '-'.repeat(width),
    filterLine(config).slice(0, width),
    config.stats.map((s) => `${s.label}: ${typeof s.value === 'number' ? formatNumber(s.value) : s.value}`).join('   ').slice(0, width),
    '-'.repeat(width),
  ]
  for (const section of config.sections) {
    lines.push(section.title.toUpperCase(), '-'.repeat(width), section.headers.map((h) => h.slice(0, 15).padEnd(16)).join('').slice(0, width))
    for (const row of section.rows) {
      lines.push(row.map((v) => v.slice(0, 15).padEnd(16)).join('').slice(0, width))
    }
    lines.push('-'.repeat(width))
  }
  lines.push(`End of report · ${businessName()}`)
  downloadAccountingPdf(lines, config.filename)
}

export async function exportActivityExcel(config: ActivityExportConfig): Promise<void> {
  const XLSX = await import('xlsx')
  const workbook = XLSX.utils.book_new()
  for (const section of config.sections) {
    const records = section.rows.map((r) => Object.fromEntries(section.headers.map((h, i) => [h, r[i] ?? ''])))
    const sheet = XLSX.utils.json_to_sheet(records)
    sheet['!cols'] = section.headers.map((h) => ({ wch: Math.max(14, h.length + 6) }))
    XLSX.utils.book_append_sheet(workbook, sheet, section.title.slice(0, 30))
  }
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

export function printActivityReport(config: ActivityExportConfig): void {
  const html = `
    <h1>${escape(businessName())}</h1>
    <h2>${escape(config.title)}</h2>
    <p class="meta">${escape(filterLine(config))} · Generated ${escape(formatDateTime(new Date().toISOString()))}</p>
    <div class="stats">${config.stats.map((s) => `<div><span>${escape(s.label)}</span><strong>${escape(typeof s.value === 'number' ? formatNumber(s.value) : s.value)}</strong></div>`).join('')}</div>
    ${config.sections.map((section) => `
      <h3>${escape(section.title)} (${section.rows.length})</h3>
      <table>
        <thead><tr>${section.headers.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead>
        <tbody>${section.rows.map((r) => `<tr>${r.map((v) => `<td>${escape(v)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    `).join('')}
  `
  let container = document.getElementById('activity-print-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'activity-print-container'
    container.className = 'activity-print'
    document.body.appendChild(container)
  }
  container.innerHTML = html
  container.setAttribute('style', 'display:none')

  const style = document.createElement('style')
  style.id = 'activity-print-style'
  style.innerHTML = `
    @media print {
      body * { visibility: hidden !important; }
      .activity-print, .activity-print * { visibility: visible !important; }
      .activity-print { display: block !important; position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
      .activity-print h1 { font-size: 18px; margin: 0; }
      .activity-print h2 { font-size: 13px; margin: 2px 0 8px; text-transform: uppercase; letter-spacing: .08em; }
      .activity-print h3 { font-size: 11px; margin: 14px 0 6px; text-transform: uppercase; }
      .activity-print .meta { font-size: 10px; color: #555; margin: 0 0 12px; }
      .activity-print .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
      .activity-print .stats div { border: 1px solid #ddd; border-radius: 8px; padding: 8px; }
      .activity-print .stats span { display: block; font-size: 9px; text-transform: uppercase; color: #666; }
      .activity-print .stats strong { display: block; font-size: 16px; margin-top: 3px; }
      .activity-print table { width: 100%; border-collapse: collapse; font-size: 9px; margin-bottom: 10px; }
      .activity-print th, .activity-print td { border: 1px solid #ddd; padding: 4px 5px; text-align: left; }
      .activity-print th { background: #f2f2f2; font-size: 9px; text-transform: uppercase; }
      @page { margin: 12mm; }
    }
  `
  document.head.appendChild(style)
  window.print()
  window.setTimeout(() => { style.remove(); container?.remove() }, 1000)
}
