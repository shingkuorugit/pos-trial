// ─────────────────────────────────────────────────────────────────────────────
// Privacy Policy + Terms of Service for the public booking pages.
// Pure — shared by the booking API (api/_lib/booking.mjs, `legal` action) and
// the owner's preview (pages/admin/LegalSettings.jsx).
//
// The standard text is written from what this app actually does (what the
// booking pages collect, where it's stored, which emails go out, tracking) and
// fills in the salon's own details from app_settings. Owners can add their own
// section (legal_*_extra) or replace a document entirely (legal_*_custom),
// both in the tiny rich-text format of utils/richText.mjs.
//
// If you change what the app collects or who it shares data with, update the
// wording here and bump LEGAL_TEMPLATE_DATE (shown as "Last updated").
// ─────────────────────────────────────────────────────────────────────────────
import { sanitizeRich, richIsEmpty } from './richText.mjs'
import { normalizeGtmId } from './tracking.mjs'

/** Date of the last change to the standard wording (YYYY-MM-DD). */
export const LEGAL_TEMPLATE_DATE = '2026-12-02'

/** app_settings keys this feature owns (all optional). */
export const LEGAL_KEYS = [
  'legal_contact_email', 'legal_contact_phone',
  'legal_privacy_extra', 'legal_terms_extra',
  'legal_privacy_custom', 'legal_terms_custom',
  'legal_updated',
]

const clean = (v, max) => String(v ?? '').trim().slice(0, max)
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''))
const richOrEmpty = v => { const c = sanitizeRich(v); return richIsEmpty(c) ? '' : c }
const money = n => `$${Number(n).toFixed(Number.isInteger(Number(n)) ? 0 : 2)}`

/** Everything the documents need, from the raw app_settings key/value map. */
export function legalInfoFromSettings(s = {}) {
  const num = (v, d) => (Number.isFinite(Number(v)) && String(v ?? '').trim() !== '' ? Number(v) : d)
  const ownerDate = isDate(s.legal_updated) ? s.legal_updated : ''
  return {
    salonName: clean(s.salon_name, 120) || 'the salon',
    address: clean(s.salon_address, 200),
    contactEmail: clean(s.legal_contact_email, 200),
    contactPhone: clean(s.legal_contact_phone, 40),
    cutoffHours: Math.max(0, num(s.booking_cancel_cutoff_hours, 24)),
    cancelAnytime: String(s.booking_cancel_anytime ?? '') === 'true',
    approvalThreshold: Math.max(0, num(s.booking_approval_threshold, 0)),
    analytics: !!normalizeGtmId(s.gtm_id),
    privacyExtra: richOrEmpty(s.legal_privacy_extra),
    termsExtra: richOrEmpty(s.legal_terms_extra),
    privacyCustom: richOrEmpty(s.legal_privacy_custom),
    termsCustom: richOrEmpty(s.legal_terms_custom),
    // "Last updated" = whichever changed last: the standard wording or the owner's text
    updated: ownerDate > LEGAL_TEMPLATE_DATE ? ownerDate : LEGAL_TEMPLATE_DATE,
  }
}

/** "by email at a@b.ca or by phone at 416…" — or the salon's address / in person. */
function howToReach(info) {
  const ways = []
  if (info.contactEmail) ways.push(`by email at ${info.contactEmail}`)
  if (info.contactPhone) ways.push(`by phone at ${info.contactPhone}`)
  if (info.address) ways.push(`in person at ${info.address}`)
  if (!ways.length) return 'in person at the salon'
  return ways.length === 1 ? ways[0] : `${ways.slice(0, -1).join(', ')} or ${ways.at(-1)}`
}

function contactSection(info) {
  const lines = [info.salonName]
  if (info.address) lines.push(info.address)
  if (info.contactEmail) lines.push(`Email: ${info.contactEmail}`)
  if (info.contactPhone) lines.push(`Phone: ${info.contactPhone}`)
  return lines
}

/**
 * A document = { kind, title, updated, salonName, intro, sections, custom? }.
 * sections: [{ heading, blocks }], block = string (paragraph) | { list: string[] }
 * | { lines: string[] } (address block) | { rich: sanitized html }.
 * When the owner replaced the text, `custom` (sanitized html) is set instead.
 */
export function privacyPolicy(info) {
  const doc = { kind: 'privacy', title: 'Privacy Policy', updated: info.updated, salonName: info.salonName }
  if (info.privacyCustom) return { ...doc, custom: info.privacyCustom }
  const S = info.salonName
  const sections = [
    { heading: 'What we collect', blocks: [
      'When you book online or visit the salon, we may collect:',
      { list: [
        'Your name, phone number and email address.',
        'Your appointments: the services, professional, date and time you choose, and any notes you write for us. If you book for other people, their names and the services chosen for them.',
        'Your visit history at the salon: services you had, prices, how you paid (for example cash or card — we never receive or store card numbers online), and notes our staff keep to serve you well, such as preferences or allergies you tell us about.',
        'If you create an online account: your email and password (the password is stored scrambled, so no one at the salon can see it), your favourite professionals and your choice about marketing messages.',
        'Basic technical information, such as your device\'s internet (IP) address, used only to stop spam and repeated failed sign-in attempts. It is kept for about a day.',
      ] },
    ] },
    { heading: 'Why we use it', blocks: [
      { list: [
        'To book, confirm, change and cancel your appointments, and to contact you about them.',
        'To send you appointment emails (for example a confirmation or a change to your booking).',
        'If you were our client before we started booking online, to invite you once to create an online account.',
        'To give you the right service next time, using your visit history and notes.',
        'To keep our business, tax and accounting records.',
        'To protect the booking site from spam and misuse.',
        'To send you news and offers by email, but only if you agreed to receive them (for example by ticking the box when you book or create an account). Every one of these emails has an unsubscribe link, and you can also tell us at any time.',
      ] },
      'We only use your information for these purposes, or as the law requires or allows.',
    ] },
    { heading: 'Cookies and information stored on your device', blocks: [
      'The booking site saves a few small items in your browser so it works smoothly: for example, keeping you signed in (if you have an account), remembering your contact details after you book so you don\'t have to type them again (tap "Clear" next to your details to remove them), your favourite professionals and the salon\'s page style. They stay on your device, and you can clear them at any time in your browser settings.',
      info.analytics
        ? `${S} uses Google Tag Manager on the booking pages, with tools such as Google Analytics, to understand how people find and use them, for example how many visits end in a booking or which ads bring visitors. These tools may place cookies and collect information about your device and how you use the pages. When a booking is completed, we share only the booking ID, the services chosen and their price — never your name, email, phone number or notes. You can block these cookies in your browser, or use Google's opt-out tool at tools.google.com/dlpage/gaoptout.`
        : 'We don\'t use analytics or advertising cookies on the booking pages.',
    ] },
    { heading: 'Who we share it with', blocks: [
      'We don\'t sell or rent your personal information. We share it only with service providers that help us run the salon\'s booking and records, and only as much as they need to do that:',
      { list: [
        'The company that provides our salon software, and its hosting providers that store the data and run the website.',
        'An email delivery service that sends our appointment emails.',
        ...(info.analytics ? ['Google, for the website measurement described above.'] : []),
      ] },
      'We may also share information when the law requires it.',
      'Some of these providers may store or process information outside Canada, including in the United States. While it is there, it is protected by contracts and security measures, but it may be accessible to the courts, law enforcement and national security authorities of that country.',
    ] },
    { heading: 'How long we keep it', blocks: [
      'We keep your client record while you are our client and for as long as we need it for our business, tax and legal records (Canadian tax rules generally require records to be kept for six years). After that we delete it or make it anonymous. Online sign-in sessions and anti-spam records are deleted automatically much sooner.',
    ] },
    { heading: 'How we protect it', blocks: [
      'Your information is stored securely, sent over encrypted connections, and only salon staff who need it can see it; each staff member has their own login and only sees what their role needs. No system is completely secure, so please keep your booking ID and account password private.',
    ] },
    { heading: 'Your choices and rights', blocks: [
      'You can ask us to:',
      { list: [
        'Show you the personal information we hold about you.',
        'Correct anything that is wrong.',
        'Stop sending you marketing messages.',
        'Delete your information or your online account, unless we must keep it for legal or tax reasons.',
      ] },
      `To ask, contact us ${howToReach(info)}. We may need to confirm who you are first. We will answer within 30 days.`,
      'If you aren\'t satisfied with our answer, you can contact the Office of the Privacy Commissioner of Canada (priv.gc.ca).',
    ] },
    { heading: 'Children', blocks: [
      'The booking site is meant for adults. A parent or guardian should make bookings for children and provide their information.',
    ] },
    { heading: 'Changes to this policy', blocks: [
      'We may update this policy from time to time. The date at the top shows when it last changed.',
    ] },
  ]
  if (info.privacyExtra) sections.push({ heading: `More from ${S}`, blocks: [{ rich: info.privacyExtra }] })
  sections.push({ heading: 'Contact us', blocks: [
    `${S} is responsible for the personal information described here. For questions or requests about your privacy, contact us:`,
    { lines: contactSection(info) },
  ] })
  return {
    ...doc,
    intro: `This policy explains what personal information ${S} collects when you book an appointment or visit the salon, how we use it and your choices.`,
    sections,
  }
}

export function termsOfService(info) {
  const doc = { kind: 'terms', title: 'Terms of Service', updated: info.updated, salonName: info.salonName }
  if (info.termsCustom) return { ...doc, custom: info.termsCustom }
  const S = info.salonName
  const h = info.cutoffHours
  const sections = [
    { heading: 'About these terms', blocks: [
      `These terms apply when you use ${S}'s online booking pages: booking, managing a booking and your online account. By making a booking you agree to them. Our privacy policy explains how we handle your personal information.`,
    ] },
    { heading: 'Booking', blocks: [
      { list: [
        'Please give your real name and contact details, so we can reach you about your appointment.',
        'Your booking is made when you see a confirmation with a booking ID. Keep the booking ID: you need it to change or cancel online.',
        ...(info.approvalThreshold > 0
          ? [`Bookings over ${money(info.approvalThreshold)} (before tax) are requests until the salon approves them. We hold the time for you and let you know as soon as we can.`]
          : []),
        'If you book for other people, you confirm they agreed to you sharing their names with us and to these terms.',
        'We may need to cancel or move a booking (for example if a professional is ill, or a booking was made by mistake or with a wrong price). We will contact you and help you find another time.',
      ] },
    ] },
    { heading: 'Prices and payment', blocks: [
      { list: [
        'Prices shown online are before tax; tax is added when you pay.',
        'Some services are priced at the salon (shown as "TBD"), because the price depends on the design, length or work needed. The final price of any service may change if you ask for something different on the day; we will tell you before we start.',
        'You pay at the salon after your service. We don\'t take payment or card details online.',
      ] },
    ] },
    { heading: 'Changing or cancelling', blocks: [
      h > 0 && info.cancelAnytime
        ? `You can cancel online, using your booking ID, any time before your appointment starts, and the time is released straight away. You can reschedule online up to ${h} hour${h === 1 ? '' : 's'} before your appointment; after that, please call the salon or send a change request from the Manage booking page.`
        : h > 0
        ? `You can cancel or reschedule online, using your booking ID, up to ${h} hour${h === 1 ? '' : 's'} before your appointment. After that, please call the salon or send a change request from the Manage booking page, and we will do our best to help.`
        : 'You can cancel or reschedule online, using your booking ID, any time before your appointment.',
      'Please let us know as early as you can if you can\'t come, so someone else can have the time.',
    ] },
    { heading: 'Arriving late and missed appointments', blocks: [
      'If you arrive late, we may need to shorten your service or move your appointment so other clients aren\'t kept waiting. If you miss appointments without letting us know, we may ask you to book by phone in the future.',
    ] },
    { heading: 'Your health and safety', blocks: [
      'Please tell us about any allergies, skin or nail conditions, or health concerns before your service. We may change or decline a service if we think it could be unsafe for you.',
    ] },
    { heading: 'Your online account', blocks: [
      'Keep your password private and don\'t share your account. If you think someone else has used it, contact us and we will reset it. We may close accounts that are misused.',
    ] },
    { heading: 'Using the booking site', blocks: [
      'Please use the booking site only to make genuine bookings for yourself and the people you book for. We try to keep it available and accurate, but it may sometimes be unavailable or show a time that has just been taken.',
      'To the extent the law allows, we are not responsible for indirect losses caused by using the booking site, or by it being unavailable. Nothing in these terms limits your rights under consumer protection laws.',
    ] },
    { heading: 'Changes and governing law', blocks: [
      'We may update these terms from time to time; the date at the top shows when they last changed, and the terms in place when you book apply to that booking. These terms are governed by the laws of the province where the salon is located and the federal laws of Canada that apply there.',
    ] },
  ]
  if (info.termsExtra) sections.push({ heading: 'Salon policies', blocks: [{ rich: info.termsExtra }] })
  sections.push({ heading: 'Contact us', blocks: [{ lines: contactSection(info) }] })
  return { ...doc, intro: `Thank you for booking with ${S}. Here's what you can expect from us, and what we ask of you.`, sections }
}

/** The document for a `doc` name ('privacy' | 'terms'), or null. */
export function legalDocument(name, info) {
  if (name === 'privacy') return privacyPolicy(info)
  if (name === 'terms') return termsOfService(info)
  return null
}
