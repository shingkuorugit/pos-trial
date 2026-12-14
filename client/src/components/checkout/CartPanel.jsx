import { X, Gift, Tag, Percent, Phone, UserRound, UserPen, Play, CalendarClock, Mail } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { groupsOf, subtotalOf, discountOf, discountReasonOf } from '../../utils/checkoutCart.mjs'
import { computeSale } from '../../utils/checkoutPay.mjs'
import { fmt } from '../../utils/calculations.js'
import { fill } from '../../utils/adminTranslations.js'

/**
 * The cart ("summary"), always visible beside the tiles. On an iPad (landscape)
 * it fills the screen height: the list scrolls in the middle, the total and the
 * big Pay button stay at the bottom. Each main + its extras can be removed together.
 * `allowEdits`: while paying (locked) the Change price / Discount / Name / Phone buttons stay available.
 */
// Sizes follow the tile size picked at the top (List = smaller window … Large = biggest).
const SIZES = {
  list: { head: 'text-lg', tech: 'text-sm', item: 'text-base', sum: 'text-sm', total: 'text-xl', extra: 'min-h-10 text-sm', start: 'min-h-12 text-sm', pay: 'min-h-12 text-xl' },
  small: { head: 'text-xl', tech: 'text-base', item: 'text-lg', sum: 'text-base', total: 'text-2xl', extra: 'min-h-12 text-sm', start: 'min-h-12 text-base', pay: 'min-h-14 text-2xl' },
  medium: { head: 'text-2xl short:text-xl', tech: 'text-lg', item: 'text-xl', sum: 'text-xl short:text-sm', total: 'text-3xl short:text-2xl', extra: 'min-h-14 text-base', start: 'min-h-14 text-lg short:text-base', pay: 'min-h-16 short:min-h-14 text-3xl short:text-2xl' },
  large: { head: 'text-3xl', tech: 'text-xl', item: 'text-2xl', sum: 'text-2xl', total: 'text-4xl', extra: 'min-h-16 text-lg', start: 'min-h-16 text-2xl', pay: 'min-h-20 text-4xl' },
}

export default function CartPanel({ bookSlot = false, view = 'medium', cart, techs, services, taxRate, locked = false, hideTotals = false, allowEdits = false, paySale = null, onRemove, onPay, onStartOver, onPrice, onDiscount, onPhone, referralOn = false, referrer = '', onReferrer, onEmail, onRemoveClient, promoCount = 0, onPromo, onRemovePromo, onName, onRemoveName, onStart, onBookTime }) {
  const { t, svcName } = useLanguage()
  const techOf = id => techs.find(x => x.id === id)
  const svcOf = id => services.find(x => x.id === id)
  const groups = groupsOf(cart)
  const subtotal = subtotalOf(cart)
  const discount = discountOf(cart)
  const { tax, serviceTotal: total } = computeSale({ subtotal, discount, taxRate })
  const gift = Number(cart.giftSale?.amount) || 0   // a gift card being sold on this sale (no tax)
  const hasStart = !bookSlot && !!onStart && groups.length > 0 && !cart.appointmentId && !cart.discount
  const hasBook = !bookSlot && !!onBookTime && groups.length > 0 && !cart.appointmentId && !cart.discount
  const z = SIZES[view] ?? SIZES.medium
  const extra = z.extra + ' rounded-2xl border-2 border-gray-200 bg-white px-2 py-1 font-semibold leading-tight text-gray-700 flex items-center justify-center gap-2 hover:bg-pink-50 hover:border-pink-300 active:bg-pink-50 short:flex-col short:gap-0.5 short:px-0.5 short:py-0.5 short:min-h-11 short:text-xs'

  return (
    <aside className="rounded-3xl border-2 border-gray-200 bg-white flex flex-col min-h-[26rem] lg:min-h-0 lg:h-full overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-2 short:pt-2 short:pb-1">
        <h2 className={`${z.head} font-bold text-gray-900`}>{t.wk_cart}</h2>
        {!locked && groups.length > 0 && (
          <button type="button" onClick={onStartOver} className="hidden short:block min-h-10 px-2 text-base font-semibold text-gray-500 hover:text-gray-800 active:text-gray-800">{t.wk_startOver}</button>
        )}
      </div>

      {!cart.client && cart.customerName && (
        <div className="mx-5 mb-2 flex items-center gap-3 rounded-2xl bg-pink-50 px-4 py-3">
          <UserRound size={26} className="text-pink-600 shrink-0" />
          <span className="flex-1 truncate text-2xl font-semibold text-gray-900">{cart.customerName}</span>
          {!locked && <button type="button" onClick={onRemoveName} aria-label={t.wk_removeName}
            className="w-12 h-12 rounded-xl text-red-600 flex items-center justify-center hover:bg-red-50 active:bg-red-50"><X size={26} /></button>}
        </div>
      )}
      {cart.client && (
        <div className="mx-5 mb-2 flex items-center gap-3 rounded-2xl bg-pink-50 px-4 py-3">
          <UserRound size={26} className="text-pink-600 shrink-0" />
          <span className="flex-1 truncate text-2xl font-semibold text-gray-900">{cart.client.name}</span>
          {!locked && <button type="button" onClick={onRemoveClient} aria-label={t.wk_removeClient}
            className="w-12 h-12 rounded-xl text-red-600 flex items-center justify-center hover:bg-red-50 active:bg-red-50"><X size={26} /></button>}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-5 min-h-[7rem]">
        {groups.length === 0 && gift === 0 && <p className="py-10 text-2xl text-gray-400">{t.wk_cartEmpty}</p>}
        {gift > 0 && (
          <div className="border-t border-gray-200 py-3 flex flex-col gap-1">
            <p className={`flex justify-between gap-3 ${z.item} font-bold text-purple-800`}><span>{t.gs_cartLine}</span><span className="shrink-0">{fmt(gift)}</span></p>
            {cart.giftSale?.buyerName && <p className={`${z.tech} text-gray-600`}>{cart.giftSale.buyerName}</p>}
          </div>
        )}
        {groups.map(({ main, addons }) => (
          <div key={main.id} className="border-t border-gray-200 py-3 flex gap-3">
            <div className="flex-1 min-w-0 flex flex-col gap-1.5">
              <p className={`${z.tech} font-semibold text-pink-700`}>{techOf(main.techId)?.name}</p>
              {[main, ...addons].map(l => (
                <p key={l.id} className={`flex justify-between gap-3 ${z.item} leading-snug ${l.parentId ? 'pl-5 text-gray-600' : 'font-bold text-gray-900'}`}>
                  <span className="break-words">{l.parentId ? '+ ' : ''}{svcName(svcOf(l.serviceId))}</span>
                  <span className="shrink-0">{fmt(l.price)}</span>
                </p>
              ))}
            </div>
            {!locked && (
              <button type="button" onClick={() => onRemove(main.id)} aria-label={t.wk_remove}
                className="w-14 h-14 shrink-0 rounded-xl text-red-600 flex items-center justify-center hover:bg-red-50 active:bg-red-50"><X size={30} /></button>
            )}
          </div>
        ))}
      </div>

      {hideTotals ? (
        <div className={`border-t-2 border-gray-200 px-5 py-3 ${z.sum} text-gray-500 text-center`}>{t.wk_totalAfterPin}</div>
      ) : (
      <div className={`border-t-2 border-gray-200 px-5 py-3 ${z.sum} flex flex-col gap-1 short:py-1.5 short:gap-0`}>
        {(taxRate > 0 || discount > 0) && groups.length > 0 && (
          <p className="flex justify-between text-gray-500"><span>{t.wk_subtotal}</span><span>{fmt(subtotal)}</span></p>
        )}
        {discount > 0 && <p className="flex justify-between text-green-700"><span>{t.wk_discount}{discountReasonOf(cart) ? ` (${discountReasonOf(cart)})` : ''}</span><span>−{fmt(discount)}</span></p>}
        {locked && paySale?.creditAmt > 0 && <p className="flex justify-between text-green-700"><span>{fill(t.wk_creditsLine, { n: paySale.credits })}</span><span>−{fmt(paySale.creditAmt)}</span></p>}
        {taxRate > 0 && groups.length > 0 && <p className="flex justify-between text-gray-500"><span>{t.wk_tax}</span><span>{fmt(locked && paySale ? paySale.tax : tax)}</span></p>}
        {locked && paySale?.cardFee > 0 && <p className="flex justify-between text-gray-500"><span>{t.wk_cardFee}</span><span>+{fmt(paySale.cardFee)}</span></p>}
        {locked && paySale?.cashDiscount > 0 && <p className="flex justify-between text-green-700"><span>{t.wk_cashDiscount}</span><span>−{fmt(paySale.cashDiscount)}</span></p>}
        <p className={`flex justify-between ${z.total} font-bold text-gray-900 pt-1`}><span>{t.wk_total}</span><span>{fmt((locked && paySale ? paySale.total : total) + gift)}</span></p>
      </div>
      )}

      {(!locked || allowEdits) && groups.length > 0 && (
        <div className="px-5 pb-2 grid grid-cols-2 gap-2 short:grid-cols-4 short:px-3 short:gap-1.5 short:pb-1.5">
          <button type="button" onClick={onPrice} className={extra}><Tag size={24} className="short:w-5 short:h-5" />{t.wk_changePrice}</button>
          {!bookSlot && !locked && onPromo && !cart.promo && promoCount > 0 && <button type="button" onClick={onPromo} className={extra}><Gift size={24} className="short:w-5 short:h-5" />{t.wk_promoBtn} ({promoCount})</button>}
          {!bookSlot && !locked && cart.promo?.codeId && <button type="button" onClick={onRemovePromo} className={extra}><X size={24} className="short:w-5 short:h-5" />{t.wk_promoRemove}</button>}
          {!bookSlot && <button type="button" onClick={onDiscount} className={extra}><Percent size={24} className="short:w-5 short:h-5" />{t.wk_discount}</button>}
          <button type="button" onClick={onName} className={extra}><UserPen size={24} className="short:w-5 short:h-5" />{cart.client && !cart.client.created ? t.wk_nameBtn : t.wk_addName}</button>
          <button type="button" onClick={onPhone} className={extra}><Phone size={24} className="short:w-5 short:h-5" />{cart.client ? t.wk_phone : t.wk_addPhone}</button>
          {cart.client && onEmail && <button type="button" onClick={onEmail} className={extra}><Mail size={24} className="short:w-5 short:h-5" />{t.wk_emailBtn}</button>}
          {referralOn && cart.client && !referrer && onReferrer && <button type="button" onClick={onReferrer} className={extra}><Gift size={24} className="short:w-5 short:h-5" />{t.wk_referBtn}</button>}
          {referralOn && referrer && <p className={`${extra} col-span-full flex items-center justify-center rounded-xl bg-green-50 text-green-800 font-semibold`}>{t.wk_referredBy.replace('{name}', referrer)}</p>}
        </div>
      )}
      {!locked && (
        <div className="px-5 pb-4 flex flex-col gap-2 short:px-3 short:pb-2 short:gap-1.5">
          {(hasStart || hasBook) && (
            <div className="grid grid-cols-2 gap-2 short:gap-1.5">
              {hasStart && (
                <button type="button" onClick={onStart}
                  className={`${hasBook ? '' : 'col-span-2'} ${z.start} rounded-2xl border-2 border-pink-600 bg-pink-50 text-pink-800 leading-tight font-bold flex items-center justify-center gap-2 hover:bg-pink-100 active:bg-pink-100`}>
                  <Play size={22} className="shrink-0" />{t.wk_startService}
                </button>
              )}
              {hasBook && (
                <button type="button" onClick={onBookTime}
                  className={`${hasStart ? '' : 'col-span-2'} ${z.start} rounded-2xl border-2 border-gray-400 bg-white text-gray-800 leading-tight font-bold flex items-center justify-center gap-2 hover:bg-gray-100 active:bg-gray-100`}>
                  <CalendarClock size={22} className="shrink-0" />{t.wk_bookTime}
                </button>
              )}
            </div>
          )}
          <button type="button" disabled={groups.length === 0 || (bookSlot && !onStart)} onClick={bookSlot ? onStart : onPay}
            className={`${z.pay} rounded-2xl bg-green-600 text-white font-bold disabled:opacity-40 disabled:pointer-events-none hover:bg-green-700 active:bg-green-700`}>{bookSlot ? t.wk_bookAppt : t.wk_pay}</button>
          {groups.length > 0 && (
            <button type="button" onClick={onStartOver} className="min-h-12 short:hidden text-lg font-semibold text-gray-500 hover:text-gray-800 active:text-gray-800">{t.wk_startOver}</button>
          )}
        </div>
      )}
      {locked && <div className="pb-4" />}
    </aside>
  )
}
