import type { HrPayslip } from '@/lib/api/endpoints/hr'
import {
  downloadSupplierDocumentImage,
  downloadSupplierDocumentPdf,
  type SupplierDocumentData,
} from '@/features/suppliers/supplier-document'

/** Map an HR payslip into the shared document shape for print/PDF/PNG. */
export function payslipDocument(doc: HrPayslip): SupplierDocumentData {
  return {
    document_name: doc.document_name,
    reference: doc.reference,
    date: doc.month ?? new Date().toISOString().slice(0, 10),
    business_name: doc.business_name,
    business_address: doc.business_address,
    user_name: doc.employee?.name,
    user_position: doc.employee?.position,
    supplier: {
      name: doc.employee?.name ?? 'Employee',
      address: doc.employee?.department,
    },
    fields: [
      { label: 'Employee code', value: doc.employee?.employee_code ?? '—' },
      { label: 'Position', value: doc.employee?.position ?? '—' },
      { label: 'Department', value: doc.employee?.department ?? '—' },
      { label: 'Month', value: doc.month ?? '—' },
      { label: 'Working days', value: doc.working_days },
      { label: 'Days present', value: doc.days_present },
      { label: 'Paid leave days', value: doc.paid_leave_days },
      { label: 'Unpaid leave days', value: doc.unpaid_leave_days },
    ],
    columns: ['Earnings', 'Amount'],
    rows: [
      ...doc.earnings.map((item) => ({ Earnings: item.label, Amount: item.amount })),
      ...doc.deductions.map((item) => ({ Earnings: `Less: ${item.label}`, Amount: -item.amount })),
    ],
    totals: [
      { label: 'Gross pay', value: doc.gross },
      { label: 'Total deductions', value: doc.total_deductions },
      { label: 'Net pay', value: doc.net },
    ],
    notes: 'This is a computer-generated payslip.',
  }
}

export function downloadPayslipPdf(doc: HrPayslip): void {
  const mapped = payslipDocument(doc)
  downloadSupplierDocumentPdf(mapped, doc.reference)
}

export async function downloadPayslipImage(doc: HrPayslip): Promise<void> {
  const mapped = payslipDocument(doc)
  await downloadSupplierDocumentImage(mapped, doc.reference)
}

const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c] ?? c)

/** Print the standard payslip document (hidden on screen, visible in print). */
export function printPayslip(doc: HrPayslip): void {
  const mapped = payslipDocument(doc)
  const money = (value: unknown) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(Number(value ?? 0))
  const escape = escapeHtml

  let container = document.getElementById('payslip-print-container')
  if (!container) {
    container = document.createElement('div')
    container.id = 'payslip-print-container'
    container.className = 'payslip-print'
    document.body.appendChild(container)
  }
  container.innerHTML = `
    <div class="payslip-doc">
      <div class="payslip-head">
        <h1>${escape(mapped.business_name ?? 'SalesMgt')}</h1>
        <p>${escape(mapped.business_address ?? '')}</p>
        <h2>EMPLOYEE PAYSLIP</h2>
        <p class="ref">Reference: ${escape(mapped.reference)} · Month: ${escape(doc.month ?? '')}</p>
      </div>
      <div class="payslip-emp">
        <div><span>Employee</span><strong>${escape(doc.employee?.name ?? '—')}</strong></div>
        <div><span>Employee code</span><strong>${escape(doc.employee?.employee_code ?? '—')}</strong></div>
        <div><span>Position</span><strong>${escape(doc.employee?.position ?? '—')}</strong></div>
        <div><span>Department</span><strong>${escape(doc.employee?.department ?? '—')}</strong></div>
      </div>
      <div class="payslip-att">
        <span>Working days: ${escape(doc.working_days)}</span>
        <span>Days present: ${escape(doc.days_present)}</span>
        <span>Paid leave: ${escape(doc.paid_leave_days)}</span>
        <span>Unpaid leave: ${escape(doc.unpaid_leave_days)}</span>
      </div>
      <table>
        <thead><tr><th>Earnings</th><th class="right">Amount</th></tr></thead>
        <tbody>${doc.earnings.map((e) => `<tr><td>${escape(e.label)}</td><td class="right">${escape(money(e.amount))}</td></tr>`).join('')}
        <tr class="total"><td>Gross pay</td><td class="right">${escape(money(doc.gross))}</td></tr></tbody>
      </table>
      <table>
        <thead><tr><th>Deductions</th><th class="right">Amount</th></tr></thead>
        <tbody>${doc.deductions.length ? doc.deductions.map((d) => `<tr><td>${escape(d.label)}</td><td class="right">${escape(money(d.amount))}</td></tr>`).join('') : '<tr><td>None</td><td class="right">₦0.00</td></tr>'}
        <tr class="total"><td>Total deductions</td><td class="right">${escape(money(doc.total_deductions))}</td></tr></tbody>
      </table>
      <div class="payslip-net"><span>NET PAY</span><strong>${escape(money(doc.net))}</strong></div>
      <p class="payslip-foot">This is a computer-generated payslip.</p>
    </div>
  `
  container.setAttribute('style', 'display:none')

  const style = document.createElement('style')
  style.id = 'payslip-print-style'
  style.innerHTML = `
    @media print {
      body * { visibility: hidden !important; }
      .payslip-print, .payslip-print * { visibility: visible !important; }
      .payslip-print { display: block !important; position: absolute !important; left: 0; top: 0; width: 100%; font-family: system-ui, sans-serif; color: #111; }
      .payslip-doc { max-width: 720px; margin: 0 auto; font-size: 11px; }
      .payslip-head { text-align: center; border-bottom: 2px solid #111; padding-bottom: 10px; }
      .payslip-head h1 { margin: 0; font-size: 18px; }
      .payslip-head p { margin: 2px 0; color: #555; }
      .payslip-head h2 { margin: 10px 0 2px; font-size: 13px; letter-spacing: .12em; }
      .payslip-emp { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
      .payslip-emp span { display: block; font-size: 9px; text-transform: uppercase; color: #666; }
      .payslip-att { display: flex; gap: 16px; border-top: 1px solid #ddd; border-bottom: 1px solid #ddd; padding: 8px 0; margin-bottom: 14px; font-size: 10px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
      th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
      th { background: #f2f2f2; font-size: 10px; text-transform: uppercase; }
      .right { text-align: right; }
      .total { font-weight: 700; background: #fafafa; }
      .payslip-net { display: flex; justify-content: space-between; align-items: center; border: 2px solid #111; padding: 10px 12px; font-size: 14px; }
      .payslip-foot { text-align: center; font-size: 9px; color: #666; margin-top: 16px; }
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
