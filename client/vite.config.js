import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { execSync } from 'node:child_process'
import process from 'node:process'

// Build info for the version line in Admin → Settings (src/version.js):
// the deployed commit (Vercel sets VERCEL_GIT_COMMIT_SHA; locally ask git) and when it was built.
function buildSha() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7)
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' }
}

const BUILD = { version: buildSha(), builtAt: new Date().toISOString() }

/** Also publish the stamp as /version.json, so an open tab can tell a newer deploy is live
 *  (Vercel deploys don't update tabs that are already open). See components/UpdateCheck.jsx. */
function versionFile() {
  return {
    name: 'version-file',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(BUILD) })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  define: {
    'import.meta.env.VITE_BUILD_SHA': JSON.stringify(BUILD.version),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(BUILD.builtAt),
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
})
