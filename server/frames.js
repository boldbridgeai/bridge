// HTML shown in a sandboxed frame of the page (a draft in Files, a Studio page): handed to the server
// and loaded from an address of its own (/api/frames/~<key>/<id>), never put in the page as srcdoc,
// which would take the page's own script policy (server/builtpage.js) and stop its scripts. Answered
// with a sandbox of its own (an opaque origin: no way into this app), so its scripts run there and
// nowhere else. Kept for ten minutes, the latest 40, 4 MB each at most.
import crypto from 'node:crypto'

const kept = new Map() // id -> { html, at }
const MAX = 40
const MS = 10 * 60_000
export const FRAME_CSP = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-modals'
export function put(html) {
  if (typeof html !== 'string' || html.length > 4 * 1024 * 1024) throw Object.assign(new Error('That page is too big to show'), { status: 413 })
  const now = Date.now()
  for (const [id, v] of kept) if (now - v.at > MS || kept.size >= MAX) kept.delete(id); else break
  const id = crypto.randomBytes(18).toString('base64url')
  kept.set(id, { html, at: now })
  return id
}
export function get(id) {
  const v = kept.get(String(id))
  if (!v || Date.now() - v.at > MS) return null
  return v.html
}
