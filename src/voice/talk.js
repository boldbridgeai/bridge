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
// Held, it's one question. Tapped, it's a conversation (converse.js; Settings › Meetings & Voice, Conversations):
// the microphone stays on and you talk back and forth, over its answers too, until you say "that's all" or
// "thanks", press End, or it's been quiet a good while. All of it goes to the same Chief of Staff, in the same
// thread. Work it hands out meanwhile is held a moment and said first ("Sending the payments agent: run the
// refund test"): Stop, or saying "stop", cancels it; Send now sends it. While it's open, and a few minutes
// after, a helper's report is said aloud here too (spoken reports on).
//
// Everything goes through the computer's API as dictation's and the message box's do, so it works
// the same on a phone through the relay.
import { useSyncExternalStore } from 'react'
import { api, onThisComputer } from '../api.js'
import { press as listen, release as letGo, cancel as dropMic, getState as micState, subscribe as onMic, registerTalk, screenNow, amend, micId, question } from '../dictation/controller.js'
import { speaker, unlock, ready, how, onVoices, choice, choiceTalking, plain, offer, download, usePlain, askWith } from './speak.js'
import { desktopApp } from '../permissions.js'
import { untilThere, notThere, linkUp, linkDown } from './link.js'
import { restSound } from './player.js'
import { spoken, forEar, earWords } from '../../shared/talk/ear.js'
import { plainError } from '../../shared/failures.js'
import { t, currentLang } from '../i18n/index.js'
import { saysEnd, saysNo, onlyNo } from '../../shared/talk/words.js'
import { converse, shortWords } from './converse.js'

const PAGE = Math.random().toString(36).slice(2, 10) // this window's Talk, to the computer
const HELD_MS = 3000 // what's about to be sent, once it's been said (server/talk.js HOLD_MS)
const TAP_MS = 300 // Talk let go sooner than this is a tap
const CLOSE_MS = 20_000 // the card, once the answer to one question has been heard
const ENDED_MS = 8000 // ...and once a conversation has ended by itself, which it says
const SAY_MAX = 700 // characters of one answer said aloud; the rest is in the card and the chat
const REPORTS_MS = 5 * 60_000 // reports said aloud this long after a conversation ends
const WAIT_MS = 10 * 60_000 // the most an answer is waited for
const LOST_MS = 20_000 // the Chief of Staff not working, with nothing of its answer here: not waited for on
const START_MS = 90_000 // the same, for one started by what you said: it takes a while to be ready

// open: the card is up. phase: ready | asking (on its way) | answering | answered | error. heard:
// what you said last. answer: its answer so far, as it's written. doing: what it's doing now ({ kind,
// name }). conv: a conversation's (converse.js): { state: listening | thinking | speaking | muted | paused | lost,
// live (your words as they come), talking, muted, paused, lost, half, leaving }, else null. ended: it ended by itself, and why. queued: what you said waits for it to finish what it's doing. sends: held a moment, [{ id,
// to, brief, left }]. speaking, follow (listening by itself for "stop" while a send waits), error, note (the
// natural voice didn't read it, so this device's did), report (a helper's report, said aloud), chief
// (its pane), voice (whether this device has a voice to read with; without one the answer is in the
// card only), offer (the only voice here is a basic one, or none, till the natural one is downloaded: { mb,
// downloading, error, plain }, speak.js), lone (the card shows a report after the conversation ended: no follow-up after it).
// full: a phone's conversation, on a screen of its own (PhoneTalk.jsx); small: that screen swiped down to a bar.
let st = { open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, sends: [], missed: [], speaking: false, follow: false, error: null, note: null, report: null, chief: null, voice: true, offer: null, lone: false, conv: null, ended: null, full: false, small: false, call: null, anyway: false }
const subs = new Set()
const set = (p) => { st = { ...st, ...p }; for (const f of subs) f() }
const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }
export const useTalk = (select = (x) => x) => useSyncExternalStore(subscribe, () => select(st))
export const talkState = () => st
export const onTalk = subscribe

// Settings › Meetings & Voice › Talk to Chief of Staff, from /api/config: { key, clash, background,
// follow, reports }.
// (Till the computer has said, a page anywhere but at it, a phone's, asks one thing at a time: server/index.js mayConverse.)
let cfg = { follow: typeof window === 'undefined' || onThisComputer(), reports: true }
export const configureTalk = (c) => { cfg = { ...cfg, ...(c || {}) } }
// The main Chief of Staff, as the fleet says (App.jsx), until the computer says which it talked to.
export const setTalkChief = (id) => { if (id && !st.chief) set({ chief: id }) }

let conv = null // the conversation going on (converse.js)
// A phone's conversation asks nothing on the way in: with no natural voice here yet, the phone's own reads.
const talkingVoice = () => choiceTalking() || (st.full ? plain() : null)
let quietAt = 0 // when it last finished speaking
const voice = speaker({
  choose: () => (conv ? talkingVoice() : choice()),
  onState: (on, stopped) => { if (!on) quietAt = Date.now(); set({ speaking: on }); if (conv) { conv.changed(); if (!on) setTimeout(quietNow, 400) } else if (!on && !stopped) afterSpeaking() },
  onSound: () => conv?.sounded(),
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
  const have = !!choice(h) || (st.full && !!plain(h))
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

// Everything read aloud goes through here, as a microphone that's on may hear it, and what's said through Talk
// counts as yours. In a conversation the microphone expects it (converse.js: its own words are told from yours, and
// it's quiet while you talk). Listening by itself for "stop": that ends first, and begins again after. You talking
// (Talk held, or a dictation anywhere), or a meeting being recorded: nothing's read. Whether it was.
function aloud(what, opts) {
  if (!st.voice || !canSay()) return false
  dropFollow()
  voice.add(what, opts)
  return true
}
function canSay() {
  // (Talk held somewhere from before this conversation gives way to it, or its page has gone without a word.)
  if (inMeeting() || (elsewhere && !(conv && talkWas)) || quiet()) return false
  const m = micState()
  return m.target?.auto || (m.phase !== 'opening' && m.phase !== 'listening')
}

// ---------- Talking ----------
// Talk going down (a button, the key, a tab held): the card, the voice stopped, listening. In a conversation, it
// breaks in. Let go again, it's one question; only tapped, a conversation.
let pressed = 0 // when, while it's down in a conversation
let beganAt = 0 // when it was, for the one that begins
let closing = null
// away: pressed in another app, with Bridge AI behind.
export function talkPress(at = Date.now(), { away = false } = {}) {
  clearTimeout(closing)
  if (conv && !conv.paused()) { pressed = at; conv.press(); return }
  // (A conversation that's paused: held, one question goes all the same; tapped, it's over.)
  myAt = 0
  beganAt = at
  if (conv) { unlock(); listen({ kind: 'talk', id: st.chief, onFree: (pcm) => { pcm.cancel(); endTalk() } }, at); return }
  if (!st.open) openCard()
  // (Listening by itself for "stop": that gives way to this, held or tapped as any press is.)
  dropFollow()
  set({ lone: false, report: null, ended: null })
  stopVoice()
  unlock()
  listen({ kind: 'talk', id: st.chief, ...(away ? { onFree: startAway } : talksOn() ? { onFree: startTalking } : {}) }, at)
}
// Tapped in another app: a conversation only with Talk's own card shown over it, saying that it listens
// (desktop/talkcard.js). Where that can't be, or conversations are off, nothing opens, and it says how to ask there.
async function startAway(pcm) {
  const me = run
  starting = true
  const seen = talksOn() && await showOver({ kind: 'conv', state: 'opening', label: t('Starting'), line: '', end: true })
  starting = false
  if (seen && me === run && !conv) { startTalking(pcm); return }
  pcm.cancel()
  if (me !== run || conv) return
  showOver(null)
  const how = t('To ask from another app, hold the key while you talk, and let go when you\'re done.')
  set({ note: how })
  aloud(how)
}
// What the card over other apps shows (Talk.jsx says it each time it changes; null: nothing). Whether what's going on
// can be seen: there, or in this window in front.
let over = '' // (a page only just loaded says so too: the card may still show the last one's)
let last = null
// (Covered by other windows, minimised, or on another Space, which only its page knows.)
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (last && typeof desktopApp()?.talkCard === 'function') showOver(last) })
let starting = false // a conversation, from another app: its card stays while that's looked at
export async function showOver(s) {
  const desk = desktopApp()
  if (typeof desk?.talkCard !== 'function') return !s || document.visibilityState !== 'hidden'
  const now = JSON.stringify(s && { ...s, hidden: document.hidden })
  if (now === over || (!s && starting)) return !unseen
  over = now
  last = s
  const r = await desk.talkCard(s && { ...s, hidden: document.hidden }).catch(() => null)
  if (s) besideTo?.(r?.other || null)
  if (s && !r?.seen) notSeen(); else if (s && unseen) { unseen = false; pauses() }
  return !!r?.seen
}
// (Where the meetings card is on the screen, for the card in this window to keep clear of: card.js.)
let besideTo = null
export const onBeside = (f) => { besideTo = f }
let unseen = false
// (What's about to go too: neither seen, nor stopped by saying so.)
export function notSeen() { unseen = true; over = ''; dropFollow(); if (!starting && asksHere() && micState().mode === 'free' && !micState().target.onFree) { dropMic(); cannot(t('It couldn\'t show that it was listening over your other apps, so it stopped.')) } if (conv) unsure(); pauses() }
// The screen locked, or the computer asleep: nothing on it can be seen, or pressed.
let locked = false
if (typeof window !== 'undefined') desktopApp()?.onScreenAway?.((x) => { locked = !!x?.away; if (locked) { dropFollow(); if (conv) unsure() } pauses() })
if (typeof window !== 'undefined') window.addEventListener('focus', () => { if (unseen) { unseen = false; pauses() } })
// Why a conversation isn't listening now, if there's a reason: one thing at a time has the microphone, and it's never
// on with nothing on the screen that says so.
function pauses() {
  const m = micState().phase
  // (One question on another device from before this conversation began gives way to it, however late that's heard of.)
  const before = talkWas || (elsewhere === 'talk' && !!conv?.order() && talkAt <= conv.order())
  const other = before ? null : elsewhere
  conv?.pause(inMeeting() ? 'meeting' : other === 'talk' || other === 'call' ? other : other || m === 'opening' || m === 'listening' || m === 'working' ? 'dictation' : unseen || locked ? 'unseen' : null)
}
// Whether a tap starts a conversation: not with that off in Settings, nor while a meeting's recorded (what the
// others say there isn't said to the Chief of Staff). Then it listens until it's pressed again, for one question.
let meeting = false
// Something else has a microphone open, in any window or on a phone ('meeting', 'dictation', 'talk': Talk held there;
// server/listening.js), or a call app has ('call': which, in st.call; the others' voices aren't yours): a conversation pauses, it never listens by itself, nothing's read into it, and what it had
// begun to hear goes nowhere. Holding Talk is still yours to do.
let elsewhere = null
// The apps on a call here, and those Talk Anyway was pressed for: till the conversation ends, however it does.
let onCalls = []
const callOk = new Set()
const callNow = () => onCalls.find((x) => !callOk.has(x)) || null
let talkWas = false // ('talk' there from before the conversation here)
export function setListening(what = null, by = null, call = null, at = 0) {
  if (by === micId) myAt = at
  talkAt = what === 'talk' && by !== micId ? at : 0
  newest()
  // (A browser with a microphone open may be this very page, so there only an app's call counts.)
  onCalls = onThisComputer() ? (call || []).filter((x) => desktopApp() || !x.browser).map((x) => x.app) : []
  const app = callNow()
  const now = (by === micId ? null : what) || (app ? 'call' : null) // (this page's own: known here already)
  if (st.call !== app) set({ call: app })
  if (now === elsewhere) return
  elsewhere = now
  talkWas = false
  if (now === 'meeting' || now === 'call') stopVoice()
  if (now) { dropFollow(); saidNow() }
  pauses()
}
// The page closed: the conversation with it, and its quick answers on the computer.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => { if (!conv) return; conv.stop(); conv = null; set({ conv: null, open: false }) })
const inMeeting = () => meeting || elsewhere === 'meeting'
// One conversation at a time, on whichever device you began last: two in one room take each other's voice for yours.
// Nor is anything read aloud here, or listened for, while one is open somewhere else: its microphone would have it as
// your words.
let others = false
let theirs = 0 // since when that one's been open, by the computer's clock,
let talkAt = 0 // since when one question's been listened for on another device,
let myAt = 0 // and on this one
// The last device you pressed Talk on has it, for a conversation or for one question: any other stops, its microphone
// off, and what's asked and sent from then on is that one's to read out, and to hear a "stop" to.
// (Looked at again once this one's own place is known, which may be after it has heard of the other: placed.)
function newest() {
  if (conv) { if (conv.order() && Math.max(theirs, talkAt) > conv.order()) conv.taken(); return }
  if (!asksHere() || !myAt || Math.max(theirs, talkAt) <= myAt) return
  dropMic()
  ended('taken')
}
// The computer says so itself, in its answer to what this page asked (a turn, a question, how it's going): it's the
// one that knows, whatever this page has heard, or not yet (server/talk.js holds). id: what was asked for.
function moved(id) {
  if (id !== (conv?.id || question()?.id)) return
  if (conv) { conv.taken(); return }
  if (asksHere()) dropMic()
  if (st.open) ended('taken')
}
// What it listens for now, or has just: for the computer, with how long ago that began by this page's clock. first: not
// asked again after a drop, so what a question heard before its microphone went off was only on its way.
function from(q, first) { return q && { id: q.id, page: micId, ago: Date.now() - q.at, ...(first && q.off ? { off: Date.now() - q.off } : {}) } }
// One question being listened for, held or tapped.
function asksHere() { const m = micState(); return m.target?.kind === 'talk' && !m.target.auto && (m.phase === 'opening' || m.phase === 'listening') }
let own = null // this page's last one, which the computer may not know is over yet
export function setTalking(x) {
  const was = others
  others = !!x && x.id !== conv?.id && x.id !== own
  theirs = others ? x.n : 0
  newest()
  if (others && !was && !conv) { hush(); dropFollow() }
}
const quiet = () => (others && !conv) || st.ended === 'taken'
// Ended by itself, and only its card still there to say so.
const isOver = () => !!st.ended && st.ended !== 'working'
const talksOn = () => cfg.follow !== false
export const talkOn = talksOn
// An answer still to come.
const working = () => asking > 0 || (!!turn && !turn.done && !turn.muted) || later.length > 0
export function setTalkMeeting(on) { meeting = !!on; if (on) stopVoice(); pauses() }
function startTalking(pcm) {
  if (!st.open) openCard()
  const c = converse({
    voice,
    // (Paused, the card says so already.)
    add: (x) => { const ok = aloud(x); if (!ok && !conv?.paused()) unread(); return ok },
    overheard: () => talkingVoice()?.kind !== 'system',
    show: (s) => { if (conv === c) set({ conv: s }) },
    ask, unask, after, chief: () => st.chief,
    asking: () => (st.voice ? askWith(talkingVoice()) : null),
    asks: () => /[?？]\s*$/.test(st.answer) && Date.now() - quietAt < 8000,
    working,
    sends: () => going(),
    noTo,
    waitSends: () => waitFor(st.sends),
    unsure,
    stopVoice: hush,
    say: set,
    end: ended,
    begun: beganAt || Date.now(), placed: () => { if (conv === c) { newest(); pauses() } },
    quietMs: cfg.quietMs, stillMs: cfg.stillMs, mostMs: cfg.mostMs,
  })
  conv = c
  own = c.id
  talkWas = elsewhere === 'talk' // (it gives way to this one: newest)
  if (st.anyway && !working() && !going().length) set({ anyway: false })
  const v = talkingVoice()
  unlock(v)
  ready(shortWords(), v)
  c.attach(pcm)
  pauses()
}
// One tap and you're talking, on a phone (its Talk button on every tab):
// a conversation, on a screen of its own, with nothing asked on the way in but the
// phone's own microphone question.
export function startTalk() {
  if (conv) { set({ small: false }); return }
  // (Tapped twice: the first is opening the microphone.)
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase === 'opening') return
  // (Conversations off in Settings: one question, as Talk held is.)
  if (cfg.follow === false) { talkPress(); letGo(Date.now()); return }
  set({ full: true, small: false })
  if (meeting) { set({ open: true, ended: null, phase: 'error', error: t('A meeting is being recorded on this phone, so it can\'t listen. Talk again when the meeting has ended.') }); return }
  talkPress()
  letGo(Date.now())
}
// By its address (?talk, and the app's bridgeai://talk): ready, and one tap starts it. Any web page or app can open
// an address, and then play words at an open microphone, so the microphone never opens by one.
export function openTalk() {
  if (conv) return
  set({ full: cfg.follow !== false, small: false, ended: null, phase: 'ready' })
  openCard()
}
export const foldTalk = (on) => set({ small: !!on })
// It ended by itself, or by what was said: with nothing going on, the card says why and goes; with an answer
// still to come, it stays for it, the microphone off.
function ended(why) {
  // (The computer opens none for this device, whatever this page took it for: one question at a time, then.)
  if (why === 'one') {
    cfg = { ...cfg, follow: false }
    endTalk()
    set({ open: true, phase: 'error', error: t('Conversations are on your computer. Here, tap Talk, say one thing, and tap it again.') })
    return
  }
  if (!['quiet', 'still', 'taken', 'working'].includes(why)) { endTalk(why); return }
  conv?.stop()
  conv = null
  askAgain()
  set({ conv: null, ended: why })
  // (What was about to go doesn't, by itself: nothing hears a "stop" now. Taken over, it's the other device's to say,
  // and the rest isn't read into its microphone.)
  if (why === 'taken') hush()
  else if (why !== 'working') unsure()
  // (With an answer still to come, the card stays for it.)
  // (Nor does it go before an answer that's still to come when nobody said they were there, or for a while after.)
  let due = false
  const close = () => {
    clearTimeout(closing)
    closing = setTimeout(() => {
      if (st.ended !== why || conv) return
      const now = working()
      if (why === 'still' && (now || due)) { due = now; close() } else endTalk()
    }, why === 'quiet' ? ENDED_MS : 30_000)
  }
  if (why !== 'working') close()
}
export const muteTalk = (on) => conv?.mute(on)
// Keep going; or, paused for a call, Talk Anyway: it listens and speaks as ever, whatever that app has a microphone for.
// (From then on, what the microphone hears of the others on the call counts as yours, as anybody's near it does, and
// they may hear the answers. So no send goes by itself then: each waits for Send now.)
export function stayTalking() {
  if (conv?.paused() !== 'call') { conv?.stay(); return }
  callOk.add(st.call)
  const app = callNow()
  set({ call: app, anyway: true })
  if (app) return // (another one: that's asked too)
  elsewhere = null
  pauses()
}
// (The conversation over, so is that: the next one asks again. st.anyway stays till the card goes, for a send that's
// still to come of what was heard.)
function askAgain() {
  if (!callOk.size) return
  callOk.clear()
  const app = callNow()
  if (app && !elsewhere) elsewhere = 'call'
  set({ call: app })
}
export const micAgain = () => conv?.again()
function dropFollow() {
  const m = micState()
  if (m.target?.auto && m.phase !== 'idle') dropMic()
  if (st.follow) set({ follow: false })
}
export function talkRelease(at = Date.now()) {
  if (conv && pressed) { const tap = at - pressed < TAP_MS; pressed = 0; conv.release(tap); return }
  letGo(at)
}
// It wasn't Talk after all (a character typed with the right Alt held): nothing it heard is kept, and
// a card it had only just opened goes again.
export function talkCancel() {
  if (conv && pressed) { pressed = 0; conv.release(false); return }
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
// why: 'bye', they said so ("thanks", "that's all"). What they'd heard was about to go then goes, as it would have:
// that isn't a no. Any other end holds it.
export function endTalk(why = null) {
  const bye = why === 'bye'
  // (Something said that may never have got to the computer: not let go of without a word.)
  const lost = unsent ?? conv?.unheard() ?? null
  const how = unsent != null ? 'unsure' : 'unsent'
  unsent = null
  run++
  clearTimeout(closing)
  // (Worked out with the conversation still here: without it, another one, even one that's only just over, has Talk.)
  const elses = quiet()
  conv?.stop()
  conv = null
  askAgain()
  pressed = 0
  later = []
  const goes = (s) => bye && announced.has(s.id) && !askedToWait.has(s.id)
  if (bye) saidNow()
  // (Whatever becomes of the connection, a "heard" still on its way isn't said of the others any more.)
  for (const s of st.sends) if (!goes(s)) askedToWait.add(s.id)
  voice.stop()
  heardOut.clear()
  // (What was about to go doesn't, by itself: it's in every window, with Send now and Stop.)
  if (st.open) { if (!isOver() && !elses) for (const s of st.sends) if (!goes(s)) talkSend(s.id, 'ask'); api(`/talk?open=0&page=${PAGE}`).catch(() => {}) }
  const m = micState()
  if (m.target?.kind === 'talk' && m.phase !== 'idle') dropMic()
  turn = null
  set({ open: false, phase: 'ready', heard: '', answer: '', doing: null, queued: false, follow: false, report: null, error: null, note: null, lone: false, conv: null, ended: null, full: false, small: false, anyway: false, ...(lost != null ? { open: true, ended: how, heard: lost, full: st.full } : {}) })
  clearTimeout(looking)
  restSound()
  if (cfg.reports !== false && since) { reportsUntil = Date.now() + REPORTS_MS; loop() }
}
// Stop: the voice, at once (Esc, the card's Stop, talking again).
export function stopVoice() { conv?.cutOff(); hush() }
function hush() { voice.stop(); if (turn) turn.muted = true }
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
  voice.stop()
  const ear = forEar(st.report || st.answer, t('There\'s more in the chat.'), { lang: lang(), max: SAY_MAX }).trim()
  if (ear) aloud(ear)
}

// The words, once they're in (dictation/controller.js deliver).
registerTalk((text, said) => { heard(text, said) }, moved)
async function heard(text, said) {
  set({ heard: text, follow: false, error: null, note: null, report: null })
  // Anything that sounds like a no while something waits to go: it doesn't. With more to it ("no, tell billing
  // instead"), the rest is for the Chief of Staff.
  voice.stop()
  if (noTo(text) === 'only') return
  if (saysEnd(text)) { endTalk('bye'); return }
  run++
  turn = null
  await ask(text, { onGone: (r) => { if (r.queued && said) amend(said, { how: 'queued' }) } })
}
// To the Chief of Staff; its turn's id, once it's there. before: what was said in this conversation that it hasn't
// heard; joins: the turn that had only the first of it, which this takes the place of; onGone({ queued,
// started }): it's there; onText(answer): its answer so far. One still answering an earlier question answers
// that first, and it's read out first (later).
const ASK_MS = 20_000 // no answer at all by then: asked again (it's done once, whichever got there)
let asking = 0
let unsent = null // what's on its way there, for as long as it isn't known to have arrived
let later = []
async function ask(text, { before = [], joins = null, onGone = null, onText = null } = {}) {
  const me = run
  unask(joins)
  set({ phase: 'asking', answer: '', doing: null, queued: false })
  asking++
  // (The same id each time it's asked again: with no connection it isn't known whether it got there, and it's done once.)
  const body = { text, screen: screenNow(), cid: cid(), before, page: PAGE, ...(joins ? { joins } : {}) }
  const by = conv || question()
  let tries = 0
  let r
  try {
    unsent = text
    r = await untilThere(() => api('/talk', { method: 'POST', body: { ...body, from: from(by, !tries++) }, signal: AbortSignal.timeout(ASK_MS) }), () => me === run)
    if (me === run) unsent = null
  } catch (e) {
    if (me !== run) return
    unsent = null
    if (e?.code === 'taken') { set({ phase: 'ready' }); moved(by?.id); return }
    const error = e?.message || t('It didn\'t go to the Chief of Staff. Try again.')
    set({ phase: 'error', error })
    if (conv) aloud(error) // (nobody may be looking)
    return
  } finally { asking-- }
  if (me !== run || !r) return
  const x = { id: r.turn, words: text, said: 0, heard: 0, muted: false, idle: 0, done: false, at: Date.now(), started: !!r.started, onText }
  if (conv && turn && !turn.done && !turn.muted) later.push(x); else turn = x
  if (!since) since = Number(r.at) || 0
  set({ phase: 'answering', queued: !!r.queued, chief: r.paneId || st.chief })
  onGone?.({ queued: !!r.queued, started: !!r.started })
  loop(true)
  return r.turn
}
// That one's answer isn't wanted any more: they'd only stopped to think, and all of it goes in its place.
function unask(id) {
  if (!id) return
  later = later.filter((x) => x.id !== id)
  if (turn?.id === id) turn.done = turn.muted = true
}
// The conversation over with something said that was only just about to go: it goes all the same, its answer in the chat.
// (joins: a promise of it, where that's still on its way.)
function after(text, { before = [], joins = null } = {}) {
  const body = { text, screen: screenNow(), cid: cid(), before, page: PAGE, from: from(conv, true) }
  const at = Date.now()
  Promise.resolve(joins).then((id) => untilThere(() => api('/talk', { method: 'POST', body: { ...body, ...(id ? { joins: id } : {}) }, signal: AbortSignal.timeout(ASK_MS), keepalive: true }), () => Date.now() - at < 60_000)).then((r) => { if (!r) throw new Error('not there') }).catch((e) => {
    if (e?.code !== 'taken' && !conv && !st.open) set({ open: true, ended: 'unsure', heard: text })
  })
}

// It can't start, or go on, and won't by itself (the Chief of Staff isn't set up, say): the card says why at once, the
// microphone off. cant: what the computer said, so the way to its chat is offered.
export function cannot(why, cant = false) {
  endTalk()
  set({ open: true, phase: 'error', error: why, cant: cant ? why : null })
}

// ---------- Its answer, as it's written ----------
// How it's going, asked of the computer: often while an answer or a send is under way, less while the
// card's open with nothing going, and now and then for reports after it's closed.
let looping = false
let kick = null
const active = () => st.open || (turn && !turn.done && !turn.muted) || st.sends.length > 0 || Date.now() < reportsUntil
const gap = () => (conv && turn && !turn.done && !turn.last ? 350 : st.sends.some((s) => !s.waits) || (turn && !turn.done) ? 700 : st.open ? 2500 : 5000)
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
  if (turn && !turn.done && Date.now() - turn.at > WAIT_MS) noAnswer(t('No answer yet. It\'s in the chat when it comes.'))
  const q = new URLSearchParams()
  if (turn && !turn.done) q.set('turn', turn.id)
  if (since && cfg.reports !== false && (st.open || Date.now() < reportsUntil)) q.set('since', String(since))
  if (st.open) { q.set('open', '1'); q.set('page', PAGE) }
  const by = conv || (asksHere() && question()) || null
  if (by) q.set(conv ? 'conv' : 'ask', by.id)
  const qs = q.toString()
  const r = await api(`/talk${qs ? `?${qs}` : ''}`).then((x) => { linkUp(); return x }, (e) => { if (notThere(e)) linkDown(); return null })
  if (!r) return
  if (r.taken && by && (conv || asksHere())) moved(by.id)
  if (r.cant && st.open && !turn && st.phase !== 'error') { cannot(r.cant, true); return }
  if (r.chief?.paneId && r.chief.paneId !== st.chief) set({ chief: r.chief.paneId })
  sendsNow(r.sends || [])
  if (r.answer && turn && !turn.done) answered(r.answer, r.chief)
  if (r.reports) reports(r.reports, r.chief)
}
// No answer to come: said, aloud too in a conversation (nobody's looking), and what you said after it is next.
function noAnswer(error) {
  turn.done = true
  const next = later.shift()
  if (conv) aloud(error)
  if (!next) { set({ phase: 'error', doing: null, queued: false, error }); return }
  const words = turn.words.length > 60 ? `${turn.words.slice(0, 60).trim()}…` : turn.words
  turn = next
  turn.at = Date.now()
  set({ phase: 'answering', heard: next.words, answer: '', doing: null, queued: false, note: t('"{words}": {error}', { words, error }) })
}
function answered(a, chief) {
  const working = chief?.status === 'working'
  // Nothing of it here, and nothing on its way: said, with its chat a click away, never waited for on
  // and on. (Asking you something: at once.)
  if (!a.found || !a.texts.length) {
    // (Held for it while it waits on your answer: said too, never that it's finishing something.)
    const held = !!chief?.queued && !a.found
    const asks = (a.found || held) && chief?.status === 'blocked'
    turn.quiet = working || chief?.queued ? 0 : turn.quiet || Date.now()
    if (asks || (turn.quiet && Date.now() - turn.quiet > (turn.started ? START_MS : LOST_MS))) {
      noAnswer(asks && held ? t('The Chief of Staff needs an answer from you in its chat first. What you said goes to it after that.') : asks ? t('The Chief of Staff needs an answer from you in its chat.')
        : a.found ? t('The Chief of Staff stopped before it answered. Its chat says why.') : t('Its answer couldn\'t be read here. It\'s in its chat.'))
      return
    }
  }
  if (!a.found) return
  const full = a.texts.join('\n\n')
  if (full) turn.onText?.(full)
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
    if (left && !turn.muted) aloud(turn.heard ? t('There\'s more in the chat.') : t('The answer is in the chat.'))
    set({ phase: 'answered', doing: null, ...(chief?.status === 'blocked' ? { note: t('The Chief of Staff needs an answer from you in its chat.') } : {}) })
    if (later.length) { turn = later.shift(); turn.at = Date.now(); set({ phase: 'answering' }) }
    if (conv) conv.changed()
    else if (!voice.busy()) afterSpeaking()
  }
}
// An answer that can't be read aloud now: the card, which has it, says why.
function unread() {
  if (inMeeting()) set({ note: t('A meeting is being recorded, so the answer is shown here, not read aloud.') })
  else if (quiet() || elsewhere === 'talk') set({ note: t('You\'re talking on another device, so the answer is shown here, not read aloud.') })
  else if (elsewhere === 'call') set({ note: t('{app} is using a microphone, as on a call, so the answer is shown here, not read aloud.', { app: st.call }) })
  else if (elsewhere) set({ note: t('You\'re dictating, so the answer is shown here, not read aloud.') })
}
// Its sentences for the ear (ear.js), up to SAY_MAX of an answer, then where the rest is.
function sayPart(list) {
  const out = []
  for (const x of list) {
    if (turn.heard && turn.heard + x.text.length > SAY_MAX) { turn.muted = true; out.push({ text: t('There\'s more in the chat.'), para: true }); break }
    turn.heard += x.text.length
    out.push(x)
  }
  // (You're talking: it's in the card, as an answer you talk over is.)
  if (out.length && !aloud(out)) { turn.muted = true; unread() }
}

// Once all of it has been heard, after one question: a send waiting, listened for "stop" till it goes; else
// the card goes in a while.
function afterSpeaking() {
  // (A report said with the conversation over: the card goes after a moment, nothing listened for.)
  if (st.lone) { setTimeout(() => { if (st.lone && !voice.busy()) set({ open: false, lone: false, report: null }) }, 8000); return }
  // (In a conversation it listens all along, or once it's quiet: what's been said to be going has its seconds from then.)
  if (conv) { setTimeout(quietNow, 400); return }
  if (!st.open || st.follow) return
  if (micState().phase !== 'idle') { saidNow(); return }
  if (st.sends.some((s) => !s.waits)) { if (cfg.follow === false) saidNow(); else listenForStop(HELD_MS + 600); return }
  if (turn?.done && st.phase === 'answered' && !st.offer) {
    clearTimeout(closing)
    closing = setTimeout(() => { if (st.open && !conv && !st.speaking && !st.sends.some((s) => !s.waits) && micState().phase === 'idle' && turn?.done) endTalk() }, CLOSE_MS)
  }
}
// The card's being read, or used: it stays.
export const keepCard = () => { if (!st.ended) clearTimeout(closing) }
let spoke = false // someone's talking, while it listens by itself
function listenForStop(wait) {
  if (quiet()) return
  if (isOver()) { unsure(); return }
  if (elsewhere) { saidNow(); return }
  set({ follow: true })
  spoke = false
  listen({
    kind: 'talk', id: st.chief, auto: true, wait,
    // (Someone talking: what waits to go waits for their words.)
    onSpeech: () => { spoke = true; waitFor(st.sends) },
    onQuiet: () => { set({ follow: false }); afterSpeaking() },
  }, Date.now())
}

// ---------- Sends held a moment ----------
// Each one new is said first, on the device you're talking on, and goes no sooner than three seconds after it has
// been heard to its end and it's listening for "stop" (the computer holds it till it's told: server/talk.js). Cut
// short, by you talking say, it's said again. While you're talking (or what you said is being turned into text),
// each waits for your words: they may be "stop".
const waited = new Map() // a send's id -> when it was last asked to wait
const saying = new Set() // those being said, or about to be
const askedToWait = new Set() // those told to wait for a press: "heard" isn't said of them after
const heardOut = new Set() // those heard to their end, not told to the computer yet
let resting = false // the voice waits for what's about to go
// Something was said, and what it was is lost: it may have been a no.
function unsure() { for (const s of going()) talkSend(s.id, 'ask') }
// Those about to go: not the ones that wait for Send now or Stop, as nobody heard them.
const going = () => st.sends.filter((s) => !s.waits)
const mine = new Set() // those stopped, or sent, here
let went = null // the last gone from the card, but not from here: { id, to, at }
function waitFor(list) {
  for (const s of list) if (Date.now() - (waited.get(s.id) || 0) > 2000) { waited.set(s.id, Date.now()); talkSend(s.id, 'wait') }
}
function announce(s) {
  // (Not heard: it waits in the card, and every window, for Send now or Stop.)
  // (With a conversation on another device, it's that one's to say, and to hear a "stop" to: nothing is said of it here.)
  if (quiet()) return
  const unheard = () => { if (quiet()) return; announced.add(s.id); talkSend(s.id, 'ask') }
  if (!st.voice || isOver()) { unheard(); return }
  // (Others may have been heard, on a call that's allowed, and asked for it: it waits for a press.)
  const words = st.anyway ? t('Press Send now to send this to {to}: {brief}', { to: s.to, brief: s.brief }) : t('Sending to {to}: {brief}', { to: s.to, brief: s.brief })
  const ok = aloud(earWords(words, lang()).text, {
    first: true,
    ended: (how) => {
      saying.delete(s.id)
      if (how === 'stopped' || !st.sends.some((x) => x.id === s.id)) return
      if (how !== 'heard' || st.anyway) { unheard(); return }
      announced.add(s.id)
      heardOut.add(s.id)
      if (conv && !conv.half()) saidNow() // (it hears you while it goes on speaking)
      // (Where it can't: what's left to read waits, so that a "stop" now is heard.)
      else if (conv) { resting = true; voice.hold(); setTimeout(saidNow, 400) }
    },
  })
  if (ok) saying.add(s.id)
  else if (inMeeting() || elsewhere === 'call') unheard() // (nothing's read into a meeting, or a call)
}
// They've been heard, and it's listening, or won't be.
function saidNow() { for (const id of heardOut) if (!askedToWait.has(id)) talkSend(id, 'said'); heardOut.clear() }
// (In a conversation that can't hear over its own voice: only once it's quiet for good.)
function quietNow() { if (!(conv?.half() && voice.busy())) saidNow() }
// What sounds like a no, with something about to go, or only just gone: 'only' (that's all there was to it),
// 'more' (the rest is for the Chief of Staff), or null.
function noTo(text) {
  if (!saysNo(text)) return null
  // (One that waits for a press isn't about to go: only a plain no is for it.)
  const list = going().length ? st.sends : /[?？]\s*$/.test(st.answer) || !onlyNo(text, st.sends.map((s) => s.to).join(' ')) ? [] : st.sends
  if (list.length) {
    stopThem(list)
    return onlyNo(text, list.map((s) => s.to).join(' ')) ? 'only' : 'more'
  }
  // (Not when it has just asked something: that's what "no" answers.)
  if (!went || Date.now() - went.at > 8000 || /[?？]\s*$/.test(st.answer) || !onlyNo(text, went.to)) return null
  stopThem([went])
  went = null
  return 'only'
}
// Stopped, and what became of it said once the computer has said: never "Stopped." before.
async function stopThem(list) {
  for (const s of list) announced.add(s.id) // (not said again)
  const slow = setTimeout(() => set({ note: t('Stopping it as soon as your computer can be reached.') }), 1500)
  const r = await Promise.all(list.map((s) => talkSend(s.id, 'stop')))
  clearTimeout(slow)
  const how = stopSaid(r, list)
  if (!st.open) return
  const told = aloud(how, { first: true })
  if (!told || r.some((x) => x !== 'ok')) set({ note: how })
}
const goneSaid = (to) => t('That had already gone to {to}. You can ask me to tell it to stop.', { to })
function stopSaid(r, list) {
  const at = (how) => list[r.indexOf(how)]?.to
  return at('gone') ? goneSaid(at('gone')) : at('failed') ? t('I couldn\'t reach your computer to stop it, so it may have gone to {to}.', { to: at('failed') }) : t('Stopped.')
}
function sendsNow(all) {
  const list = all.filter((s) => !s.missed)
  const missed = all.filter((s) => s.missed) // (not sent, as nobody answered: said in the card till it's closed)
  const left = st.sends.find((s) => !list.some((x) => x.id === s.id) && !mine.has(s.id))
  if (left) went = { id: left.id, to: left.to, at: Date.now() }
  if (resting && !list.some((x) => !x.waits && announced.has(x.id))) { resting = false; if (!conv?.talking()) voice.go() }
  const m = micState()
  const yours = conv?.talking() || (m.target?.kind === 'talk' && m.phase !== 'idle' && (!m.target.auto || spoke))
  if (yours) waitFor(list)
  // (Not while it asks whether anybody's there: nobody may be.)
  else if (st.open && st.phase !== 'asking' && !conv?.asking()) for (const s of list) if (!s.waits && !announced.has(s.id) && !saying.has(s.id)) announce(s)
  if (JSON.stringify(list.map((s) => s.id)) !== JSON.stringify(st.sends.map((s) => s.id)) || list.length || missed.length !== st.missed.length) set({ sends: list, missed })
}
// The fleet's, as every window is told them: at once, where asking (tick) can be most of a hold late.
export const heldSends = (list) => { if (st.open) sendsNow(list || []) }
// Stop, Send now, wait (you're talking) or said: a person's only, as the computer checks. 'ok', 'gone' (it had
// gone already) or 'failed' (the computer couldn't be asked; it stays in the card). With no connection it's asked
// again till it's there.
export async function talkSend(id, what) {
  if (what === 'stop' || what === 'now') mine.add(id)
  if (what === 'ask') askedToWait.add(id)
  const go = () => api(`/talk/sends/${encodeURIComponent(id)}`, { method: 'POST', body: { do: what } })
  const at = Date.now()
  let why = null
  const r = await (what === 'wait' ? go() : untilThere(go, () => Date.now() - at < 25_000 && !(what === 'said' && askedToWait.has(id)))).catch((e) => { why = plainError(e); return e?.status === 404 ? 'gone' : 'failed' }) || 'failed'
  // (A press that did nothing says why, on its row.)
  if (what === 'now') set({ refused: r === 'failed' ? { id, why: why || t('It wasn\'t sent. Try again.') } : null })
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
    // (The device that has the conversation says it.)
    if (quiet()) { reported.add(r.id); continue }
    // (You're talking, or it's being turned into text, or its answer is still to come: at the next look.)
    const m = micState()
    if (!inMeeting() && elsewhere !== 'call' && (!canSay() || (m.target?.kind === 'talk' && m.phase === 'working') || conv?.talking() || st.phase === 'asking')) return
    reported.add(r.id)
    const first = String(r.texts[0]).split(/\n\s*\n/)[0]
    const short = forEar(first, '', { lang: lang(), max: 320 }).trim()
    if (!short) continue
    if (!st.open) { set({ open: true, lone: true, heard: '', answer: '', phase: 'answered' }); loop() }
    set({ report: short })
    if (!aloud(short)) afterSpeaking()
  }
}

// Talking stops the voice at once: the mic opening anywhere (Talk, the dictation key).
onMic(() => {
  const m = micState()
  const on = m.phase === 'opening' || m.phase === 'listening'
  // (Dictating meanwhile: those words aren't for the Chief of Staff.)
  if (conv) { pauses(); return }
  if (on && voice.busy() && !m.target?.auto) stopVoice()
  // (It listens now, or can't: the seconds they have to stop what it said it's sending start.)
  if (heardOut.size && (m.phase === 'listening' || m.phase === 'idle')) saidNow()
  if (st.follow && m.phase !== 'idle' && !(on && m.target?.auto)) set({ follow: false })
})
