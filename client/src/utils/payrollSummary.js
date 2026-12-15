// Payroll summary for a date range: one row per tech, printable on one landscape Letter page.
//
//   summarizePayroll(techs, slips)  → { rows, totals }   (pure; same formulas as the payslip sheet
//                                      in pages/Payroll.jsx so the numbers always agree)
//   buildPayrollSummaryWorkbook(ExcelJS, d) → exceljs workbook
//   downloadPayrollSummary(d)       → saves the .xlsx in the browser (exceljs loaded on demand)

const r2 = n => Math.round((Number(n) || 0) * 100) / 100

export const SUMMARY_HEADERS = ['Tech Name', 'Days Worked', 'Revenue Total', 'Commission Rate', 'Total Commission', 'Cash Tips', 'Credit Tips', 'Total Tips', 'Total Payout']

/**
 * Per tech, over the slips given (voided slips ignored):
 *   days        distinct dates the tech had a service or a tip on
 *   revenue     Σ price of their service lines
 *   rate        the tech's commission % (0.45 = 45%)
 *   commission  revenue × rate (rounded to cents, like the payslip)
 *   cashTips / cardTips / totalTips, payout = commission + tips
 * Techs with no work in the range are left out; sorted by name.
 */
export function summarizePayroll(techs, slips) {
  const live = (slips ?? []).filter(s => !s.is_voided)
  const rows = []
  for (const tech of techs ?? []) {
    const days = new Set()
    let revenue = 0, cashTips = 0, cardTips = 0
    for (const slip of live) {
      let touched = false
      for (const li of slip.line_items ?? []) {
        if (li.techId === tech.id) { revenue += Number(slip.commission_basis === 'after' ? li.commission_base : li.price) || 0; touched = true }
      }
      for (const tp of slip.tips ?? []) {
        if (tp.techId === tech.id) { cashTips += Number(tp.cash_tip) || 0; cardTips += Number(tp.card_tip) || 0; touched = true }
      }
      if (touched && slip.date) days.add(slip.date)
    }
    if (days.size === 0) continue
    const rate = Number(tech.commission_pct) || 0
    const commission = r2(revenue * rate)
    revenue = r2(revenue); cashTips = r2(cashTips); cardTips = r2(cardTips)
    const totalTips = r2(cashTips + cardTips)
    rows.push({ name: tech.name, days: days.size, revenue, rate, commission, cashTips, cardTips, totalTips, payout: r2(commission + totalTips) })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  const sum = k => r2(rows.reduce((s, r) => s + r[k], 0))
  const totals = { revenue: sum('revenue'), commission: sum('commission'), cashTips: sum('cashTips'), cardTips: sum('cardTips'), totalTips: sum('totalTips'), payout: sum('payout') }
  return { rows, totals }
}

const MONEY = '$#,##0.00'
const GREY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }
const THIN = { style: 'thin', color: { argb: 'FF9CA3AF' } }

/** d = { from, to, rangeLabel, generated ('YYYY-MM-DD'), rows, totals } */
export function buildPayrollSummaryWorkbook(ExcelJS, d) {
  const wb = new ExcelJS.Workbook()
  wb.created = new Date()
  const ws = wb.addWorksheet('Payroll Summary', {
    pageSetup: {
      paperSize: 1,                  // US Letter 8.5 x 11
      orientation: 'landscape',
      fitToPage: true, fitToWidth: 1, fitToHeight: 1,   // one page
      horizontalCentered: true,
      margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: `&L&8Payroll Summary ${d.from} to ${d.to}&R&8Printed &D` },
    views: [{ showGridLines: false }],
  })
  ws.columns = [{ width: 26 }, { width: 12 }, { width: 16 }, { width: 14 }, { width: 17 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 16 }]
  const last = SUMMARY_HEADERS.length

  const title = ws.addRow(['Payroll Summary'])
  ws.mergeCells(title.number, 1, title.number, last)
  title.getCell(1).font = { bold: true, size: 18 }
  title.height = 26
  const sub = ws.addRow([`${d.rangeLabel}`])
  ws.mergeCells(sub.number, 1, sub.number, last)
  sub.getCell(1).font = { size: 12, color: { argb: 'FF374151' } }
  const gen = ws.addRow([`Generated ${d.generated}`])
  ws.mergeCells(gen.number, 1, gen.number, last)
  gen.getCell(1).font = { size: 10, color: { argb: 'FF6B7280' } }
  ws.addRow([])

  const head = ws.addRow(SUMMARY_HEADERS)
  head.height = 32
  for (let c = 1; c <= last; c++) {
    const cell = head.getCell(c)
    cell.font = { bold: true }
    cell.fill = GREY
    cell.border = { bottom: THIN }
    cell.alignment = { horizontal: c === 1 ? 'left' : 'right', vertical: 'middle', wrapText: true }
  }

  const fmtRow = (row, { bold = false, top = false } = {}) => {
    for (let c = 1; c <= last; c++) {
      const cell = row.getCell(c)
      if (c >= 2) cell.alignment = { horizontal: 'right' }
      if (bold) cell.font = { bold: true }
      if (top) cell.border = { top: THIN }
      if (c === 2) cell.numFmt = '0'
      else if (c === 4) cell.numFmt = '0%'
      else if (c >= 3) cell.numFmt = MONEY
    }
  }

  d.rows.forEach(r => {
    const row = ws.addRow([r.name, r.days, r.revenue, r.rate, r.commission, r.cashTips, r.cardTips, r.totalTips, r.payout])
    fmtRow(row)
    if (!Number.isInteger(r2(r.rate * 100))) row.getCell(4).numFmt = '0.0%'   // e.g. 42.5%
    row.height = 20
  })
  if (d.rows.length === 0) {
    const none = ws.addRow(['No services or tips were recorded in this date range.'])
    ws.mergeCells(none.number, 1, none.number, last)
    none.getCell(1).font = { italic: true, color: { argb: 'FF6B7280' } }
  } else {
    const t = d.totals
    fmtRow(ws.addRow(['TOTAL', '', t.revenue, '', t.commission, t.cashTips, t.cardTips, t.totalTips, t.payout]), { bold: true, top: true })
  }

  ws.pageSetup.printArea = `A1:${String.fromCharCode(64 + last)}${ws.rowCount}`
  return wb
}

export async function downloadPayrollSummary(d) {
  const ExcelJS = (await import('exceljs')).default   // loaded only when someone presses the button
  const wb = buildPayrollSummaryWorkbook(ExcelJS, d)
  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `payroll_summary_${d.from}_to_${d.to}.xlsx`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
