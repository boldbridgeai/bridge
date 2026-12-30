// The Talk card's own small state, in the window with the conversation (TalkCard draws it there, and tells the card over
// other apps).
//   away    what's going on was asked for from another app: its card stays over that one till it's closed
//   pinned  it stays open; off, it's one line that opens as you point at it, as the meetings card is (kept here)
//   beside  the meetings card's place on the screen, for this one in the window to keep clear of ({ x, y, width, height })
// (Minimize is talk.js's small: this conversation's, no longer.)
import { useSyncExternalStore } from 'react'
import { talkState, talkTap, foldTalk, endTalk, stopSends, talkSend, stayTalking, muteTalk, stopVoice, sayAgain, micAgain, keepCard, getVoice, plainVoice } from './talk.js'
import { keyStatus } from './key.js'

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
  else if (what === 'small' || what === 'whole') foldTalk(what === 'small')
  else if (what === 'pin' || what === 'unpin') pinCard(what === 'pin')
  else if (what === 'keep') keepCard()
  else if (what === 'key') keyStatus('retry')
  else return false
  return true
}
