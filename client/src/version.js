// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Core version â€” shown at the bottom of Admin â†’ Settings so you can tell which
// core a salon's portal is running. Salon repos get this file through Core
// update, so after merging a Core update the salon shows the same number.
//
// BUMP THIS with every core change that goes out:
//   1.5.0 â†’ 1.6.0  new feature        1.5.0 â†’ 1.5.1  fix / small tweak
// (Salon repos never edit this file â€” their own changes are listed in CUSTOM.md.)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const CORE_VERSION = '1.44.0'

// Filled in at build time by vite.config.js (Vercel's commit + build time).
export const BUILD_SHA = import.meta.env.VITE_BUILD_SHA || ''
export const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || ''
