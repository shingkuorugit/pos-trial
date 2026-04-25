import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import exportRouter from './routes/export.js'
import payrollRouter from './routes/payroll.js'

const app = express()
app.use(cors())
app.use(express.json())

app.use('/api/export', exportRouter)
app.use('/api/payroll', payrollRouter)

app.get('/api/health', (_req, res) => res.json({ ok: true }))

const PORT = process.env.PORT || 3001
app.listen(PORT, () => console.log(`Server running on port ${PORT}`))
