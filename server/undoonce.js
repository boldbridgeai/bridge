// Undo for what isn't deleted, so not in Recently Deleted (trash.js): a name taken out of a list, a
// day's plan cleared, a message taken back before it went. How to put it back is held here, in memory,
// for whoever did it: the answer to what they did carries a key, good once, for an hour, the last thousand.
// So a page undoes its own, and nobody anyone else's. Bridge AI started again has none.
import { randomUUID } from 'node:crypto'

const MOST = 1000 // (a list cleared all at once has a key for each)
const GOOD_MS = 3600e3
const held = new Map() // key -> { back, at }

// r: the answer. back(): puts it back, or throws saying why it can't any more.
export function undoable(r, back) {
  const key = randomUUID()
  held.set(key, { back, at: Date.now() })
  if (held.size > MOST) held.delete(held.keys().next().value)
  return { ...r, undo: key }
}
export async function undo(key) {
  const h = held.get(String(key || ''))
  if (!h || Date.now() - h.at > GOOD_MS) throw Object.assign(new Error('It\'s too late to undo that.'), { status: 410, code: 'gone' })
  held.delete(String(key))
  try { await h.back() } catch (e) { held.set(String(key), h); throw e } // (still there to try again)
  return { ok: true }
}
