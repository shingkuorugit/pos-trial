/**
 * A professional's photo (Admin → Nail Techs, migration 042), or their
 * initial on their calendar colour when there's no photo.
 * size: Tailwind size classes, e.g. "w-11 h-11 text-base".
 */
export default function TechAvatar({ name = '', photoUrl, color, size = 'w-11 h-11 text-base', children }) {
  if (photoUrl && !children) {
    return <img src={photoUrl} alt="" loading="lazy" className={`${size} rounded-full object-cover shrink-0 bg-gray-100`} />
  }
  return (
    <span className={`${size} rounded-full flex items-center justify-center font-bold text-gray-800 shrink-0`} style={{ background: color ?? '#fce7f3' }}>
      {children ?? name.slice(0, 1).toUpperCase()}
    </span>
  )
}
