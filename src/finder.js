// Finding a thread by what it was about, on every computer of yours (GET /api/find on each: server/
// find.js), for ⌘K (Palette.jsx) and History. This page asks each computer itself, the one it comes
// from and those linked to it (/m/<id>/), all at once, and shows each one's answer as it comes; one
// that's offline, turns this device away or takes longer than WAIT is said, never waited for. One with a Bridge
// AI from before /api/find is asked what it has: /api/search and /api/archive.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, apiOn, apart, cloudOnly, hostApi, machineId } from './api.js'
import { useMachines } from './components/Machines.jsx'
import { t } from './i18n/index.js'
import { parse, hasAll, inWhen, marks, sentence } from '../shared/findwords.js'
import { cleanAnswer, cleanText, ARCHIVE_ID, PANE_ID, SESSION_ID } from '../shared/findclean.js'

const WAIT = 4000
const WAIT_ALL = 35000

// The computers to ask: [{ id (null: the one this page comes from), name, why (it can't be asked) }].
// A window showing another computer at its own address reaches that one alone (server/machinepages.js).
export function targetsOf(data) {
  if (cloudOnly) return [{ id: null, name: '' }]
  const here = { id: null, name: data?.here?.name || '' }
  // (The demo's other computers are made up, with nobody there to ask.)
  if (import.meta.env.MODE === 'demo') return [here]
  const others = (data?.machines || []).filter((m) => m.state === 'linked').map((m) => ({ id: m.id, name: m.name, why: m.notLetIn ? 'notLetIn' : !m.online ? 'offline' : null }))
  if (!(machineId && apart)) return [here, ...others]
  const mine = others.find((m) => m.id === machineId) || { id: machineId, name: '' }
  return [{ ...mine, why: null }, ...[here, ...others].filter((m) => m.id !== machineId && m.name).map((m) => ({ ...m, why: 'window' }))]
}
// (What another computer says went wrong is its words, too: a line of them.)
const ask = (id, path, opts) => (id ? apiOn(encodeURIComponent(id), path, opts).catch((e) => { try { e.message = cleanText(e.message, 300) || '' } catch { /* as it is */ } throw e }) : cloudOnly ? api(path, opts) : hostApi(path, opts))
const rowsOf = (v) => (Array.isArray(v) ? v.slice(0, 500).filter((x) => x && typeof x === 'object') : [])

// What an older Bridge AI finds, as /api/find says it.
async function askOlder(m, q, words, opts) {
  const [found, kept] = await Promise.all([words.length ? ask(m.id, `/search?q=${encodeURIComponent(q)}`, opts) : { results: [] }, ask(m.id, '/archive', opts)])
  const out = new Map()
  for (const x of rowsOf(kept?.items)) {
    const name = x.label || null
    if (words.length && !hasAll([name, x.workspace, x.cwd].join('\n'), words)) continue
    out.set(x.sessionId, { ...x, archiveId: x.id, state: x.paneId ? 'open' : 'closed', name, last: Date.parse(x.closedAt) || null, said: x.preview || null, why: words.length ? { where: hasAll(name, words) ? 'name' : 'place', text: name, marks: marks(name, words) } : null })
  }
  for (const r of rowsOf(found?.results)) {
    if (out.has(r.sessionId)) continue
    const h = r.hits?.[0]
    const said = cleanText(h?.text, 20000)
    const s = said && (sentence(said, words) || { text: said, marks: [] })
    out.set(r.sessionId || r.paneId, { ...r, state: r.paneId ? 'open' : 'closed', name: r.label || r.title || null, last: typeof r.last === 'number' ? r.last : Date.parse(r.last) || null, why: s ? { where: 'said', role: h.role, text: s.text, marks: s.marks } : null })
  }
  return { results: [...out.values()], partial: cloudOnly ? [] : [{ code: words.length ? 'older' : 'olderRecent' }] }
}
async function askOne(m, { q, words, names, all, limit, signal }) {
  const opts = { signal }
  const params = new URLSearchParams({ q, limit: String(limit), ...(names ? { names: '1' } : {}), ...(all ? { all: '1' } : {}) })
  try {
    const d = await ask(m.id, `/find?${params}`, opts)
    if (d?.find) return cleanAnswer(d)
  } catch (e) { if (e.status !== 404 && e.status !== 501) throw e }
  return names ? { results: [], partial: [] } : cleanAnswer(await askOlder(m, q, words, opts))
}

const RANK = { name: 4, place: 3, first: 2, said: 1 }
const keyOf = (id, r) => `${id || ''}:${r.sessionId ? `${r.kind}:${r.sessionId}` : r.paneId}`
const cantAsk = (m) => (m.why === 'window' ? t('{name} not searched: this window shows another computer.', { name: m.name })
  : m.why === 'notLetIn' ? t('{name} doesn\'t let this device in: not searched.', { name: m.name })
  : t('{name} is offline: not searched.', { name: m.name }))
// What a computer said it couldn't look at, in words. many: name the computer.
function partialSaid(m, p, many) {
  const name = m.name || t('This computer')
  const said = p.code === 'time' ? (p.all ? t('Looked through {n} of {of} conversations, the latest first, then stopped.', { n: p.looked, of: p.of }) : t('Looked through the latest {n} of {of} conversations.', { n: p.looked, of: p.of }))
    : p.code === 'unread' ? (p.n === 1 ? t('1 conversation couldn\'t be read.') : t('{n} conversations couldn\'t be read.', { n: p.n }))
    : p.code === 'cut' ? t('Of very long conversations, only the end was read.')
    : p.code === 'namesOnly' ? t('{agents}: found by name only, as Bridge AI can\'t read what they said.', { agents: p.kinds.join(', ') })
    : p.code === 'agyOnly' ? t('Antigravity CLI: only conversations of agents open or closed in Bridge AI are looked at, as its logs don\'t say which folder the others ran in.')
    : p.code === 'older' ? t('It has an older Bridge AI, which finds only those exact words, in Claude Code\'s and Codex\'s conversations.')
    : p.code === 'olderRecent' ? t('It has an older Bridge AI, which lists only the agents closed there.')
    : null
  return said && (many ? `${name}: ${said}` : said)
}

// q: what's typed (nothing: the latest threads, when `recent`). Gives { words, results (each with
// machine, device and key), asking (names still being asked), notes ([{ text, more }]: what wasn't
// looked at, and whether looking longer would), more() (look through the rest), hold() (whoever reads
// is moving through the list: what's there stays where it is, and what comes goes below), many }.
export function useFinder(q, { recent = false, quick = false, limit = 30, ms = 15000 } = {}) {
  const { data } = useMachines(ms, !cloudOnly)
  const targets = useMemo(() => targetsOf(data), [data])
  const want = useMemo(() => parse(q), [q])
  const term = want.words.length ? want.q : recent && !want.q ? '' : null
  const [round, setRound] = useState(0) // asked again (more(), refresh())
  const [state, setState] = useState({ term: null, got: {}, order: null })
  const run = useRef(null)
  const deep = useRef(false)
  useEffect(() => { deep.current = false }, [term])
  // A new search: the last one's requests end, and its answers are let go.
  useEffect(() => {
    const ctl = new AbortController()
    const me = { ctl, asked: new Set(), all: deep.current }
    run.current = me
    setState((s) => ({ term, got: s.term === term ? s.got : {}, order: s.term === term ? s.order : null }))
    return () => { ctl.abort(); if (run.current === me) run.current = null }
  }, [term, round])
  const reach = targets.map((m) => `${m.id || ''}=${m.why || ''}`).join()
  useEffect(() => {
    const me = run.current
    if (!me || term == null) return undefined
    const set = (id, x) => { if (run.current === me) setState((s) => ({ ...s, got: { ...s.got, [id || '']: { ...s.got[id || ''], ...x } } })) }
    const go = (m) => {
      me.asked.add(m.id)
      set(m.id, { busy: true, error: null })
      const one = async (names) => {
        const ctl = new AbortController()
        const stop = () => ctl.abort()
        me.ctl.signal.addEventListener('abort', stop, { once: true })
        let late = false
        const timer = setTimeout(() => { late = true; stop() }, me.all ? WAIT_ALL : m.id ? WAIT : WAIT * 2)
        try { return await askOne(m, { q: want.q, words: want.words, names, all: me.all, limit, signal: ctl.signal }) } catch (e) { throw late ? Object.assign(new Error('late'), { late: true }) : e } finally { clearTimeout(timer); me.ctl.signal.removeEventListener('abort', stop) }
      }
      // Names at once, then what was said (⌘K: closed agents come first).
      let whole = false
      if (quick && want.words.length && !me.all) one(true).then((d) => { if (!whole) set(m.id, { results: d.results }) }, () => {})
      one(false).then((d) => { whole = true; set(m.id, { busy: false, results: d.results, partial: d.partial || [], total: d.total }) }, (e) => {
        whole = true
        if (!me.ctl.signal.aborted) set(m.id, { busy: false, error: e.late ? 'late' : e.code === 'notLetIn' ? 'notLetIn' : e.message })
      })
    }
    // A moment after the last letter, so not every letter is asked for.
    const wait = setTimeout(() => { for (const m of targets) if (!m.why && !me.asked.has(m.id)) go(m) }, term && !me.asked.size ? 220 : 0)
    return () => clearTimeout(wait)
  }, [term, round, reach]) // eslint-disable-line react-hooks/exhaustive-deps

  const many = targets.length > 1
  const got = state.term === term && term != null ? state.got : {}
  const sorted = []
  for (const m of targets) for (const r of got[m.id || '']?.results || []) sorted.push({ ...r, machine: m.id, device: m.name, key: keyOf(m.id, r) })
  const w = (r) => (want.words.length ? RANK[r.why?.where] || 0 : 0)
  sorted.sort((a, b) => w(b) - w(a) || inWhen(want.when, b.last) - inWhen(want.when, a.last) || (b.last || 0) - (a.last || 0))
  const by = new Map(sorted.map((r) => [r.key, r]))
  const held = (state.order || []).filter((k) => by.has(k))
  const results = state.order ? [...held.map((k) => by.get(k)), ...sorted.filter((r) => !held.includes(r.key))] : [...by.values()]
  const shown = useRef([])
  shown.current = results.map((r) => r.key)
  const notes = []
  if (term != null) for (const m of targets) {
    const g = got[m.id || '']
    if (m.why) notes.push({ key: `${m.id || ''}:why`, text: cantAsk(m) })
    else if (g?.error === 'late') notes.push({ key: `${m.id || ''}:late`, text: t('{name} took too long to answer: not searched.', { name: m.name || t('This computer') }), more: true })
    else if (g?.error === 'notLetIn') notes.push({ key: `${m.id || ''}:in`, text: cantAsk({ ...m, why: 'notLetIn' }) })
    else if (g?.error) notes.push({ key: `${m.id || ''}:err`, text: t('{name} couldn\'t be searched: {why}', { name: m.name || t('This computer'), why: g.error }) })
    else if (!g?.busy) for (const p of g?.partial || []) { const text = partialSaid(m, p, many); if (text) notes.push({ key: `${m.id || ''}:${p.code}`, text, more: p.code === 'time' && !p.all }) }
  }
  const asking = term == null ? [] : targets.filter((m) => !m.why && got[m.id || '']?.busy !== false).map((m) => m.name || t('This computer'))
  const more = useCallback(() => { deep.current = true; setRound((n) => n + 1) }, [])
  const refresh = useCallback(() => setRound((n) => n + 1), [])
  const hold = useCallback(() => setState((s) => (s.order || !shown.current.length ? s : { ...s, order: shown.current })), [])
  return { words: want.words, term, results, asking, notes, more, refresh, hold, many, machines: data }
}

// Opens a thread where it is: an open one there; a closed one resumed there first, on its own
// computer, in its conversation. openOn(machine, paneId, { device, title, kind }), as App.jsx has it.
// carry(from, to): what was typed in its box goes with it, on the computer this page shows.
export async function openThread(r, { openOn, carry }) {
  const say = { device: r.device, title: r.name || r.kindLabel, kind: r.kind }
  if (r.paneId) return openOn(r.machine, r.paneId, say)
  if (r.cant) throw new Error(cantResume(r))
  if (!SESSION_ID.test(r.sessionId || '')) throw new Error(t('That conversation can\'t be resumed'))
  const out = await ask(r.machine, '/sessions/resume', { method: 'POST', body: { kind: r.kind, sessionId: r.sessionId, cwd: r.fullCwd || r.cwd, label: r.name, workspace: r.workspace } })
  if (!PANE_ID.test(out?.paneId || '')) throw new Error(t('{name} didn\'t say where it was opened.', { name: r.device || t('This computer') }))
  if ((r.machine || null) === (machineId || null)) carry?.(r.oldPaneId, out.paneId)
  // (On another computer, a moment for it to be listed; here it opens as soon as it is, App.jsx openAgent.)
  if (!out.already && (r.machine || null) !== (machineId || null)) await new Promise((ok) => setTimeout(ok, 1200))
  return openOn(r.machine, out.paneId, say)
}
export const cantResume = (r) => (r.cant === 'folder' ? t('Its log doesn\'t say which folder it ran in, so it can\'t be resumed from here.') : t('{agent} can\'t resume a conversation, so it can only be read about here.', { agent: r.kindLabel || t('Agent') }))
// Off the list of closed agents, on its own computer (its conversation stays). Its id is that computer's
// word: only one of the shape archive.js gives, so it can't name another route.
export const askAt = (machine, path, body) => ask(machine, path, { method: 'POST', body })
export async function forgetThread(r) {
  if (!ARCHIVE_ID.test(r.archiveId || '')) throw new Error(t('It couldn\'t be taken off the list.'))
  return ask(r.machine, `/archive/${encodeURIComponent(r.archiveId)}`, { method: 'DELETE' })
}
