// How loud you, or it, are right now, for the Talk card's shape (Shape.jsx), in whichever window it's drawn: here, where
// the conversation is, or in the card over other apps (MiniTalk.jsx), a window of its own, which this one tells: your
// voice as each piece of it is heard, and the loudness of each piece of the answer's sound as it's laid out to play (a
// whole sentence, or a tenth of a second of one still being made), ahead of when it's heard, so a page behind other
// windows, whose timers the browser slows down, keeps the card in time.
import { micLevel, onMicLevel } from './converse.js'
import { playingNow, onPlayed, comingUp } from './player.js'
import { getState as micState, subscribe as onMic } from '../dictation/controller.js'

const CHANNEL = 'bridge-talk-level'
const YOU = 9 // your voice's own loudness (its energy) to the shape's 0 to 1
const IT = 5
const clip = (v) => Math.min(1, v || 0)
// (One question's microphone says its level itself, 0 to 1: dictation's.)
const asked = () => { const m = micState(); return m.phase === 'listening' && m.target?.kind === 'talk' ? m.level : 0 }
export const soundNow = (state) => (state === 'listening' ? Math.max(clip(micLevel() * YOU), clip(asked())) : state === 'speaking' ? clip(playingNow() * IT) : 0)

// From the window with the conversation, while the card is over other apps.
let ch = null
let off = null
export function tellOver(on) {
  if (!!ch === !!on || typeof BroadcastChannel === 'undefined') return
  if (!on) { off?.(); ch.close(); ch = null; onMicLevel(null); onPlayed(null); return }
  ch = new BroadcastChannel(CHANNEL)
  let last = 0
  const you = (v) => { const now = performance.now(); if (now - last > 30) { last = now; ch?.postMessage({ you: clip(v) }) } }
  onMicLevel((v) => you(v * YOU))
  off = onMic(() => { const v = asked(); if (v) you(v) })
  // (p: a piece of it, or null, it was cut off: { from, its first moment on the clock everybody shares; loud, 20 ms each })
  const it = (p) => ch?.postMessage({ it: p })
  // (What's laid out already, as you go to another app in the middle of an answer; and again for a card only just there.)
  const again = () => { for (const p of comingUp()) it(p) }
  ch.onmessage = (e) => { if (e.data?.ask) again() }
  onPlayed(it)
  again()
}

// In the card's own window: the same soundNow, from what it's told.
export function fromAfar() {
  if (typeof BroadcastChannel === 'undefined') return { now: () => 0, stop() {} }
  const c = new BroadcastChannel(CHANNEL)
  let you = 0, at = 0
  let play = []
  c.onmessage = (e) => {
    const d = e.data || {}
    if (typeof d.you === 'number') { you = d.you; at = performance.now() }
    if (d.it === null) { const now = Date.now(); play = play.filter((p) => p.from <= now).map((p) => ({ ...p, until: Math.min(p.until, now + 40) })) }
    // (Kept till it's over, however many: a long sentence comes in hundreds of pieces, laid out well before they're heard.)
    if (d.it?.loud) { const now = Date.now(); play = play.filter((p) => p.until > now); play.push({ ...d.it, until: d.it.from + d.it.loud.length * 20 }) }
  }
  c.postMessage({ ask: true })
  const speaking = () => { const now = Date.now(); let most = 0; for (const p of play) if (now >= p.from && now < p.until) most = Math.max(most, p.loud[Math.floor((now - p.from) / 20)] || 0, p.loud[Math.floor((now - p.from) / 20) - 1] || 0); return most }
  return {
    // (Nothing heard of your voice for a moment: it's not listening just now.)
    now: (state) => (state === 'listening' ? (performance.now() - at < 300 ? you : 0) : state === 'speaking' ? clip(speaking() * IT) : 0),
    stop: () => c.close(),
  }
}
