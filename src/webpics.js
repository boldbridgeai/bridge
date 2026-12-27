import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl } from './api.js'

// Pictures from the web in a file you open (a README in Files, a Markdown document or deck in Studio).
// The page may load pictures from Bridge AI alone (server/builtpage.js), so it asks Bridge AI for each
// one (server/webpics.js) and shows it from here, as a blob: address, a few at a time. Only code asks:
// nothing written in a text (a meeting's summary, a model's answer) can.
export const isWebPicture = (src) => /^(https?:)?\/\//i.test(String(src || '').trim())
const LANES = 3
const KEEP = 200
const kept = new Map() // address -> { url } as it came, or { bad: when it didn't }
const going = new Map() // address -> the promise of it
// What's asked for at once (a file's pictures), each lot in its order and the newest lot first, so a file
// with hundreds of slow ones doesn't hold up the next one you open.
const waiting = []
let lot = null
let busy = 0
function ask(run) {
  if (!lot) { lot = []; setTimeout(() => { lot = null }) }
  lot.push(run)
  if (!waiting.includes(lot)) waiting.unshift(lot)
}
function next() {
  while (busy < LANES && waiting.length) {
    const run = waiting[0].shift()
    if (!waiting[0].length) waiting.shift()
    busy++
    run().finally(() => { busy--; next() })
  }
}
// The picture's blob: address, or throws. One that didn't come is asked for again after a minute.
export function webPicture(src) {
  const url = String(src).trim().replace(/^\/\//, 'https://')
  const had = kept.get(url)
  if (had?.url) return Promise.resolve(had.url)
  if (had && Date.now() - had.bad < 60_000) return Promise.reject(new Error('No picture'))
  if (going.has(url)) return going.get(url)
  const p = new Promise((resolve, reject) => {
    ask(async () => {
      try {
        const r = await fetch(apiUrl('/web-pictures'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) })
        const blob = r.ok ? await r.blob() : null
        if (!/^image\//.test(blob?.type || '')) throw new Error('No picture')
        kept.set(url, { url: URL.createObjectURL(blob) })
        resolve(kept.get(url).url)
      } catch (e) { kept.set(url, { bad: Date.now() }); reject(e) } finally {
        going.delete(url)
        if (kept.size > KEEP) { const [k, v] = kept.entries().next().value; kept.delete(k); if (v.url) URL.revokeObjectURL(v.url) }
      }
    })
  })
  going.set(url, p)
  next()
  return p
}

// For a drawing made as text (a deck's slides): show(html) is that HTML or CSS with each web picture
// in it (an <img>'s, a background's) as it came, nothing in its place until then (and what the browser
// shows for one that can't be had). A new show once one comes, so what's drawn with it is drawn again.
const NONE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const plain = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const IN_CSS = /url\(\s*(?:(&quot;|&#39;|["'])((?:https?:)?\/\/(?:(?!\1).)+)\1|((?:https?:)?\/\/[^)\s"'&]+(?:&amp;[^)\s"'&]*)*))\s*\)/gi
export function drawnWith(text, at) {
  const css = (s) => s.replace(IN_CSS, (m, q, quoted, bare) => `url(${q || ''}${at(plain(quoted || bare))}${q || ''})`)
  if (!/</.test(text)) return css(text)
  return text.replace(/<[a-z][^<>]*>/gi, (tag) => tag
    .replace(/(\sstyle=")([^"]*)"/gi, (m, a, v) => `${a}${css(v)}"`)
    .replace(/(\s(?:src|href|xlink:href)=")((?:https?:)?\/\/[^"]+)"/gi, (m, a, v) => (/^<(img|image)\b/i.test(tag) ? `${a}${at(plain(v))}"` : m)))
}
// ...with only the ones already here, asking for none: slides a model has written, before you keep them.
export const drawnHere = (text) => drawnWith(String(text || ''), (src) => kept.get(src.replace(/^\/\//, 'https://'))?.url || NONE)
export function useWebPictures() {
  const [round, setRound] = useState(0)
  const wanted = useRef(new Set())
  useEffect(() => {
    if (!wanted.current.size) return undefined
    // (A moment later: an address being typed isn't asked for at each key.)
    const id = setTimeout(() => {
      const all = [...wanted.current]
      wanted.current.clear()
      for (const src of all) webPicture(src).then(() => setRound((n) => n + 1), () => setRound((n) => n + 1))
    }, 400)
    return () => clearTimeout(id)
  })
  return useCallback((text) => drawnWith(String(text || ''), (src) => {
    const had = kept.get(src.replace(/^\/\//, 'https://'))
    if (had?.url) return had.url
    if (had) return src
    wanted.current.add(src)
    return NONE
  }), [round]) // eslint-disable-line react-hooks/exhaustive-deps
}
