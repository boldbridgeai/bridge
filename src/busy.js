// What an update would lose in this window, for the desktop app to update by itself only while
// nothing would be (desktop/main.js asks each of its windows, through preload.js; one that doesn't
// answer counts as busy). Each part of the page holding something unsaved says so while it does
// (useBusy): Studio's document, a file being edited, a message being typed in a chat, a whiteboard.
// A dictation listening and a video or sound playing count too. The names are shared/autoupdate.js
// HELD.
import { useEffect } from 'react'
import { active as dictating } from './dictation/controller.js'

const held = new Map() // a token for each part saying it -> what it holds
// Said from outside a component, until what's given back is called.
export function holdBusy(what) {
  const k = {}
  held.set(k, what)
  return () => { held.delete(k) }
}
// Asks before the window closes, while there's something closing it would lose: words() says what, or
// null. The desktop app's windows can't ask (they'd just not close): there, it's said, and closed or
// quit again within a minute, it goes.
export function holdWindow(words) {
  let mayGo = 0
  window.addEventListener('beforeunload', (e) => {
    const say = Date.now() < mayGo ? null : words()
    if (!say) return
    e.preventDefault(); e.returnValue = ''
    if (window.bridgeApp) setTimeout(() => { window.alert(say); mayGo = Date.now() + 60_000 }, 0)
  })
}
export function useBusy(what, on) {
  useEffect(() => {
    if (!on) return
    const k = {}
    held.set(k, what)
    return () => { held.delete(k) }
  }, [what, on])
}

export function busyNow() {
  const out = new Set(held.values())
  if (dictating()) out.add('dictating')
  if ([...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.ended)) out.add('playing')
  return [...out]
}

// Answers the desktop app from now on (src/main.jsx, as the window opens).
export const answerBusy = () => { try { window.bridgeApp?.answerBusy?.(busyNow) } catch { /* not the desktop app */ } }
