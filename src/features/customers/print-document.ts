/** Print only the premium invoice or receipt document with accurate colors and page layout. */
export function printPremiumDocument(className: 'invoice-print' | 'receipt-print'): void {
  const style = document.createElement('style')
  style.id = 'premium-document-print-style'
  style.innerHTML = `
    @media print {
      @page { margin: 12mm; }
      html, body {
        background: #fff !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body * { visibility: hidden !important; }
      .${className}, .${className} * { visibility: visible !important; }
      .${className} {
        position: absolute !important;
        left: 0 !important;
        top: 0 !important;
        width: 100% !important;
        max-width: none !important;
        margin: 0 !important;
        border: none !important;
        box-shadow: none !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      .${className} img { max-width: 100% !important; }
    }
  `
  document.head.appendChild(style)
  window.print()
  window.setTimeout(() => document.getElementById('premium-document-print-style')?.remove(), 1000)
}
