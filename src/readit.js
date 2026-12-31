// Finished work read: an agent that's Done, its chat or terminal in front in a window you can see for
// a couple of seconds with someone there, isn't Done any more, here and everywhere it's listed
// (server: POST /agents/:pane/focus). Someone there: the page was touched, typed in, scrolled or
// brought to the front in the last two minutes, so what finishes while you're away stays Done till
// you're back. Not one that stopped at a usage limit: that still needs you. Nor one that what it
// started is still at work for: it isn't finished yet (shared/standing.js).
import { useEffect } from 'react'
import { api } from './api.js'
import { standing } from '../shared/standing.js'

const READ_MS = 2000
const THERE_MS = 120_000
let there = Date.now()
const back = new Set()
const active = () => { const was = there; there = Date.now(); if (there - was > 1000) for (const fn of back) fn() }
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'focus']) window.addEventListener(ev, active, { capture: true, passive: true })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) active() })
}

export function useRead(agent, front) {
  const { paneId, seq } = agent || {}
  const on = !!paneId && front && standing(agent) === 'done'
  useEffect(() => {
    if (!on) return undefined
    let tm = null
    const look = () => {
      if (tm || document.hidden || Date.now() - there > THERE_MS) return
      tm = setTimeout(() => {
        tm = null
        if (document.hidden) return
        // (Not reached: tried again as you go on; it only stays marked meanwhile.)
        api(`/agents/${encodeURIComponent(paneId)}/focus`, { method: 'POST' }).then(stop, () => {})
      }, READ_MS)
    }
    const stop = () => { back.delete(look); document.removeEventListener('visibilitychange', look); clearTimeout(tm) }
    back.add(look)
    document.addEventListener('visibilitychange', look)
    look()
    return stop
  }, [on, paneId, seq])
}
