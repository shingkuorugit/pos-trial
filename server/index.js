import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import exportRouter from './routes/export.js'
import payrollRouter from './routes/payroll.js'
import { supabase } from './services/supabaseAdmin.js'
import { createBookingHandler } from '../api/_lib/booking.mjs'
import { createNotifyHandler } from '../api/_lib/staffNotify.mjs'
import { createClientMailHandler } from '../api/_lib/clientMail.mjs'
import { createStaffInviteHandler } from '../api/_lib/staffInvite.mjs'
import { createSiteLookHandler } from '../api/_lib/siteLook.mjs'
import { createLoginEventHandler } from '../api/_lib/loginEvent.mjs'

const app = express()
app.use(cors())
app.use(express.json())

app.use('/api/export', exportRouter)
app.use('/api/payroll', payrollRouter)
// Public booking API (same handler Vercel runs from api/booking.mjs)
app.all('/api/booking', createBookingHandler(() => supabase))
app.all('/api/notify', createNotifyHandler(() => supabase))
app.all('/api/client-mail', createClientMailHandler(() => supabase))
app.all('/api/staff-invite', createStaffInviteHandler(() => supabase))
app.all('/api/site-look', createSiteLookHandler(() => supabase))
app.all('/api/login-event', createLoginEventHandler(() => supabase))

app.get('/api/health', (_req, res) => res.json({ ok: true }))

const PORT = process.env.PORT || 3001
app.listen(PORT, () => console.log(`Server running on port ${PORT}`))
