// ─────────────────────────────────────────────────────────────────────────────
// Emails for client online accounts (migration 047): a 6-digit code to verify or
// change an email address, and a link to reset a forgotten password. Pure — no I/O —
// so it can be tested. Security emails: they are NOT switched off by the owner's
// "client emails" settings (a client can't sign in or recover an account without them).
// ─────────────────────────────────────────────────────────────────────────────
import { randomInt, randomBytes } from 'node:crypto'
import { hashToken } from './clientAuth.mjs'
import { safeUrl } from './clientEmail.mjs'

export const CODE_MINUTES = 30
export const RESET_MINUTES = 60
export const VERIFY_LINK_HOURS = 24
export const MAX_CODE_ATTEMPTS = 5

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** Six digits, e.g. "048213". */
export function newCode() {
  return String(randomInt(0, 1000000)).padStart(6, '0')
}

/** A long random link token (hex). */
export function newLinkToken() {
  return randomBytes(32).toString('hex')
}

/** What is stored for a 6-digit code: tied to its row id so the same code never hashes the same twice. */
export function codeHash(id, code) {
  return hashToken(`${id}:${String(code).replace(/\D/g, '')}`)
}

export function cleanCode(input) {
  return String(input ?? '').replace(/\D/g, '').slice(0, 6)
}

function layout({ salonName, heading, intro, big, buttonLabel, buttonUrl, note }) {
  const url = safeUrl(buttonUrl)
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:12px;padding:28px">
<tr><td style="font-size:13px;color:#6b7280;padding-bottom:6px">${esc(salonName)}</td></tr>
<tr><td style="font-size:24px;font-weight:700;padding-bottom:12px">${esc(heading)}</td></tr>
<tr><td style="font-size:15px;line-height:1.5;padding-bottom:16px">${esc(intro)}</td></tr>
${big ? `<tr><td style="padding-bottom:16px"><div style="font-size:34px;letter-spacing:8px;font-weight:700;background:#f3f4f6;border-radius:10px;padding:14px 0;text-align:center">${esc(big)}</div></td></tr>` : ''}
${url ? `<tr><td style="padding-bottom:16px"><a href="${esc(url)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;font-weight:700;border-radius:10px;padding:13px 22px">${esc(buttonLabel)}</a></td></tr>` : ''}
<tr><td style="font-size:12px;line-height:1.5;color:#6b7280">${esc(note)}</td></tr>
</table></td></tr></table></body></html>`
  const text = [heading, '', intro, '', big ? big : '', url ? `${buttonLabel}: ${url}` : '', '', note].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
  return { html, text }
}

/** One-click "verify my email" link (sent when the salon asks, or together with the code). */
export function verifyLinkEmail({ salonName, url }) {
  return {
    subject: `Verify your email for ${salonName || 'your salon'} account`,
    ...layout({
      salonName,
      heading: 'Verify your email',
      intro: `Tap the button to confirm this is your email address for your ${salonName || 'salon'} account.`,
      buttonLabel: 'Verify my email',
      buttonUrl: url,
      note: `The link works once and expires in ${VERIFY_LINK_HOURS} hours. If you did not expect this email, you can ignore it.`,
    }),
  }
}

/** purpose: 'verify' | 'change' */
export function codeEmail({ salonName, code, purpose, url }) {
  const change = purpose === 'change'
  const subject = `${code} is your ${change ? 'new email' : 'verification'} code`
  return {
    subject,
    ...layout({
      salonName,
      heading: change ? 'Confirm your new email' : 'Verify your email',
      intro: change
        ? `Enter this code on My Appointments to start using this address for your ${salonName || 'salon'} account.`
        : `Enter this code on My Appointments to confirm this is your email address for your ${salonName || 'salon'} account.`,
      big: code,
      ...(url && !change ? { buttonLabel: 'Or verify with one tap', buttonUrl: url } : {}),
      note: `The code works for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.`,
    }),
  }
}

export function resetEmail({ salonName, url }) {
  return {
    subject: `Reset your ${salonName || 'salon'} password`,
    ...layout({
      salonName,
      heading: 'Reset your password',
      intro: 'Tap the button to choose a new password. You will be signed out on all devices.',
      buttonLabel: 'Choose a new password',
      buttonUrl: url,
      note: `The link works once and expires in ${RESET_MINUTES / 60} hour. If you did not ask for it, you can ignore this email and your password stays the same.`,
    }),
  }
}

/**
 * Heads-up sent to the address that was (or still is) on the account after a sensitive change.
 * kind: 'password_changed' | 'email_changed' | 'account_deleted'. `newEmail` is only for email_changed.
 */
export function alertEmail({ salonName, kind, newEmail }) {
  const salon = salonName || 'the salon'
  const what = {
    password_changed: ['Your password was changed', `The password for your ${salon} online account was just changed.`],
    email_changed: ['Your email was changed', `The login email for your ${salon} online account was just changed${newEmail ? ` to ${maskEmail(newEmail)}` : ''}. This address no longer logs in.`],
    account_deleted: ['Your online account was deleted', `Your ${salon} online account was just deleted. Your appointments stay with the salon.`],
  }[kind]
  return {
    subject: what[0],
    ...layout({
      salonName, heading: what[0], intro: what[1],
      note: 'If this was you, you do not need to do anything. If it was not, please call the salon right away so they can secure your account.',
    }),
  }
}

/** j***@gmail.com — enough to recognise, not enough to share. */
export function maskEmail(e) {
  const [u = '', d = ''] = String(e).split('@')
  return `${u.slice(0, 1)}***@${d}`
}
