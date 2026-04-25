import ExcelJS from 'exceljs'
import { supabase } from './supabaseAdmin.js'

const PINK = 'FFEC4899'
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } }
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: PINK } }
const BORDER = { style: 'thin', color: { argb: 'FFE5E7EB' } }
const ALL_BORDERS = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER }

function applyHeaderRow(row) {
  row.font = HEADER_FONT
  row.fill = HEADER_FILL
  row.alignment = { vertical: 'middle' }
  row.eachCell(cell => { cell.border = ALL_BORDERS })
}

function applyDataRow(row) {
  row.eachCell(cell => { cell.border = ALL_BORDERS })
}

export async function buildDailyExport(date) {
  const { data: slips } = await supabase
    .from('slips')
    .select(`
      *, clients(name),
      slip_line_items(*, nail_techs(name, commission_pct), service_catalog(name, category)),
      slip_tips(*, nail_techs(name))
    `)
    .eq('date', date)
    .eq('is_voided', false)
    .order('created_at')

  const { data: closeData } = await supabase
    .from('daily_close')
    .select('*')
    .eq('date', date)
    .single()

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Nail POS'

  // Sheet 1: Summary
  const summary = wb.addWorksheet('Summary')
  summary.columns = [
    { header: 'Field', key: 'field', width: 25 },
    { header: 'Value', key: 'value', width: 18 },
  ]
  applyHeaderRow(summary.getRow(1))

  const rows = [
    ['Date', date],
    ['Total Slips', slips?.length ?? 0],
    ['Total Revenue', slips?.reduce((s, sl) => s + (sl.total || 0), 0)?.toFixed(2)],
    ['Total Tax', slips?.reduce((s, sl) => s + (sl.tax_amount || 0), 0)?.toFixed(2)],
    ['Total Tips', slips?.reduce((s, sl) => {
      return s + (sl.slip_tips || []).reduce((t, tip) => t + (tip.cash_tip || 0) + (tip.card_tip || 0), 0)
    }, 0)?.toFixed(2)],
    ['Expected Cash', closeData?.expected_cash?.toFixed(2) ?? '—'],
    ['Actual Cash', closeData?.actual_cash?.toFixed(2) ?? '—'],
    ['Cash Variance', closeData?.variance_cash?.toFixed(2) ?? '—'],
    ['Expected Credit', closeData?.expected_credit?.toFixed(2) ?? '—'],
    ['Actual Credit', closeData?.actual_credit?.toFixed(2) ?? '—'],
    ['Expected Debit', closeData?.expected_debit?.toFixed(2) ?? '—'],
    ['Actual Debit', closeData?.actual_debit?.toFixed(2) ?? '—'],
    ['Notes', closeData?.notes ?? ''],
  ]
  rows.forEach(([field, value]) => {
    const row = summary.addRow({ field, value })
    applyDataRow(row)
  })

  // Sheet 2: Slip Detail
  const detail = wb.addWorksheet('Slip Detail')
  detail.columns = [
    { header: 'Client', key: 'client', width: 20 },
    { header: 'Techs', key: 'techs', width: 20 },
    { header: 'Services', key: 'services', width: 30 },
    { header: 'Subtotal', key: 'subtotal', width: 12 },
    { header: 'Discount', key: 'discount', width: 12 },
    { header: 'Tax', key: 'tax', width: 12 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Cash', key: 'cash', width: 12 },
    { header: 'Credit', key: 'credit', width: 12 },
    { header: 'Debit', key: 'debit', width: 12 },
    { header: 'Gift Card', key: 'gift_card', width: 12 },
    { header: 'Tips', key: 'tips', width: 12 },
  ]
  applyHeaderRow(detail.getRow(1))

  slips?.forEach(slip => {
    const techs = [...new Set(slip.slip_line_items?.map(li => li.nail_techs?.name).filter(Boolean))]
    const services = slip.slip_line_items?.map(li => li.service_catalog?.name).filter(Boolean)
    const tipsTotal = (slip.slip_tips || []).reduce((s, t) => s + (t.cash_tip || 0) + (t.card_tip || 0), 0)
    const row = detail.addRow({
      client: slip.clients?.name || 'Walk-in',
      techs: techs.join(', '),
      services: services?.join(', '),
      subtotal: slip.subtotal,
      discount: slip.discount_amount || 0,
      tax: slip.tax_amount,
      total: slip.total,
      cash: slip.payment_cash,
      credit: slip.payment_credit,
      debit: slip.payment_debit,
      gift_card: slip.payment_gift_card,
      tips: tipsTotal,
    })
    applyDataRow(row)
  })

  // Sheet 3: Tech Summary
  const techSheet = wb.addWorksheet('Tech Summary')
  techSheet.columns = [
    { header: 'Tech', key: 'tech', width: 20 },
    { header: 'Services', key: 'services', width: 12 },
    { header: 'Revenue', key: 'revenue', width: 14 },
    { header: 'Commission', key: 'commission', width: 14 },
    { header: 'Cash Tips', key: 'cash_tips', width: 12 },
    { header: 'Card Tips', key: 'card_tips', width: 12 },
  ]
  applyHeaderRow(techSheet.getRow(1))

  const techMap = {}
  slips?.forEach(slip => {
    slip.slip_line_items?.forEach(li => {
      const name = li.nail_techs?.name
      if (!name) return
      if (!techMap[name]) techMap[name] = { services: 0, revenue: 0, commission: 0, cash_tips: 0, card_tips: 0 }
      techMap[name].services += 1
      techMap[name].revenue += li.commission_base || 0
      techMap[name].commission += li.commission_amount || 0
    })
    slip.slip_tips?.forEach(t => {
      const name = t.nail_techs?.name
      if (!name) return
      if (!techMap[name]) techMap[name] = { services: 0, revenue: 0, commission: 0, cash_tips: 0, card_tips: 0 }
      techMap[name].cash_tips += t.cash_tip || 0
      techMap[name].card_tips += t.card_tip || 0
    })
  })

  Object.entries(techMap).forEach(([tech, data]) => {
    const row = techSheet.addRow({ tech, ...data })
    applyDataRow(row)
  })

  return wb
}

export async function buildPayrollExport(weekStart, weekEnd) {
  const { data: run } = await supabase
    .from('payroll_runs')
    .select('id')
    .eq('week_start', weekStart)
    .single()

  let items = []
  if (run) {
    const { data } = await supabase
      .from('payroll_line_items')
      .select('*, nail_techs(name)')
      .eq('payroll_run_id', run.id)
      .order('nail_techs(name)')
    items = data || []
  }

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Nail POS'

  // Sheet 1: Summary
  const summary = wb.addWorksheet('Payroll Summary')
  summary.columns = [
    { header: 'Tech', key: 'tech', width: 20 },
    { header: 'Slips', key: 'slips', width: 10 },
    { header: 'Commission', key: 'commission', width: 14 },
    { header: 'Cash Tips', key: 'cash_tips', width: 12 },
    { header: 'Card Tips', key: 'card_tips', width: 12 },
    { header: 'Total Payout', key: 'total', width: 14 },
  ]
  applyHeaderRow(summary.getRow(1))

  items.forEach(item => {
    const row = summary.addRow({
      tech: item.nail_techs?.name,
      slips: item.slip_count,
      commission: item.total_commission,
      cash_tips: item.total_tips_cash,
      card_tips: item.total_tips_card,
      total: item.total_payout,
    })
    applyDataRow(row)
  })

  const totalsRow = summary.addRow({
    tech: 'TOTAL',
    slips: items.reduce((s, i) => s + i.slip_count, 0),
    commission: items.reduce((s, i) => s + i.total_commission, 0),
    cash_tips: items.reduce((s, i) => s + i.total_tips_cash, 0),
    card_tips: items.reduce((s, i) => s + i.total_tips_card, 0),
    total: items.reduce((s, i) => s + i.total_payout, 0),
  })
  totalsRow.font = { bold: true }
  applyDataRow(totalsRow)

  // Sheet 2: Detail by tech
  for (const item of items) {
    const { data: lineItems } = await supabase
      .from('slip_line_items')
      .select('commission_amount, commission_base, service_catalog(name), slips(date, clients(name))')
      .eq('tech_id', item.tech_id)
      .gte('slips.date', weekStart)
      .lte('slips.date', weekEnd)

    const sheet = wb.addWorksheet(item.nail_techs?.name || 'Tech')
    sheet.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Client', key: 'client', width: 20 },
      { header: 'Service', key: 'service', width: 24 },
      { header: 'Service Price', key: 'price', width: 14 },
      { header: 'Commission', key: 'commission', width: 14 },
    ]
    applyHeaderRow(sheet.getRow(1))

    lineItems?.forEach(li => {
      const row = sheet.addRow({
        date: li.slips?.date,
        client: li.slips?.clients?.name || 'Walk-in',
        service: li.service_catalog?.name,
        price: li.commission_base,
        commission: li.commission_amount,
      })
      applyDataRow(row)
    })
  }

  return wb
}
