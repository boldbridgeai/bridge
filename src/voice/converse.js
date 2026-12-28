// A conversation with the Chief of Staff: Talk tapped once, then talking back and forth for as long as you
// like, until you say goodbye, press End, or it's been quiet a good while. The microphone stays on, plainly
// shown, and nothing needs pressing in between.
//
// Whose turn it is. Your words are cut out of the sound here (hearing.js) and turned into text on your computer
// at each pause, so what you've said so far is known by the time the pause could be the end of it. How long a
// pause has to be depends on the words (words.js howDone): short after a whole question, longer after a
// statement, much longer after "and" or "tell the". Go on after it has taken its turn, before it has said
// anything, and the two halves are put together.
//
// Talking over it. It goes quiet the moment it hears a voice. "Mm-hm" and the like, or no words at all (a
// cough), and it picks up the same sentence; anything else, and it stays quiet, and whoever answers next is told
// how much of the last answer was heard.
//
// Never itself. The voice is this page's own sound, which the browser takes out of the microphone
// (echoCancellation); what's left of it is measured as it speaks (leak), and a voice has to be well over that to
// count. What gets past that is told by its words and its end: the ones just read aloud, over as soon as the voice
// went quiet, are its own and dropped; yours go on after it (take up its words if you like). Where the browser
// can't take it out (it says so; or the device's own voices are reading, which aren't the page's sound; or it has
// heard itself twice), it listens only once it has finished speaking, and the card says that Talk or Esc breaks in.
//
// Who answers. A question goes first to the quick answers (server/talkquick.js), asked as soon as the words
// sound finished, a little before the turn is sure to be over; nothing of theirs is said until it is. What they
// pass on, and anything to be done, goes to the Chief of Staff itself in your own words, with a word or two
// from here meanwhile that say only that.
//
// The page's sound only. Nothing recorded is kept unless Dictations keeps recordings, and the sound goes no
// further than your computer.
import { api } from '../api.js'
import { t } from '../i18n/index.js'
import { startPcm, microphone, micRefused, micBlocked } from '../audio/pcm.js'
import { plainError } from '../../shared/failures.js'
import { wordsOf, keepSaid, needSetup, liveOk, liveWords, screenNow } from '../dictation/controller.js'
import { makeHearing, toPcm, fromPcm, RATE } from './hearing.js'
import { howDone, quietAfter, saysNod, saysDo, saysReply, saysEnd, saysStop, sameWords } from '../../shared/talk/words.js'
import { spoken } from '../../shared/talk/ear.js'
import { justPlayed, lag } from './player.js'

const CHUNK = 320 // samples at a time from the microphone: 20 ms
const PAUSE = 150 // ms of quiet before what's been said so far is turned into text
const SAME = 0.12 * RATE // a sound this short after a pause (a breath, lips) isn't more words
const LONG = 12 * RATE // the text of a stretch this long is kept at its next pause, and not heard again
const QUIET_MS = 50_000 // nothing said by anyone: the card says it's about to end...
const LEAVE_MS = 10_000 // ...for this long, then it does
const AWAY_MS = 5 * 60_000 // muted, or waiting for a meeting to end
const QUICK_MS = 2600 // the most a quick answer's first words are waited for
const PLAYED_MS = 2500 // how far back what it read may still be coming in
const TAIL = 0.45 * RATE // ...and how long after it went quiet: the room, the microphone and the sound card
const OVER = 2.5 // a voice over its own has to be this many times what's left of it in the microphone
const LEARN = 400 // ms of its voice heard before what's left of it is known
const LOST_MS = 4000 // no sound from the microphone at all

// What it says as it hands your words to the Chief of Staff: that it has, and no more. Made ahead (speak.js
// ready), so they're heard at once.
const says = () => ({ doing: [t('On it.'), t('Okay, on it.')], looking: [t('Let me look.'), t('One moment.')], okay: t('Okay.'), busy: t('I\'m finishing something first. That\'s next.'), starting: t('I\'m just starting up. One moment.') })
export const shortWords = () => { const s = says(); return [...s.doing, ...s.looking, s.okay, s.busy] }

const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })
const join = (a, b) => [a, b].filter(Boolean).join(' ')

// How loud it is now, you or it, for the card's moving bars, which look at it as they're drawn: not a part of
// the card's state, which would draw all of it fifty times a second.
let level = 0
export const micLevel = () => level

// The last answers' times, newest last, ms from the end of your words: { sure, text, words, sound, by }.
const times = []
export const talkTimes = () => times.slice()

// o: { voice (speak.js speaker), add(what, opts) (read aloud, where there's a voice), overheard() (whether the
// voice that reads is the page's own sound), show(state) (what the card shows: { state, live, talking, muted, half,
// leaving, lost }), ask(text, { before, onText, onGone }) (to the Chief of Staff: talk.js), chief() (its pane),
// working() (it's on something you asked), sends() (held now), stopSends(), waitSends(), stopVoice(), say(fields)
// (the card's), lang(), end(why), quietMs }.
export function converse(o) {
  const { voice } = o
  const id = `conv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  const hearing = makeHearing()
  const quietMs = o.quietMs || QUIET_MS
  const leaveMs = Math.min(LEAVE_MS, quietMs)
  let pcm = null
  let over = false
  let muted = false
  let paused = null // 'meeting' | 'dictation'
  let lost = null // why the microphone is gone
  let half = null // listens only once it has finished speaking: 'cant' (the browser), 'voice' (whose voice), 'heard' (it heard itself)
  let turn = null // what's being said now
  let held = false // Talk held down: the turn is theirs till it's let go
  const deafTo = () => half || (voice.device() ? 'voice' : null) // (the natural voice may stop working halfway)
  let deaf = 0 // till when what it hears is still its own, then
  let soundAt = Date.now() // the microphone's last sound
  let last = Date.now() // anything last said, by either
  let leaving = null
  let quick = false // quick answers to be had
  let reading = null // the quick answer being read: its exchange
  let leaks = 0
  let ended = -Infinity // the sound's time as it last went quiet
  const talked = [] // [{ you, it, by, heard, at, sounded }]
  let toQuick = 0 // how many of those each has been told of
  let toChief = 0
  let usual = [] // how loud they are, usually
  let acks = 0
  let was = null // what was going on as Talk was pressed

  // ---------- What the card shows ----------
  const state = () => (lost ? 'lost' : paused ? 'paused' : turn?.real || held ? 'listening' : voice.busy() && !voice.held() ? 'speaking' : muted ? 'muted' : reading || o.working() ? 'thinking' : 'listening')
  let shown = ''
  function show() {
    if (over) return
    const s = { state: state(), live: (turn?.shown || '').replace(/[.。]\s*$/, ''), // (no full stop till they've finished)
      talking: !!turn?.real, muted, paused, lost, half: deafTo(), leaving }
    const now = JSON.stringify(s)
    if (now !== shown) { shown = now; o.show(s) }
  }

  // ---------- Its own voice, in the microphone ----------
  let leak = null // what's left of it there, as a share of what was played
  let learned = 0
  const seen = [] // [{ at, share }]
  function learn(rms, ref, ms) {
    if (ref < 0.01 || turn) return
    learned += ms
    seen.push({ at: hearing.at(), share: rms / ref })
    while (seen.length && hearing.at() - seen[0].at > 4 * RATE) seen.shift()
    // (Not the last moments: they may be the start of someone talking over it.)
    const old = seen.filter((x) => hearing.at() - x.at > 0.3 * RATE).map((x) => x.share).sort((a, b) => a - b)
    if (old.length > 5) leak = old[Math.floor((old.length - 1) * 0.95)]
  }

  // ---------- The microphone ----------
  function heard(c) {
    if (over) return
    soundAt = Date.now()
    if (muted || paused) { level = 0; return }
    const speaking = voice.busy() && !voice.held()
    const h = deafTo()
    if (h && speaking) { deaf = soundAt + 350; level = 0; if (!turn) hearing.reset(); return }
    if (h && soundAt < deaf) return
    const x = fromPcm(c)
    const ref = justPlayed()
    const gate = !ref ? 0 : learned < LEARN || leak == null ? Infinity : ref * leak * OVER
    const r = hearing.push(x, { gate: held ? 0 : gate })
    if (ref) learn(r.level, ref, x.length / RATE * 1000)
    level = r.level
    if (r.started) begin()
    if (turn) during(r, x)
  }
  function attach(p) {
    pcm = p
    lost = null
    soundAt = Date.now()
    const e = p.track?.getSettings?.().echoCancellation
    const takesOut = e === true || (typeof e === 'string' && e !== 'remote-only')
    half = !takesOut ? 'cant' : !o.overheard() ? 'voice' : null
    if (p.track) {
      p.track.onended = () => gone(t('The microphone was turned off or unplugged.'))
      p.track.onmute = () => setTimeout(() => { if (pcm === p && p.track.muted) gone(t('Something else has the microphone.')) }, 1500)
    }
    p.handTo(heard, CHUNK)
    show()
  }
  function gone(why) {
    if (over || lost) return
    lost = why
    dropTurn()
    pcm?.cancel()
    pcm = null
    level = 0
    show()
  }
  // Try again, in the card.
  async function again() {
    if (over || pcm) return
    try {
      const stream = await microphone()
      if (over) { stream.getTracks().forEach((x) => x.stop()); return }
      const p = await startPcm(stream)
      if (over) { p.cancel(); return }
      hearing.reset()
      last = Date.now()
      attach(p)
    } catch (e) {
      const fix = await micRefused(e)
      if (over) return
      if (fix) { o.end('setup'); needSetup(); return }
      lost = e.name === 'NotAllowedError' ? micBlocked() : plainError(e)
      shown = ''
      show()
    }
  }

  // ---------- Your turn ----------
  function begin() {
    // (over: it was speaking, so what this is decides whether it goes on.)
    const was = voice.busy() && !voice.held()
    turn = { over: voice.busy(), played: voice.lately(PLAYED_MS), silent: (was ? hearing.at() : ended) + lag() * RATE, at: performance.now(), prefix: '', words: '', shown: '', asked: -1, known: -1, need: Infinity, real: !voice.busy() && !reading && !o.working(), quick: null, ms: 0, blob: null, failed: 0, pcm: [] }
    voice.hold()
    o.waitSends()
    leaving = null
    startLive(turn)
    show()
  }
  async function startLive(me) {
    if (!(await liveOk()) || turn !== me) return
    const l = liveWords({ on: () => turn === me, heard: (text) => { if (text && turn === me && text.length > me.shown.length) { me.shown = text; if (text.split(' ').length > 2) me.real = true; show() } } })
    me.live = l
    l.push(toPcm(hearing.soFar()))
    me.sent = 0
  }
  function during(r, x) {
    const me = turn
    if (me.live) { me.pcm.push(x); me.sent += x.length; if (me.sent >= RATE / 2) { sendLive(me); me.sent = 0 } }
    if (!me.real && hearing.voiced() > 500) { me.real = true; show() }
    const at = hearing.last()
    if (r.quiet >= PAUSE && !me.hearing && at - me.asked > SAME) text(me, at)
    if (held) return
    // (Talk held and let go: that's the end of it.)
    if (me.known >= 0 && at - me.known <= SAME && r.quiet >= (me.done ? Math.min(me.need, 250) : me.need)) { finish(me, r.quiet); return }
    // (Nothing came of it: speech to text not answering.)
    if (r.quiet > 15_000 && !me.hearing) { dropTurn(); voice.go(); show() }
  }
  const sendLive = (me) => { const n = me.pcm.reduce((a, c) => a + c.length, 0); const all = new Float32Array(n); let k = 0; for (const c of me.pcm) { all.set(c, k); k += c.length } me.pcm = []; me.live.push(toPcm(all)) }
  // What's been said up to a pause, as text.
  async function text(me, at) {
    me.asked = at
    me.hearing = true
    const samples = hearing.soFar()
    const from = performance.now()
    let w
    try { w = await wordsOf(toPcm(samples)) } catch (e) {
      me.hearing = false
      if (turn !== me || over) return
      if (e.setup) { o.end('setup'); needSetup(e.setup); return }
      if (++me.failed < 2) { me.asked = -1; return }
      dropTurn()
      voice.go()
      o.say({ note: t('That couldn\'t be turned into text ({why}). Say it again.', { why: e.message }) })
      show()
      return
    }
    me.hearing = false
    if (turn !== me || over) return
    const whole = join(me.prefix, w.text)
    me.shown = whole || me.shown
    const more = hearing.last() - at > SAME
    if (samples.length > LONG) { me.prefix = whole; hearing.cut(at + 0.1 * RATE) }
    if (more) { show(); return } // (they've gone on: the next pause has it)
    me.known = at
    me.words = whole
    me.last = w
    me.ms = performance.now() - from
    const nod = me.over && (!whole || saysNod(whole))
    me.need = !whole ? PAUSE : nod ? 350 : quietAfter(whole)
    if (whole && !nod) me.real = true
    // (Sounds finished: asked now, so its answer is on its way while the pause runs.)
    if (whole && !nod && howDone(whole) === 'done' && forQuick(whole) && !its(me, whole)) me.quick = { words: whole, id: askQuick(whole) }
    show()
  }
  function dropTurn() {
    const me = turn
    if (!me) return
    turn = null
    me.live?.end()
    if (me.quick) dropQuick(me.quick.id)
    hearing.over()
    level = 0
  }
  // It wasn't a turn: it goes on where it was.
  function carryOn() { const e = talked.at(-1); if (e && voice.busy()) e.heard = null; dropTurn(); voice.go(); last = Date.now(); show() }
  // Whether it's its own voice, come back: the words it had just read, and none after it went quiet.
  const its = (me, words) => !held && !!me.played && hearing.last() - me.silent <= TAIL && !saysStop(words) && sameWords(words, me.played)
  function finish(me, quiet) {
    const words = me.words
    if (!words) { carryOn(); return }
    if (its(me, words)) {
      if (++leaks >= 2) half = 'heard'
      carryOn()
      return
    }
    if (me.over) {
      // (It had just asked something: "yes" is the answer, not a nod.)
      if (saysNod(words) && !/[?？]\s*$/.test(talked.at(-1)?.it || '')) { carryOn(); return }
    } else if ((reading || o.working()) && saysNod(words)) { carryOn(); return }
    // (Much quieter than they've been: someone else in the room, or a television.)
    const loud = hearing.loudness()
    const mid = [...usual].sort((a, b) => a - b)[usual.length >> 1]
    if (usual.length >= 2 && loud < mid * 0.2 && !held) {
      carryOn()
      o.say({ note: t('It heard someone much quieter than you, and left that out.') })
      return
    }
    usual = [...usual, loud].slice(-5)
    const at = performance.now() - quiet
    dropTurnKeep(me)
    taken(words, me, { at, sure: quiet, text: me.ms })
  }
  // The turn over, with its quick answer still on its way.
  function dropTurnKeep(me) { turn = null; me.live?.end(); hearing.over(); level = 0; last = Date.now() }

  // ---------- Its turn ----------
  // Stopped before it was done: how much of it was heard, for whoever answers next.
  function cutOff() {
    const e = talked.at(-1)
    if (e && voice.busy()) e.heard = voice.heard()
    if (reading) { dropQuick(reading.id); reading = null }
  }
  function taken(words, me, mark) {
    // "Stop" while something waits to go: it doesn't. While it's speaking: it stops, and that's all.
    const was = talked.at(-1)
    const cut = me.over && voice.busy()
    if (saysStop(words) && (o.sends().length || cut)) {
      cutOff()
      dropQuick(me.quick?.id)
      if (o.sends().length) o.stopSends(); else o.stopVoice()
      show()
      return
    }
    if (saysEnd(words)) { dropQuick(me.quick?.id); o.end('bye'); return }
    const got = voice.heard()
    // They'd only stopped to think: nothing of the answer was heard yet, so it's all one thing they said.
    if (was && was.by !== 'chief' && (was === reading || voice.busy()) && (!was.sounded || got.split(' ').length < 3)) {
      dropQuick(was.id)
      reading = null
      talked.pop()
      toQuick = Math.min(toQuick, talked.length)
      words = join(was.you, words)
      voice.stop()
    } else if (cut) { cutOff(); o.stopVoice() } else voice.go()
    const e = { you: words, it: '', by: null, heard: null, sounded: false, at: Date.now(), mark, id: null }
    talked.push(e)
    if (talked.length > 40) { talked.shift(); toQuick = Math.max(0, toQuick - 1); toChief = Math.max(0, toChief - 1) }
    if (me.last) keepSaid(Date.now(), o.chief(), { ...me.last, text: words })
    o.say({ heard: words, answer: '', phase: 'asking', error: null, note: null, report: null, doing: null })
    answer(e, me.quick?.words === words ? me.quick.id : (dropQuick(me.quick?.id), null))
  }
  // For the quick answers: not something to do, nor a word that only answers what was just asked.
  const forQuick = (words) => quick && !saysDo(words) && !(talked.length && saysReply(words))
  async function answer(e, asked) {
    if (forQuick(e.you)) {
      reading = e
      show()
      const said = await fromQuick(e, asked || askQuick(e.you))
      // (They're talking again: it may only have been a pause, and then it's all one thing they said.)
      while (!said && turn && reading === e && !over) await wait(40)
      if (reading !== e || over) return
      reading = null
      if (said) { e.by = 'quick'; last = Date.now(); show(); return }
    }
    pass(e)
  }
  const told = (n) => talked.slice(n).filter((x) => x.it).map(({ you, it, by, heard: h }) => ({ you, it, by, heard: h }))
  function askQuick(words) {
    // (Asked before it's sure they've finished, so before what they talked over is cut off for good.)
    const e = talked.at(-1)
    if (e && turn?.over && voice.busy()) e.heard = voice.heard()
    const before = told(toQuick).filter((x) => x.by === 'chief' || x.heard != null)
    toQuick = talked.length
    return api(`/talk/quick/${id}`, { method: 'POST', body: { text: words, screen: screenNow(), before } }).then((r) => r?.id || null, () => null)
  }
  function dropQuick(p) { if (p) Promise.resolve(p).then((x) => { if (x) api(`/talk/quick/${id}/${x}`, { method: 'DELETE' }).catch(() => {}) }) }
  // A quick answer, said as it's written. Whether it was one: false, and the Chief of Staff has it.
  async function fromQuick(e, p) {
    e.id = p
    const started = Date.now()
    const aid = await Promise.race([p, wait(QUICK_MS).then(() => null)])
    if (!aid) return false
    let seenN = 0
    let saidN = 0
    for (;;) {
      if (reading !== e || over) return false
      const left = seenN ? 8000 : QUICK_MS - (Date.now() - started)
      const r = left > 0 ? await api(`/talk/quick/${id}/${aid}?seen=${seenN}&wait=${Math.round(left)}`).catch(() => null) : null
      if (reading !== e || over) return false
      if (!r || r.error || (!r.text && r.pass)) { dropQuick(p); return !!seenN && !r?.pass }
      if (r.text.length > seenN) {
        if (!seenN) e.mark.words = performance.now() - e.mark.at
        seenN = r.text.length
        e.it = r.text
        o.say({ answer: r.text, phase: 'answered' })
        // (Whole sentences as they come here: the space says this one is over.)
        const { say } = spoken(r.done ? r.text : `${r.text} `, { done: r.done, lang: o.lang() })
        const next = say.slice(saidN)
        saidN = Math.max(saidN, say.length)
        if (next.length) { mark(e, 'quick'); o.add(next) }
      }
      if (r.done) return !r.pass
      if (!seenN) { dropQuick(p); return false } // (nothing in that long)
    }
  }
  // To the Chief of Staff itself, in their words, with what it hasn't heard of the conversation.
  function pass(e) {
    e.by = 'chief'
    const before = told(toChief).filter((x) => x.by === 'quick' || x.heard != null)
    toChief = talked.length
    const doing = saysDo(e.you)
    const reply = saysReply(e.you)
    o.ask(e.you, {
      before,
      onText: (full) => { if (!e.it) e.mark.words ??= performance.now() - e.mark.at; e.it = full },
      // Gone to it: said so at once, and no more than that.
      onGone: ({ queued, started }) => {
        if (e.sounded || over) return
        mark(e, 'chief')
        const s = says()
        o.add(started ? s.starting : queued ? s.busy : reply ? s.okay : doing ? s.doing[acks++ % 2] : s.looking[acks++ % 2])
      },
    })
    show()
  }
  // The time to the first sound of an answer, kept, and written in this computer's log (numbers only).
  let marking = null
  function mark(e, by) { if (!e.mark.sound) marking = { e, by } }
  function sounded() {
    if (!marking) return
    const { e, by } = marking
    marking = null
    const m = e.mark
    m.sound = performance.now() - m.at
    e.sounded = true
    const r = { by, sure: Math.round(m.sure), text: Math.round(m.text), words: Math.round(m.words ?? m.sound), sound: Math.round(m.sound) }
    times.push(r)
    if (times.length > 50) times.shift()
    api('/talk/times', { method: 'POST', body: r }).catch(() => {})
  }

  // ---------- Now and then ----------
  const timer = setInterval(() => {
    if (over) return
    const now = Date.now()
    if (pcm && !muted && !paused && now - soundAt > LOST_MS && document.visibilityState !== 'hidden') gone(t('The microphone has stopped sending any sound.'))
    // (Its hold on what waits to go lasts as long as their words do.)
    if (turn) o.waitSends()
    const busy = turn || held || voice.busy() || o.sends().length
    if (busy) last = now
    const away = muted || paused
    const most = away ? AWAY_MS : o.working() || reading ? quietMs * 2 : quietMs
    const left = most + leaveMs - (now - last)
    if (left <= 0) { o.end(o.working() ? 'working' : 'quiet'); return }
    leaving = left <= leaveMs ? Math.ceil(left / 1000) : null
    show()
  }, 250)

  // Its quick answers made ready, and kept so.
  const open = () => api(`/talk/quick/${id}`, { method: 'POST', body: { open: true } }).then((r) => { if (!over) quick = !!r?.ready }, () => {})
  open()
  const keeping = setInterval(open, 60_000)

  return {
    id, attach, again, sounded, show,
    talking: () => !!turn || held,
    changed() { last = Date.now(); if (!voice.busy()) ended = hearing.at(); show() }, // (the voice began or ended, an answer came)
    mute(on) { muted = on; if (on) { dropTurn(); voice.go(); hearing.reset() } last = Date.now(); show() },
    pause(why) { if (paused === why) return; paused = why; if (why) { dropTurn(); hearing.reset(); if (why === 'dictation') { cutOff(); o.stopVoice() } else voice.go() } last = Date.now(); show() },
    stay() { last = Date.now(); leaving = null; show() },
    // Talk pressed meanwhile: quiet, and it's yours until it's let go. A tap: it stops talking; or that was
    // all you had to say; or, with nothing going on, the end.
    press() {
      was = muted ? 'muted' : voice.busy() ? 'speaking' : turn?.real ? 'talking' : null
      if (muted) { muted = false; hearing.reset() }
      held = true
      if (voice.busy()) { cutOff(); o.stopVoice() }
      deaf = 0
      show()
    },
    release(tap) {
      held = false
      if (tap && !was) { o.end('button'); return }
      if (turn) turn.done = true
      last = Date.now()
      show()
    },
    cutOff,
    stop() {
      if (over) return
      over = true
      clearInterval(timer)
      clearInterval(keeping)
      const me = turn
      turn = null
      me?.live?.end()
      pcm?.cancel()
      pcm = null
      level = 0
      voice.go()
      api(`/talk/quick/${id}`, { method: 'POST', body: { close: true } }).catch(() => {})
    },
  }
}
