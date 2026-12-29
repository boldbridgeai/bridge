import { useSyncExternalStore } from 'react'
import { store } from './layout.jsx'

// What each agent (or terminal tab) has open beside its chat on a computer's layout: its Changes,
// Files or Preview, how wide, and when it was opened. Kept in this browser, for each agent apart, so
// it's there again when you come back to it.
//   at     changes, files, preview, or null
//   over   why it has the chat's place instead: 'full' (you made it full size), 'room' (you opened it
//          where both don't fit; beside again once they do), or null (Preview always has it: isAlone)
//   w      its width, once you've dragged it
//   t      when it was opened (App.jsx: Today or this, where there's room for one)
export const BESIDE = ['changes', 'files', 'preview']
export const isBeside = (v) => BESIDE.includes(v)
// Never beside the chat but in its place: an agent's running app. A page can go on taking the keyboard
// from what you're typing, and Safari can't be held to not letting it (src/frameKeys.js).
export const isAlone = (v) => v === 'preview'
const KEY = 'cc-beside'
const MOST = 200 // agents kept: the last ones
const NONE = Object.freeze({ at: null, over: null, w: null, t: 0 })
let all = null
const subs = new Set()
const read = () => (all ||= store.get(KEY, {}) || {})
export const besideOf = (id) => (id && read()[id]) || NONE
export function setBeside(id, change) {
  if (!id) return
  const was = besideOf(id)
  const now = { ...was, ...change }
  if (Object.keys(now).every((k) => now[k] === was[k])) return
  // (Another window of this computer's keeps its own agents here too: theirs as they left them.)
  const { [id]: _, ...rest } = { ...(store.get(KEY, {}) || {}) }
  all = Object.fromEntries([...Object.entries(rest), [id, now]].slice(-MOST))
  store.set(KEY, all)
  for (const f of subs) f()
}
export const useBesideOf = (id) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => besideOf(id))
// The room there is for it in the agent in front, as the window's own sums have it (App.jsx, room.js):
// now, and could, were it opened. The sidebar or Today make way over a few frames, and this says at
// once that they will, so the chat isn't covered meanwhile. Elsewhere (a split, a window of its own)
// there's only what's measured.
const NO_ROOM = Object.freeze({ id: null, now: false, could: false })
let roomed = NO_ROOM
export function tellRoom(id, now, could) {
  if (roomed.id === id && roomed.now === now && roomed.could === could) return
  roomed = id ? { id, now, could } : NO_ROOM
  for (const f of subs) f()
}
export const useRoomOf = (id) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => (id && roomed.id === id ? roomed : NO_ROOM))
// A file to show in an agent's Files (a notification's link, Search), kept until its page is there to
// take it: on a busy computer that's after it was asked for, and Files opened without it.
const wished = new Map() // pane -> { path, t }
export const wishFile = (id, path) => { wished.set(id, { path, t: Date.now() }) }
export function takeFile(id) {
  const w = wished.get(id)
  wished.delete(id)
  return w && Date.now() - w.t < 30_000 ? w.path : null
}
// An agent that goes on in another pane (restarted, moved, on another account) keeps what it had open.
export function carryBeside(from, to) {
  if (from && to && from !== to && besideOf(from) !== NONE) setBeside(to, besideOf(from))
}
