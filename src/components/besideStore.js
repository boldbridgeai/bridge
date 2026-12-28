import { useSyncExternalStore } from 'react'
import { store } from './layout.jsx'

// What each agent (or terminal tab) has open beside its chat on a computer's layout: its Changes,
// Files or Preview, how wide, and when it was opened. Kept in this browser, for each agent apart, so
// it's there again when you come back to it.
//   at     changes, files, preview, or null
//   over   why it has the chat's place instead: 'full' (you made it full size), 'room' (you opened it
//          where both don't fit; beside again once they do), or null
//   w      its width, once you've dragged it
//   t      when it was opened (App.jsx: Today or this, where there's room for one)
export const BESIDE = ['changes', 'files', 'preview']
export const isBeside = (v) => BESIDE.includes(v)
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
// An agent that goes on in another pane (restarted, moved, on another account) keeps what it had open.
export function carryBeside(from, to) {
  if (from && to && from !== to && besideOf(from) !== NONE) setBeside(to, besideOf(from))
}
