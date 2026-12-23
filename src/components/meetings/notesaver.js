// Your notes on a meeting, saved as you type: kept here (outside its page, so leaving the page or
// opening another meeting changes nothing) and in this browser until the server has them, and sent
// again by itself until it does. What was changed meanwhile somewhere else (the floating card, another
// device) is kept with what you typed (shared/notesmerge.js), never overwritten by it.
//
// base: the notes as the server last had them. tried: what was sent with no answer: the server may
// have taken it, so what it has now is asked first. A draft kept in this browser is this window's
// (owner); one whose window closed, or stopped, is taken on by the next to open.
import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../../api.js'
import { mergeNotes } from '../../../shared/notesmerge.js'
import { store, keysOf } from '../layout.jsx'

const TYPING = 600
const SLOW = 3000 // no answer by now: said
const GIVE_UP = 20_000 // no answer by now: sent again
const MOST = 15_000 // between tries
const ALIVE = 45_000 // a draft written since is another open window's
const KEPT = 30 * 864e5
const KEY = 'cc-mtnotes:'
const owner = (() => {
  const made = Math.random().toString(36).slice(2, 10)
  try { const had = sessionStorage.getItem('cc-mtnotes-owner'); if (had) return had; sessionStorage.setItem('cc-mtnotes-owner', made) } catch { /* private mode */ }
  return made
})()
const keyFor = (id) => `${KEY}${id}:${owner}`
const all = new Map() // id -> { text, base, tried, past, saving, timer, tries, late, why, snap }
const subs = new Set()
const NONE = { text: null, unsaved: false, why: null }

function said(id, s) {
  s.snap = { text: s.text, unsaved: s.text !== s.base && (s.tries > 0 || s.late || s.gone), why: s.why }
  for (const f of subs) f()
}
function of(id) {
  if (!all.has(id)) all.set(id, { text: null, base: null, tried: [], at: 0, saving: false, timer: null, tries: 0, late: false, gone: false, why: null, snap: NONE })
  return all.get(id)
}
const dirty = (s) => s.text !== null && s.text !== s.base
function keep(id, s, at = Date.now()) {
  if (dirty(s)) store.set(keyFor(id), { text: s.text, base: s.base, tried: s.tried, at, made: s.made ||= Date.now() })
  else { store.drop(keyFor(id)); s.made = null }
}
// The server has these notes now: taken on, with what was typed since base. One of what was sent
// (its answer lost) is ours already, whatever was added after it.
const hadOf = (d, now) => [...(d.tried || [])].reverse().find((x) => x && (now === x || now.startsWith(`${x}\n`))) ?? d.base ?? ''
function takeOn(s, now) {
  const from = hadOf(s, now)
  s.text = s.text === null ? now : mergeNotes(from, s.text, now)
  s.base = now
  s.tried = []
}
async function save(id) {
  const s = of(id)
  clearTimeout(s.timer)
  if (s.saving || !dirty(s)) return
  s.saving = true
  const path = `/meetings/${encodeURIComponent(id)}`
  const slow = setTimeout(() => { s.late = true; said(id, s) }, SLOW)
  const stop = new AbortController()
  const giveUp = setTimeout(() => stop.abort(), GIVE_UP)
  try {
    if (s.tried.length) takeOn(s, (await api(path, { signal: stop.signal })).notes || '')
    if (dirty(s)) {
      const text = s.text
      s.tried.push(text)
      keep(id, s)
      const r = await api(`${path}/notes`, { method: 'PUT', body: { text, base: s.base }, signal: stop.signal })
      const now = typeof r.notes === 'string' ? r.notes : text
      s.text = mergeNotes(text, s.text, now)
      s.base = now
      s.tried = []
    }
    s.at = Date.now()
    s.tries = 0
    s.late = false
    s.why = null
  } catch (e) {
    // (A server that answered didn't take it.)
    if (e.status) s.tried = []
    s.tries++
    s.gone = e.code === 'no_meeting'
    s.why = e.status && !s.gone ? e.message : null
  }
  clearTimeout(slow)
  clearTimeout(giveUp)
  s.saving = false
  keep(id, s)
  said(id, s)
  if (dirty(s) && !s.gone) s.timer = setTimeout(() => save(id), s.tries ? Math.min(MOST, 1000 * 2 ** (s.tries - 1)) : TYPING)
}

// Typed. server: the notes the page shows, when nothing was typed before.
export function edit(id, text, server = '') {
  const s = of(id)
  if (s.base === null) s.base = server
  s.text = text
  keep(id, s)
  said(id, s)
  // (While it's being tried again, that goes on at its own pace.)
  if (s.saving || s.tries) return
  clearTimeout(s.timer)
  s.timer = setTimeout(() => save(id), TYPING)
}
// The server's notes, with each look at the meeting: what was added somewhere else comes in. Not
// while a save is on its way (its answer has them), nor a look asked for before one was done or
// before the last taken (a page opens with the last look it had). asked: when it was.
export function seen(id, now, asked = Date.now()) {
  const s = of(id)
  if (s.saving || asked < s.at) return
  s.at = asked
  if (now === s.base) return
  if (s.base === null) { s.base = now; s.text = now } else takeOn(s, now)
  keep(id, s)
  said(id, s)
}
// An earlier version was brought back (History): it's the notes now.
export function forget(id) {
  const s = all.get(id)
  if (s) clearTimeout(s.timer)
  store.drop(keyFor(id))
  if (!s) return
  Object.assign(s, { text: null, base: null, tried: [], at: Date.now(), tries: 0, late: false, why: null })
  said(id, s)
}

// Drafts whose window closed before the server had them: carried on here.
function takeUp() {
  let others = 0
  for (const k of keysOf(KEY)) {
    const d = store.get(k, null)
    const id = k.slice(KEY.length, k.lastIndexOf(':'))
    const own = k === keyFor(id)
    if (own && all.has(id)) continue
    if (!d || typeof d.text !== 'string' || Date.now() - (d.made || 0) > KEPT) { store.drop(k); continue }
    if (!own && Date.now() - d.at < ALIVE) { others++; continue }
    const s = of(id)
    if (dirty(s)) s.text = mergeNotes(hadOf(d, s.text), d.text, s.text)
    else { s.text = s.base === null || s.base === d.base ? d.text : mergeNotes(hadOf(d, s.base), d.text, s.base); s.base ??= d.base || ''; s.tried = d.tried || [] }
    s.made = d.made
    keep(id, s)
    if (!own) store.drop(k)
    said(id, s)
    save(id)
  }
  if (others) setTimeout(takeUp, ALIVE / 3)
}
const again = () => { for (const [id, s] of all) if (dirty(s) && !s.gone && s.tries) save(id) }
takeUp()
window.addEventListener('online', again)
document.addEventListener('visibilitychange', () => { if (!document.hidden) again() })
// The window closes: another may take them on at once.
window.addEventListener('pagehide', () => { for (const [id, s] of all) if (dirty(s)) keep(id, s, 0) })

const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }
// { text (null until the server's are here), unsaved, why } for a meeting's page.
export function useNotes(id, data) {
  const snap = useSyncExternalStore(subscribe, () => all.get(id)?.snap || NONE)
  useEffect(() => { if (data && data.id === id) seen(id, data.notes || '', data.askedAt) }, [id, data])
  return snap
}
