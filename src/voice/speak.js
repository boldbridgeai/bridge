// Answers read aloud (the Chief of Staff's, talked to: talk.js), by a voice on the device you're using
// or one your computer makes, never one from the internet (Chrome's "Google" voices say localService:
// false and are left out). A natural one unless you pick otherwise (Settings › Meetings & Voice › Spoken
// Answers): the device's own Premium or Enhanced voice, else the natural voice the computer makes
// (server/voicespeak.js), a sentence at a time, played here (player.js) as it's made, with the pauses a person leaves.
// A device's basic voice only when it's picked by hand, or where nothing better can run: until the natural voice
// is downloaded, the card asks (offer) and answers are shown. What's said of an answer: ear.js.
import { api, apiUrl, viaRelay } from '../api.js'
import { currentLang, tx } from '../i18n/index.js'
import { plainError } from '../../shared/failures.js'
import { pieces } from '../../shared/talk/ear.js'
import { untilThere } from './link.js'
import { unlockSound, playSound, soundOf, growing, clipOf } from './player.js'
import { parts, readsIn } from './exchange.js'

// { voice: the one picked on this device (its voiceURI, which in Chrome is its name; 'natural', one the
// computer makes; or 'espeak'), natural: which of those (its key: server/voicespeak.js), rate }
const STORE = 'cc-voice'
const read = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {} } catch { return {} } }
export const prefs = read
export function setPrefs(p) { try { localStorage.setItem(STORE, JSON.stringify({ ...read(), ...p })) } catch { /* not kept */ } }

const synth = () => (typeof window !== 'undefined' && window.speechSynthesis) || null
const appLang = () => (currentLang() || 'en').toLowerCase().split('-')[0]
export const keyOf = (v) => v.voiceURI || v.name

// How natural a voice sounds, best first: 0 Premium, 1 Enhanced (and Windows' and Android's natural
// ones), 2 the usual ones, 3 the robotic ones (macOS's Eloquence voices: Eddy, Flo, Reed...; eSpeak
// behind Linux's speech-dispatcher), 4 the novelty ones (Albert, Bad News, Zarvox), which are left
// out. Safari and phones say which in the voice's id (com.apple.voice.premium.en-US.Ava); Chrome and
// the desktop app give only names, and name two of the same voice by their language, which on a Mac
// means a Premium or Enhanced one is there beside the compact ("Ava (English (United States))").
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Deranged|Fred|Good News|Jester|Hysterical|Junior|Kathy|Organ|Pipe Organ|Superstar|Princess|Ralph|Trinoids|Whisper|Zarvox)( \(|$)/
const ELOQUENCE = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)( \(|$)/
export function quality(v) {
  const id = String(v.voiceURI || '')
  const name = String(v.name || '')
  if (/\.premium\./i.test(id) || /\(Premium\)/i.test(name)) return 0
  if (/\.enhanced\./i.test(id) || /siri/i.test(id) || /\(Enhanced\)/i.test(name) || /\b(Natural|Neural)\b/i.test(name)) return 1
  if (/^com\.apple\.speech\.synthesis\.voice\./.test(id) || NOVELTY.test(name)) return 4
  if (/^com\.apple\.eloquence\./.test(id) || ELOQUENCE.test(name) || /espeak|mbrola/i.test(`${id} ${name}`)) return 3
  if (!/^com\.apple\./.test(id) && /^[^()]+ \([^()]+ \([^()]+\)\)$/.test(name)) return 1
  return 2
}
// What Settings says of a voice's quality, where the device says it.
export const tier = (v) => (/\.premium\.|\(Premium\)/i.test(`${v.voiceURI} ${v.name}`) ? tx('Premium') : /\.enhanced\.|\(Enhanced\)/i.test(`${v.voiceURI} ${v.name}`) ? tx('Enhanced') : null)

// The voices this device has of its own, in the app's language first (then English), the most
// natural first, then the one in this device's region, then its default. Each once (Chrome names a
// Premium and an Enhanced voice alike).
export function voices() {
  const all = synth()?.getVoices?.() || []
  const lang = appLang()
  const region = (typeof navigator !== 'undefined' ? navigator.language || '' : '').toLowerCase()
  const l = (v) => String(v.lang || '').toLowerCase().replace('_', '-')
  const near = (v) => (l(v).startsWith(lang) ? 0 : l(v).startsWith('en') ? 1 : 2)
  const seen = new Set()
  return all.filter((v) => v.localService && near(v) < 2 && quality(v) < 4 && !seen.has(keyOf(v)) && seen.add(keyOf(v)))
    .sort((a, b) => near(a) - near(b) || quality(a) - quality(b) || (l(b) === region) - (l(a) === region) || (b.default ? 1 : 0) - (a.default ? 1 : 0) || a.name.localeCompare(b.name))
}
// They come in a moment after the page loads (Chrome, Safari): asked again when they change.
export function onVoices(fn) {
  const s = synth()
  if (!s?.addEventListener) return () => {}
  s.addEventListener('voiceschanged', fn)
  return () => s.removeEventListener('voiceschanged', fn)
}

// What this device can read with: { system: [voices], naturals, natural, espeak }. naturals: the voices
// the computer makes, where they can run, for each engine that speaks the app's language ({ id, label, mb, have,
// downloading, voices: [{ key, name, about }] }); natural: the one of the voice picked (else the first), or
// null. Asked of the computer at most every 10 seconds (fresh: now).
let server = null // { at, p }
let known = {}
export async function how({ fresh = false } = {}) {
  if (fresh || !server || Date.now() - server.at > 10_000) server = { at: Date.now(), p: api('/voice/speak').catch(() => ({})) }
  const s = await server.p
  const naturals = (s.naturals || []).filter((x) => x.languages?.includes(appLang()))
  known = { naturals, espeak: !!s.espeak }
  return here()
}
const here = (p = read()) => ({ system: voices(), espeak: !!known.espeak, naturals: known.naturals || [], natural: engineOf(known.naturals || [], p) })
// (Each speaks the app's language, the best first: the one of the voice picked, where it's here; else the first that is.)
const engineOf = (naturals, p) => {
  const mine = naturals.find((x) => x.voices.some((v) => String(v.key) === String(p.natural ?? '')))
  return (mine?.have && mine) || naturals.find((x) => x.have) || mine || naturals[0] || null
}
// Which of the computer's voices reads: the one picked, else the engine's first.
export const naturalKey = (h, p = read()) => String((h.natural?.voices.find((v) => String(v.key) === String(p.natural ?? '')) || h.natural?.voices[0])?.key ?? 0)

const inAppLang = (v) => String(v.lang || '').toLowerCase().startsWith(appLang())
// One a person would mind listening to: neither Premium, Enhanced, Siri's nor one of Windows' and
// Android's natural ones.
export const basic = (v) => quality(v) > 1

// The voice it reads with: the one picked on this device, while it's still there. Else a natural one:
// the computer's own where it sounds like a person (human), once it's downloaded; else
// the device's own Premium or Enhanced voice in the app's language, else the computer's natural voice.
// That one not here yet but able to be: none (offer() asks for its download), never this device's basic
// voice by surprise. A basic one only when it's picked by hand, or nothing better can run here.
// { kind: 'system', voice } or { kind: 'natural', voice } or { kind: 'espeak' } or null.
export function choice(h = here(), p = read()) {
  const sys = h.system || []
  const natural = h.natural?.have ? { kind: 'natural', voice: naturalKey(h, p) } : null
  if (p.voice === 'natural' && natural) return natural
  if (p.voice === 'espeak' && h.espeak) return { kind: 'espeak' }
  const mine = p.voice && (sys.find((x) => keyOf(x) === p.voice) || sys.find((x) => x.name === p.voice))
  if (!mine && natural && h.natural.human) return natural
  const v = mine || sys.find((x) => inAppLang(x) && !basic(x))
  if (v) return { kind: 'system', voice: v }
  if (natural) return natural
  if (h.natural) return null
  return plain(h)
}
// ...and in a conversation (converse.js): the computer's natural voice, where it's here and no other was picked by
// hand, ahead of the device's own, as only the page's own sound can be told from yours while it speaks.
export const choiceTalking = (h = here(), p = read()) => (!p.voice && h.natural?.have ? { kind: 'natural', voice: naturalKey(h, p) } : choice(h, p))
// This device's basic voice (else the computer's eSpeak NG): what reads when nothing better can.
export function plain(h = here()) { return h.system?.[0] ? { kind: 'system', voice: h.system[0] } : h.espeak ? { kind: 'espeak' } : null }

// With nothing to read with but a voice that has to be downloaded first: { id, mb, name (the voice), downloading (its
// percent, or null), error, plain (there's a basic voice here to use instead) }, else null.
export function offer(h = here(), p = read()) {
  if (choice(h, p) || !h.natural) return null
  const dl = h.natural.downloading
  return { id: h.natural.id, mb: h.natural.mb, name: h.natural.voices[0]?.name || null, downloading: dl && !dl.error ? dl.percent : null, error: dl?.error || null, plain: !!plain(h) }
}
// Reading already, with a natural voice nobody picked, where a better one could be had: { id, mb, name, downloading,
// error } of that one, till it's here or you've said not now. Never asked again on this device, never downloaded
// by itself, and never asked of someone who picked the voice they have.
export function better(h = here(), p = read()) {
  const b = h.naturals?.[0]
  if (!b?.human || b.have || byHand(p) || !h.natural?.have) return null
  const dl = b.downloading
  if (p.asked === b.id && !dl) return null
  return { id: b.id, mb: b.mb, name: b.voices[0]?.name || null, downloading: dl && !dl.error ? dl.percent : null, error: dl?.error || null }
}
// Whether someone chose the voice this device reads with.
const byHand = (p) => !!p.voice && !(p.voice === 'natural' && p.natural == null)
export const notNow = (id) => setPrefs({ asked: id })
// A sample of one of the computer's voices, before its download: made with the same voice (voice/samples), played
// by the page. sampleOf(name): whether there is one; hear(name, onEnd) plays it, and gives what stops it.
const SAMPLES = import.meta.glob('./samples/*.mp3', { eager: true, query: '?url', import: 'default' })
export const sampleOf = (name) => SAMPLES[`./samples/${String(name || '').toLowerCase()}.mp3`] || null
export function hear(name, onEnd = () => {}) {
  let s = null
  let over = false
  const end = (why = null) => { if (over) return; over = true; s?.stop(); onEnd(why) }
  unlockSound()
  clipOf(sampleOf(name)).then(async (b) => { if (over) return; s = await playSound(b); if (over) { s.stop(); return } await s.done; end() }).catch((e) => end(e.message))
  return () => end()
}
export const download = (id) => api('/voice/natural', { method: 'POST', body: { id } })
// "Use the basic voice": picked by hand from then on, as one picked in Settings is.
export function usePlain(h = here()) { const v = plain(h); if (v) setPrefs({ voice: v.kind === 'espeak' ? 'espeak' : keyOf(v.voice) }) }

// ---------- Read aloud ----------
// The pause after a sentence, and before a new thought (a paragraph, a list): what a person leaves, over
// the speed picked. The sounds themselves come with none of their own (server/voicesound.js).
const PAUSE = 0.28
const PAUSE_PARA = 0.5
const AHEAD = 2 // sentences made while one is heard
const NEAR = 12 // characters
const FAILED_MS = 60_000 // the natural voice not tried again this long after it stopped working

let failedAt = 0
let failedWhy = null
// Short things said often, made ahead and kept (ready), so they're heard at once: what's asked for -> its sound.
const kept = new Map()
export async function ready(texts, voice = choice()) {
  if (voice?.kind !== 'natural') return
  for (const x of texts) {
    const k = bodyOf(x, voice)
    if (kept.has(k)) continue
    if (kept.size > 40) kept.clear()
    const sound = await make(x, voice).catch(() => null)
    await sound?.enough?.(Infinity)
    if (!sound || sound.error) return
    kept.set(k, sound)
  }
}
const asks = (voice) => ({ lang: currentLang() || 'en', engine: voice.kind, voice: voice.voice ?? 0, rate: Number(read().rate) || 1, ...(voice.kind === 'natural' ? { stream: true, ...(viaRelay ? { piece: 0.5 } : {}) } : {}) })
const bodyOf = (text, voice) => JSON.stringify({ text, ...asks(voice) })
// Its sound: there as soon as the first of it is made (player.js growing), the rest coming in behind. skip: samples
// of it heard already.
async function make(text, voice, signal, skip = 0) {
  const body = bodyOf(text, voice)
  if (kept.has(body) && !skip) return kept.get(body)
  // (The computer out of reach a moment, from a phone: asked for again once it's there, not a voice that failed.)
  return untilThere(async () => {
    const res = await fetch(apiUrl('/voice/speak'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal })
    if (!res.ok) throw Object.assign(new Error(plainError((await res.json().catch(() => ({}))).error || '', { status: res.status })), { status: res.status })
    return /octet-stream/.test(res.headers.get('Content-Type') || '') ? comes(res.body, readsIn(text, asks(voice).rate), skip) : soundOf(await res.arrayBuffer())
  }, () => !signal?.aborted)
}
const LEAD = viaRelay ? 0.7 : 0 // seconds of it there before it's played: a phone's connection comes and goes
function comes(body, expect, skip) {
  return new Promise((resolve, reject) => {
    let sound = null
    ;(async () => {
      for await (const x of parts(body)) {
        const [j, pcm] = x || []
        if (j?.error) throw Object.assign(new Error(plainError(j.error, { status: j.status })), { status: j.status })
        if (pcm) { if (!sound) { sound = growing(j.rate, { expect, skip }); sound.push(pcm); sound.enough(LEAD).then(resolve) } else sound.push(pcm) }
        if (j?.end) { if (!sound) throw new Error('The voice made no sound'); sound.end(); return }
      }
      throw new Error('its sound stopped coming')
    })().catch((e) => { if (sound) sound.fail(e); else reject(e) })
  })
}
// For what the computer reads with its answer (converse.js): the voice picked, as it's asked for; null: this
// device's own reads it.
export const askWith = (v) => (!v || v.kind === 'system' || Date.now() - failedAt < FAILED_MS ? null : asks(v))

// As you press Talk: this device may make sound from now on (a phone only lets a page from a tap),
// and the computer's natural voice is loaded while you're still speaking, so the answer's first
// sentence doesn't wait for it.
let warmed = 0
export function unlock(c = choice()) {
  const s = synth()
  if (s && voices().length && c?.kind !== 'natural') { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; s.speak(u) } catch { /* not needed here */ } }
  unlockSound()
  if (c?.kind === 'natural' && Date.now() - warmed > 60_000) { warmed = Date.now(); api('/voice/speak', { method: 'POST', body: { ...asks(c), warm: true } }).catch(() => { warmed = 0 }) }
}

// One thing after another, read aloud: Talk's answer a sentence at a time as it's written, a report,
// what's about to be sent. add(what, { first, ended }): text, or sentences ([{ text, para }], ear.js); first: next, before the rest;
// ended(how): 'heard' to its end, 'stopped' before that, or 'failed'.
// stop() at once, the rest dropped; busy(). heard(): what's been heard since it last began, word for word as
// it was said (a sentence cut short: the part that was). voice: read with this one rather than the one picked (Settings' samples).
// choose(): which voice, when none is given. add's ended(how): 'heard' to its end, 'stopped' before that, or 'failed'. lately(ms): the words
// read aloud in the last that many ms, about; device():
// whether the device's own voice reads, which isn't the page's sound (the microphone's echo cancelling can't tell it).
// hold(): quiet at once, its place kept, and nothing new begun, till go() (a conversation's, as someone starts
// to talk: converse.js); held().
// onState(speaking, stopped) as it starts and once it's all been heard (or stopped: stopped true); onSound() as
// each piece of sound begins; onNote(why): the natural voice stopped working, so this device's did; onError(why):
// the rest wasn't heard.
export function speaker({ onState = () => {}, onSound = () => {}, onNote = () => {}, onError = () => {}, voice = null, choose = choice } = {}) {
  let queue = [] // [{ text, para, sound: a promise of it, as it's made }]
  let now = null // what's heard now: { text, heard(), stop(), pause(), resume() }
  let wait = null // held: { p, go }, a promise of its going on
  let on = false
  let run = 0
  let said = []
  let making = null
  let own = false // the device's own voice reads: not the page's sound
  let reads = null // the voice that reads all of this run: a better one here meanwhile (its download done) reads the next
  const log = [] // the last few things read: { text, heard(), secs, end (performance.now(), once over) }
  const noted = (text, s) => { const x = { text, heard: s.heard, get secs() { return s.seconds || text.length / 15 }, end: null }; log.push(x); if (log.length > 6) log.shift(); s.done.then(() => { x.end ??= performance.now() }) }
  const over = (list, how) => { for (const x of list) x?.ended?.(how) }
  const state = (x, stopped = false) => { if (x !== on) { on = x; onState(x, stopped) } }
  // (Each asked for once the one before is in: asked for together, the second could be made first, and
  // the first heard later for it.)
  const ahead = (v) => {
    let before = null
    for (const q of queue.slice(0, AHEAD)) {
      const { signal } = making
      if (!q.sound) { q.sound = before ? before.catch(() => {}).then(() => make(q.text, v, signal, q.skip)) : make(q.text, v, signal, q.skip); q.sound.catch(() => {}) }
      before = q.sound
    }
  }

  const begun = () => { if (!now?.begun) return; now.begun = false; onSound() }

  async function go() {
    const me = ++run
    making = new AbortController()
    said = []
    let end = 0 // when the last sentence's sound ended, on the mixer's clock
    let fallen = null
    reads = null
    // The natural voice isn't working: the device's own reads the rest, from the word x had got to, and says why. False: it has none.
    const fall = (x, why) => {
      fallen = voice ? null : instead()
      if (!fallen) return false
      failedAt = Date.now()
      failedWhy = why
      onNote(failedWhy)
      if (x.part) { said.push(x.part); x.text = x.text.slice(x.part.length).trim() }
      x.sound = x.part = null
      if (!x.text) { queue = queue.filter((y) => y !== x); over([x], 'heard') }
      return true
    }
    state(true)
    try {
      while (queue.length) {
        if (!server) await how()
        if (me !== run) return
        // (Stopped working a moment ago: the device's own again, and said again.)
        if (!voice && !fallen && Date.now() - failedAt < FAILED_MS && choose()?.kind === 'natural') { fallen = instead(); if (fallen) onNote(failedWhy) }
        const v = voice || fallen || (reads ||= choose())
        if (!v) throw new Error('')
        own = v.kind === 'system'
        if (v.kind === 'natural') {
          ahead(v)
          const x = queue[0]
          let sound
          try { sound = await x.sound } catch (e) {
            if (me !== run) return
            // (Once more before anything else is tried: its process starts again by itself.)
            try { sound = await make(x.text, v, making.signal, x.skip) } catch (again) {
              if (me !== run) return
              if (!fall(x, again.message || e.message)) throw again
              continue
            }
          }
          if (me !== run) return
          if (wait) { await wait.p; end = 0; if (me !== run) return }
          // (Something to say first came in while this one was made: that, then this.)
          if (queue[0] !== x) continue
          queue.shift()
          ahead(v)
          const s = await playSound(sound, { from: end ? end + (x.para ? PAUSE_PARA : PAUSE) : 0 })
          if (me !== run) { s.stop(); over([x], 'stopped'); return }
          now = { text: x.text, heard: s.heard, stop: s.stop, pause: s.pause, resume: s.resume, of: [x], begun: true }
          noted(x.text, s)
          if (wait) s.pause(); else begun()
          await s.done
          if (me !== run) return
          // Cut short (its process died, or the connection): made again, once, and gone on with from where it had got to.
          if (sound.error) {
            const part = cutAt(x.text, s.heard())
            now = null
            end = 0
            x.part = part
            queue.unshift(x)
            if (!x.skip) { x.skip = sound.had; x.sound = null; continue }
            if (!fall(x, sound.error.message)) throw sound.error
            continue
          }
          over([x], 'heard')
          end = s.end
          said.push(x.text)
        } else {
          // The device's own voices (and eSpeak NG) pause by themselves between sentences, and would
          // take a moment to start each: all there is so far, in one go.
          if (wait) { await wait.p; if (me !== run) return }
          const text = queue.map((x) => x.text).join(' ')
          const of = queue
          queue = []
          now = { text, heard: () => 0, stop: () => {}, of }
          const s = v.kind === 'espeak' ? await playSound(await make(text, v, making.signal)) : await system(text, v.voice)
          if (me !== run) { s.stop(); return }
          now = { text, heard: s.heard, stop: s.stop, pause: s.pause, resume: s.resume, of, begun: true }
          noted(text, s)
          if (wait) s.pause?.(); else begun()
          await s.done
          if (me !== run) return
          if (s.error) throw new Error(s.error)
          over(of, 'heard')
          said.push(text)
        }
        now = null
      }
      state(false)
    } catch (e) {
      if (me !== run) return
      const left = [...(now?.of || []), ...queue]
      now = null
      queue = []
      run++
      onError(e?.message || null)
      over(left, 'failed')
      state(false)
    }
  }
  return {
    add(what, { first = false, ended = null } = {}) {
      // (With its sound, or on its way with it: the pieces it was made in.)
      const list = (Array.isArray(what) && what[0]?.piece ? what.map((x) => ({ ...x })) : pieces(what, currentLang() || 'en')).filter((x) => x.text)
      if (!list.length) { ended?.('failed'); return }
      if (ended) list.at(-1).ended = ended
      queue = first ? [...list, ...queue] : [...queue, ...list]
      if (!on) go()
      else if (queue.length <= AHEAD && making && (voice || reads || choose())?.kind === 'natural' && Date.now() - failedAt > FAILED_MS) ahead(voice || reads || choose())
    },
    stop() {
      if (now) { const part = cutAt(now.text, now.heard()); if (part) said.push(part) }
      run++
      const left = [...(now?.of || []), ...queue]
      queue = []
      making?.abort()
      const s = now
      now = null
      s?.stop()
      const w = wait
      wait = null
      w?.go()
      state(false, true)
      over(left, 'stopped')
    },
    hold() {
      if (wait) return
      wait = {}
      wait.p = new Promise((resolve) => { wait.go = resolve })
      now?.pause?.()
    },
    go() {
      const w = wait
      if (!w) return
      wait = null
      now?.resume?.()
      begun()
      w.go()
    },
    held: () => !!wait,
    lately(ms) {
      const t = performance.now()
      const out = []
      for (const x of log) {
        const left = ms - (x.end == null ? 0 : t - x.end)
        if (left <= 0) continue
        const at = Math.min(1, x.heard()) * x.text.length
        // (Give or take a word: how far it's got is by the length of its sound, not word for word.)
        const from = x.text.lastIndexOf(' ', Math.max(0, at - left * x.text.length / (x.secs * 1000) - NEAR)) + 1
        const to = x.text.indexOf(' ', at + NEAR)
        out.push(x.text.slice(from, to < 0 ? undefined : to))
      }
      return out.join(' ')
    },
    device: () => own,
    busy: () => on,
    heard: () => [...said, now ? cutAt(now.text, now.heard()) : ''].filter(Boolean).join(' '),
  }
}
// The natural voice not working: the device's own best, whatever it is, rather than silence halfway (said in the card).
const instead = () => { const h = here(); const good = h.system.find((x) => inAppLang(x) && !basic(x)); return good ? { kind: 'system', voice: good } : plain(h) }
// The words of a sentence heard so far, by how much of its sound has been.
function cutAt(text, share) {
  if (share >= 0.98) return text
  const at = Math.floor(text.length * share)
  const end = text.lastIndexOf(' ', at)
  return end > 0 ? text.slice(0, end) : ''
}

// This device's own voice: { done, error, heard(), stop() }.
async function system(text, v) {
  const s = synth()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = v
  u.lang = v.lang
  u.rate = Number(read().rate) || 1
  const out = { error: null, stopped: false }
  let at = 0
  u.onboundary = (e) => { at = Math.max(at, Number(e.charIndex) || 0) }
  out.done = new Promise((resolve) => {
    u.onend = () => { at = text.length; resolve(true) }
    u.onerror = (e) => { if (!out.stopped) out.error = e?.error || 'it stopped'; resolve(false) }
  })
  if (s.speaking || s.pending) s.cancel()
  s.speak(u)
  out.heard = () => at / text.length
  out.stop = () => { out.stopped = true; s.cancel() }
  out.pause = () => s.pause()
  out.resume = () => s.resume()
  return out
}
