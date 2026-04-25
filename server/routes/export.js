import { Router } from 'express'
import { buildDailyExport, buildPayrollExport } from '../services/exportService.js'

const router = Router()

router.get('/daily', async (req, res) => {
  const { date } = req.query
  if (!date) return res.status(400).json({ error: 'date required' })

  try {
    const wb = await buildDailyExport(date)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename=daily_close_${date}.xlsx`)
    await wb.xlsx.write(res)
    res.end()
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

router.get('/payroll', async (req, res) => {
  const { week_start, week_end } = req.query
  if (!week_start || !week_end) return res.status(400).json({ error: 'week_start and week_end required' })

  try {
    const wb = await buildPayrollExport(week_start, week_end)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename=payroll_week_${week_start}.xlsx`)
    await wb.xlsx.write(res)
    res.end()
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

export default router
