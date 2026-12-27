// ⌘K's meetings, to-dos and dictations (Palette.jsx), from the computer this window shows: each by its
// name, then by what was said or written in it (GET /api/find/mine, server/findmine.js). Asked a
// moment after the last letter, never waited for: what's on the list already stays, an answer to a
// search that has moved on is dropped, and until the new one comes the last one's rows show only
// while they still match what's typed.
import { useEffect, useMemo, useState } from 'react'
import { api, cloudOnly } from './api.js'
import { parse, hasAll } from '../shared/findwords.js'
import { t } from './i18n/index.js'

const PAUSE = 240
const NONE = { term: null, meetings: [], todos: [], dictations: [], note: null }
const rows = (v) => (Array.isArray(v) ? v.slice(0, 20).filter((x) => x && typeof x === 'object') : [])

// { words (as they're compared), asking, meetings, todos, dictations, note (what couldn't be looked at) }.
export function useMine(q) {
  const want = useMemo(() => parse(q), [q])
  const term = !cloudOnly && want.words.length ? want.q : null
  const [got, setGot] = useState(NONE)
  useEffect(() => {
    if (term == null) { setGot(NONE); return undefined }
    const ctl = new AbortController()
    const set = (x) => { if (!ctl.signal.aborted) setGot({ ...NONE, term, ...x }) }
    const wait = setTimeout(() => {
      api(`/find/mine?q=${encodeURIComponent(term)}`, { signal: ctl.signal }).then(
        (d) => set({ meetings: rows(d?.meetings), todos: rows(d?.todos), dictations: rows(d?.dictations), note: d?.failed?.length ? t("Some of your meetings, to-dos and dictations couldn't be searched: {why}", { why: d.failed[0].why }) : null }),
        // (Another of your computers, on a Bridge AI from before this.)
        (e) => set({ note: e.status === 404 ? t('Update Bridge AI on that computer to search its meetings, to-dos and dictations.') : t("Your meetings, to-dos and dictations couldn't be searched: {why}", { why: e.message }) }))
    }, PAUSE)
    return () => { clearTimeout(wait); ctl.abort() }
  }, [term])
  const now = got.term === term
  const still = (...text) => now || hasAll(text.join('\n'), want.words)
  return {
    words: want.words, asking: term != null && !now, note: now ? got.note : null,
    meetings: term == null ? [] : got.meetings.filter((m) => still(m.title, m.snippet || '')),
    todos: term == null ? [] : got.todos.filter((x) => still(x.text)),
    dictations: term == null ? [] : got.dictations.filter((x) => still(x.text)),
  }
}
