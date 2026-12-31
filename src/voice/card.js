// The Talk card's own small state, in the window with the conversation (TalkCard draws it there, and tells the card over
// other apps), and Talk started from the menu bar.
//   away    what's going on was asked for from another app: its card stays over that one till it's closed
//   pinned  it stays open; off, it's one line that opens as you point at it, as the meetings card is (kept here)
//   beside  the meetings card's place on the screen, for this one in the window to keep clear of ({ x, y, width, height })
// (Minimize is talk.js's small: this conversation's, no longer.)
import { useSyncExternalStore } from 'react'
import { t } from '../i18n/index.js'
import { isPaused, getState as micState, subscribe as onMic } from '../dictation/controller.js'
import { talkState, onTalk, talkPress, talkRelease, talkTap, talkOn, showOver, cannot, foldTalk, endTalk, stopSends, talkSend, stayTalking, muteTalk, stopVoice, sayAgain, micAgain, keepCard, getVoice, plainVoice } from './talk.js'
import { keyStatus } from './key.js'
import { getBetter, hearBetter, noBetter } from './better.js'

const PIN = 'cc-talk-pin'
let st = { away: false, pinned: (() => { try { return localStorage.getItem(PIN) !== '0' } catch { return true } })(), beside: null }
const subs = new Set()
export const useCard = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => st)
export const setCard = (p) => { if (Object.entries(p).every(([k, v]) => JSON.stringify(st[k]) === JSON.stringify(v))) return; st = { ...st, ...p }; for (const f of subs) f() }
export function pinCard(on) {
  setCard({ pinned: on })
  foldTalk(false)
  try { localStorage.setItem(PIN, on ? '1' : '0') } catch { /* for now, then */ }
}

// A button on it pressed, here or on the one over other apps (TalkFace.jsx's names for them; desktop/talkcard.js passes
// them on). id: of the message it's about.
export function press(what, id = null) {
  const one = () => { const s = talkState(); return [...s.sends, ...s.missed].find((x) => x.id === id) }
  if (what === 'end') endTalk()
  else if (what === 'stop') { if (!id) stopSends(); else if (one()) stopSends(one()) }
  else if (what === 'now' || what === 'close') { if (id) talkSend(id, what === 'now' ? 'now' : 'stop') }
  else if (what === 'stay') stayTalking()
  else if (what === 'mute' || what === 'unmute') muteTalk(what === 'mute')
  else if (what === 'hush') stopVoice()
  else if (what === 'talk') talkTap()
  else if (what === 'again') sayAgain()
  else if (what === 'mic') micAgain()
  else if (what === 'voice') getVoice()
  else if (what === 'plain') plainVoice()
  else if (what === 'better') getBetter()
  else if (what === 'hear') hearBetter()
  else if (what === 'later') noBetter()
  else if (what === 'small' || what === 'whole') foldTalk(what === 'small')
  else if (what === 'pin' || what === 'unpin') pinCard(what === 'pin')
  else if (what === 'keep') keepCard()
  else if (what === 'key') keyStatus('retry')
  else return false
  return true
}

const WAIT_MS = 12_000 // macOS's own question about the microphone may be up: no longer than this for a word on it
const FAILED_MS = 30_000 // what went wrong stays on the card this long, over other apps
let going = null

// Pressed in the menu bar (desktop/talkcard.js start): a conversation, every time, over the app you're in (away) or in this
// window. done: told once what came of it, in a few words that say nothing of what anyone said, for desktop.log.
export async function startFromBar({ at = Date.now(), away = false, done = () => {} } = {}) {
  setCard({ away })
  const s = talkState()
  // (One is going on: it's shown, never ended by a press that may only be looking for it.)
  if (s.conv) {
    foldTalk(false)
    if (s.conv.lost) micAgain()
    if (s.conv.paused !== 'unseen') { done(`on already, ${s.conv.state}`); return }
    done(await showOver({ kind: 'conv', state: 'opening', label: t('Starting'), line: '', end: true }) ? 'on already, seen again' : 'on already, and its card can\'t be shown')
    return
  }
  if (isPaused()) { cannot(t('Bridge AI is waiting for a new key in Settings. Press the key, or Cancel, then Talk again.')); done('a key is being set'); return }
  talkPress(at, { away: away && talkOn() })
  talkRelease(at + 60)
  const code = await new Promise((resolve) => {
    let off = []
    const say = (x) => { clearTimeout(k); for (const f of off) f(); resolve(x) }
    const k = setTimeout(() => say(micState().phase === 'opening' ? 'microphone not answered yet' : 'nothing came of it'), WAIT_MS)
    const look = () => {
      const x = talkState(), m = micState()
      if (x.conv) say(x.conv.paused ? `on, paused: ${x.conv.paused}` : 'on')
      else if (x.phase === 'error') say(x.cant && x.cant === x.error ? 'chief not set up' : 'refused')
      else if (m.phase === 'listening' && m.mode === 'free' && !talkOn()) say('on, one question')
      else if (m.phase === 'idle' && m.setup) say(m.setup.mic ? `no microphone: ${m.setup.stale ? 'allowed, and not taken up' : 'not allowed'}` : `speech to text not set up: ${m.setup.needs || 'missing'}`)
      else if (m.phase === 'idle' && m.note) say(`no microphone: ${m.noteCause || 'refused'}`)
      else if (m.phase === 'idle' && x.note) say('its card can\'t be shown')
      else if (!x.open) setTimeout(() => { if (!talkState().open) say('closed') }, 0) // (or about to say why)
    }
    off = [onTalk(look), onMic(look)]
    look()
  })
  done(code)
  if (/^on/.test(code) || !away) return
  clearTimeout(going)
  const was = talkState().phase
  going = setTimeout(() => { const x = talkState(); if (x.open && !x.conv && x.phase === was && micState().phase === 'idle' && !x.answer) endTalk() }, FAILED_MS)
}
