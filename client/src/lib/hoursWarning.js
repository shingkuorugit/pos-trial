import { db } from './db.js'
import { describeProblems } from '../utils/hoursProblems.mjs'

/**
 * Before saving a change to hours, time off or closed dates: if it would leave upcoming bookings
 * with nobody on duty, list them and ask. Resolves true to go ahead (nothing affected, or the user
 * agreed). `change(shiftData)` returns the hours data as it will be after the save.
 */
export async function confirmHoursChange(change, t) {
  const { problems, techs } = await db.hoursChangeImpact(change)
  if (!problems.length) return true
  return window.confirm(t.hp_confirm.replace('{n}', problems.length).replace('{list}', describeProblems(problems, techs)))
}
