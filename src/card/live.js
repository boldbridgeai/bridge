// What the one card's parts ask for while it's open, and answer with (window.jsx, Phone.jsx). Nothing
// here runs while it's closed: the card isn't mounted then.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { answerIt, replyIt, againIt, answerWhy } from '../components/NeedsYou.jsx'
import { movedOn, goneWhy, asksNow, askAt, lookAgain } from '../needs.js'
import { sentTo } from '../sendbox.js'
import { t } from '../i18n/index.js'
import { uidOf, nowOf } from './cardof.js'

// Asked as the card opens and every ms while it's open; the last answer kept through one that fails,
// and how many have failed since (cardof.js LOST). Returns [data, load, failed].
// (Not api.js usePoll, which starts with what it last had: hours old, in a window kept ready.)
export function useLive(path, ms, on = true) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(0)
  const load = useCallback(() => (path ? api(path).then((d) => { setData(d); setFailed(0) }, () => setFailed((n) => n + 1)) : null), [path])
  useEffect(() => {
    if (!on || !path) return undefined
    load()
    const id = ms ? setInterval(() => { if (!document.hidden) load() }, ms) : null
    return () => clearInterval(id)
  }, [load, path, ms, on])
  return [data, load, failed]
}

// Answers, by the inbox's own routes: what's on its way (said in the item's place), what was taken
// (off the card at once), and why one wasn't: with that agent, whatever it asks by then. One that isn't
// taken once the card has closed (a computer far away takes a while to say) is told at once by whoever
// has the card (onLost), and there the next time the card opens.
// One given to what isn't asked any more (answered somewhere else meanwhile) is nobody's mistake: that's off
// the card too, its place saying so for a moment (told: Card.jsx useHeld), and the computer it's on is asked
// again at once for what it asks now, which says for a while why it's there (note, but for the same question: was).
const LATE = new Map() // agent -> { said } or { was, note }
const NOTE_MS = 15_000
const agentOf = (it) => `${it.machine || 'here'}|${it.paneId}`
export function useAnswers({ refresh, onNote, onLost }) {
  const [on, setOn] = useState(() => { const was = Object.fromEntries([...LATE].map(([k, o]) => [k, o.note ? { ...o, note: Date.now() + NOTE_MS } : o])); LATE.clear(); return was }) // uid -> { sending }, agent -> { said } or { was, note }
  const [gone, setGone] = useState(() => new Set())
  const [told, setTold] = useState({}) // uid -> why its answer went nowhere, in its place
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const lost = useRef(null)
  lost.current = onLost
  const put = (more) => { if (live.current) setOn((x) => ({ ...x, ...more })) }
  const refused = (it, r) => {
    if (movedOn(r)) {
      const note = { was: uidOf(it), note: Date.now() + NOTE_MS }
      if (!live.current) { LATE.set(agentOf(it), note); lost.current?.(it, goneWhy(r), true); return }
      setGone((g) => new Set(g).add(nowOf(it)))
      setTold((x) => ({ ...x, [uidOf(it)]: goneWhy(r) }))
      put({ [uidOf(it)]: null, [agentOf(it)]: note })
      return
    }
    const said = answerWhy(r, it.device || t('your computer'))
    if (live.current) { put({ [uidOf(it)]: null, [agentOf(it)]: { said } }); return }
    LATE.set(agentOf(it), { said })
    lost.current?.(it, said, false)
  }
  const run = async (it, sending, fn, done) => {
    const uid = uidOf(it)
    let moved = false
    setTold((x) => ({ ...x, [uid]: null }))
    put({ [uid]: { sending }, [agentOf(it)]: null })
    try {
      const r = await fn()
      if (r && r.ok === false) { moved = movedOn(r); refused(it, r) } else {
        if (live.current) setGone((g) => new Set(g).add(nowOf(it)))
        put({ [uid]: null })
        done?.(r)
      }
    } catch (e) { refused(it, e) }
    if (!live.current) return
    if (!moved) { refresh?.(askAt(it.machine)); return }
    // (Still asked after all, as its computer says now: it's back, to be answered.)
    await lookAgain(refresh, it.machine)
    if (live.current) setGone((g) => { const n = new Set(g); n.delete(nowOf(it)); return n })
  }
  return {
    gone, told,
    dress: (items) => items.map((i) => { const o = on[i.uid] || on[agentOf(i)]; return o ? { ...i, ...o, note: o.note > Date.now() && o.was !== i.uid ? asksNow() : null } : i }),
    answer: (it, o) => run(it, o.title, () => answerIt(it, o)),
    reply: (it, text) => run(it, t('Sending…'), () => replyIt(it, text), (r) => onNote?.({ text: sentTo(r, it.agent?.title || t('the agent')) })),
    again: (it) => run(it, t('Trying…'), () => againIt(it)),
  }
}
