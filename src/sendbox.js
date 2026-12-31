// Messages on their way to an agent from a message box, kept on this device until your computer has
// them. Each has an id of its own (cid): when the connection drops before the answer comes (a phone
// on the move, the app sent to the background), it's sent again, and the computer, which has seen
// that id, answers as it did the first time rather than taking the message twice (server/index.js
// onlyOnce). One agent's messages go one after another, so they reach it in the order you sent them.
// Still here when the page opens again (it was closed or reloaded meanwhile): sent then. One older
// than the computer remembers ids for goes back in its agent's message box instead, so it neither
// goes twice nor is lost.
import { useSyncExternalStore } from 'react'
import { api, BASE } from './api.js'
import { t } from './i18n/index.js'
import { isCommand } from '../shared/newchat.js'
import { unasked } from '../shared/remote.js'

const KEY = `cc-sending${BASE}`
const OLD_MS = 20 * 60 * 1000 // the computer remembers an id for 30 minutes
// No answer in this long is said (your computer may not have it), and it's asked again after a while (its
// id the same, so it's taken once): a request can be left hanging by a link that dropped, and what was
// behind it waited too, said to be queued.
const QUIET_MS = 8000
const ASK_AGAIN_MS = 60000
// An answered one held for its agent shows until the fleet lists it; one typed in, until the agent's
// chat has it (arrived, below), however long that is: an agent at work can take it in many minutes on.
const HELD_MS = 20000

const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) || [] } catch { return [] } }
const store = (list) => { try { if (list.length) localStorage.setItem(KEY, JSON.stringify(list)); else localStorage.removeItem(KEY) } catch { /* private mode: this page only */ } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const newCid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
// The connection failed, not the computer: no answer at all, or the relay saying it couldn't get one.
const lost = (e) => !e.status || e.status === 503

// What's on its way or just answered, for the chat to show: { cid, pane, way, text, at, answer? }.
let items = []
const landedIds = new Set() // listed by your computer (landed below)
const subs = new Set()
const tell = () => { items = [...items]; for (const fn of subs) fn() }
// In its place when it's there already (answered, or waiting for the connection): put at the end, the
// first of two sent at once came after the second once it was answered, and the chat showed them so
// until your computer listed them.
const put = (x) => { const i = items.findIndex((y) => y.cid === x.cid); items = i < 0 ? [...items, x] : items.map((y, j) => (j === i ? x : y)); tell() }
const drop = (cid) => { items = items.filter((y) => y.cid !== cid); tell() }
const keep = (x) => store([...stored().filter((y) => y.cid !== x.cid), { cid: x.cid, pane: x.pane, way: x.way, text: x.text, at: x.at, ...(x.typed ? { typed: x.typed } : {}) }])
const done = (cid) => store(stored().filter((y) => y.cid !== cid))

const lines = new Map() // pane -> its last message's sending
// Why the last one to an agent was refused, for a message box that's put back once its chat has closed.
const refused = new Map()
// (Not Now on the line asking for your OK says so itself: AiConsent.jsx.)
const saidBy = (e) => (e.code === 'consentDeclined' ? null : e.message)
export const whyNot = (pane) => { const why = refused.get(pane) || null; refused.delete(pane); return why }
async function attempt(x) {
  for (let i = 0; ; i++) {
    const c = new AbortController()
    const quiet = setTimeout(() => put({ ...x, quiet: true }), QUIET_MS)
    const late = setTimeout(() => c.abort(), ASK_AGAIN_MS)
    try {
      const r = await api(`/agents/${encodeURIComponent(x.pane)}/${x.way}`, { signal: c.signal, method: 'POST', body: { text: x.text, cid: x.cid, ...(x.typed ? { typed: x.typed } : {}), ...(x.screen === false ? { screen: false } : {}), ...(x.screenNonce ? { screenNonce: x.screenNonce } : {}) } })
      done(x.cid)
      // Kept by the phone for your computer while it's offline (the outbox shows it), or answered.
      // (Or left in its agent's box, which the chat says from your computer's list: Console.jsx.)
      if (r?.offline || r?.handed || landedIds.has(x.cid)) drop(x.cid)
      else {
        put({ ...x, answer: r, answeredAt: Date.now() })
        if (x.way === 'queue' || r?.queued) listed(x, r)
        else if (isCommand(x.text)) setTimeout(() => drop(x.cid), HELD_MS)
      }
      return r
    } catch (e) {
      if (!lost(e)) { done(x.cid); drop(x.cid); refused.set(x.pane, saidBy(e)); throw e }
      put({ ...x, waiting: true })
      await sleep([600, 1500, 3000, 6000][i] ?? 10000)
    } finally { clearTimeout(quiet); clearTimeout(late) }
  }
}
// One your computer holds, not in what it last told this page (its feed dropped, say): shown from here until
// it's asked and doesn't have it any more. (Let go of by the clock, it was nowhere until the feed was back.)
async function listed(x, r) {
  for (;;) {
    await sleep(HELD_MS)
    if (!items.some((y) => y.cid === x.cid)) return
    const f = await api('/fleet').catch(() => null)
    if (f && !Object.values({ ...f.queue, ...Object.fromEntries(Object.entries(f.delivered || {}).map(([k, l]) => [`sent ${k}`, l])) }).flat().some((q) => q.cid === x.cid || q.id === r?.id)) return drop(x.cid)
  }
}

// Typed in, and a question came up before its Enter (server/promptsafe.js HandedOver).
export const inItsBox = (agent) => t('This message should be in {agent}\'s box, not sent. If it asks something, answer that, then press Enter there.', { agent })
// What became of a message to `name`, by your computer's answer (never a guess): it went in, it's
// held for it until it's free (and where it is in line), or this phone keeps it until your
// computer is back.
export function sentTo(r, name) {
  if (r?.offline) return t('Waiting for your computer. It goes to {name} once it\'s back.', { name })
  if (r?.handed) return inItsBox(name)
  if (!r?.queued) return t('Sent to {name}', { name })
  if (r.position > 1) return t('Queued for {name}, number {n} in line', { name, n: r.position })
  return r.position === 1 ? t('Queued for {name}, next in line', { name }) : t('Queued for {name}', { name })
}

// way: 'prompt' (typed in now, or held by the computer while the agent is busy), 'queue', or 'steer'
// (Send now: never stopping it, typed in at once or first in line). typed: the box you typed it in,
// for History › Commands (server/cmdhistory.js). { cid, sent }: sent settles with the computer's
// answer, or fails with its refusal.
// screenNonce: what the agent's computer gave for @screen in it (ScreenUse.jsx), sent with it and
// never kept (a message sent again after a reload is asked for again).
export function send(pane, way, text, cid = newCid(), { typed = null, screenNonce = null, screen = true } = {}) {
  const x = { cid, pane, way, text, at: Date.now(), ...(typed ? { typed } : {}), ...(screen ? {} : { screen: false }), ...(screenNonce ? { screenNonce } : {}) }
  keep(x)
  put(x)
  const sent = (lines.get(pane) || Promise.resolve()).catch(() => {}).then(() => attempt(x))
  lines.set(pane, sent)
  sent.catch(() => {}).finally(() => { if (lines.get(pane) === sent) lines.delete(pane) })
  return { cid, sent }
}

// Your computer has it (its queue lists it, or it's gone to the agent): the chat shows it from
// there now, so not again from here once it's been sent or taken back.
export function landed(cids) {
  for (const c of cids) landedIds.add(c)
  const had = items.length
  items = items.filter((x) => !(x.answer && landedIds.has(x.cid)))
  if (items.length !== had) tell()
}

// In the agent's chat now, or never to be (its conversation cleared, taken back out of its box).
export function arrived(cids) {
  const had = items.length
  items = items.filter((x) => !cids.has(x.cid))
  if (items.length !== had) tell()
}

// One agent's messages on their way or just answered, oldest first.
const none = []
let byPane = new Map()
let byPaneOf = null
const forPane = (pane) => {
  if (byPaneOf !== items) {
    byPane = new Map()
    for (const x of items) byPane.set(x.pane, [...(byPane.get(x.pane) || []), x])
    byPaneOf = items
  }
  return byPane.get(pane) || none
}
export const useSending = (pane) => useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn) }, () => forPane(pane))

// One that wasn't sent, back in its agent's message box, in front of what's there, and why, said there: in
// the box that's open (Composer.jsx takes it, bridge-not-sent), or kept for when it opens.
const draftKey = (pane) => `cc-draft-${pane}`
// (Several: in the order you sent them. back: what's been put back in it so far.)
export function putBack(d, { text, files = [], why = null }) {
  const had = d.back && d.text.startsWith(d.back) ? d.back : ''
  const back = [had, text].filter(Boolean).join('\n\n')
  const since = had ? d.text.slice(had.length) : d.text.trim() ? `\n\n${d.text}` : ''
  const all = had ? [...(d.files || []), ...files] : [...files, ...(d.files || [])]
  return { text: back ? back + since : d.text, files: all, back, ...(why || d.why ? { why: why || d.why } : {}) }
}
// (maybe: it may have been, and why says so.)
const asBack = (x, why) => ({ text: x.screen === false ? unasked(x.text) : x.text, files: x.files || [], why: why ? (x.maybe ? why : t('Not sent: {why}', { why })) : null })
export function backInBox(x, why = null) {
  const back = { pane: x.pane, ...asBack(x, why), taken: false }
  window.dispatchEvent(new CustomEvent('bridge-not-sent', { detail: back }))
  if (back.taken) return
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(x.pane))) || { text: '', files: [] }
    localStorage.setItem(draftKey(x.pane), JSON.stringify(putBack(d, back)))
  } catch { /* private mode */ }
}
// Held for an agent that was closed before they could go in, which your computer kept (server/notsent.js):
// back in its message box now it's open again (pane), or, for one that can't be, in the box a new agent is
// started from (into: StartBox.jsx). Your computer hears once they're in it, and lets go of them.
const me = newCid()
const putIn = new Set()
export async function fromClosed(pane, into = null) {
  for (let i = 0; i < 5; i++) {
    try {
      const { list = [] } = await api('/not-sent', { method: 'POST', body: { ...(pane ? { pane } : {}), by: me } })
      // (One of them was going in as it closed: said for all that go in the box together.)
      const half = list.find((x) => x.maybe)
      for (const x of list) {
        if (putIn.has(x.id)) continue
        putIn.add(x.id)
        const why = half ? (list.length > 1 ? t('{name} was closed as one of these was going in, so it may have had it. Check before you send them again.', { name: half.name || t('The agent') }) : t('{name} was closed as this was going in, so it may have had it. Check before you send it again.', { name: half.name || t('The agent') }))
          : x.name ? t('{name} was closed before it could go in.', { name: x.name }) : t('the agent was closed before it could go in.')
        if (into) into(asBack({ ...x, maybe: !!half }, why))
        else backInBox({ pane, text: x.text, screen: x.screen, maybe: !!half }, why)
      }
      if (list.length) await api('/not-sent', { method: 'POST', body: { got: list.map((x) => x.id) } })
      return
    } catch (e) { if (!lost(e)) return; await sleep(3000) } // (the connection: asked again, and none put in twice)
  }
}
// What the last page left on its way: sent now (each agent's in order), or, too old to send safely,
// put back in its message box.
export function resume() {
  const left = stored()
  if (!left.length) return
  const old = left.filter((x) => Date.now() - x.at > OLD_MS).sort((a, b) => a.at - b.at)
  for (const x of old) { done(x.cid); backInBox(x, t('your computer couldn\'t be reached for a while.')) }
  for (const x of left.filter((y) => !old.includes(y)).sort((a, b) => a.at - b.at)) {
    if (items.some((y) => y.cid === x.cid)) continue
    put(x)
    const sent = (lines.get(x.pane) || Promise.resolve()).catch(() => {}).then(() => attempt(x))
    lines.set(x.pane, sent)
    // Refused now (the agent is gone, say): back in its message box rather than nowhere.
    sent.catch((e) => backInBox(x, saidBy(e)))
  }
}
