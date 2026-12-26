// Where each of Studio's files was left, so one opened again is where you were: a PDF's page, how
// far down it and its zoom, a deck's slide, how far down a document, a spreadsheet's sheet and
// cell. Another tab and back, the file in a window of its own and back (Solo.jsx), the app closed
// and opened again, or the file changed by an agent and read again: each draws the editor anew.
// Kept in this browser, for each computer, by the file; the last MAX files, the newest first.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { store } from '../layout.jsx'

const KEY = 'cc-studio-places'
const MAX = 100
const idOf = (f) => `${f.root}:${f.path}`
const list = () => { const x = store.get(KEY, []); return Array.isArray(x) ? x : [] }
const waiting = new Map() // id -> at: kept in a moment, not at each step of a scroll
let timer = null

export function placeOf(f) {
  const id = idOf(f)
  const at = waiting.has(id) ? waiting.get(id) : list().find((x) => x?.id === id)?.at
  return at && typeof at === 'object' ? at : null
}
export function keepPlace(f, at) {
  waiting.set(idOf(f), at)
  timer ||= setTimeout(flushPlaces, 250)
}
// Kept now: before the file is shown somewhere else, and as the page goes.
export function flushPlaces() {
  clearTimeout(timer)
  timer = null
  if (!waiting.size) return
  const now = [...waiting].reverse().map(([id, at]) => ({ id, at }))
  waiting.clear()
  const ids = new Set(now.map((x) => x.id))
  store.set(KEY, [...now, ...list().filter((x) => x?.id && !ids.has(x.id))].slice(0, MAX))
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushPlaces)

// How far down something that scrolls was left (ref), put back once it's drawn (ready). Its height
// comes in as it's laid out (pages, pictures, fonts), and is another in a window of another width,
// so it's put back by its share of the height, again each time that changes, until you move it
// yourself or it has been still a while. (Looked at, not observed: a Word file's pages spill out of
// a box that keeps its size.) name: which of the file's places, for an editor with more than one.
const LOOK = 60
const STILL = 1500
const LONGEST = 10_000
export function useScrollPlace(ref, f, ready = true, name = 'scroll') {
  const last = useRef(null)
  // As it goes, while it's still on the page: a scroll is told a moment after it's made.
  useLayoutEffect(() => () => last.current?.(), [])
  useEffect(() => {
    const el = ref.current
    if (!el || !ready) return undefined
    const was = placeOf(f)?.[name]
    let back = was?.top > 0 && was.height > 0 ? was : null
    let look = null
    const off = new AbortController()
    const keep = () => { if (!back) keepPlace(f, { ...placeOf(f), [name]: { top: Math.round(el.scrollTop), height: el.scrollHeight } }) }
    const yours = () => { back = null; clearInterval(look) }
    if (back) {
      const from = Date.now()
      let height = 0
      let since = from
      const put = () => {
        if (el.scrollHeight !== height) { height = el.scrollHeight; since = Date.now(); el.scrollTop = back.top * (height / back.height) }
        // All of it there (or nearly) and still for a moment: it's yours. Else it's still being laid out.
        else if (Date.now() - since > STILL && (height > back.height * 0.95 || Date.now() - from > LONGEST)) yours()
      }
      put()
      look = setInterval(put, LOOK)
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.addEventListener(type, yours, { passive: true, signal: off.signal })
    }
    el.addEventListener('scroll', keep, { passive: true, signal: off.signal })
    last.current = () => { if (el.isConnected && el.clientHeight) keep() }
    return () => { last.current = null; off.abort(); clearInterval(look) }
  }, [f.root, f.path, ready, name]) // eslint-disable-line react-hooks/exhaustive-deps
}
