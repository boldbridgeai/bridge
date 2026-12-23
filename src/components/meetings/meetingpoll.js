// A meeting, looked at every second and a half while it records (its page) or every few seconds (its
// floating card): as api.js usePoll does it, except that its transcript and pictures come whole the
// first time and then as what changed since the ones this page has (server/meetings.js get, with
// shared/listdelta.js), so an hour's meeting isn't sent whole each time. The lines and pictures that
// didn't change stay the same objects, so what shows them isn't drawn again (Meetings.jsx Line).
// Views of the same meeting in a window share one look and its answer; one that opens again starts
// from the last answer. refetch(`/meetings/${id}`) and a change in Settings look again at once.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { apply as applyList } from '../../../shared/listdelta.js'

const kept = new Map() // id -> { data, at, lists: { transcript: { tag, list }, captures: { tag, list } } }
const asking = new Map() // id -> Promise
const LISTS = [['transcript', 'txTag', 'txDelta'], ['captures', 'capTag', 'capDelta']]

async function look(id) {
  const had = kept.get(id)?.lists || {}
  const asked = Date.now()
  const path = `/meetings/${encodeURIComponent(id)}`
  const data = await api(`${path}?tx=${encodeURIComponent(had.transcript?.tag || '')}&cx=${encodeURIComponent(had.captures?.tag || '')}`)
  data.askedAt = asked // (what's older than a save isn't news: notesaver.js)
  const lists = {}
  for (const [name, tag, delta] of LISTS) {
    const d = data[delta]
    if (d) {
      // Against a version this page no longer has (another view's, a moment ago): asked again whole.
      if (had[name]?.tag !== d.from) { kept.delete(id); return look(id) }
      data[name] = d.d === 0 && d.k === had[name].list.length && !d.add.length ? had[name].list : applyList(had[name].list, d)
      delete data[delta]
    }
    if (data[tag] && Array.isArray(data[name])) lists[name] = { tag: data[tag], list: data[name] }
    delete data[tag]
  }
  kept.set(id, { data, at: Date.now(), lists })
  return data
}
// One look at a time for each meeting, and an answer from the last 1.5 s for a view that asks
// without needing a new one (as api.js sharedGet).
function shared(id, force) {
  const hit = kept.get(id)
  if (!force && hit && Date.now() - hit.at < 1500) return Promise.resolve(hit.data)
  if (!force && asking.has(id)) return asking.get(id)
  const p = look(id).finally(() => { if (asking.get(id) === p) asking.delete(id) })
  asking.set(id, p)
  return p
}

// { data, error, errorCode, stale, refresh } for meeting id, every ms while the page shows. As
// usePoll: the last answer stays while another meeting's comes (stale), and with no id, nothing is
// asked.
export function useMeeting(id, ms) {
  const [state, setState] = useState(() => ({ data: (id && kept.get(id)?.data) || null, of: id, error: null, errorCode: null }))
  const idRef = useRef(id)
  idRef.current = id
  const load = useCallback(async (force = false) => {
    const asked = idRef.current
    if (!asked) return
    try {
      const data = await shared(asked, force)
      if (asked === idRef.current) setState({ data, of: asked, error: null, errorCode: null })
    } catch (e) {
      if (asked === idRef.current) setState((s) => ({ ...s, error: e.message, errorCode: e.code || null }))
    }
  }, [])
  const refresh = useCallback(() => load(true), [load])
  useEffect(() => {
    if (!id) return
    const hit = kept.get(id)?.data
    if (hit) setState((s) => (s.of === id ? s : { data: hit, of: id, error: null, errorCode: null }))
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, ms)
    const onVis = () => { if (!document.hidden) load() }
    const again = () => load(true)
    const onRefetch = (e) => { if (e.detail === `/meetings/${encodeURIComponent(id)}` || e.detail === `/meetings/${id}`) again() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('bridge-settings', again)
    window.addEventListener('bridge-refetch', onRefetch)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('bridge-settings', again); window.removeEventListener('bridge-refetch', onRefetch) }
  }, [id, ms, load])
  return { data: state.data, error: state.error, errorCode: state.errorCode, stale: !!state.data && state.of !== id, refresh }
}
