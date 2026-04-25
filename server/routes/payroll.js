import { Router } from 'express'
import { supabase } from '../services/supabaseAdmin.js'

const router = Router()

router.post('/generate', async (req, res) => {
  const { week_start, week_end } = req.query
  if (!week_start || !week_end) return res.status(400).json({ error: 'week_start and week_end required' })

  try {
    // Get all line items in the week
    const { data: lineItems, error: liErr } = await supabase
      .from('slip_line_items')
      .select('tech_id, commission_amount, slips!inner(date)')
      .gte('slips.date', week_start)
      .lte('slips.date', week_end)

    if (liErr) throw liErr

    // Get all tips in the week
    const { data: tips, error: tipErr } = await supabase
      .from('slip_tips')
      .select('tech_id, cash_tip, card_tip, slips!inner(date)')
      .gte('slips.date', week_start)
      .lte('slips.date', week_end)

    if (tipErr) throw tipErr

    // Aggregate by tech
    const techData = {}

    lineItems?.forEach(li => {
      const id = li.tech_id
      if (!techData[id]) techData[id] = { commission: 0, cash_tips: 0, card_tips: 0, slip_ids: new Set() }
      techData[id].commission += li.commission_amount || 0
      if (li.slips?.id) techData[id].slip_ids.add(li.slips.id)
    })

    tips?.forEach(t => {
      const id = t.tech_id
      if (!techData[id]) techData[id] = { commission: 0, cash_tips: 0, card_tips: 0, slip_ids: new Set() }
      techData[id].cash_tips += t.cash_tip || 0
      techData[id].card_tips += t.card_tip || 0
    })

    // Count distinct slips per tech
    const { data: slipCounts } = await supabase
      .from('slip_line_items')
      .select('tech_id, slip_id, slips!inner(date)')
      .gte('slips.date', week_start)
      .lte('slips.date', week_end)

    const slipCountMap = {}
    slipCounts?.forEach(sc => {
      if (!slipCountMap[sc.tech_id]) slipCountMap[sc.tech_id] = new Set()
      slipCountMap[sc.tech_id].add(sc.slip_id)
    })

    // Delete existing run for this week and recreate
    const { data: existingRun } = await supabase
      .from('payroll_runs')
      .select('id')
      .eq('week_start', week_start)
      .single()

    if (existingRun) {
      await supabase.from('payroll_line_items').delete().eq('payroll_run_id', existingRun.id)
      await supabase.from('payroll_runs').delete().eq('id', existingRun.id)
    }

    const { data: run, error: runErr } = await supabase
      .from('payroll_runs')
      .insert({ week_start, week_end, generated_at: new Date().toISOString() })
      .select()
      .single()

    if (runErr) throw runErr

    const linePayloads = Object.entries(techData).map(([techId, data]) => ({
      payroll_run_id: run.id,
      tech_id: techId,
      total_commission: parseFloat(data.commission.toFixed(2)),
      total_tips_cash: parseFloat(data.cash_tips.toFixed(2)),
      total_tips_card: parseFloat(data.card_tips.toFixed(2)),
      total_payout: parseFloat((data.commission + data.cash_tips + data.card_tips).toFixed(2)),
      slip_count: slipCountMap[techId]?.size ?? 0,
    }))

    if (linePayloads.length) {
      const { error: plErr } = await supabase.from('payroll_line_items').insert(linePayloads)
      if (plErr) throw plErr
    }

    res.json({ ok: true, run_id: run.id, techs: linePayloads.length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

export default router
