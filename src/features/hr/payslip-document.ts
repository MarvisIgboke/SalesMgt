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
