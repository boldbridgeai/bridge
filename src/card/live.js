// What the one card's parts ask for while it's open, and answer with (window.jsx, Phone.jsx). Nothing
// here runs while it's closed: the card isn't mounted then.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { answerIt, replyIt, againIt, answerWhy } from '../components/NeedsYou.jsx'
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
const LATE = new Map() // agent -> { said }
const agentOf = (it) => `${it.machine || 'here'}|${it.paneId}`
export function useAnswers({ refresh, onNote, onLost }) {
  const [on, setOn] = useState(() => { const was = Object.fromEntries(LATE); LATE.clear(); return was }) // uid -> { sending }, agent -> { said }
  const [gone, setGone] = useState(() => new Set())
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const lost = useRef(null)
  lost.current = onLost
  const put = (more) => { if (live.current) setOn((x) => ({ ...x, ...more })) }
  const refused = (it, r) => {
    const said = answerWhy(r, it.device || t('your computer'))
    if (live.current) { put({ [uidOf(it)]: null, [agentOf(it)]: { said } }); return }
    LATE.set(agentOf(it), { said })
    lost.current?.(it, said)
  }
  const run = async (it, sending, fn, done) => {
    const uid = uidOf(it)
    put({ [uid]: { sending }, [agentOf(it)]: null })
    try {
      const r = await fn()
      if (r && r.ok === false) { refused(it, r); return }
      if (live.current) setGone((g) => new Set(g).add(nowOf(it)))
      put({ [uid]: null })
      done?.(r)
    } catch (e) { refused(it, e) }
    if (live.current) refresh?.()
  }
  return {
    gone,
    dress: (items) => items.map((i) => { const o = on[i.uid] || on[agentOf(i)]; return o ? { ...i, ...o } : i }),
    answer: (it, o) => run(it, o.title, () => answerIt(it, o)),
    reply: (it, text) => run(it, t('Sending…'), () => replyIt(it, text), (r) => onNote?.({ text: sentTo(r, it.agent?.title || t('the agent')) })),
    again: (it) => run(it, t('Trying…'), () => againIt(it)),
  }
}
