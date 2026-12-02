// Your OK on a phone before what you give Bridge AI goes on to an AI provider (server/aiconsent.js),
// asked once for each provider, quietly (components/AiConsent.jsx):
//   At setup: when a phone first opens Bridge AI on a computer, when the demo starts, and when Cloud
//   Agents gets a provider's key, one card lists the providers it sends to, what goes and their
//   privacy policies, with Allow and Not Now. Answered once on this device (setupDone, below).
//   At first use, for a provider not allowed yet (Not Now at setup, or one first used later): a
//   request your computer refuses for it (409, code 'consent', with the provider and what it's for)
//   is held here (api.js call) while a small line by the message box asks; Allow tells your
//   computer and sends the request again; Not Now sends nothing, and says so, and what you wrote
//   stays. One line at a time: requests waiting on the same provider share its answer, and others
//   wait their turn. Nothing goes to a provider before it's allowed, either way.
// The demo and Cloud Agents ask the same way, keeping the answers on the phone (src/demo, src/cloud).
import { t } from './i18n/index.js'

// ---------- Where it was asked from ----------
// What you last pressed or typed in (the message box, its Send button, an Ask box), for the line to
// show by it rather than over what you're doing.
let last = null // { el, at }
if (typeof window !== 'undefined') {
  const note = (e) => { if (e.isTrusted && e.target instanceof Element) last = { el: e.target, at: Date.now() } }
  window.addEventListener('pointerdown', note, true)
  window.addEventListener('keydown', note, true)
}
const BOX = '.composer-stack, .composer, .mt-askbox, .aic-at, .modal-foot'
// The box it was sent from: what holds the field or button pressed in the last half minute.
function sentFrom() {
  const el = last && Date.now() - last.at < 30_000 && last.el.isConnected ? last.el : null
  if (!el) return null
  return el.closest(BOX) || el.closest('input, textarea, button, [role="button"]') || null
}

// ---------- At first use: the line ----------
let queue = [] // [{ consent: { provider, feature }, at: Element | null, done: [resolve] }]
const subs = new Set()
const showing = () => (queue[0] ? { ...queue[0].consent, at: queue[0].at } : null)
const told = () => { const s = showing(); for (const f of subs) f(s) }
// The one showing now ({ provider, feature, at }, or null: none), and to hear when that changes.
export const consentAsk = { get: showing, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) } }

// true once allowed, false for Not Now (or when no window can ask: nothing is sent then either).
export function askConsent(consent) {
  if (!consent?.provider?.id || !subs.size) return Promise.resolve(false)
  const waiting = queue.find((x) => x.consent.provider.id === consent.provider.id)
  return new Promise((resolve) => {
    if (waiting) waiting.done.push(resolve)
    else {
      queue.push({ consent, at: sentFrom(), done: [resolve] })
      // (What an earlier Not Now said makes way for what's asked now.)
      if (queue.length === 1) { consentSaid.clear(); told() }
    }
  })
}
// The answer to the one showing.
export function answerConsent(yes) {
  const it = queue.shift()
  if (!it) return
  for (const r of it.done) r(!!yes)
  if (!yes) notSent(it.consent.provider, it.at)
  told()
}
// Allowed some other way meanwhile (the card at setup, which lists them all): what waits on them goes.
export function allowedNow(ids) {
  const was = queue[0]
  const left = []
  for (const it of queue) {
    if (ids.includes(it.consent.provider.id)) for (const r of it.done) r(true)
    else left.push(it)
  }
  queue = left
  if (queue[0] !== was) told()
}

// A refusal for want of your OK (409, code 'consent') for a provider not asked about yet in this
// request (asked: their ids).
export const consentAsked = (status, data, asked = []) => status === 409 && data?.code === 'consent' && !!data.consent?.provider?.id && !asked.includes(data.consent.provider.id)
// ...asked: once allowed, told to the computer that refused it (its /api/ai-consent: the same
// /m/<id> as the request), for the caller to send again. Not Now throws, saying nothing was sent
// (code 'consentDeclined'), so whatever was sending says so and keeps what you wrote.
export async function settleConsent(url, data) {
  const c = data.consent
  if (!(await askConsent(c))) throw Object.assign(new Error(notSentText(c.provider)), { status: 409, code: 'consentDeclined', data })
  const at = String(url).replace(/\/api\/.*$/, '/api/ai-consent')
  const r = await fetch(at, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: c.provider, feature: c.feature || null }) })
  if (!r.ok) throw Object.assign(new Error(t("Your OK for {name} couldn't be kept, so nothing was sent. Try again.", { name: c.provider.name })), { status: r.status })
}

// What Not Now leaves behind, said where the line was (never silent): { text, at, el }.
let said = null
const saidSubs = new Set()
export const consentSaid = { get: () => said, subscribe: (fn) => { saidSubs.add(fn); return () => saidSubs.delete(fn) }, clear: () => { said = null; for (const f of saidSubs) f(null) }, say: (text, el = null) => { said = { text, at: Date.now(), el }; for (const f of saidSubs) f(said) } }
function notSent(provider, el) { consentSaid.say(notSentText(provider), el) }
export const notSentText = (provider) => t('Not sent. You chose Not Now, so nothing went to {name}. Send it again to be asked again.', { name: provider?.name || t('the provider') })

// ---------- At setup: the card ----------
// Answered on this device, so it isn't shown again: { computer: when } for Bridge AI on a computer
// (a provider it first uses later is asked about by the line), { cloud: { [provider id]: when } } for
// Cloud Agents, which asks as each provider's key is added. The demo keeps it in memory, as it does
// its answers, so it asks each time it opens.
const SETUP = 'cc-ai-setup'
const inMemory = import.meta.env.MODE === 'demo'
let setupMem = {}
const readSetup = () => {
  if (inMemory) return setupMem
  try { const v = JSON.parse(localStorage.getItem(SETUP) || '{}'); return v && typeof v === 'object' ? v : setupMem } catch { return setupMem }
}
// Whether the card was answered here: for a computer ('computer'), or for these providers in Cloud Agents.
export const setupDone = (place, id = null) => { const v = readSetup()[place]; return place === 'cloud' ? !!(v && typeof v === 'object' && v[id]) : !!v }
const writeSetup = (v) => {
  setupMem = v
  if (!inMemory) try { localStorage.setItem(SETUP, JSON.stringify(v)) } catch { /* kept until this page closes */ }
}
export function setupAnswered(place, ids = []) {
  const v = { ...readSetup() }
  const now = new Date().toISOString()
  v[place] = place === 'cloud' ? { ...(v.cloud && typeof v.cloud === 'object' ? v.cloud : {}), ...Object.fromEntries(ids.map((id) => [id, now])) } : now
  writeSetup(v)
}
// Cloud Agents: a provider whose key was removed is set up afresh when one is added again, and asked again.
export function setupForgetCloud(keep = []) {
  const v = readSetup()
  if (!v.cloud || typeof v.cloud !== 'object') return
  const left = Object.fromEntries(Object.entries(v.cloud).filter(([id]) => keep.includes(id)))
  if (Object.keys(left).length !== Object.keys(v.cloud).length) writeSetup({ ...v, cloud: left })
}
// Whether the card is on screen now (App.jsx keeps the tour and the like until it's answered).
let setupUp = false
const setupSubs = new Set()
export const consentSetup = { get: () => setupUp, subscribe: (fn) => { setupSubs.add(fn); return () => setupSubs.delete(fn) }, set: (v) => { if (setupUp === !!v) return; setupUp = !!v; for (const f of setupSubs) f() } }
