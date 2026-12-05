// Daily close → Excel workbook (exceljs).
//
//   Sheet 1 "Daily Close" = the print copy: set up for ONE US Letter (8.5 x 11) portrait page,
//   six columns wide, margins 0.5", centred, a footer with the date + page number. Salons print this
//   every day, so it holds only the summary (revenue, reconciliation, cash, staff, notes).
//   Sheet 2 "Slip Detail" = the Day Detail totals row (too wide for the page, so it lives here)
//   followed by one row per slip. Landscape, fit to one page wide.
//
// Pure: takes the ExcelJS module as an argument (so the browser can load it lazily and tests can
// pass the node copy) and a plain data object; returns the workbook.

export const MONEY = '$#,##0.00;[Red]-$#,##0.00'
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
const THIN = { style: 'thin', color: { argb: 'FF9CA3AF' } }

export const SLIP_HEADERS = [
  'Date', 'Client', 'Techs', 'Services',
  'Subtotal', 'Discount', 'Tax', 'Surcharge', 'Total',
  'Tips', 'Grand Total',
  'Cash', 'Credit', 'Debit', 'E-Transfer', 'Gift Card', 'Gift Card #',
  'Notes',
]
export const DAY_DETAIL_HEADERS = ['', 'Services', 'HST', 'Card Tips', 'Discounts/Surcharge', 'Total', 'Clover Credit', 'Clover Debit', 'E-Transfer', 'Gift Card', 'Cash', 'Total Received', 'Variance']

function styleRow(row, { bold = false, fill = false, top = false, bottom = false, from = 1, to } = {}) {
  const last = to ?? row.cellCount
  for (let c = from; c <= last; c++) {
    const cell = row.getCell(c)
    if (bold) cell.font = { ...(cell.font ?? {}), bold: true }
    if (fill) cell.fill = GREY
    if (top || bottom) cell.border = { ...(top ? { top: THIN } : {}), ...(bottom ? { bottom: THIN } : {}) }
    if (typeof cell.value === 'number') cell.numFmt = MONEY
  }
}

/**
 * d = {
 *   date, slipCount,
 *   revenue: { services, tax, surcharge, tips, total },
 *   recon: [{ label, expected, actual, variance }], reconTotal: { expected, actual, variance },
 *   cash: { tipsPaid, expenses, expenseNotes, envelope },
 *   staff: [{ name, services, cash_tips, card_tips }], staffTotal: { services, cash_tips, card_tips },
 *   notes, dayDetail: [13 values, first = 'DAY DETAIL'], slipRows: [[...18 values]]
 * }
 */
export function buildDailyCloseWorkbook(ExcelJS, d) {
  const wb = new ExcelJS.Workbook()
  wb.created = new Date()

  // ── Sheet 1: one printed page ───────────────────────────────────────────────
  const ws = wb.addWorksheet('Daily Close', {
    pageSetup: {
      paperSize: 1,                 // US Letter 8.5 x 11
      orientation: 'portrait',
      fitToPage: true, fitToWidth: 1, fitToHeight: 1,   // always exactly one page
      horizontalCentered: true,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: `&L&8Daily Close ${d.date}&R&8Page &P of &N` },
    views: [{ showGridLines: false }],
  })
  ws.columns = [{ width: 32 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }]

  const title = ws.addRow([`Daily Close — ${d.date}`])
  ws.mergeCells(title.number, 1, title.number, 6)
  title.getCell(1).font = { bold: true, size: 16 }
  title.height = 24
  ws.addRow([`Slips: ${d.slipCount}`]).getCell(1).font = { color: { argb: 'FF6B7280' } }
  ws.addRow([])

  const section = (name, heads) => {
    const r = ws.addRow([name, ...heads])
    styleRow(r, { bold: true, fill: true, bottom: true, to: 6 })
    for (let c = 2; c <= 6; c++) r.getCell(c).alignment = { horizontal: 'right' }
    return r
  }
  const money = row => { for (let c = 2; c <= 6; c++) { const cell = row.getCell(c); if (typeof cell.value === 'number') cell.numFmt = MONEY } return row }

  // Revenue summary
  const rv = d.revenue
  const showSur = Number(rv.surcharge) !== 0
  section('REVENUE SUMMARY', ['Services', 'Tax / HST', ...(showSur ? ['Surcharge / Disc.'] : []), 'Tips', 'Total Collected'])
  money(ws.addRow(['', rv.services, rv.tax, ...(showSur ? [rv.surcharge] : []), rv.tips, rv.total]))
  ws.addRow([])

  // Payment reconciliation
  section('PAYMENT RECONCILIATION', ['Expected', 'Actual', 'Variance'])
  d.recon.forEach(r => money(ws.addRow([r.label, r.expected, r.actual, r.variance])))
  const rt = money(ws.addRow(['TOTAL', d.reconTotal.expected, d.reconTotal.actual, d.reconTotal.variance]))
  styleRow(rt, { bold: true, top: true, to: 4 })
  ws.addRow([])

  // Cash adjustments
  section('CASH ADJUSTMENTS', [])
  money(ws.addRow(['Cash tips paid out to techs', d.cash.tipsPaid]))
  money(ws.addRow(['Cash expenses', d.cash.expenses]))
  if (d.cash.expenseNotes) {
    const r = ws.addRow(['Expense notes', d.cash.expenseNotes])
    ws.mergeCells(r.number, 2, r.number, 6)
    r.getCell(2).alignment = { wrapText: true, vertical: 'top' }
  }
  const env = money(ws.addRow(['Expected cash in envelope', d.cash.envelope]))
  styleRow(env, { bold: true, top: true, to: 2 })
  ws.addRow([])

  // Staff breakdown
  section('STAFF BREAKDOWN', ['Services', 'Cash Tips', 'Card Tips', 'Total Tips'])
  d.staff.forEach(s => money(ws.addRow([s.name, s.services, s.cash_tips, s.card_tips, s.cash_tips + s.card_tips])))
  const st = d.staffTotal
  styleRow(money(ws.addRow(['TOTAL', st.services, st.cash_tips, st.card_tips, st.cash_tips + st.card_tips])), { bold: true, top: true, to: 5 })
  ws.addRow([])

  // Notes (wrapped across the page width; grows with the text)
  const nr = ws.addRow(['Notes', d.notes || ''])
  ws.mergeCells(nr.number, 2, nr.number, 6)
  nr.getCell(1).font = { bold: true }
  nr.getCell(2).alignment = { wrapText: true, vertical: 'top' }
  nr.getCell(1).alignment = { vertical: 'top' }
  const lines = Math.max(1, Math.ceil(String(d.notes || '').length / 70) + String(d.notes || '').split('\n').length - 1)
  nr.height = Math.min(15 * lines, 150)

  ws.pageSetup.printArea = `A1:F${ws.rowCount}`

  // ── Sheet 2: Day Detail + one row per slip ──────────────────────────────────
  const w2 = wb.addWorksheet('Slip Detail', {
    pageSetup: { paperSize: 1, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } },
  })
  w2.columns = [
    { width: 12 }, { width: 18 }, { width: 18 }, { width: 30 },
    { width: 11 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 11 },
    { width: 11 }, { width: 13 },
    { width: 11 }, { width: 11 }, { width: 11 }, { width: 12 }, { width: 12 }, { width: 18 },
    { width: 24 },
  ]
  const dt = w2.addRow([`Day Detail — ${d.date}`])
  dt.getCell(1).font = { bold: true, size: 13 }
  const dh = w2.addRow(DAY_DETAIL_HEADERS)
  styleRow(dh, { bold: true, fill: true, bottom: true, to: DAY_DETAIL_HEADERS.length })
  for (let c = 2; c <= DAY_DETAIL_HEADERS.length; c++) dh.getCell(c).alignment = { horizontal: 'right', wrapText: true }
  const dd = w2.addRow(d.dayDetail)
  styleRow(dd, { bold: true, to: DAY_DETAIL_HEADERS.length })
  w2.addRow([])

  const sh = w2.addRow(SLIP_HEADERS)
  styleRow(sh, { bold: true, fill: true, bottom: true, to: SLIP_HEADERS.length })
  d.slipRows.forEach(r => styleRow(w2.addRow(r), { to: SLIP_HEADERS.length }))
  w2.pageSetup.printTitlesRow = `${sh.number}:${sh.number}`

  return wb
}

/** Build the workbook and save it as a file in the browser. */
export async function downloadDailyClose(d) {
  const ExcelJS = (await import('exceljs')).default   // loaded only when someone presses Export
  const wb = buildDailyCloseWorkbook(ExcelJS, d)
  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `daily_close_${d.date}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
