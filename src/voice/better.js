// The voice closer to a person's, offered once in Talk's card to someone answers are read to already by the one from
// before (speak.js better): what the card shows of it, in the window with the conversation, which tells the card over
// other apps (view.js), and what its buttons do (card.js press). Answers go on being read with the one they have; the new
// one reads the next once it's here. Nothing downloads by itself, and Not now is the last they hear of it here (Settings ›
// Meetings & Voice › Spoken Answers has it).
//   { id, mb, name, downloading (its percent, or null), error (in words; again: it was the download), playing (its
//   sample), done (it's here) }, or null.
import { useEffect, useSyncExternalStore } from 'react'
import { how, better, download, notNow, sampleOf, hear } from './speak.js'
import { t } from '../i18n/index.js'

const EVERY = 1500 // while it downloads
let st = null
let quiet = null // stops its sample
let looked = 0 // the newest look: an older one's answer comes too late
const subs = new Set()
const set = (x) => { if (JSON.stringify(x) === JSON.stringify(st)) return; st = x; for (const f of subs) f() }

const broke = (why) => ({ error: t('The voice didn\'t download: {why}', { why }), again: true, downloading: null })
async function look(fresh = false) {
  const me = ++looked
  const h = await how({ fresh }).catch(() => null)
  if (!h || me !== looked) return
  const o = better(h)
  if (o) set({ ...o, name: sampleOf(o.name) ? o.name : null, ...(o.error ? broke(o.error) : { error: null, again: false }), playing: !!quiet })
  else set(st?.downloading != null && h.naturals?.some((x) => x.id === st.id && x.have) ? { id: st.id, done: true } : st?.done ? st : null)
}
// While Talk's card is open: whether there's one to offer, and how its download goes.
export function useBetter(open) {
  const o = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => st)
  const going = open && o?.downloading != null
  useEffect(() => { if (!open) return undefined; look(); return () => { looked++; quiet?.(); set(null) } }, [open])
  useEffect(() => { if (!going) return undefined; const id = setInterval(() => look(true), EVERY); return () => clearInterval(id) }, [going])
  return o
}
export async function getBetter() {
  const o = st
  if (!o || o.done || o.downloading != null) return
  quiet?.()
  looked++
  set({ ...o, downloading: 0, error: null, again: false, playing: false })
  try { await download(o.id) } catch (e) { if (st) set({ ...st, ...broke(e?.message || t('It didn\'t start.')) }); return }
  look(true)
}
// (Played by this window, whichever its button was pressed in: the microphone here knows its own sound from yours.)
export function hearBetter() {
  if (quiet) { quiet(); return }
  if (!st?.name) return
  const { name } = st
  set({ ...st, error: null, again: false, playing: true })
  quiet = hear(name, (why) => { quiet = null; if (st) set({ ...st, playing: false, error: why ? t('{name} couldn\'t be played: {why}', { name, why }) : st.error }) })
}
export function noBetter() { if (!st) return; quiet?.(); looked++; notNow(st.id); set(null) }
