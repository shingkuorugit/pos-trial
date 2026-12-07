// ─────────────────────────────────────────────────────────────────────────────
// Core version — shown at the bottom of Admin → Settings so you can tell which
// core a salon's portal is running. Salon repos get this file through Core
// update, so after merging a Core update the salon shows the same number.
//
// BUMP THIS with every core change that goes out:
//   1.5.0 → 1.6.0  new feature        1.5.0 → 1.5.1  fix / small tweak
// (Salon repos never edit this file — their own changes are listed in CUSTOM.md.)
// ─────────────────────────────────────────────────────────────────────────────
export const CORE_VERSION = '1.27.0'

// Filled in at build time by vite.config.js (Vercel's commit + build time).
export const BUILD_SHA = import.meta.env.VITE_BUILD_SHA || ''
export const BUILD_TIME = import.meta.env.VITE_BUILD_TIME || ''
