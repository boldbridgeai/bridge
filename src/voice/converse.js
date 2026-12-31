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
//
// A dropped connection (a phone's). What's said is kept here and goes on by itself once the computer is there again
// (exchange.js, link.js); after a moment the card says so. After a minute or so it stops listening, after five the
// microphone is let go of, with what was said kept for as long as the conversation is open.
import { api } from '../api.js'
import { t } from '../i18n/index.js'
import { startPcm, microphone, micRefused, micBlocked, wav } from '../audio/pcm.js'
import { plainError } from '../../shared/failures.js'
import { keepSaid, needSetup, liveOk, screenNow, micId } from '../dictation/controller.js'
import { makeTurn } from './exchange.js'
import { linkGone, onLink, notThere } from './link.js'
import { makeHearing, toPcm, fromPcm, RATE } from './hearing.js'
import { howDone, quietAfter, saysNod, saysYes, saysDo, saysReply, saysEnd, saysStop, onlyNo, noOfTheirs, sameWords } from '../../shared/talk/words.js'
import { justPlayed, lag } from './player.js'

const CHUNK = 320 // samples at a time from the microphone: 20 ms
const PAUSE = 150 // ms of quiet before what's been said so far is turned into text
const SAME = 0.12 * RATE // a sound this short after a pause (a breath, lips) isn't more words
const LONG = 12 * RATE // the text of a stretch this long is kept at its next pause, and not heard again
const QUIET_MS = 50_000 // nothing said by anyone: the card says it's about to end...
const LEAVE_MS = 10_000 // ...for this long, then it does
const STILL_MS = 5 * 60_000 // nobody answered it or touched anything for this long: it asks whether you're there...
const MOST_MS = 15 * 60_000 // ...or after this long in all
const ASK_MS = 20_000 // no yes to that by then: the microphone goes off
const BACK_MS = 30_000 // the computer there again: not asked for this long, as what was said meanwhile is still on its way
const AWAY_MS = 5 * 60_000 // muted, or waiting for a meeting to end
const QUICK_MS = 2600 // the most a quick answer's first words are waited for
const PLAYED_MS = 2500 // how far back what it read may still be coming in
const TAIL = 0.45 * RATE // ...and how long after it went quiet: the room, the microphone and the sound card
const OVER = 2.5 // a voice over its own has to be this many times what's left of it in the microphone
const LEARN = 400 // ms of its voice heard before what's left of it is known
const LOST_MS = 4000 // no sound from the microphone at all
const IDLE = 3 * RATE // quiet at the end of what's said that's worth sending
const AWAY_SAID = 1200 // ms without the computer before it's said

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
// (And told as each piece of it is heard, to the card over other apps: levels.js.)
let levelTo = null
export const onMicLevel = (f) => { levelTo = f }

// The last answers' times, newest last, ms from the end of your words: { sure, text, words, sound, by }.
const times = []
export const talkTimes = () => times.slice()

// o: { voice (speak.js speaker), add(what, opts) (read aloud, where there's a voice), overheard() (whether the
// voice that reads is the page's own sound), show(state) (what the card shows: { state, live, talking, muted, half,
// leaving, lost }), ask(text, { before, onText, onGone }) (to the Chief of Staff: talk.js), chief() (its pane),
// working() (it's on something you asked), sends() (held now), noTo(words) (what sounds like a no
// stops them: 'only', 'more' (there's more to it) or null), waitSends(), stopVoice(), say(fields)
// (the card's), unsure() (what they said is lost: what's about to go waits for a press), asking() (the voice to be read with, as the computer is asked for it; null: the device's own),
// asks() (it has just asked them something), begun (when Talk was pressed for it), placed() (its place among
// those on other devices is known now: order), end(why), quietMs, stillMs, mostMs }.
export function converse(o) {
  const { voice, begun = Date.now() } = o
  const id = `conv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  const hearing = makeHearing()
  const quietMs = o.quietMs || QUIET_MS
  const leaveMs = Math.min(LEAVE_MS, quietMs)
  const stillMs = o.stillMs || STILL_MS
  const mostMs = o.mostMs || MOST_MS
  const farMs = quietMs // without the computer: it stops listening...
  const goneMs = quietMs * 6 // ...and lets go of the microphone (five minutes)
  let pcm = null
  let over = false
  let muted = false
  let paused = null // 'meeting' | 'dictation' | 'talk' | 'call' | 'unseen'
  let lost = null // why the microphone is gone
  let half = null // listens only once it has finished speaking: 'cant' (the browser), 'voice' (whose voice), 'heard' (it heard itself)
  let turn = null // what's being said now
  let held = false // Talk held down: the turn is theirs till it's let go
  const deafTo = () => half || (voice.device() ? 'voice' : null) // (the natural voice may stop working halfway)
  let deaf = 0 // till when what it hears is still its own, then
  let soundAt = Date.now() // the microphone's last sound
  let last = Date.now() // anything last said, by either
  let leaving = null
  // A television goes on for hours, and sounds like someone talking: only a tap, a key, or an answer to what it asked
  // says that somebody's there.
  let there = Date.now() // when that last was
  let began = there // since when it has gone on
  let still = null // when it asked "Still talking?"
  let goneAt = -Infinity // when the computer last couldn't be reached
  let pausedAt = 0
  const askStill = () => { still = Date.now(); o.say({ note: null }); o.add(t('Still talking?')) }
  const here = () => { there = Date.now(); if (still) { still = null; began = there; last = there; show() } }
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
  let liveWanted = false
  // Much quieter than they've been: someone else in the room, or a television. What's said so goes no further than
  // here: not looked at, not asked, not even turned into text. (Anything may stop what's about to go.)
  const faint = () => { const mid = [...usual].sort((a, b) => a - b)[usual.length >> 1]; return usual.length >= 2 && !held && !o.sends().length && hearing.loudness() < mid * 0.2 }
  liveOk().then((x) => { liveWanted = x })

  // ---------- What the card shows ----------
  let playedAt = 0
  const away = () => linkGone() > AWAY_SAID && Date.now() - playedAt > 900 // (what it has of an answer is read first)
  const state = () => (lost ? 'lost' : paused ? 'paused' : away() ? 'away' : turn?.real || held ? 'listening' : voice.busy() && !voice.held() ? 'speaking' : muted ? 'muted' : reading || o.working() ? 'thinking' : 'listening')
  let shown = ''
  function show() {
    if (over) return
    const s = { state: state(), live: (turn?.shown || '').replace(/[.。]\s*$/, ''), // (no full stop till they've finished)
      talking: !!turn?.real, muted, paused, lost, half: deafTo(), leaving, asking: !!still, ...(away() ? { far: linkGone() > farMs, kept: !!turn || !!reading } : {}) }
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
    const far = linkGone() > farMs
    // (What came before that isn't the start of what's said after it.)
    if (muted || paused || far) { level = 0; if (far && !turn) hearing.reset(); return }
    const speaking = voice.busy() && !voice.held()
    const h = deafTo()
    if (h && speaking) { deaf = soundAt + 350; level = 0; if (!turn) hearing.reset(); return }
    if (h && soundAt < deaf) return
    const x = fromPcm(c)
    const ref = justPlayed()
    if (ref) playedAt = soundAt
    const gate = !ref ? 0 : learned < LEARN || leak == null ? Infinity : ref * leak * OVER
    const r = hearing.push(x, { gate: held ? 0 : gate })
    if (ref) learn(r.level, ref, x.length / RATE * 1000)
    level = r.level
    levelTo?.(level)
    if (r.started) begin(); else if (turn && (r.quiet / 1000 * RATE < IDLE)) turn.sound.push(c.slice())
    if (turn) during(r)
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
    if (paused) rest()
    show()
  }
  function gone(why) {
    if (over || lost) return
    tried(dropTurn)
    letGo(why)
  }
  // The microphone let go of, with what's been said kept: Try again (Go on) has it back.
  function letGo(why) {
    lost = why
    pcm?.cancel()
    pcm = null
    level = 0
    show()
  }
  // Paused: nothing's heard, so the microphone is off meanwhile, and comes back after.
  function rest() { pcm?.cancel(); pcm = null; level = 0 }
  // Try again, in the card; and going on after a pause.
  // (One at a time: pressed twice, the second microphone would have nobody to turn it off.)
  let opening = false
  async function again() {
    if (over || pcm || paused || opening) return
    opening = true
    try {
      const stream = await microphone()
      if (over || pcm || paused) { stream.getTracks().forEach((x) => x.stop()); return }
      const p = await startPcm(stream)
      if (over || pcm || paused) { p.cancel(); return }
      if (!turn) hearing.reset()
      last = Date.now()
      attach(p)
    } catch (e) {
      const fix = await micRefused(e)
      if (over) return
      if (fix) { o.end('setup'); needSetup(); return }
      lost = e.name === 'NotAllowedError' ? micBlocked() : plainError(e)
      shown = ''
      show()
    } finally { opening = false; if (!lost) setTimeout(again, 0) } // (paused and gone on with again meanwhile)
  }

  // ---------- Your turn ----------
  function begin() {
    // (over: it was speaking, so what this is decides whether it goes on.)
    const was = voice.busy() && !voice.held()
    turn = { over: voice.busy(), played: voice.lately(PLAYED_MS), silent: (was ? hearing.at() : ended) + lag() * RATE, at: performance.now(), prefix: '', from: 0, words: '', shown: '', asked: -1, known: -1, need: Infinity, real: !voice.busy() && !reading && !o.working(), quick: null, ms: 0, failed: 0 }
    const me = turn
    me.sound = makeTurn(id, { live: () => liveWanted && !faint(), onLive: (text) => { if (turn === me && text.length > me.shown.length) { me.shown = text; if (text.split(' ').length > 2) me.real = true; show() } } })
    me.sound.push(toPcm(hearing.soFar()))
    voice.hold()
    o.waitSends()
    leaving = null
    show()
  }
  function during(r) {
    const me = turn
    if (!me.real && hearing.voiced() > 500) { me.real = true; show() }
    const at = hearing.last()
    if (r.quiet >= PAUSE && !me.hearing && at - me.asked > SAME && !faint()) text(me, at)
    else if (r.quiet >= quietAfter('') && !held && !me.hearing && at - me.known > SAME && faint()) {
      carryOn()
      o.say({ note: t('It heard someone much quieter than you, and left that out.') })
      return
    }
    if (held) return
    // (Talk held and let go: that's the end of it.)
    if (me.known >= 0 && at - me.known <= SAME && r.quiet >= (me.done ? Math.min(me.need, 250) : me.need)) { finish(me, r.quiet); return }
    // (Nothing came of it: speech to text not answering.)
    if (r.quiet > 15_000 && !me.hearing && !linkGone()) { dropTurn(); voice.go(); show() }
  }
  // What's been said up to a pause, as text; and, where it sounds finished, asked at once, so its answer is on its
  // way while the pause runs (the computer sees to that in the same exchange: exchange.js).
  async function text(me, at) {
    me.asked = at
    me.hearing = true
    const { from } = me
    const upTo = me.sound.total() - Math.min(hearing.at() - at, IDLE)
    const n = talked.length
    const on = goesOn(me)
    me.look?.drop({ next: true })
    const look = me.look = me.sound.look({ from, prefix: me.prefix, ask: quick, talked: n > 0, over: me.over, held: o.sends().length > 0 || !!still, own: tail(me) ? me.played : '', with: on?.you || '', ...asking(on) })
    const t0 = performance.now()
    let w
    try { w = await look.heard } catch (e) {
      me.hearing = false
      if (turn !== me || over) return
      if (e.setup) { o.end('setup'); needSetup(e.setup); return }
      if (e.data?.code === 'taken') { o.end('taken'); return }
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
    me.last = { text: w.text, raw: w.raw, blob: wav(me.sound.sound(from)) }
    if (upTo - from > LONG) { me.prefix = whole; me.from = upTo + 0.1 * RATE; hearing.cut(at + 0.1 * RATE); me.sound.cut(me.from) }
    if (w.asking) toQuick = Math.max(toQuick, n)
    if (more) { show(); return } // (they've gone on: the next pause has it)
    me.known = at
    me.words = whole
    me.ms = performance.now() - t0
    const nod = me.over && (!whole || saysNod(whole))
    me.need = !whole ? PAUSE : nod ? 350 : quietAfter(whole)
    if (whole && !nod) me.real = true
    me.quick = w.asking ? { words: w.asking, look } : null
    // (No microphone any more: there's no quiet to wait for.)
    if (!pcm) { finish(me, me.need); return }
    show()
  }
  // known: what it was is settled. Else it may have been a no, so what's about to go waits for a press.
  function dropTurn(known = false) {
    const me = turn
    if (!me) return
    turn = null
    if (!known) o.unsure()
    me.sound.end()
    me.look?.drop()
    hearing.over()
    level = 0
  }
  // It wasn't a turn: it goes on where it was.
  function carryOn() { const e = talked.at(-1); if (e && voice.busy()) e.heard = null; dropTurn(true); voice.go(); last = Date.now(); show() }
  // Whether it's its own voice, come back: the words it had just read, and none after it went quiet.
  const tail = (me) => !held && !!me.played && hearing.last() - me.silent <= TAIL
  const its = (me, words) => tail(me) && !saysStop(words) && sameWords(words, me.played)
  function finish(me, quiet) {
    const words = me.words
    if (!words) { carryOn(); return }
    // A no comes before anything else that's made of what was said, whatever's going on: what was about to go doesn't.
    // (Its own voice come back, reading out a send with "don't" in it, isn't one. A no it didn't read, or nothing but a
    // no, is theirs, whatever else matches.)
    const own = !noOfTheirs(words, me.played) && !onlyNo(words) && its(me, words)
    const no = own ? null : o.noTo(words)
    if (own) {
      if (++leaks >= 2) half = 'heard'
      carryOn()
      return
    }
    // (Asked whether they're there: a yes is all that counts, and nothing else goes anywhere.)
    if (still) {
      if (no) { dropTurn(true); voice.go(); show(); return }
      const yes = saysYes(words)
      if (yes) here()
      if (saysEnd(words)) { dropTurn(true); o.end('bye'); return }
      if (!yes || saysReply(words) || saysNod(words)) { carryOn(); return }
    } else if (o.asks() && (saysReply(words) || saysYes(words))) here()
    if (no) { /* (never a nod) */ } else if (me.over) {
      // (It had just asked something: "yes" is the answer, not a nod.)
      if (saysNod(words) && !/[?？]\s*$/.test(talked.at(-1)?.it || '')) { carryOn(); return }
    } else if ((reading || o.working()) && saysNod(words)) { carryOn(); return }
    usual = [...usual, hearing.loudness()].slice(-5)
    const at = performance.now() - quiet
    dropTurnKeep(me)
    taken(words, me, { at, sure: quiet, text: me.ms }, no)
  }
  // The turn over, with its quick answer still on its way.
  function dropTurnKeep(me) { turn = null; me.sound.end(); hearing.over(true); level = 0; last = Date.now() }

  // ---------- Its turn ----------
  // Stopped before it was done: how much of it was heard, for whoever answers next.
  function cutOff() {
    const e = talked.at(-1)
    if (e && voice.busy()) e.heard = voice.heard()
    if (reading) { reading.look?.drop(); reading = null }
  }
  // What they said last, where this only goes on from it: they'd stopped to think, and nothing of the answer was
  // heard yet.
  function goesOn() {
    const was = talked.at(-1)
    return was && was.by !== 'chief' && (was === reading || voice.busy()) && (!was.sounded || voice.heard().split(' ').length < 3) ? was : null
  }
  function taken(words, me, mark, no) {
    // "Stop" while it's speaking: it stops, and that's all.
    const cut = me.over && voice.busy()
    if (no === 'only' || (cut && saysStop(words))) {
      cutOff()
      me.look?.drop()
      if (voice.busy()) o.stopVoice(); else voice.go() // (what it says to that is heard)
      show()
      return
    }
    if (saysEnd(words)) { me.look?.drop(); o.end('bye'); return }
    const was = goesOn()
    if (was) {
      was.look?.drop()
      reading = null
      talked.pop()
      toQuick = Math.min(toQuick, talked.length)
      words = join(was.you, words)
      voice.stop()
    } else if (cut) { cutOff(); o.stopVoice() } else voice.go()
    const e = { you: words, it: '', by: null, heard: null, sounded: false, at: Date.now(), mark, look: null }
    talked.push(e)
    if (talked.length > 40) { talked.shift(); toQuick = Math.max(0, toQuick - 1); toChief = Math.max(0, toChief - 1) }
    if (me.last) keepSaid(Date.now(), o.chief(), { ...me.last, text: words })
    o.say({ heard: words, answer: '', phase: 'asking', error: null, note: null, report: null, doing: null })
    const asked = me.quick?.words === words ? me.quick.look : null
    if (!asked) me.look?.drop()
    answer(e, asked)
  }
  // For the quick answers: not something to do, nor a word that only answers what was just asked.
  const forQuick = (words) => quick && !saysDo(words) && !(talked.length && saysReply(words))
  async function answer(e, asked) {
    if (asked || forQuick(e.you)) {
      reading = e
      show()
      if (!asked) { asked = makeTurn(id).look({ words: e.you, ...asking() }); toQuick = talked.length }
      const said = await fromQuick(e, asked)
      // (They're talking again: it may only have been a pause, and then it's all one thing they said.)
      while (!said && turn && reading === e && !over) await wait(40)
      if (reading !== e || over) return
      reading = null
      if (said) { e.by = 'quick'; last = Date.now(); show(); return }
    }
    pass(e)
  }
  const told = (n) => talked.slice(n).filter((x) => x.it).map(({ you, it, by, heard: h }) => ({ you, it, by, heard: h }))
  // What a quick answer is asked with: what they haven't heard of the conversation (not what this goes on from), what's
  // on screen, and the voice it's to be read with.
  function asking(on = null) {
    // (Asked before it's sure they've finished, so before what they talked over is cut off for good.)
    const e = talked.at(-1)
    if (e && turn?.over && voice.busy()) e.heard = voice.heard()
    return { before: told(toQuick).filter((x) => x.you !== on?.you && (x.by === 'chief' || x.heard != null)), screen: screenNow(), voice: o.asking() }
  }
  // A quick answer, said as it comes. Whether it was one: false, and the Chief of Staff has it.
  async function fromQuick(e, l) {
    e.look = l
    let since = Date.now()
    let had = 0
    for (;;) {
      if (reading !== e || over) { l.drop(); return false }
      if (l.it.length > e.it.length) {
        if (!e.it) e.mark.words = performance.now() - e.mark.at
        e.it = l.it
        since = Date.now()
        o.say({ answer: l.it, phase: 'answered' })
      }
      if (l.says.length > had) { mark(e, 'quick'); o.add(l.says.slice(had)); had = l.says.length; since = Date.now() }
      if (l.pass && !l.it) { l.drop(); return false }
      if (l.over) return l.error ? !!e.it : !l.pass
      // (Not counted while the computer can't be reached: it may well have answered.)
      if (linkGone()) since = Date.now()
      const left = (e.it ? 8000 : QUICK_MS) - (Date.now() - since)
      if (left <= 0) { l.drop(); return !!e.it }
      await l.more(Math.min(left, 500))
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
  // What turns the microphone off is in here (nobody there, nobody talking, no connection), so whatever goes wrong in
  // one part of it, the rest still comes: it's an error of the page's as ever, after.
  function tried(f) { try { f() } catch (e) { queueMicrotask(() => { throw e }) } }
  const timer = setInterval(() => {
    if (over) return
    const now = Date.now()
    const unlinked = linkGone()
    if (unlinked) goneAt = now
    tried(() => { if (pcm && !muted && !paused && now - soundAt > LOST_MS && document.visibilityState !== 'hidden') gone(t('The microphone has stopped sending any sound.')) })
    // (Its hold on what waits to go lasts as long as their words do.)
    if (turn) tried(o.waitSends)
    if (unlinked > goneMs && pcm) letGo(t('Your computer couldn\'t be reached for five minutes, so the microphone is off. What you said is kept.'))
    if (still && now - still > ASK_MS + (turn ? 8000 : 0)) { o.end('still'); return }
    // (Nothing for longer than that: the computer was asleep, or the page.)
    if (!paused && !still && !turn && !voice.busy() && !reading && !o.working() && now - last > (muted ? AWAY_MS : quietMs * 2) + leaveMs) { o.end('quiet'); return }
    // (In a pause, but not for ever: a television leaves few.)
    const long = Math.max(now - there - stillMs, now - began - mostMs)
    // (Not with something about to go: a "no" then is for that. Nor with what they said still on its way there.)
    if (!still && !muted && !paused && !held && now - goneAt > BACK_MS && !o.sends().length && long > (turn || voice.busy() ? 30_000 : 0)) {
      tried(askStill)
    }
    // (Paused for something else, it waits for that to end; for a call, a few minutes for Talk Anyway.)
    const busy = (paused && paused !== 'unseen' && paused !== 'call') || still || turn || held || voice.busy() || o.sends().length || unlinked
    if (busy) last = now
    const most = muted || paused ? AWAY_MS : o.working() || reading ? quietMs * 2 : quietMs
    const left = most + leaveMs - (now - last)
    if (left <= 0) { o.end(o.working() ? 'working' : 'quiet'); return }
    leaving = left <= leaveMs ? Math.ceil(left / 1000) : null
    show()
  }, 250)

  // Its quick answers made ready, and kept so.
  // (first: this conversation takes over from any begun before it, on whichever device; order: when, among them.)
  let order = 0
  const open = () => {
    if (over) return
    api(`/talk/quick/${id}`, { method: 'POST', body: { open: true, first: !order, ago: Date.now() - begun, page: micId } }).then((r) => {
      if (over) return
      quick = !!r?.ready
      order ||= r?.n || 0
      if (r?.taken) o.end('taken'); else o.placed?.()
    }, (e) => {
      if (over) return
      if (e?.code === 'one') o.end('one'); else if (!order && notThere(e)) setTimeout(open, 2000)
    })
  }
  open()
  const keeping = setInterval(open, 60_000)
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, here, true)
  const unlink = onLink(() => { if (!linkGone()) open(); show() })

  return {
    id, at: begun, attach, again, sounded, show,
    talking: () => !!turn || held,
    half: () => !!deafTo(),
    order: () => order,
    taken: () => o.end('taken'),
    // What they said that the computer doesn't have, with it out of reach: its words so far, '' where there are none yet;
    // null: nothing.
    unheard: () => (linkGone() && turn?.real ? turn.shown || '' : null),
    changed() { last = Date.now(); if (!voice.busy()) ended = hearing.at(); show() }, // (the voice began or ended, an answer came)
    mute(on) { muted = on; here(); if (on) { dropTurn(); voice.go(); hearing.reset() } last = Date.now(); show() },
    pause(why) {
      if (paused === why) return
      // (Long after, a meeting's over say: whoever's there says they want to go on before anything counts.)
      const long = paused && !why && Date.now() - pausedAt > stillMs
      if (!paused) pausedAt = Date.now()
      paused = why; there = began = Date.now(); still = null; if (why) { dropTurn(); hearing.reset(); if (why === 'dictation' || why === 'talk') { cutOff(); o.stopVoice() } else voice.go(); rest() } else if (!lost) again(); if (long) askStill(); last = Date.now(); show()
    },
    paused: () => paused,
    asking: () => !!still,
    stay() { here(); last = Date.now(); leaving = null; show() },
    // Talk pressed meanwhile: quiet, and it's yours until it's let go. A tap: it stops talking; or that was
    // all you had to say; or, with nothing going on, the end.
    press() {
      here()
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
      unlink()
      for (const ev of ['pointerdown', 'keydown']) document.removeEventListener(ev, here, true)
      const me = turn
      turn = null
      if (me) o.unsure()
      me?.sound.end()
      me?.look?.drop()
      reading?.look?.drop()
      pcm?.cancel()
      pcm = null
      level = 0
      voice.go()
      api(`/talk/quick/${id}`, { method: 'POST', body: { close: true }, keepalive: true }).catch(() => {})
    },
  }
}
