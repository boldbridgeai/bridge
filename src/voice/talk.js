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
import { speaker, unlock, how, onVoices, choice, offer, download, usePlain } from './speak.js'
import { restSound } from './player.js'
import { spoken, forEar, earWords } from './ear.js'
import { t, currentLang } from '../i18n/index.js'
import { saysEnd, saysNo, onlyNo } from './talkwords.js'

const PAGE = Math.random().toString(36).slice(2, 10) // this window's Talk, to the computer
const HELD_MS = 3000 // what's about to be sent, once it's been said (server/talk.js HOLD_MS)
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
// card only), offer (the only voice here is a basic one, or none, till the natural one is downloaded: { mb,
// downloading, error, plain }, speak.js), lone (the card shows a report after the conversation ended: no follow-up after it).
let st = { open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, sends: [], missed: [], speaking: false, follow: false, error: null, note: null, report: null, chief: null, voice: true, offer: null, lone: false }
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
  onNote: (why) => set({ note: t('The natural voice stopped working ({why}), so this device\'s own voice is reading.', { why }) }),
  onError: (why) => set({ note: why ? t('Couldn\'t read it aloud ({why}). It\'s in the card.', { why }) : t('Couldn\'t read it aloud. It\'s in the card.') }),
})
// Whether there's a voice to read with, and when there isn't a good one yet, its download offered in the card
// (looked at every second and a half while it comes). What was answered before it was here isn't read all of a
// sudden: Again reads it.
let looking = null
async function voiceCheck({ fresh = false } = {}) {
  clearTimeout(looking)
  const h = await how({ fresh }).catch(() => null)
  if (!h) return
  const was = st.offer
  const now = offer(h)
  const have = !!choice(h)
  if (was?.downloading != null && !now && have) { if (turn) turn.said = turn.last || 0; set({ note: t('The voice is ready. What comes next is read aloud.') }) }
  set({ voice: have, offer: now })
  if (now?.downloading != null && st.open) looking = setTimeout(() => voiceCheck({ fresh: true }), 1500)
}
if (typeof window !== 'undefined') onVoices(() => voiceCheck())
// The card's two buttons, with no good voice here yet: download it, or read with the basic one after all.
export async function getVoice() {
  const o = st.offer
  if (!o) return
  set({ offer: { ...o, downloading: 0, error: null } })
  try { await download(o.id) } catch (e) { set({ offer: { ...o, downloading: null, error: e?.message || t('It didn\'t start.') } }); return }
  voiceCheck({ fresh: true })
}
export async function plainVoice() {
  usePlain()
  unlock()
  await voiceCheck()
  if (st.phase === 'answered' && st.answer) sayAgain()
}
const lang = () => currentLang() || 'en'

// What you said and its answer: { id, words, said (its sentences said so far), last (those there are), heard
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
  heardOut.clear()
  // (What was about to go doesn't, by itself: it's in every window, with Send now and Stop.)
  if (st.open) { for (const s of st.sends) talkSend(s.id, 'ask'); api(`/talk?open=0&page=${PAGE}`).catch(() => {}) }
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase !== 'idle') dropMic()
  turn = null
  set({ open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, follow: false, report: null, error: null, note: null, lone: false })
  clearTimeout(looking)
  restSound()
  if (cfg.reports !== false && since) { reportsUntil = Date.now() + REPORTS_MS; loop() }
}
// Stop: the voice, at once (Esc, the card's Stop, talking again).
export function stopVoice() { voice.stop(); if (turn) turn.muted = true }
// Stop (or Esc) while sends are held a moment: they don't go, and the voice stops too. One, or all.
export async function stopSends(one = null) {
  const list = one ? [one] : st.sends // (one: as a window with no conversation open has it, too)
  for (const s of list) announced.add(s.id) // (not said again)
  dropFollow()
  stopVoice()
  const r = await Promise.all(list.map((x) => talkSend(x.id, 'stop')))
  if (r.some((x) => x !== 'ok')) set({ note: stopSaid(r, list) })
}
// Again: the answer (or the report) once more, the listening for a follow-up stopped first.
export function sayAgain() {
  dropFollow()
  voice.stop()
  const ear = forEar(st.report || st.answer, t('There\'s more in the chat.'), { lang: lang(), max: SAY_MAX }).trim()
  if (ear) voice.add(ear)
}

// The words, once they're in (dictation/controller.js deliver).
registerTalk((text, said) => { heard(text, said) })
async function heard(text, said) {
  set({ heard: text, follow: false, error: null, note: null, report: null })
  // Anything that sounds like a no while something waits to go: it doesn't. With more to it ("no, tell billing
  // instead"), the rest is for the Chief of Staff.
  voice.stop()
  if (await noTo(text)) return
  if (saysEnd(text)) { endTalk(); return }
  const me = ++run
  turn = null
  set({ phase: 'asking', answer: '', doing: null, queued: false })
  let r
  try {
    r = await api('/talk', { method: 'POST', body: { text, screen: screenNow(), cid: cid(), page: PAGE } })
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
const gap = () => (st.sends.some((s) => !s.waits) || (turn && !turn.done) ? 700 : st.open ? 2500 : 5000)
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
  if (st.open) { q.set('open', '1'); q.set('page', PAGE) }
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
  const { say, left } = spoken(full, { done: !working, lang: lang() })
  turn.last = say.length
  if (!turn.muted && st.voice) { sayPart(say.slice(turn.said)); turn.said = Math.max(turn.said, say.length) }
  // (Done once it has said something and isn't working on two looks in a row: between two steps a
  // moment can look like the end.)
  turn.idle = working ? 0 : turn.idle + 1
  if (turn.idle >= 2 && a.texts.length) {
    turn.done = true
    // (Some of it isn't for the ear, code or a table or the end of a list: said where it is, once.)
    if (left && !turn.muted && st.voice) voice.add(turn.heard ? t('There\'s more in the chat.') : t('The answer is in the chat.'))
    set({ phase: 'answered', doing: null, ...(chief?.status === 'blocked' ? { note: t('The Chief of Staff needs an answer from you in its chat.') } : {}) })
    if (!voice.busy()) afterSpeaking()
  }
}
// Its sentences for the ear (ear.js), up to SAY_MAX of an answer, then where the rest is.
function sayPart(list) {
  const out = []
  for (const x of list) {
    if (turn.heard && turn.heard + x.text.length > SAY_MAX) { turn.muted = true; out.push({ text: t('There\'s more in the chat.'), para: true }); break }
    turn.heard += x.text.length
    out.push(x)
  }
  if (out.length) voice.add(out)
}

// Once all of it has been heard: a send waiting, listened for "stop" till it goes; else, the answer in,
// listened for a follow-up.
function afterSpeaking() {
  // (A report said with the conversation over: the card goes after a moment, nothing listened for.)
  if (st.lone) { setTimeout(() => { if (st.lone && !voice.busy()) set({ open: false, lone: false, report: null }) }, 8000); return }
  if (!st.open || cfg.follow === false || micState().phase !== 'idle' || st.follow) { if (!st.follow) saidNow(); return }
  if (st.sends.some((s) => !s.waits)) { followUp({ wait: HELD_MS + 600, sends: true }); return }
  if (turn?.done && st.phase === 'answered') followUp()
}
let spoke = false // someone's talking, while it listens by itself
// Something else has a microphone open, in any window or on a phone ('meeting', 'dictation'; server/listening.js):
// it never listens by itself then, and what it had begun to hear goes nowhere. Pressing Talk is still yours to do.
let elsewhere = null
export function setListening(what = null) {
  if (what === elsewhere) return
  elsewhere = what
  if (what) { dropFollow(); saidNow() }
}
function followUp({ wait = FOLLOW_MS, sends = false } = {}) {
  if (elsewhere) { saidNow(); return }
  set({ follow: true })
  spoke = false
  listen({
    kind: 'talk', id: st.chief, auto: true, wait,
    // (Someone talking: what waits to go waits for their words.)
    onSpeech: () => { spoke = true; for (const s of st.sends) { waited.set(s.id, Date.now()); talkSend(s.id, 'wait') } },
    // Nothing said: the conversation's over, or, listening while a send waited, it goes on.
    onQuiet: () => { set({ follow: false }); if (sends) afterSpeaking(); else endTalk() },
  }, Date.now())
}

// ---------- Sends held a moment ----------
// Each one new is said first, on the device you're talking on, and goes no sooner than three seconds after it has
// been heard to its end and it's listening for "stop" (the computer holds it till it's told: server/talk.js). Cut
// short, by you talking say, it's said again. While you're talking (or what you said is being turned into text),
// each waits for your words: they may be "stop".
const waited = new Map() // a send's id -> when it was last asked to wait
const saying = new Set() // those being said, or about to be
const heardOut = new Set() // those heard to their end, not told to the computer yet
let went = null // the last gone from the card, but not from here: { id, to, at }
let mine = new Set() // those stopped, or sent, here
function announce(s) {
  // (Not heard: it waits in the card, and every window, for Send now or Stop.)
  const unheard = () => { announced.add(s.id); talkSend(s.id, 'ask') }
  if (!st.voice) { unheard(); return }
  saying.add(s.id)
  dropFollow()
  voice.add(earWords(t('Sending to {to}: {brief}', { to: s.to, brief: s.brief }), lang()).text, {
    first: true,
    ended: (how) => { saying.delete(s.id); if (how === 'heard') { announced.add(s.id); heardOut.add(s.id) } else if (how !== 'stopped') unheard() },
  })
}
// They've been heard, and it's listening, or won't be.
function saidNow() { for (const id of heardOut) talkSend(id, 'said'); heardOut.clear() }
// What sounds like a no, with something about to go, or only just gone. Whether that's all there was to it.
async function noTo(text) {
  if (!saysNo(text)) return false
  if (st.sends.length) {
    const list = st.sends
    const only = onlyNo(text, list.map((s) => s.to).join(' '))
    const r = await Promise.all(list.map((s) => talkSend(s.id, 'stop')))
    voice.add(stopSaid(r, list), { first: true })
    return only
  }
  // (Not when it has just asked something: that's what "no" answers.)
  if (!went || Date.now() - went.at > 8000 || /[?？]\s*$/.test(st.answer) || !onlyNo(text, went.to)) return false
  const s = went
  went = null
  voice.add(stopSaid([await talkSend(s.id, 'stop')], [s]), { first: true })
  return true
}
const goneSaid = (to) => t('That had already gone to {to}. You can ask me to tell it to stop.', { to })
// What became of stopping them, once the computer has said.
function stopSaid(r, list) {
  const at = (how) => list[r.indexOf(how)]?.to
  return at('gone') ? goneSaid(at('gone')) : at('failed') ? t('I couldn\'t reach your computer to stop it, so it may have gone to {to}.', { to: at('failed') }) : t('Stopped.')
}
function sendsNow(all) {
  const list = all.filter((s) => !s.missed)
  const missed = all.filter((s) => s.missed) // (not sent, as nobody answered: said in the card till it's closed)
  const left = st.sends.find((s) => !list.some((x) => x.id === s.id) && !mine.has(s.id))
  if (left) went = { id: left.id, to: left.to, at: Date.now() }
  const m = micState()
  const yours = m.target?.kind === 'talk' && m.phase !== 'idle' && (!m.target.auto || spoke)
  if (st.open && !yours && st.phase !== 'asking') for (const s of list) if (!s.waits && !announced.has(s.id) && !saying.has(s.id)) announce(s)
  if (yours) {
    for (const s of list) if (Date.now() - (waited.get(s.id) || 0) > 2000) { waited.set(s.id, Date.now()); talkSend(s.id, 'wait') }
  }
  if (JSON.stringify(list.map((s) => s.id)) !== JSON.stringify(st.sends.map((s) => s.id)) || list.length || missed.length !== st.missed.length) set({ sends: list, missed })
}
// The fleet's, as every window is told them: at once, where asking (tick) can be most of a hold late.
export const heldSends = (list) => { if (st.open) sendsNow(list || []) }
// Stop, Send now, wait (you're talking) or said: a person's only, as the computer checks. 'ok', 'gone' (it had
// gone already) or 'failed' (the computer couldn't be asked; it stays in the card).
export async function talkSend(id, what) {
  if (what === 'stop' || what === 'now') mine.add(id)
  const r = await api(`/talk/sends/${encodeURIComponent(id)}`, { method: 'POST', body: { do: what } }).catch((e) => (e?.status === 404 ? 'gone' : 'failed'))
  if (r?.sends) set({ sends: r.sends.filter((s) => !s.missed), missed: r.sends.filter((s) => s.missed) })
  else if (r === 'gone') set({ sends: st.sends.filter((s) => s.id !== id) })
  else mine.delete(id)
  return r === 'gone' || r === 'failed' ? r : 'ok'
}

// ---------- Reports said aloud ----------
// A helper's report, once the Chief of Staff has answered it: its first few words said, and shown.
function reports(list, chief) {
  for (const r of list) {
    if (reported.has(r.id) || !r.texts?.length || chief?.status === 'working') continue
    reported.add(r.id)
    const first = String(r.texts[0]).split(/\n\s*\n/)[0]
    const short = forEar(first, '', { lang: lang(), max: 320 }).trim()
    if (!short) continue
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
  // (It listens now, or can't: the seconds they have to stop what it said it's sending start.)
  if (heardOut.size && (m.phase === 'listening' || m.phase === 'idle')) saidNow()
  if (st.follow && m.phase !== 'idle' && !(on && m.target?.auto)) set({ follow: false })
})
