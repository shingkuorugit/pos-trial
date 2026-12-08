import { techColor } from '../../utils/schedule.mjs'
import { fmt } from '../../utils/calculations.js'

/** Round initial (a photo can replace it later) for a tech or service. */
function Badge({ label, color, className = 'w-24 h-24 text-5xl' }) {
  return (
    <span className={`${className} rounded-full flex items-center justify-center font-bold text-white shrink-0`} style={{ background: color }}>
      {(label || '?').trim().charAt(0).toUpperCase()}
    </span>
  )
}

const breakable = s => String(s ?? '').replace(/\//g, '/\u200b')

export function TechTile({ tech, onClick, view = 'medium', note = null, next = null, slot = null }) {
  // next: label shown on the tech who is next in line (Staff recommendation → wait time)
  const tag = next && <span className="rounded-full bg-green-600 px-3 py-0.5 text-base font-bold text-white">{next}</span>
  // slot: { ok, text } = the tech's next booking today; green when the service fits before it, red when it would run into it
  const slotCls = slot && (slot.ok ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800')
  const base = `rounded-3xl border-2 ${next ? 'border-green-500 ring-4 ring-green-100' : 'border-gray-200'} bg-white hover:bg-pink-50 active:bg-pink-50 hover:border-pink-400 active:border-pink-400 select-none`
  if (view === 'list') {
    return (
      <button type="button" onClick={onClick} className={`${base} min-h-16 px-4 py-2 flex items-center gap-4 text-left`}>
        <Badge label={tech.name} color={techColor(tech)} className="w-12 h-12 text-2xl" />
        <span className="flex-1 text-2xl font-bold text-gray-900">{tech.name}</span>
        {tag}
        {slot && <span className={`rounded-xl px-3 py-1 text-lg font-bold text-right ${slotCls}`}>{slot.text}</span>}
        {note && <span className="text-lg font-semibold text-amber-700 text-right">{note}</span>}
      </button>
    )
  }
  const small = view === 'small'
  const large = view === 'large'
  return (
    <button type="button" onClick={onClick}
      className={`${base} ${small ? 'min-h-28 p-3 gap-2' : large ? 'min-h-48 p-5 gap-4' : 'min-h-36 p-4 gap-3'} flex flex-col items-center justify-center`}>
      <Badge label={tech.name} color={techColor(tech)} className={small ? 'w-14 h-14 text-3xl' : large ? 'w-24 h-24 text-5xl' : 'w-20 h-20 text-4xl'} />
      <span className={`${small ? 'text-lg' : large ? 'text-3xl' : 'text-2xl'} font-bold text-gray-900 text-center leading-tight`}>{tech.name}</span>
      {tag}
      {slot && <span className={`rounded-xl px-3 py-1 ${small ? 'text-sm' : 'text-lg'} font-bold text-center leading-tight ${slotCls}`}>{slot.text}</span>}
      {note && <span className={`${small ? 'text-sm' : 'text-lg'} font-semibold text-amber-700 text-center leading-tight`}>{note}</span>}
    </button>
  )
}

/** A service tile: photo (or initial), name, price. `state`: 'normal' | 'picked' | 'blocked'. */
export function ServiceTile({ name, service, onClick, state = 'normal', hint, view = 'medium' }) {
  const price = service.price > 0 ? fmt(service.price) : null
  const priceText = state === 'blocked' && hint ? hint : (price ?? '—')
  const look = state === 'blocked' ? 'opacity-40 border-gray-200 bg-gray-100 cursor-not-allowed'
    : state === 'picked' ? 'border-pink-600 bg-pink-50 ring-4 ring-pink-200'
    : 'border-gray-200 bg-white hover:bg-pink-50 active:bg-pink-50 hover:border-pink-400 active:border-pink-400'
  if (view === 'list') {
    return (
      <button type="button" onClick={onClick} aria-disabled={state === 'blocked'}
        className={`min-h-16 rounded-2xl border-2 px-4 py-2 flex items-center gap-4 text-left select-none ${look}`}>
        {service.image_url
          ? <img src={service.image_url} alt="" loading="lazy" className="h-12 w-12 rounded-xl object-cover shrink-0" />
          : <Badge label={name} color="#9ca3af" className="w-12 h-12 text-2xl" />}
        <span className="flex-1 text-xl font-bold text-gray-900 leading-tight">{breakable(name)}</span>
        <span className="text-xl font-semibold text-pink-700 text-right">{priceText}</span>
      </button>
    )
  }
  const small = view === 'small'
  const large = view === 'large'
  return (
    <button type="button" onClick={onClick} aria-disabled={state === 'blocked'}
      className={`${small ? 'min-h-28' : large ? 'min-h-56' : 'min-h-40'} rounded-3xl border-2 overflow-hidden flex flex-col text-left select-none ${look}`}>
      {service.image_url
        ? <img src={service.image_url} alt="" loading="lazy" className={`${small ? 'h-14' : large ? 'h-36' : 'h-24'} w-full object-cover`} />
        : <div className={`${small ? 'h-14' : large ? 'h-36' : 'h-24'} w-full flex items-center justify-center bg-gray-100`}><Badge label={name} color="#9ca3af" className={small ? 'w-10 h-10 text-xl' : large ? 'w-20 h-20 text-4xl' : 'w-14 h-14 text-3xl'} /></div>}
      <div className={`${small ? 'p-2 gap-1' : large ? 'p-4 gap-3' : 'p-3 gap-2'} flex-1 flex flex-col justify-between`}>
        <span className={`${small ? 'text-base' : large ? 'text-2xl' : 'text-xl'} font-bold text-gray-900 leading-tight`}>{breakable(name)}</span>
        <span className={`${small ? 'text-base' : large ? 'text-xl' : 'text-lg'} font-semibold text-pink-700`}>{priceText}</span>
      </div>
    </button>
  )
}
