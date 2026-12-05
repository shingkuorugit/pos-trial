import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { summarizePayroll, buildPayrollSummaryWorkbook, SUMMARY_HEADERS } from './payrollSummary.js'

const techs = [
  { id: 't1', name: 'Mai', commission_pct: 0.45 },
  { id: 't2', name: 'Lan', commission_pct: 0.5 },
  { id: 't3', name: 'Idle', commission_pct: 0.4 },
]
const slip = (date, lines, tips = [], extra = {}) => ({ date, is_voided: false, line_items: lines.map(([techId, price]) => ({ techId, price })), tips, ...extra })
const slips = [
  slip('2026-12-01', [['t1', 100], ['t2', 40]], [{ techId: 't1', cash_tip: 5, card_tip: 10 }]),
  slip('2026-12-01', [['t1', 50]]),                                    // same day: still one day worked
  slip('2026-12-03', [['t1', 30]], [{ techId: 't1', cash_tip: 0, card_tip: 4 }]),
  slip('2026-12-03', [['t2', 60]], [], { is_voided: true }),             // voided: ignored
  slip('2026-12-04', [], [{ techId: 't2', cash_tip: 7, card_tip: 0 }]),  // tip only still counts as a day
]

test('per-tech days, revenue, commission, tips and payout (voided slips ignored, idle techs left out)', () => {
  const { rows, totals } = summarizePayroll(techs, slips)
  assert.deepEqual(rows.map(r => r.name), ['Lan', 'Mai'])
  const mai = rows.find(r => r.name === 'Mai')
  assert.equal(mai.days, 2)
  assert.equal(mai.revenue, 180)
  assert.equal(mai.rate, 0.45)
  assert.equal(mai.commission, 81)
  assert.equal(mai.cashTips, 5)
  assert.equal(mai.cardTips, 14)
  assert.equal(mai.totalTips, 19)
  assert.equal(mai.payout, 100)
  const lan = rows.find(r => r.name === 'Lan')
  assert.deepEqual([lan.days, lan.revenue, lan.commission, lan.cashTips, lan.totalTips, lan.payout], [2, 40, 20, 7, 7, 27])
  assert.deepEqual(totals, { revenue: 220, commission: 101, cashTips: 12, cardTips: 14, totalTips: 26, payout: 127 })
})

test('workbook: one landscape US Letter page, nine columns, TOTAL row', async () => {
  const { rows, totals } = summarizePayroll(techs, slips)
  const wb = buildPayrollSummaryWorkbook(ExcelJS, { from: '2026-12-01', to: '2026-12-07', rangeLabel: 'Dec 1 – Dec 7, 2026', generated: '2026-12-08', rows, totals })
  const ws = wb.getWorksheet('Payroll Summary')
  assert.equal(ws.pageSetup.paperSize, 1)
  assert.equal(ws.pageSetup.orientation, 'landscape')
  assert.equal(ws.pageSetup.fitToWidth, 1)
  assert.equal(ws.pageSetup.fitToHeight, 1)
  assert.equal(ws.pageSetup.printArea, `A1:I${ws.rowCount}`)
  let headerRow, totalRow
  ws.eachRow(r => { if (r.getCell(1).value === SUMMARY_HEADERS[0]) headerRow = r; if (r.getCell(1).value === 'TOTAL') totalRow = r })
  assert.deepEqual(headerRow.values.slice(1), SUMMARY_HEADERS)
  assert.equal(totalRow.getCell(5).value, 101)
  assert.equal(totalRow.getCell(9).value, 127)
  const back = new ExcelJS.Workbook()
  await back.xlsx.load(await wb.xlsx.writeBuffer())
  assert.equal(back.getWorksheet('Payroll Summary').pageSetup.orientation, 'landscape')
})

test('an empty range still makes a printable page with a note', async () => {
  const { rows, totals } = summarizePayroll(techs, [])
  assert.equal(rows.length, 0)
  const ws = buildPayrollSummaryWorkbook(ExcelJS, { from: 'a', to: 'b', rangeLabel: 'x', generated: 'y', rows, totals }).getWorksheet('Payroll Summary')
  let note = false
  ws.eachRow(r => { if (String(r.getCell(1).value).startsWith('No services')) note = true })
  assert.ok(note)
})
