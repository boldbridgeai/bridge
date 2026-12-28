// What the one card's parts ask for while it's open, and answer with (window.jsx, Phone.jsx). Nothing
// here runs while it's closed: the card isn't mounted then.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { answerIt, replyIt, againIt, answerWhy } from '../components/NeedsYou.jsx'
import { sentTo } from '../sendbox.js'
import { t } from '../i18n/index.js'
import { uidOf, nowOf } from './cardof.js'

// Asked as the card opens and every ms while it's open; the last answer kept through one that fails.
// (Not api.js usePoll, which starts with what it last had: hours old, in a window kept ready.)
export function useLive(path, ms, on = true) {
  const [data, setData] = useState(null)
  const load = useCallback(() => (path ? api(path).then(setData, () => {}) : null), [path])
  useEffect(() => {
    if (!on || !path) return undefined
    load()
    const id = ms ? setInterval(() => { if (!document.hidden) load() }, ms) : null
    return () => clearInterval(id)
  }, [load, path, ms, on])
  return [data, load]
}

// Answers, by the inbox's own routes: what's on its way (said in the item's place), what was taken
// (off the card at once), and why one wasn't.
export function useAnswers({ refresh, onNote }) {
  const [on, setOn] = useState({}) // uid -> { sending } or { said }
  const [gone, setGone] = useState(() => new Set())
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const put = (uid, v) => { if (live.current) setOn((x) => ({ ...x, [uid]: v })) }
  const run = async (it, sending, fn, done) => {
    const uid = uidOf(it)
    put(uid, { sending })
    try {
      const r = await fn()
      if (r && r.ok === false) { put(uid, { said: answerWhy(r, it.device || t('your computer')) }); return }
      if (live.current) setGone((g) => new Set(g).add(nowOf(it)))
      put(uid, null)
      done?.(r)
    } catch (e) { put(uid, { said: answerWhy(e, it.device || t('your computer')) }) }
    refresh?.()
  }
  return {
    gone,
    dress: (items) => items.map((i) => (on[i.uid] ? { ...i, ...on[i.uid] } : i)),
    answer: (it, o) => run(it, o.title, () => answerIt(it, o)),
    reply: (it, text) => run(it, t('Sending…'), () => replyIt(it, text), (r) => onNote?.({ text: sentTo(r, it.agent?.title || t('the agent')) })),
    again: (it) => run(it, t('Trying…'), () => againIt(it)),
  }
}
