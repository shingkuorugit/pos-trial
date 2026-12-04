// Which name to show for a service: its Vietnamese name (service_catalog.name_vi,
// migration 201) when the device language is Vietnamese and one is set,
// otherwise the regular name. Slips and reports always store the regular name.
export function svcName(service, lang) {
  if (!service) return ''
  const vi = typeof service.name_vi === 'string' ? service.name_vi.trim() : ''
  return lang === 'vi' && vi ? vi : (service.name ?? '')
}
