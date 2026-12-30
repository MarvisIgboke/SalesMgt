import type { CustomerVirtualLedger, VirtualLedgerLine } from '@/lib/api/endpoints/customer-virtual-ledgers'
import { formatCurrency, formatDate, formatDateTime, triggerDownload } from '@/lib/utils'

/** Styled, branded Virtual Ledger document rendered to PDF / PNG with no external dependencies. */
export type VirtualLedgerPrintData = Pick<
  CustomerVirtualLedger,
  | 'reference' | 'title' | 'notes' | 'created_at' | 'created_by_name'
  | 'customer_name' | 'customer_account_code' | 'customer_tier' | 'customer_phone' | 'customer_address'
  | 'lines' | 'total_debit' | 'total_credit' | 'closing_balance' | 'balance_type'
>

const PAGE_W = 620
const PAGE_H = 877
const SCALE = 2
const MARGIN = 36
const INNER_W = PAGE_W - MARGIN * 2
const ROWS_PER_PAGE = 19

const COLORS = {
  primary: '#4f00d0',
  primaryLight: '#f5f3ff',
  ink: '#111827',
  muted: '#6b7280',
  border: '#d8d5e5',
  rowAlt: '#faf9fe',
  success: '#059669',
  warning: '#d97706',
  destructive: '#dc2626',
  white: '#ffffff',
}

const COLS = [
  { label: 'Date', x: 0, w: 66, align: 'left' as const },
  { label: 'Type / Ref', x: 66, w: 104, align: 'left' as const },
  { label: 'Description', x: 170, w: 176, align: 'left' as const },
  { label: 'Debit', x: 346, w: 66, align: 'right' as const },
  { label: 'Credit', x: 412, w: 66, align: 'right' as const },
  { label: 'Balance', x: 478, w: 70, align: 'right' as const },
]

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, opts: {
  size?: number; bold?: boolean; color?: string; align?: CanvasTextAlign; mono?: boolean; maxWidth?: number
} = {}) {
  const size = opts.size ?? 10
  ctx.save()
  ctx.font = `${opts.bold ? '700 ' : ''}${size}px ${opts.mono ? "'Courier New', monospace" : "Inter, Arial, sans-serif"}`
  ctx.fillStyle = opts.color ?? COLORS.ink
  ctx.textAlign = opts.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  const clipped = opts.maxWidth ? fitText(ctx, value, opts.maxWidth) : value
  ctx.fillText(clipped, x, y)
  ctx.restore()
}

function fitText(ctx: CanvasRenderingContext2D, value: string, maxWidth: number): string {
  if (ctx.measureText(value).width <= maxWidth) return value
  let out = value
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1)
  return `${out}…`
}

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color = COLORS.border, width = 1) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.restore()
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, border = COLORS.border) {
  ctx.save()
  ctx.fillStyle = fill
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = border
  ctx.lineWidth = 1
  ctx.strokeRect(x, y, w, h)
  ctx.restore()
}

function balanceLabel(data: VirtualLedgerPrintData): string {
  if (data.balance_type === 'receivable') return 'RECEIVABLE'
  if (data.balance_type === 'deposit') return 'DEPOSIT BALANCE'
  return 'SETTLED'
}

function balanceColor(data: VirtualLedgerPrintData): string {
  if (data.closing_balance < 0) return COLORS.destructive
  if (data.closing_balance > 0) return COLORS.success
  return COLORS.muted
}

async function loadLogo(url: string): Promise<HTMLImageElement | null> {
  try {
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = url
    })
  } catch {
    return null
  }
}

function drawHeader(ctx: CanvasRenderingContext2D, data: VirtualLedgerPrintData, page: number, pageCount: number, logo: HTMLImageElement | null, meta: { business_name?: string | null; business_address?: string | null; business_phone?: string | null; business_email?: string | null }) {
  ctx.fillStyle = COLORS.primary
  ctx.fillRect(0, 0, PAGE_W, 7)

  if (logo) {
    ctx.save()
    ctx.drawImage(logo, MARGIN, 24, 48, 48)
    ctx.restore()
  } else {
    box(ctx, MARGIN, 24, 48, 48, COLORS.primaryLight, COLORS.primary)
    text(ctx, 'S', MARGIN + 24, 55, { size: 22, bold: true, color: COLORS.primary, align: 'center' })
  }

  const bx = MARGIN + 60
  text(ctx, meta.business_name || 'SalesMgt', bx, 42, { size: 17, bold: true })
  const businessLines = [meta.business_address, meta.business_phone ? `Tel: ${meta.business_phone}` : null, meta.business_email]
    .filter(Boolean) as string[]
  businessLines.slice(0, 2).forEach((l, i) => text(ctx, l, bx, 56 + i * 12, { size: 8.5, color: COLORS.muted }))

  text(ctx, 'VIRTUAL LEDGER', PAGE_W - MARGIN, 38, { size: 13, bold: true, color: COLORS.primary, align: 'right' })
  text(ctx, data.reference, PAGE_W - MARGIN, 52, { size: 9, mono: true, color: COLORS.ink, align: 'right' })
  text(ctx, `Page ${page} of ${pageCount}`, PAGE_W - MARGIN, 65, { size: 8, color: COLORS.muted, align: 'right' })

  line(ctx, MARGIN, 86, PAGE_W - MARGIN, 86, COLORS.primary, 1.5)

  // Customer details box
  box(ctx, MARGIN, 98, INNER_W, 80, COLORS.primaryLight, COLORS.border)
  const c1 = MARGIN + 12
  const c2 = MARGIN + INNER_W / 2
  text(ctx, 'CUSTOMER', c1, 115, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, data.customer_name ?? '—', c1, 129, { size: 11, bold: true, maxWidth: 240 })
  text(ctx, 'ACCOUNT', c2, 115, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, data.customer_account_code ?? '—', c2, 129, { size: 10, mono: true })
  text(ctx, 'TIER / PHONE', c1, 148, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, [data.customer_tier, data.customer_phone].filter(Boolean).join(' · ') || '—', c1, 161, { size: 9, maxWidth: 240 })
  text(ctx, 'ADDRESS', c2, 148, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, data.customer_address ?? '—', c2, 161, { size: 9, maxWidth: 240 })

  const titleY = 198
  if (data.title) text(ctx, data.title, MARGIN, titleY, { size: 11, bold: true })
  text(ctx, `Opening balance: ₦0.00${data.created_at ? `   ·   Created ${formatDateTime(data.created_at)}` : ''}`, MARGIN, titleY + (data.title ? 16 : 0), { size: 8.5, color: COLORS.muted })

  // Table header
  const tableY = titleY + (data.title ? 30 : 16)
  ctx.fillStyle = COLORS.primary
  ctx.fillRect(MARGIN, tableY, INNER_W, 24)
  COLS.forEach((col) => {
    const x = MARGIN + col.x + (col.align === 'right' ? col.w - 6 : 6)
    text(ctx, col.label.toUpperCase(), x, tableY + 15, {
      size: 7.5, bold: true, color: COLORS.white, align: col.align === 'right' ? 'right' : 'left',
    })
  })
  return tableY + 24
}

function drawFooter(ctx: CanvasRenderingContext2D, data: VirtualLedgerPrintData) {
  const y = PAGE_H - 132
  // Totals box
  box(ctx, MARGIN, y, INNER_W, 58, COLORS.primaryLight, COLORS.primary)
  text(ctx, 'TOTAL DEBIT', MARGIN + 12, y + 18, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, formatCurrency(data.total_debit), MARGIN + 12, y + 38, { size: 13, bold: true, mono: true, color: COLORS.warning })
  text(ctx, 'TOTAL CREDIT', MARGIN + 150, y + 18, { size: 7.5, bold: true, color: COLORS.muted })
  text(ctx, formatCurrency(data.total_credit), MARGIN + 150, y + 38, { size: 13, bold: true, mono: true, color: COLORS.success })
  text(ctx, balanceLabel(data), PAGE_W - MARGIN - 12, y + 18, { size: 7.5, bold: true, color: COLORS.muted, align: 'right' })
  text(ctx, formatCurrency(data.closing_balance), PAGE_W - MARGIN - 12, y + 40, { size: 15, bold: true, mono: true, color: balanceColor(data), align: 'right' })

  let noteY = y + 72
  if (data.notes) {
    text(ctx, `Note: ${data.notes}`, MARGIN, noteY, { size: 8.5, color: COLORS.muted, maxWidth: INNER_W })
    noteY += 18
  }

  // Signature lines
  const sigY = PAGE_H - 48
  const sigW = (INNER_W - 24) / 3
  for (let i = 0; i < 3; i++) {
    const sx = MARGIN + i * (sigW + 12)
    line(ctx, sx, sigY, sx + sigW, sigY, COLORS.border)
    text(ctx, ['Prepared by', 'Reviewed by', 'Customer signature'][i], sx, sigY + 12, { size: 7.5, color: COLORS.muted })
  }

  text(ctx, `Generated by SalesMgt${data.created_by_name ? ` · ${data.created_by_name}` : ''} · Virtual ledger (informational only; no posting to customer account)`, MARGIN, PAGE_H - 14, {
    size: 7, color: COLORS.muted, maxWidth: INNER_W,
  })
}

export async function renderVirtualLedgerPages(
  data: VirtualLedgerPrintData,
  meta: { business_name?: string | null; business_address?: string | null; business_phone?: string | null; business_email?: string | null; logo_url?: string } = {},
): Promise<HTMLCanvasElement[]> {
  const logo = await loadLogo(meta.logo_url ?? '/brand/salesmgt-logo.jpeg')
  const chunkCount = Math.max(1, Math.ceil((data.lines ?? []).length / ROWS_PER_PAGE))
  const pages: HTMLCanvasElement[] = []

  for (let p = 0; p < chunkCount; p++) {
    const canvas = document.createElement('canvas')
    canvas.width = PAGE_W * SCALE
    canvas.height = PAGE_H * SCALE
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    ctx.scale(SCALE, SCALE)
    ctx.fillStyle = COLORS.white
    ctx.fillRect(0, 0, PAGE_W, PAGE_H)

    const startY = drawHeader(ctx, data, p + 1, chunkCount, logo, meta)
    const slice = (data.lines ?? []).slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE)
    const rowH = 24
    slice.forEach((row, idx) => {
      const y = startY + idx * rowH
      if (idx % 2 === 1) {
        ctx.fillStyle = COLORS.rowAlt
        ctx.fillRect(MARGIN, y, INNER_W, rowH)
      }
      line(ctx, MARGIN, y + rowH, PAGE_W - MARGIN, y + rowH)
      const baseY = y + 15
      const date = row.date ? formatDate(row.date) : '—'
      const typeRef = [row.type.replace(/_/g, ' '), row.reference].filter(Boolean).join(' · ')
      text(ctx, date, MARGIN + 6, baseY, { size: 8, color: COLORS.muted, maxWidth: COLS[0].w - 12 })
      text(ctx, typeRef, MARGIN + COLS[1].x + 6, baseY, { size: 8, maxWidth: COLS[1].w - 12 })
      text(ctx, row.description || '—', MARGIN + COLS[2].x + 6, baseY, { size: 8.5, maxWidth: COLS[2].w - 12 })
      text(ctx, row.debit > 0 ? formatCurrency(row.debit) : '—', MARGIN + COLS[3].x + COLS[3].w - 6, baseY, {
        size: 8.5, mono: true, align: 'right', color: row.debit > 0 ? COLORS.warning : COLORS.muted,
      })
      text(ctx, row.credit > 0 ? formatCurrency(row.credit) : '—', MARGIN + COLS[4].x + COLS[4].w - 6, baseY, {
        size: 8.5, mono: true, align: 'right', color: row.credit > 0 ? COLORS.success : COLORS.muted,
      })
      text(ctx, formatCurrency(row.balance_after), MARGIN + COLS[5].x + COLS[5].w - 6, baseY, {
        size: 8.5, bold: true, mono: true, align: 'right',
        color: row.balance_after < 0 ? COLORS.destructive : row.balance_after > 0 ? COLORS.success : COLORS.ink,
      })
    })

    if (p === chunkCount - 1) drawFooter(ctx, data)
    else text(ctx, 'Continued on next page…', MARGIN, PAGE_H - 18, { size: 7.5, color: COLORS.muted })
    pages.push(canvas)
  }

  return pages
}

function canvasToJpegBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) return reject(new Error('Could not render document image'))
      void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject)
    }, 'image/jpeg', 0.92)
  })
}

function buildImagePdf(pages: Array<{ jpeg: Uint8Array; width: number; height: number }>): Blob {
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0

  const push = (bytes: Uint8Array) => {
    chunks.push(bytes)
    length += bytes.length
  }
  const pushText = (s: string) => push(enc.encode(s))

  const count = pages.length
  const pageObj = (i: number) => 3 + i * 3
  const imageObj = (i: number) => 4 + i * 3
  const contentObj = (i: number) => 5 + i * 3

  pushText('%PDF-1.4\n')
  offsets[1] = length
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  offsets[2] = length
  pushText(`2 0 obj\n<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${count} >>\nendobj\n`)

  pages.forEach((page, i) => {
    offsets[pageObj(i)] = length
    pushText(`${pageObj(i)} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im${i} ${imageObj(i)} 0 R >> >> /Contents ${contentObj(i)} 0 R >>\nendobj\n`)

    offsets[imageObj(i)] = length
    pushText(`${imageObj(i)} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`)
    push(page.jpeg)
    pushText('\nendstream\nendobj\n')

    const content = enc.encode(`q\n595.28 0 0 841.89 0 0 cm\n/Im${i} Do\nQ\n`)
    offsets[contentObj(i)] = length
    pushText(`${contentObj(i)} 0 obj\n<< /Length ${content.length} >>\nstream\n`)
    push(content)
    pushText('\nendstream\nendobj\n')
  })

  const xrefStart = length
  pushText(`xref\n0 ${3 + count * 3}\n0000000000 65535 f \n`)
  for (let i = 1; i < 3 + count * 3; i++) {
    pushText(`${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`)
  }
  pushText(`trailer\n<< /Size ${3 + count * 3} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
}

export async function downloadVirtualLedgerPdf(
  data: VirtualLedgerPrintData,
  meta: Parameters<typeof renderVirtualLedgerPages>[1] = {},
): Promise<void> {
  const canvases = await renderVirtualLedgerPages(data, meta)
  const pages = await Promise.all(canvases.map(async (canvas) => ({
    jpeg: await canvasToJpegBytes(canvas), width: canvas.width, height: canvas.height,
  })))
  triggerDownload(buildImagePdf(pages), `${data.reference}.pdf`)
}

export async function downloadVirtualLedgerImage(
  data: VirtualLedgerPrintData,
  meta: Parameters<typeof renderVirtualLedgerPages>[1] = {},
): Promise<void> {
  const canvases = await renderVirtualLedgerPages(data, meta)
  const gap = 24
  const merged = document.createElement('canvas')
  merged.width = canvases[0]?.width ?? PAGE_W * SCALE
  merged.height = canvases.reduce((sum, c) => sum + c.height, 0) + gap * Math.max(0, canvases.length - 1)
  const ctx = merged.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#e5e7eb'
  ctx.fillRect(0, 0, merged.width, merged.height)
  let y = 0
  for (const canvas of canvases) {
    ctx.drawImage(canvas, 0, y)
    y += canvas.height + gap
  }
  const blob = await new Promise<Blob | null>((resolve) => merged.toBlob(resolve, 'image/png'))
  if (blob) triggerDownload(blob, `${data.reference}.png`)
}

/** Build balanced preview lines from selected ledger + manual draft lines. */
export function computeVirtualLines(
  rows: Array<Omit<VirtualLedgerLine, 'balance_after'>>,
): VirtualLedgerLine[] {
  let balance = 0
  return rows.map((row) => {
    balance = Math.round((balance + (row.credit || 0) - (row.debit || 0)) * 100) / 100
    return { ...row, balance_after: balance }
  })
}
