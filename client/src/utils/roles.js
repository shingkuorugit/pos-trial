// Staff roles, lowest → highest. Each role can do everything the ones below it can.
//  tech          own slips, own appointments, own schedule
//  receptionist  front desk: calendar for everyone, walk-ins, checkout, all slips, daily close
//  manager       + reports, close history, batch import
//  owner         + payroll, admin, staff & logins, activity log
export const ROLE_RANK = { tech: 1, receptionist: 2, manager: 3, owner: 4 }

export const ROLES = [
  { value: 'tech',         label: 'Nail Tech',    desc: 'Their own slips, appointments and schedule' },
  { value: 'receptionist', label: 'Receptionist', desc: 'Front desk: calendar for everyone, walk-ins, checkout, all slips, daily close' },
  { value: 'manager',      label: 'Manager',      desc: 'Everything reception can do, plus reports and close history' },
  { value: 'owner',        label: 'Owner',        desc: 'Full access: payroll, admin, staff & logins, activity log' },
]

export function atLeast(role, min) {
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[min] ?? 0)
}

/** Can run the front desk (book/edit any tech, walk-ins, checkout, see all slips). */
export const isFrontDesk = role => atLeast(role, 'receptionist')
