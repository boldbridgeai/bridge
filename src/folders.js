// The branch and the number of changed files of each agent's folder (GET /api/folders,
// server/places.js), for the sidebar's rows and the agents' headers. Only the ones on screen are asked
// for, all in one request, every 15 seconds and down to once a minute while nothing changes, and none
// while the window's hidden. Something happening here (an agent's state changed, a message sent:
// bridge-busy) asks at the usual pace again.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { api } from './api.js'

const PACE = 15_000
const QUIET = 60_000
let facts = {} // cwd -> { branch, dirty, root, skipped }, or null: not a repository
const subs = new Set()
const wanted = new Map() // element -> { pane, cwd }
const seen = new Set() // the elements on screen
let timer = null
let wait = PACE
let soon = 0 // looks asked again for soon, as some weren't in yet
let asking = false
let asked = 0 // when

const say = (next) => { facts = next; for (const f of subs) f() }
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
const next = (ms) => { clearTimeout(timer); timer = setTimeout(ask, ms) }
const onScreen = () => { const by = new Map(); for (const el of seen) { const w = wanted.get(el); if (w?.pane && w.cwd && !by.has(w.cwd)) by.set(w.cwd, w.pane) } return by }

async function ask(back) {
  clearTimeout(timer)
  timer = null
  const by = onScreen()
  if (asking || document.hidden || !by.size) return
  asking = true
  asked = Date.now()
  let r = null
  // (One whose answer's lost on the way is given up, or nothing would be asked for again.)
  const c = new AbortController()
  const late = setTimeout(() => c.abort(), 30_000)
  try { r = await api(`/folders?of=${[...by.values()].map(encodeURIComponent).join(',')}${back === true ? '&back=1' : ''}`, { signal: c.signal }) } catch { /* asked again below */ }
  clearTimeout(late)
  asking = false
  let changed = false
  if (r?.folders) {
    const now = { ...facts }
    for (const [cwd, pane] of by) if (pane in r.folders && !(cwd in facts && same(facts[cwd], r.folders[pane]))) { now[cwd] = r.folders[pane]; changed = true }
    if (changed) say(now)
  }
  soon = r?.later ? soon + 1 : 0
  wait = changed ? PACE : Math.min(QUIET, wait * 2)
  if ([...onScreen().keys()].some((cwd) => !by.has(cwd) && !(cwd in facts))) next(60)
  else next(soon ? Math.min(PACE, 1500 * 1.5 ** soon) : wait)
}
// One came on screen: asked for at once if nothing's known of it, else with the next.
const came = (cwd) => { if (!(cwd in facts)) { if (!asking) next(60) } else if (!timer && !asking) next(Math.max(60, asked + PACE - Date.now())) }

const watcher = typeof IntersectionObserver === 'function' ? new IntersectionObserver((list) => {
  for (const x of list) {
    if (!x.isIntersecting) seen.delete(x.target)
    else if (wanted.has(x.target)) { seen.add(x.target); came(wanted.get(x.target).cwd) }
  }
}) : null
if (typeof window !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { wait = PACE; ask(true) } })
  window.addEventListener('bridge-busy', () => { if (wait > PACE) { wait = PACE; if (timer) next(Math.max(0, asked + PACE - Date.now())) } })
}

const letGo = (el) => { watcher?.unobserve(el); wanted.delete(el); seen.delete(el) }

// What's known: (cwd) -> its facts, null (not a repository), or undefined (not looked at yet).
export function useFolders() {
  const now = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => facts)
  return useCallback((cwd) => now[cwd], [now])
}
// The element that shows a folder's facts (ref: its own ref, or a new one): asked for while it's on screen.
export function useFolderShown(pane, cwd, ref) {
  const mine = useRef(null)
  const at = ref || mine
  const now = useRef({})
  // (After each drawing: the element may be another one now, as when its pane was folded away.)
  useEffect(() => {
    const el = pane && cwd ? at.current : null
    const was = now.current
    if (el === was.el && pane === was.pane && cwd === was.cwd) return
    now.current = { el, pane, cwd }
    if (was.el && was.el !== el) letGo(was.el)
    if (!el) return
    wanted.set(el, { pane, cwd })
    if (was.el !== el) { if (watcher) watcher.observe(el); else seen.add(el) }
    if (seen.has(el)) came(cwd)
  })
  useEffect(() => () => { if (now.current.el) letGo(now.current.el); now.current = {} }, [])
  return at
}
// Its Changes were read here: its count is theirs, at once.
export function noteFolder(cwd, st) {
  if (!cwd || !st?.repo || !facts[cwd]) return
  const now = { ...facts[cwd], dirty: st.files.length }
  if (!same(now, facts[cwd])) say({ ...facts, [cwd]: now })
}
