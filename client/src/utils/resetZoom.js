// iPad Safari can stay zoomed in after the on-screen keyboard closes. Dropping the
// focus and briefly pinning the viewport scale back to 1 puts the page right again.
export function resetZoom() {
  try {
    document.activeElement?.blur?.()
    const meta = document.querySelector('meta[name="viewport"]')
    if (!meta) return
    const original = meta.getAttribute('content')
    meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0')
    window.scrollTo(0, 0)
    setTimeout(() => meta.setAttribute('content', original), 300)
  } catch { /* not a browser we can adjust — nothing to do */ }
}
