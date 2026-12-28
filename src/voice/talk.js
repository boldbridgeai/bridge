// Talk to Chief of Staff (3.31.0), in the page: hold Talk (the top bar's button, the Talk key, the
// Chief of Staff's own, Home's and the phone's Chief tab held down) from anywhere, say what you want,
// and hear its answer, like talking to a real chief of staff. A small card over whatever you're on
// (Talk.jsx) shows your words as you say them, its answer as it's said, what it's doing ("Sending the
// payments agent…") and the sends it holds a moment, with Stop and End.
//
// What you say is turned into text on your computer as dictation is (dictation/controller.js, the
// target { kind: 'talk' }) and goes to the Chief of Staff with a snapshot of what Bridge AI shows
// (server/talk.js), so it can answer at once. Its answer is read aloud as it's written, a few finished
// sentences at a time, by this device's voice or the natural voice your computer makes (speak.js
// speaker): never a voice from the internet. Talking again, Esc or Stop stops it at once.
//
// A conversation: once it has answered, it listens for a follow-up by itself for a few seconds (with
// follow-up listening on in Settings › Meetings & Voice), and what you say goes to the same Chief of
// Staff, in the same thread. End, saying "that's all" or "thanks", or nothing said, ends it. Work the
// Chief of Staff hands out meanwhile is held a moment and said first ("Sending the payments agent:
// run the refund test"): Stop, or saying "stop", cancels it; Send now sends it. While it's open, and a
// few minutes after, a helper's report is said aloud here too (spoken reports on).
//
// Everything goes through the computer's API as dictation's and the message box's do, so it works
// the same on a phone through the relay.
import { useSyncExternalStore } from 'react'
import { api } from '../api.js'
import { press as listen, release as letGo, cancel as dropMic, getState as micState, subscribe as onMic, registerTalk, screenNow, amend } from '../dictation/controller.js'
import { speaker, unlock, forEar, sentenceEnd, how, onVoices } from './speak.js'
import { t } from '../i18n/index.js'
import { saysEnd, saysStop } from './talkwords.js'

const FOLLOW_MS = 8000 // listening for a follow-up, nothing said yet
const SAY_MAX = 700 // characters of one answer said aloud; the rest is in the card and the chat
const REPORTS_MS = 5 * 60_000 // reports said aloud this long after a conversation ends
const WAIT_MS = 10 * 60_000 // the most an answer is waited for
const LOST_MS = 20_000 // the Chief of Staff not working, with nothing of its answer here: not waited for on
const START_MS = 90_000 // the same, for one started by what you said: it takes a while to be ready

// open: the card is up. phase: ready | asking (on its way) | answering | answered | error. heard:
// what you said last. answer: its answer so far, as it's written. doing: what it's doing now ({ kind,
// name }). queued: what you said waits for it to finish what it's doing. sends: held a moment, [{ id,
// to, brief, left }]. speaking, follow (listening for a follow-up by itself), error, note (the
// natural voice didn't read it, so this device's did), report (a helper's report, said aloud), chief
// (its pane), voice (whether this device has a voice to read with; without one the answer is in the
// card only), lone (the card shows a report after the conversation ended: no follow-up after it).
let st = { open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, sends: [], speaking: false, follow: false, error: null, note: null, report: null, chief: null, voice: true, lone: false }
const subs = new Set()
const set = (p) => { st = { ...st, ...p }; for (const f of subs) f() }
const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }
export const useTalk = (select = (x) => x) => useSyncExternalStore(subscribe, () => select(st))
export const talkState = () => st

// Settings › Meetings & Voice › Talk to Chief of Staff, from /api/config: { key, clash, background,
// follow, reports }.
let cfg = { follow: true, reports: true }
export const configureTalk = (c) => { cfg = { ...cfg, ...(c || {}) } }
// The main Chief of Staff, as the fleet says (App.jsx), until the computer says which it talked to.
export const setTalkChief = (id) => { if (id && !st.chief) set({ chief: id }) }

const voice = speaker({
  onState: (on, stopped) => { set({ speaking: on }); if (!on && !stopped) afterSpeaking() },
  onNote: (why) => set({ note: t('The natural voice didn\'t read it ({why}), so this device\'s own voice did.', { why }) }),
  onError: (why) => set({ note: why ? t('Couldn\'t read it aloud ({why}). It\'s in the card.', { why }) : t('Couldn\'t read it aloud. It\'s in the card.') }),
})
// Whether this device can read aloud at all (its own voices, the natural voice, eSpeak NG).
const voiceCheck = () => how().then((h) => set({ voice: !!(h.system?.length || h.natural?.have || h.espeak) }), () => {})
if (typeof window !== 'undefined') onVoices(voiceCheck)

// What you said and its answer: { id, words, said (characters of the answer read so far), heard
// (characters said aloud), muted (no more of it aloud), idle (looks in a row it wasn't working),
// done, at }.
let turn = null
let run = 0
let since = 0 // the computer's time the conversation began: reports since then are said
let reportsUntil = 0
const reported = new Set()
const announced = new Set()
const cid = () => `talk-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

// ---------- Talking ----------
// Talk going down (a button, the key, a tab held): the card, the voice stopped, listening. Pressed
// again while it listens hands-free, what was said goes.
export function talkPress(at = Date.now()) {
  if (!st.open) openCard()
  // (Listening for a follow-up by itself: that gives way to this, held or tapped as any press is.)
  dropFollow()
  set({ lone: false, report: null })
  stopVoice()
  unlock()
  listen({ kind: 'talk', id: st.chief }, at)
}
function dropFollow() {
  const m = micState()
  if (m.target?.auto && m.phase !== 'idle') dropMic()
  if (st.follow) set({ follow: false })
}
export const talkRelease = (at = Date.now()) => letGo(at)
// It wasn't Talk after all (a character typed with the right Alt held): nothing it heard is kept, and
// a card it had only just opened goes again.
export function talkCancel() {
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase !== 'idle') dropMic()
  if (st.open && st.phase === 'ready' && !st.sends.length) endTalk()
}
// From the keyboard on a button: as a tap (it listens until pressed again).
export function talkTap() { talkPress(); letGo(Date.now()) }

function openCard() {
  set({ open: true, error: null, note: null, phase: st.phase === 'error' ? 'ready' : st.phase })
  voiceCheck()
  loop()
}
// End: the voice and the listening stopped, the card closed, the next conversation a new one.
// Reports go aloud a while yet.
export function endTalk() {
  run++
  voice.stop()
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase !== 'idle') dropMic()
  turn = null
  set({ open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, follow: false, report: null, error: null, note: null, lone: false })
  if (cfg.reports !== false && since) { reportsUntil = Date.now() + REPORTS_MS; loop() }
}
// Stop: the voice, at once (Esc, the card's Stop, talking again).
export function stopVoice() { voice.stop(); if (turn) turn.muted = true }
// Stop (or Esc) while sends are held a moment: they don't go, and the voice stops too. One, or all.
export function stopSends(id = null) {
  const ids = id ? [id] : st.sends.map((s) => s.id)
  dropFollow()
  stopVoice()
  return Promise.all(ids.map((x) => talkSend(x, 'stop')))
}
// Again: the answer (or the report) once more, the listening for a follow-up stopped first.
export function sayAgain() {
  dropFollow()
  voice.stop()
  const ear = forEar(st.report || st.answer, t('There\'s more in the chat.')).trim()
  if (ear) voice.add(ear)
}

// The words, once they're in (dictation/controller.js deliver).
registerTalk((text, said) => { heard(text, said) })
async function heard(text, said) {
  set({ heard: text, follow: false, error: null, note: null, report: null })
  // "Stop" while something waits to go: it doesn't.
  if (st.sends.length && saysStop(text)) {
    const ids = st.sends.map((s) => s.id)
    await Promise.all(ids.map((id) => talkSend(id, 'stop')))
    voice.add(t('Stopped.'), { first: true })
    return
  }
  if (saysEnd(text)) { endTalk(); return }
  const me = ++run
  voice.stop()
  turn = null
  set({ phase: 'asking', answer: '', doing: null, queued: false })
  let r
  try {
    r = await api('/talk', { method: 'POST', body: { text, screen: screenNow(), cid: cid() } })
  } catch (e) {
    if (me === run) set({ phase: 'error', error: e?.message || t('It didn\'t go to the Chief of Staff. Try again.') })
    return
  }
  if (me !== run) return
  if (r?.queued && said) amend(said, { how: 'queued' })
  turn = { id: r.turn, words: text, said: 0, heard: 0, muted: false, idle: 0, done: false, at: Date.now(), started: !!r.started }
  if (!since) since = Number(r.at) || 0
  set({ phase: 'answering', queued: !!r.queued, chief: r.paneId || st.chief })
  loop(true)
}

// ---------- Its answer, as it's written ----------
// How it's going, asked of the computer: often while an answer or a send is under way, less while the
// card's open with nothing going, and now and then for reports after it's closed.
let looping = false
let kick = null
const active = () => st.open || (turn && !turn.done && !turn.muted) || st.sends.length > 0 || Date.now() < reportsUntil
const gap = () => (st.sends.length || (turn && !turn.done) ? 700 : st.open ? 2500 : 5000)
async function loop(now = false) {
  if (now) kick?.()
  if (looping) return
  looping = true
  try {
    while (active()) {
      await tick()
      if (!active()) break
      await new Promise((r) => { const id = setTimeout(r, gap()); kick = () => { clearTimeout(id); r() } })
      kick = null
    }
  } finally { looping = false }
}
async function tick() {
  if (turn && !turn.done && Date.now() - turn.at > WAIT_MS) { turn.done = true; set({ phase: 'error', error: t('No answer yet. It\'s in the chat when it comes.') }) }
  const q = new URLSearchParams()
  if (turn && !turn.done) q.set('turn', turn.id)
  if (since && cfg.reports !== false && (st.open || Date.now() < reportsUntil)) q.set('since', String(since))
  if (st.open) q.set('open', '1')
  const qs = q.toString()
  const r = await api(`/talk${qs ? `?${qs}` : ''}`).catch(() => null)
  if (!r) return
  if (r.chief?.paneId && r.chief.paneId !== st.chief) set({ chief: r.chief.paneId })
  sendsNow(r.sends || [])
  if (r.answer && turn && !turn.done) answered(r.answer, r.chief)
  if (r.reports) reports(r.reports, r.chief)
}
function answered(a, chief) {
  const working = chief?.status === 'working'
  // Nothing of it here, and nothing on its way: said, with its chat a click away, never waited for on
  // and on. (Asking you something: at once.)
  if (!a.found || !a.texts.length) {
    const asks = a.found && chief?.status === 'blocked'
    turn.quiet = working || chief?.queued ? 0 : turn.quiet || Date.now()
    if (asks || (turn.quiet && Date.now() - turn.quiet > (turn.started ? START_MS : LOST_MS))) {
      turn.done = true
      set({ phase: 'error', doing: null, queued: false, error: asks ? t('The Chief of Staff needs an answer from you in its chat.')
        : a.found ? t('The Chief of Staff stopped before it answered. Its chat says why.') : t('Its answer couldn\'t be read here. It\'s in its chat.') })
      return
    }
  }
  if (!a.found) return
  const full = a.texts.join('\n\n')
  set({ answer: full, doing: working ? a.doing : null, queued: false })
  // The finished sentences not said yet; all of it once it's done.
  if (!turn.muted) {
    const fresh = full.slice(turn.said)
    const upto = working ? sentenceEnd(fresh) : fresh.length
    if (upto > 0) { turn.said += upto; sayPart(fresh.slice(0, upto)) }
  }
  // (Done once it has said something and isn't working on two looks in a row: between two steps a
  // moment can look like the end.)
  turn.idle = working ? 0 : turn.idle + 1
  if (turn.idle >= 2 && a.texts.length) {
    turn.done = true
    set({ phase: 'answered', doing: null, ...(chief?.status === 'blocked' ? { note: t('The Chief of Staff needs an answer from you in its chat.') } : {}) })
    if (!voice.busy()) afterSpeaking()
  }
}
// Said for the ear (no Markdown, code, links or pane ids), up to SAY_MAX of an answer, then where
// the rest is.
function sayPart(text) {
  if (!st.voice) return
  const ear = forEar(text, '').trim()
  if (!ear) return
  const room = SAY_MAX - turn.heard
  if (room <= 0) return
  if (ear.length <= room) { turn.heard += ear.length; voice.add(ear); return }
  const cut = ear.slice(0, room)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '))
  turn.heard = SAY_MAX
  turn.muted = true
  voice.add(`${end > 0 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`} ${t('There\'s more in the chat.')}`)
}

// Once all of it has been heard: a send waiting, listened for "stop" till it goes; else, the answer in,
// listened for a follow-up.
function afterSpeaking() {
  // (A report said with the conversation over: the card goes after a moment, nothing listened for.)
  if (st.lone) { setTimeout(() => { if (st.lone && !voice.busy()) set({ open: false, lone: false, report: null }) }, 8000); return }
  if (!st.open || cfg.follow === false || micState().phase !== 'idle' || st.follow) return
  if (st.sends.length) {
    const left = Math.max(...st.sends.map((s) => s.left || 0))
    followUp({ wait: left + 400, sends: true })
    return
  }
  if (turn?.done && st.phase === 'answered') followUp()
}
function followUp({ wait = FOLLOW_MS, sends = false } = {}) {
  set({ follow: true })
  listen({
    kind: 'talk', id: st.chief, auto: true, wait,
    // (Someone talking: what waits to go waits for their words.)
    onSpeech: () => { for (const s of st.sends) talkSend(s.id, 'wait') },
    // Nothing said: the conversation's over, or, listening while a send waited, it goes on.
    onQuiet: () => { set({ follow: false }); if (sends) afterSpeaking(); else endTalk() },
  }, Date.now())
}

// ---------- Sends held a moment ----------
// Each one new is said first, on the device you're talking on. While you're talking (or what you
// said is being turned into text), each waits for your words: they may be "stop".
const waited = new Map() // a send's id -> when it was last asked to wait
function sendsNow(list) {
  for (const s of list) {
    if (announced.has(s.id)) continue
    announced.add(s.id)
    // (Said over any listening for a follow-up, which starts again once it's been heard: afterSpeaking.)
    if (st.open && st.voice) { dropFollow(); voice.add(t('Sending to {to}: {brief}', { to: s.to, brief: s.brief }), { first: true }) }
  }
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase !== 'idle' && !m.target.auto) {
    for (const s of list) if (Date.now() - (waited.get(s.id) || 0) > 2000) { waited.set(s.id, Date.now()); talkSend(s.id, 'wait') }
  }
  if (JSON.stringify(list.map((s) => s.id)) !== JSON.stringify(st.sends.map((s) => s.id)) || list.length) set({ sends: list })
}
// The fleet's, as every window is told them: at once, where asking (tick) can be most of a hold late.
export const heldSends = (list) => { if (st.open) sendsNow(list || []) }
// Stop, Send now, or wait (you're talking): a person's only, as the computer checks.
export async function talkSend(id, what) {
  const r = await api(`/talk/sends/${encodeURIComponent(id)}`, { method: 'POST', body: { do: what } }).catch(() => null)
  if (r?.sends) set({ sends: r.sends })
  else if (what !== 'wait') set({ sends: st.sends.filter((s) => s.id !== id) })
  return !!r
}

// ---------- Reports said aloud ----------
// A helper's report, once the Chief of Staff has answered it: its first few words said, and shown.
function reports(list, chief) {
  for (const r of list) {
    if (reported.has(r.id) || !r.texts?.length || chief?.status === 'working') continue
    reported.add(r.id)
    const first = String(r.texts[0]).split(/\n\s*\n/)[0]
    const ear = forEar(first, '').trim()
    if (!ear) continue
    const short = ear.length > 320 ? `${ear.slice(0, ear.lastIndexOf(' ', 320))}…` : ear
    if (!st.open) { set({ open: true, lone: true, heard: '', answer: '', phase: 'answered' }); loop() }
    set({ report: short })
    if (st.voice) voice.add(short)
    else afterSpeaking()
  }
}

// Talking stops the voice at once: the mic opening anywhere (Talk, the dictation key).
onMic(() => {
  const m = micState()
  const on = m.phase === 'opening' || m.phase === 'listening'
  if (on && voice.busy() && !m.target?.auto) stopVoice()
  if (st.follow && m.phase !== 'idle' && !(on && m.target?.auto)) set({ follow: false })
})
