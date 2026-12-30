import { triggerDownload } from '@/lib/utils'

/** Shared styled A4 document template (business header, party details, table, totals, signatures). */
export interface BrandedDocumentMeta {
  business_name?: string | null
  business_address?: string | null
  business_phone?: string | null
  business_email?: string | null
  logo_url?: string | null
}

export interface BrandedDocumentColumn {
  label: string
  width: number
  align?: 'left' | 'right'
  mono?: boolean
}

export interface BrandedDocumentRow {
  cells: string[]
  tones?: Array<string | undefined>
}

export interface BrandedDocumentTotal {
  label: string
  value: string
  tone?: string
  highlight?: boolean
}

export interface BrandedDocumentData {
  reference: string
  title: string
  subtitle?: string | null
  date?: string | null
  partyLabel?: string
  party?: {
    name?: string | null
    account_code?: string | null
    tier?: string | null
    phone?: string | null
    address?: string | null
    email?: string | null
  } | null
  meta?: Array<{ label: string; value: string }>
  openingNote?: string | null
  columns: BrandedDocumentColumn[]
  rows: BrandedDocumentRow[]
  totals?: BrandedDocumentTotal[]
  notes?: string | null
  signatures?: string[]
  footerNote?: string | null
  created_by_name?: string | null
  created_at?: string | null
}

const PAGE_W = 620
const PAGE_H = 877
const SCALE = 2
const MARGIN = 36
const INNER_W = PAGE_W - MARGIN * 2
const ROWS_PER_PAGE = 18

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

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, opts: {
  size?: number; bold?: boolean; color?: string; align?: CanvasTextAlign; mono?: boolean; maxWidth?: number
} = {}) {
  const size = opts.size ?? 10
  ctx.save()
  ctx.font = `${opts.bold ? '700 ' : ''}${size}px ${opts.mono ? "'Courier New', monospace" : 'Inter, Arial, sans-serif'}`
  ctx.fillStyle = opts.color ?? COLORS.ink
  ctx.textAlign = opts.align ?? 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(opts.maxWidth ? fitText(ctx, value, opts.maxWidth) : value, x, y)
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

function drawHeader(ctx: CanvasRenderingContext2D, doc: BrandedDocumentData, page: number, pageCount: number, logo: HTMLImageElement | null, meta: BrandedDocumentMeta) {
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

  text(ctx, doc.title.toUpperCase(), PAGE_W - MARGIN, 38, { size: 13, bold: true, color: COLORS.primary, align: 'right', maxWidth: 260 })
  text(ctx, doc.reference, PAGE_W - MARGIN, 52, { size: 9, mono: true, color: COLORS.ink, align: 'right' })
  text(ctx, `Page ${page} of ${pageCount}`, PAGE_W - MARGIN, 65, { size: 8, color: COLORS.muted, align: 'right' })

  line(ctx, MARGIN, 86, PAGE_W - MARGIN, 86, COLORS.primary, 1.5)

  const party = doc.party
  if (party) {
    box(ctx, MARGIN, 98, INNER_W, 80, COLORS.primaryLight, COLORS.border)
    const c1 = MARGIN + 12
    const c2 = MARGIN + INNER_W / 2
    text(ctx, (doc.partyLabel ?? 'CUSTOMER').toUpperCase(), c1, 115, { size: 7.5, bold: true, color: COLORS.muted })
    text(ctx, party.name ?? '—', c1, 129, { size: 11, bold: true, maxWidth: 240 })
    text(ctx, 'ACCOUNT', c2, 115, { size: 7.5, bold: true, color: COLORS.muted })
    text(ctx, party.account_code ?? '—', c2, 129, { size: 10, mono: true })
    text(ctx, 'TIER / PHONE', c1, 148, { size: 7.5, bold: true, color: COLORS.muted })
    text(ctx, [party.tier, party.phone].filter(Boolean).join(' · ') || '—', c1, 161, { size: 9, maxWidth: 240 })
    text(ctx, 'ADDRESS', c2, 148, { size: 7.5, bold: true, color: COLORS.muted })
    text(ctx, party.address ?? party.email ?? '—', c2, 161, { size: 9, maxWidth: 240 })
  }

  let y = party ? 194 : 104
  if (doc.subtitle) {
    text(ctx, doc.subtitle, MARGIN, y, { size: 11, bold: true })
    y += 16
  }
  if (doc.meta?.length) {
    const metaText = doc.meta.map((m) => `${m.label}: ${m.value}`).join('   ·   ')
    text(ctx, metaText, MARGIN, y, { size: 8.5, color: COLORS.muted, maxWidth: INNER_W })
    y += 16
  }
  if (doc.openingNote) {
    text(ctx, doc.openingNote, MARGIN, y, { size: 8.5, color: COLORS.muted, maxWidth: INNER_W })
    y += 16
  }

  const tableY = y + 4
  const widths = doc.columns.map((c) => c.width)
  const totalWidth = widths.reduce((s, w) => s + w, 0) || 1
  ctx.fillStyle = COLORS.primary
  ctx.fillRect(MARGIN, tableY, INNER_W, 24)
  let cx = MARGIN
  doc.columns.forEach((col) => {
    const w = (col.width / totalWidth) * INNER_W
    const isRight = col.align === 'right'
    text(ctx, col.label.toUpperCase(), cx + (isRight ? w - 6 : 6), tableY + 15, {
      size: 7.5, bold: true, color: COLORS.white, align: isRight ? 'right' : 'left',
    })
    cx += w
  })
  return { tableY: tableY + 24, widths: widths.map((w) => (w / totalWidth) * INNER_W) }
}

function drawFooter(ctx: CanvasRenderingContext2D, doc: BrandedDocumentData) {
  const y = PAGE_H - 136
  if (doc.totals?.length) {
    box(ctx, MARGIN, y, INNER_W, 58, COLORS.primaryLight, COLORS.primary)
    const count = doc.totals.length
    const slot = INNER_W / count
    doc.totals.forEach((total, i) => {
      const x = MARGIN + i * slot
      text(ctx, total.label.toUpperCase(), x + 12, y + 18, { size: 7.5, bold: true, color: COLORS.muted })
      text(ctx, total.value, x + 12, y + 40, {
        size: total.highlight ? 15 : 12, bold: true, mono: true,
        color: total.tone ?? (total.highlight ? COLORS.primary : COLORS.ink),
        maxWidth: slot - 24,
      })
    })
  }

  let noteY = y + 72
  if (doc.notes) {
    text(ctx, `Note: ${doc.notes}`, MARGIN, noteY, { size: 8.5, color: COLORS.muted, maxWidth: INNER_W })
    noteY += 18
  }

  const signatures = doc.signatures ?? ['Prepared by', 'Customer signature']
  const sigY = PAGE_H - 48
  const sigW = (INNER_W - 12 * (signatures.length - 1)) / signatures.length
  signatures.forEach((label, i) => {
    const sx = MARGIN + i * (sigW + 12)
    line(ctx, sx, sigY, sx + sigW, sigY, COLORS.border)
    text(ctx, label, sx, sigY + 12, { size: 7.5, color: COLORS.muted })
  })

  const footer = [
    'Generated by SalesMgt',
    doc.created_by_name,
    doc.footerNote,
  ].filter(Boolean).join(' · ')
  text(ctx, footer, MARGIN, PAGE_H - 14, { size: 7, color: COLORS.muted, maxWidth: INNER_W })
}

export async function renderBrandedDocumentPages(
  doc: BrandedDocumentData,
  meta: BrandedDocumentMeta = {},
): Promise<HTMLCanvasElement[]> {
  const logo = await loadLogo(meta.logo_url ?? '/brand/salesmgt-logo.jpeg')
  const chunkCount = Math.max(1, Math.ceil(doc.rows.length / ROWS_PER_PAGE))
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

    const { tableY, widths } = drawHeader(ctx, doc, p + 1, chunkCount, logo, meta)
    const slice = doc.rows.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE)
    const rowH = 24
    slice.forEach((row, idx) => {
      const y = tableY + idx * rowH
      if (idx % 2 === 1) {
        ctx.fillStyle = COLORS.rowAlt
        ctx.fillRect(MARGIN, y, INNER_W, rowH)
      }
      line(ctx, MARGIN, y + rowH, PAGE_W - MARGIN, y + rowH)
      let cx = MARGIN
      row.cells.forEach((cell, ci) => {
        const w = widths[ci] ?? 0
        const isRight = doc.columns[ci]?.align === 'right'
        text(ctx, cell, cx + (isRight ? w - 6 : 6), y + 15, {
          size: 8.5,
          mono: doc.columns[ci]?.mono,
          align: isRight ? 'right' : 'left',
          color: row.tones?.[ci] ?? COLORS.ink,
          maxWidth: Math.max(20, w - 12),
        })
        cx += w
      })
    })

    if (p === chunkCount - 1) drawFooter(ctx, doc)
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

  const push = (bytes: Uint8Array) => { chunks.push(bytes); length += bytes.length }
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

export async function downloadBrandedDocumentPdf(
  doc: BrandedDocumentData,
  meta: BrandedDocumentMeta = {},
  filename = doc.reference,
): Promise<void> {
  const canvases = await renderBrandedDocumentPages(doc, meta)
  const pages = await Promise.all(canvases.map(async (canvas) => ({
    jpeg: await canvasToJpegBytes(canvas), width: canvas.width, height: canvas.height,
  })))
  triggerDownload(buildImagePdf(pages), `${filename}.pdf`)
}

export async function downloadBrandedDocumentImage(
  doc: BrandedDocumentData,
  meta: BrandedDocumentMeta = {},
  filename = doc.reference,
): Promise<void> {
  const canvases = await renderBrandedDocumentPages(doc, meta)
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
  if (blob) triggerDownload(blob, `${filename}.png`)
}
