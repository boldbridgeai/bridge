import { useEffect, useMemo, useRef, useState } from 'react'
import Icon, { StatusDot } from './Icon.jsx'
import { tildePath } from './Rail.jsx'
import { api, cloudOnly, usePoll, onThisComputer, machineId } from '../api.js'
import { t, locale } from '../i18n/index.js'
import { findable, placeOf } from './settings/search.js'
import { loadManual, findIn } from './manualData.js'
import { useTools, selection, toolsFor, asksFor, openTool, openAsk, atOnce, groupName, filesLabel, fits } from './tools/toolsapi.js'
import { TOOLS } from '../tools.js'
import { copyText } from '../copy.js'
import { add as countUse } from '../counts.js'
import { screenActions } from '../screenActions.js'
import { useFinder, openThread, cantResume, targetsOf } from '../finder.js'
import { useMine } from '../mine.js'
import { agentName } from '../agentTitle.js'
import { FoundWhy, FinderNotes, Marked, placeOfThread, ago } from './FoundThread.jsx'
import { openMeeting } from './meetings/recording.jsx'
import { meetingsAt } from './memory/open.js'
import { openDictations } from './dictations/shared.jsx'
import { carryDraft } from './Composer.jsx'
import { parse, hasAll, marks } from '../../shared/findwords.js'
import './filemap.css'

const extBadge = (name, ext) => {
  const e = String(ext || (name || '').split('.').pop() || '').replace(/^\./, '').toUpperCase()
  return e ? e.slice(0, 4) : 'FILE'
}

// The day of a meeting, with its year once that isn't this one.
const dayOf = (at) => { const d = new Date(at); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) : '' }
// A chief of staff's thread other than Main goes by its topic.
const chiefName = (a) => (a.thread && !a.thread.main ? `${t('Chief of Staff')} · ${a.title}` : t('Chief of Staff'))

// ⌘K: jump to any agent or tab, run a routine, open a file in the current agent's
// folder, run an action, or open one setting (Settings opens at it, Advanced too: search.js), or
// the parts of Bridge AI's manual that answer what's typed (Help opens at the one picked).
// And Bridge AI's tools (src/tools.js), as Raycast finds commands: with files picked in Studio or
// an agent's Files, the tools for them first, before anything's typed; typed, any tool or job by its
// name, what it's also called or its group ("pdf", "pictures"), with its icon and group. A tool that
// asks nothing runs at once on the files picked (its name said, no model), else its form opens; a
// job opens its form (with the folder picked in it), or Chief of Staff with it started.
// And Calculate and Convert (tools/Calculate.jsx): a sum, a unit, a date, a time somewhere else or a
// loan typed here is worked out as it's typed, on this device, and shown first, as a card; Return
// copies the answer, ⌘Return it with its working; its calculators by name open at their form. It
// needs nothing of the computer's, so it answers with Tools off, and on a phone with no computer.
// Agents on your other computers are listed with this one's, at once, from what's known of each here;
// then, as each computer answers (finder.js), the threads you closed and those found by what was said
// in them, below everything else. What comes late goes under what's there once you move through the
// list, and the row picked stays picked. A thread opens where it is; a closed one resumes there.
// Your meetings and to-dos by name are among the rest, and below, what was said in your meetings and
// dictations (mine.js), once the computer has looked, a moment after the last letter.
// Fuzzy, keyboard-first; full screen on the phone, with a Close button.
function score(q, text) {
  if (!q) return 1
  const t = text.toLowerCase()
  const i = t.indexOf(q)
  if (i >= 0) return 100 - Math.min(i, 40) / 2 + (i === 0 || /[\s/_\-›.]/.test(t[i - 1]) ? 20 : 0)
  // Every word of the query appears somewhere ("ops refresh")
  const words = q.split(/\s+/).filter(Boolean)
  if (words.length > 1 && words.every((w) => t.includes(w))) return 60
  // The words of it that tell which one, accents aside ("the invoices thread", "café").
  const telling = parse(q).words
  if (telling.length && hasAll(text, telling)) return 60
  // Loose letters-in-order match, only when they sit close together
  let pos = 0
  let gaps = 0
  for (const ch of q) {
    const j = t.indexOf(ch, pos)
    if (j < 0) return 0
    if (pos) gaps += j - pos
    pos = j + 1
  }
  return gaps <= q.length ? 30 - gaps : 0
}

export default function Palette({ fleet, activeId, screenId = activeId, onClose, onOpen, onOpenOn, onOpenFile, actions, initial = '' }) {
  const [q, setQ] = useState(initial)
  const [selId, setSelId] = useState(null) // the row picked, by its id (null: the first)
  const [routines, setRoutines] = useState([])
  const [files, setFiles] = useState([])
  const [mapFiles, setMapFiles] = useState([])
  const [flash, setFlash] = useState(null)
  const [man, setMan] = useState(null) // the manual, once something's typed (manualData.js)
  const [calc, setCalc] = useState(null) // Calculate and Convert, loaded as ⌘K opens
  const [ratesAt, setRatesAt] = useState(0) // when currency rates were got, here
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const opening = useRef(false)
  // Where the pointer was last seen over the list: the list appearing under a pointer that hasn't
  // moved (Safari says it moved) doesn't pick what's under it, so Enter is still the first one.
  const pointer = useRef(null)
  const pointed = (e, i) => { const was = pointer.current; pointer.current = [e.clientX, e.clientY]; if (was && (was[0] !== e.clientX || was[1] !== e.clientY)) { hold(); setSelId(items[i]?.id ?? null) } }
  const finder = useFinder(q, { quick: true, limit: 20 })
  const mineFound = useMine(q)
  const [order, setOrder] = useState(null) // the rows as they stood when you first moved: they stay so
  const cat = useTools()
  const [sel0] = useState(() => selection()) // the files picked when it opened
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  // Where file search looks: the open agent's folder, or the open shell tab's first pane.
  const active = (() => {
    const a = fleet?.agents?.find((x) => x.paneId === activeId)
    if (a) return { id: a.paneId, paneId: a.paneId, label: a.chief ? chiefName(a) : agentName(a) }
    const t = activeId?.startsWith('tab:') && fleet?.tabs?.find((x) => `tab:${x.tabId}` === activeId)
    const p = t && (t.panes.find((x) => !x.agent) || t.panes[0])
    return p ? { id: activeId, paneId: p.paneId, label: t.label } : null
  })()

  useEffect(() => { inputRef.current?.focus(); api('/routines').then((d) => setRoutines(d.routines || [])).catch(() => {}) }, [])
  useEffect(() => { if (q.trim().length >= 3 && !man) loadManual().then(setMan, () => {}) }, [q, man])
  useEffect(() => { import('./tools/Calculate.jsx').then(setCalc, () => {}) }, [])
  useEffect(() => {
    if (!active || q.length < 2) { setFiles([]); return }
    const t = setTimeout(() => api(`/agents/${encodeURIComponent(active.paneId)}/find?q=${encodeURIComponent(q)}`).then((d) => setFiles((d.files || []).slice(0, 6))).catch(() => setFiles([])), 120)
    return () => clearTimeout(t)
  }, [q, active?.paneId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const trimmed = q.trim()
    if (cloudOnly || trimmed.length < 2) { setMapFiles([]); return undefined }
    const id = setTimeout(() => {
      api(`/filemap/search?q=${encodeURIComponent(trimmed)}&limit=6`)
        .then((d) => setMapFiles(d?.configured ? (d.results || []) : []))
        .catch(() => setMapFiles([]))
    }, 120)
    return () => clearTimeout(id)
  }, [q])

  // The computers besides the one this window shows, with their agents; and this one's name, once there's another.
  const elsewhere = useMemo(() => {
    const d = finder.machines
    if (!d || cloudOnly) return []
    const by = new Map((d.machines || []).map((m) => [m.id, m]))
    return targetsOf(d).filter((m) => m.id && !m.why && m.id !== machineId).map((m) => ({ ...m, agents: Array.isArray(by.get(m.id)?.agents) ? by.get(m.id).agents : [] }))
  }, [finder.machines])
  const mine = !cloudOnly && finder.many ? (machineId ? finder.machines?.machines?.find((m) => m.id === machineId)?.name : finder.machines?.here?.name) || null : null

  const base = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const out = []
    // What's under the ⋯ of the screen in front (src/screenActions.js), first.
    // (Not waited for: what it does says how it went on its screen.)
    const here = screenActions(screenId)
    for (const a of here) out.push({ id: `x:${a.label}`, group: t('On This Screen'), label: a.label, icon: a.icon, text: `${a.label} ${a.keywords || ''}`, run: () => { a.run() } })
    // The chief of staff's Main thread is the Chief of Staff action; its other threads are agents here.
    const main = (fleet?.agents || []).find((a) => a.chief && a.thread?.main)
    for (const a of fleet?.agents || []) {
      if (a === main && actions.some((x) => x.id === 'a:mate')) continue
      const label = a.chief ? chiefName(a) : agentName(a)
      out.push({ id: a.paneId, group: t('Agents'), label, sub: [mine, `${a.workspace} › ${a.tab}`, tildePath(a.cwd)].filter(Boolean).join(' · '), status: a.status, text: `${label} ${a.title || ''} ${a.workspace} ${a.tab} ${a.cwd} ${a.worktree?.branch || ''} ${mine || ''}`, run: () => onOpen(a.paneId) })
    }
    // Your other computers', as this one last heard of them (only those that are on).
    for (const m of elsewhere) for (const a of m.agents) {
      const label = a.name || agentName(a)
      out.push({ id: `m:${m.id || ''}:${a.paneId}`, group: t('Agents'), label, sub: [m.name, [a.workspace, a.project].filter(Boolean).join(' › '), ago(a.doing?.at || a.statusSince)].filter(Boolean).join(' · '), status: a.status, text: `${label} ${a.title || ''} ${a.workspace || ''} ${a.project || ''} ${a.branch || ''} ${m.name}`, run: () => onOpenOn(m.id, a.paneId, { device: m.name, title: label, kind: a.kind }) })
    }
    for (const tab of fleet?.tabs || []) {
      if (!tab.panes.some((p) => !p.agent) || tab.panes.some((p) => p.agent)) continue
      const n = tab.panes.length
      out.push({ id: `tab:${tab.tabId}`, group: t('Shells'), label: tab.label || t('shell'), sub: `${tab.workspace} · ${n === 1 ? t('{n} pane', { n }) : t('{n} panes', { n })}`, icon: 'terminal', text: `${tab.label} ${tab.workspace} ${tab.panes.map((p) => p.cwd).join(' ')}`, run: () => onOpen(`tab:${tab.tabId}`) })
    }
    for (const r of routines) {
      // A scheduled one (Scheduled Routines): when it runs next, or why its last run didn't go.
      const when = r.when && (r.paused ? t('paused') : ['error', 'missed'].includes(r.state) ? r.note : r.next?.[0] ? t('next {time}', { time: new Date(r.next[0]).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }) : null)
      out.push({ id: `r:${r.id}`, group: t('Routines'), label: t('Run {name}', { name: r.name }), sub: `${r.command} · ${when || (r.state === 'ok' ? t('up to date') : r.note || r.state)}`, icon: 'play', text: `run routine ${r.name} ${r.command}`,
        run: async () => { await api(`/routines/${r.id}/run`, { method: 'POST' }).then((o) => { setFlash(t('{name} started', { name: r.name })); if (o.paneId) setTimeout(() => onOpen(o.paneId), 1200) }).catch((e) => setFlash(e.message)); return 'keep' } })
    }
    // (One that's on this screen's list already isn't offered twice.)
    for (const a of actions) if (!here.some((x) => x.label === a.label)) out.push({ ...a, group: t('Actions'), text: `${a.label} ${a.keywords || ''}` })
    // Settings, once something's typed: the best few.
    if (ql && !cloudOnly) {
      const found = findable(conf).map((x) => ({ id: `s:${x.id}`, group: t('Settings'), label: t(x.label), sub: t('Settings › {section}', { section: placeOf(x) }), icon: 'settings', text: `${t(x.label)} ${x.label} ${placeOf(x)} ${x.keywords}`,
        run: () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: x.id } })) }))
      out.push(...found.map((it) => ({ ...it, score: score(ql, it.text) })).filter((it) => it.score > 0).sort((a, b) => b.score - a.score).slice(0, 6))
    }
    // Tools: for the files picked, before anything's typed; any of them, and the jobs for Chief of
    // Staff, once something is.
    if (cat) {
      const here = !(fleet?.down) && !cloudOnly
      const fitting = sel0.length ? toolsFor(cat, sel0, { any: true }) : []
      const runIt = (x) => {
        if (x.link === 'transcribe') { openTool(x.id, [], 'palette'); return }
        // (Calculate and Convert opens with what's typed in its box.)
        if (x.id === 'calc' && calc) { calc.openCalc({ line: q.trim() }); return }
        const files = x.files !== 'none' && !sel0.some((f) => f.dir) && fits(x, sel0.map((f) => f.name), x) ? sel0 : []
        openTool(x.id, files, 'palette', { now: atOnce(x) && (files.length > 0 || x.files === 'none') })
      }
      const toolItem = (x, group, score) => ({ id: `t:${x.id}`, group, label: t(x.name), sub: `${groupName(cat, x.group)} · ${fitting.includes(x) ? filesLabel(sel0) : t(x.about)}`, icon: x.icon, text: `${t(x.name)} ${x.name} ${x.words || ''} ${groupName(cat, x.group)} tool`, ...(score ? { score } : {}), run: () => runIt(x) })
      if (!ql && fitting.length) out.push(...fitting.slice(0, 6).map((x, i) => toolItem(x, t('Tools for {what}', { what: filesLabel(sel0) }), 200 - i)))
      if (ql && here) {
        for (const x of cat.tools) if (!(x.needs || []).includes('here') || onThisComputer()) out.push(toolItem(x, t('Tools')))
        const fitAsks = new Set(asksFor(cat, sel0).map((a) => a.id))
        for (const a of cat.asks) out.push({ id: `k:${a.id}`, group: t('Ask Chief of Staff'), label: t(a.name), sub: `${groupName(cat, a.group)} · ${fitAsks.has(a.id) ? filesLabel(sel0) : t('Chief of Staff does it')}`, icon: a.icon, text: `${t(a.name)} ${a.name} ${a.words || ''} ${groupName(cat, a.group)} chief`, run: () => openAsk(a.id, fitAsks.has(a.id) ? sel0 : [], 'palette') })
      }
    }
    // Calculate and Convert: what's typed, worked out, when it reads as a sum or a conversion (a
    // number in it, or words it knows: "days until christmas"), first; and its calculators by name.
    // (Its tool too, by name, where the computer's list isn't here to have it.)
    if (calc && ql) {
      if (!cat || fleet?.down || cloudOnly) {
        const x = TOOLS.find((y) => y.id === 'calc')
        out.push({ id: `t:${x.id}`, group: t('Tools'), label: t(x.name), sub: t(x.about), icon: x.icon, text: `${t(x.name)} ${x.name} ${x.words} tool`, run: () => calc.openCalc({ line: '' }) })
      }
      const r = calc.answer(q)
      if (r && !r.trivial && (/\d/.test(q) || r.id !== 'sum')) {
        out.push({ id: 'calc', group: t('Calculate'), calc: r, label: r.answer || t(r.why, r), icon: 'calculator', score: 1000, more: r.why ? null : calc.working(r),
          run: async () => {
            if (r.needsRates) {
              setFlash(t('Getting today\'s rates…'))
              await calc.getRates().then(() => { setFlash(null); setRatesAt(Date.now()) }, (e) => setFlash(e.message))
              return 'keep'
            }
            if (r.why) return 'keep'
            const ok = await copyText(r.copy)
            if (ok) { countUse('tools.run.calc'); calc.keep(q) }
            setFlash(ok ? t('Copied {what}', { what: r.copy }) : t('Couldn\'t copy it here.'))
            if (ok) setTimeout(onClose, 700)
            return 'keep'
          } })
      }
      if (ql.length >= 3) for (const f of calc.find(q).slice(0, 3)) out.push({ id: `c:${f.id}:${f.as || ''}`, group: t('Calculators'), label: t(f.as || f.name), sub: t(f.about), icon: 'calculator', score: 55, run: () => calc.openCalc({ calc: f.id, preset: f.preset }) })
    }
    for (const f of files) out.push({ id: `f:${f}`, group: active?.label ? t('Files in {name}', { name: active.label }) : t('Files in folder'), label: f.split('/').pop(), sub: f, icon: 'file', text: f, score: 30, run: () => onOpenFile(active.id, f) })
    if (ql.length >= 2 && mapFiles.length) {
      const openMapped = async (filePath, reveal = false) => {
        if (!onThisComputer()) { setFlash(filePath); return 'keep' }
        try {
          await api('/filemap/open', { method: 'POST', body: { path: filePath, reveal } })
        } catch (e) {
          setFlash(e.message)
          return 'keep'
        }
        return undefined
      }
      mapFiles.forEach((f, idx) => {
        out.push({
          id: `fm:${f.path}`,
          group: t('Files (File Map)'),
          label: f.name,
          sub: f.sourceLabel || f.displayPath,
          fileMap: f,
          text: `${f.name} ${f.relPath} ${(f.entities || []).join(' ')}`,
          score: 115 - idx,
          run: () => openMapped(f.path, false),
          reveal: () => openMapped(f.path, true),
        })
      })
    }
    // Your meetings by name, and your to-dos (mine.js).
    for (const m of mineFound.meetings) if (m.where === 'title') out.push({ id: `mt:${m.id}`, group: t('Meetings'), label: m.title, sub: dayOf(m.startedAt), icon: 'meeting', score: Math.max(60, score(ql, m.title)), run: () => openMeeting(m.id) })
    for (const x of mineFound.todos) {
      out.push({ id: `td:${x.meeting?.id}:${x.key}`, group: t('To-dos'), label: x.text, sub: [x.done ? t('Done') : null, x.meeting?.title].filter(Boolean).join(' · '), icon: 'check', score: Math.max(60, score(ql, x.text)),
        // (One that's done may be off its tab: the meeting it's from has it.)
        run: () => { if (x.done && x.meeting?.id) openMeeting(x.meeting.id); else { meetingsAt('todos'); onOpen('view:meetings') } } })
    }
    // The manual's parts that answer it, a few words or more typed: Help opens at the one picked.
    // (Settings' own lines are the Settings group's already.)
    if (ql.length >= 3 && man) {
      for (const { part, score: s } of findIn(man, ql, 8).filter((h) => !h.part.setting).slice(0, 3)) {
        out.push({ id: `m:${part.id}`, group: t('Manual'), label: part.path.join(' › '), sub: part.text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 110), icon: 'help', score: 50 + Math.min(20, s),
          run: () => window.dispatchEvent(new CustomEvent('bridge-open-manual', { detail: { at: part.id } })) })
      }
    }
    const scored = out.map((it) => ({ ...it, s: it.score ?? score(ql, it.text) })).filter((it) => it.s > 0)
    // (Nothing typed: the tools for the files picked first, then the rest as they came.)
    if (!ql) return [...scored.filter((it) => it.id.startsWith('t:')), ...scored.filter((it) => !it.id.startsWith('t:'))].slice(0, 60)
    // Keep each group together; groups with the best match come first.
    const best = {}
    for (const it of scored) best[it.group] = Math.max(best[it.group] || 0, it.s)
    return scored.sort((a, b) => (best[b.group] - best[a.group]) || (a.group === b.group ? b.s - a.s : a.group.localeCompare(b.group))).slice(0, 40)
  }, [fleet, routines, files, mapFiles, q, actions, conf, man, cat, calc, ratesAt, screenId, elsewhere, mine, mineFound.meetings.length, mineFound.todos.length, mineFound.asking]) // eslint-disable-line react-hooks/exhaustive-deps

  // What the computers found, under the rest: closed ones by name, then what was said.
  const found = []
  if (finder.term) {
    const listed = new Set(base.map((it) => it.id))
    const row = (r, group) => ({
      id: `th:${r.key}`, group, thread: r, label: r.name || t('Conversation'), status: r.paneId ? r.status || 'idle' : null, icon: 'clock', sub: placeOfThread(r, { many: finder.many }),
      hint: r.paneId ? null : r.cant ? null : r.never ? t('Start fresh') : t('Resume'),
      run: async () => {
        if (!r.paneId && r.cant) { setFlash(cantResume(r)); return 'keep' }
        if (opening.current) return 'keep'
        opening.current = true
        if (!r.paneId) setFlash(finder.many ? t('Resuming {name} on {computer}…', { name: r.name || t('Conversation'), computer: r.device }) : t('Resuming {name}…', { name: r.name || t('Conversation') }))
        try { await openThread(r, { openOn: onOpenOn, carry: carryDraft }); return undefined } catch (e) { setFlash(e.message); return 'keep' } finally { opening.current = false }
      },
    })
    const here = (r) => (r.machine || null) === (machineId || null)
    const fresh = finder.results.filter((r) => !(r.paneId && listed.has(here(r) ? r.paneId : `m:${r.machine || ''}:${r.paneId}`)) && !(r.chief && here(r) && r.paneId && base.some((it) => it.id === 'a:mate')))
    const named = (r) => ['name', 'place'].includes(r.why?.where)
    // (One open, but not listed above yet: opened a moment ago.)
    found.push(...fresh.filter((r) => named(r) && r.paneId).map((r) => row(r, t('Agents'))), ...fresh.filter((r) => named(r) && !r.paneId).map((r) => row(r, t('Closed'))), ...fresh.filter((r) => !named(r)).map((r) => row(r, t('In Conversations'))))
  }
  // What was said or written in your meetings, and your dictations, over the conversations.
  const heard = [
    ...mineFound.meetings.filter((m) => m.where !== 'title').map((m) => ({ id: `mt:${m.id}`, group: t('In Meetings'), icon: 'meeting', label: m.title, by: m.who, why: m.snippet, sub: [dayOf(m.startedAt), m.t].filter(Boolean).join(' · '), run: () => openMeeting(m.id, m.t ? { at: m.t } : {}) })),
    ...mineFound.dictations.map((d) => ({ id: `di:${d.id}`, group: t('Dictations'), icon: 'wave', why: d.text, sub: [d.agent || d.app, ago(d.at)].filter(Boolean).join(' · '), run: () => openDictations(d.id) })),
  ]
  if (heard.length) { const i = found.findIndex((r) => r.group === t('In Conversations')); found.splice(i < 0 ? found.length : i, 0, ...heard) }
  // (The manual's parts after them: a thread that says the words is likelier meant than a page on it.)
  const help = found.length ? base.filter((it) => it.id.startsWith('m:') && !it.thread && it.group === t('Manual')) : []
  const now = help.length ? [...base.filter((it) => !help.includes(it)), ...found, ...help] : [...base, ...found]
  // Once you're moving through it, nothing in it moves: what's new goes at its end.
  const items = !order ? now : (() => { const by = new Map(now.map((it) => [it.id, it])); const was = order.filter((id) => by.has(id)); const had = new Set(was); return [...was.map((id) => by.get(id)), ...now.filter((it) => !had.has(it.id))] })()
  const hold = () => { if (!order && items.length) { setOrder(items.map((it) => it.id)); finder.hold() } }
  const at = items.findIndex((it) => it.id === selId)
  const sel = at < 0 ? 0 : at

  useEffect(() => { setSelId(null); setOrder(null) }, [q])
  useEffect(() => { listRef.current?.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' }) }, [selId])

  const run = async (it, { reveal = false } = {}) => {
    if (!it) return
    const r = await (reveal && it.reveal ? it.reveal() : it.run())
    if (r !== 'keep') onClose()
  }
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); hold(); setSelId(items[Math.min(sel + 1, items.length - 1)]?.id ?? null) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hold(); setSelId(items[Math.max(sel - 1, 0)]?.id ?? null) }
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && items[sel]?.more) {
      // ⌘Return: the answer with its working.
      e.preventDefault()
      copyText(items[sel].more).then((ok) => { setFlash(ok ? t('Copied with its working') : t('Couldn\'t copy it here.')); if (ok) { calc?.keep(q); setTimeout(onClose, 700) } })
    } else if (e.key === 'Enter') { e.preventDefault(); run(items[sel], { reveal: e.metaKey || e.ctrlKey }) }
    else if (e.key === 'Escape') onClose()
  }

  let lastGroup = null
  return (
    <div className="modal-backdrop pal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="palette" role="dialog" aria-label={t('Command palette')}>
        <div className="pal-input">
          <Icon name="search" size={15} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={cat ? t('Find an agent, a meeting, a file or a tool…') : t('Find an agent, a meeting or a file…')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
          <button className="pal-close" onClick={onClose} aria-label={t('Close')}><span className="pal-esc" aria-hidden="true">Esc</span><Icon name="x" size={16} /></button>
        </div>
        {flash && <div className="pal-flash">{flash}</div>}
        <div className="pal-list" ref={listRef} role="listbox" onScroll={(e) => { if (e.currentTarget.scrollTop > 0 && matchMedia('(pointer: coarse)').matches) hold() }}>
          {items.length === 0 && finder.asking.length === 0 && !mineFound.asking && <p className="muted small pad">{t('Nothing matches “{q}”.', { q })}</p>}
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? <div className="pal-group" key={`g-${it.group}-${i}`}>{it.group}</div> : null
            lastGroup = it.group
            // (Calculate and Convert's answer: a card, with Open Calculator in it.)
            if (it.calc && calc) {
              return [head, (
                <div key={it.id} data-id={it.id} role="option" aria-selected={i === sel} className={`pal-item pal-calc-item ${i === sel ? 'on' : ''}`} onMouseMove={(e) => pointed(e, i)} onClick={() => run(it)}>
                  <calc.PaletteAnswer r={it.calc} onOpen={() => { calc.openCalc({ line: q.trim() }); onClose() }} />
                </div>
              )]
            }
            if (it.fileMap) {
              const fm = it.fileMap
              const detail = fm.why || fm.snippet || ''
              return [head, (
                <div key={it.id} data-id={it.id} role="option" tabIndex={-1} aria-selected={i === sel} className={`pal-item pal-fm-item ${i === sel ? 'on' : ''}`} onMouseMove={(e) => pointed(e, i)} onClick={() => run(it)}>
                  <span className="fm-ext" data-kind={fm.kind}>{extBadge(fm.name, fm.ext)}</span>
                  <span className="pal-text">
                    <span className="pal-fm-top">
                      <b>{fm.name}</b>
                      <span className="fm-source" data-kind={fm.sourceKind}>{fm.source}</span>
                    </span>
                    <span className="pal-fm-sub">{fm.sourceLabel || fm.displayPath}</span>
                    {detail && <span className="pal-fm-why">{detail}</span>}
                    {(fm.entities?.length > 0 || fm.meetings?.length > 0) && (
                      <span className="fm-pills">
                        {(fm.entities || []).slice(0, 3).map((ent) => <span key={`e-${ent}`} className="fm-pill">{ent}</span>)}
                        {(fm.meetings || []).slice(0, 1).map((m) => <span key={`m-${m.id}`} className="fm-pill">{m.title}</span>)}
                      </span>
                    )}
                  </span>
                  {onThisComputer() && (
                    <button type="button" className="pal-fm-reveal" onClick={(e) => { e.stopPropagation(); run(it, { reveal: true }) }} aria-label={t('Reveal {name} in Finder', { name: fm.name })} title={t('Show in Finder (⌘↵)')}>
                      <Icon name="folder-open" size={13} />
                    </button>
                  )}
                </div>
              )]
            }
            if (it.thread) {
              return [head, (
                <button key={it.id} data-id={it.id} role="option" aria-selected={i === sel} className={`pal-item pal-thread ${i === sel ? 'on' : ''}`} onMouseMove={(e) => pointed(e, i)} onClick={() => run(it)}>
                  <span className="pal-ico">{it.status ? <StatusDot status={it.status} size={8} /> : <Icon name={it.icon} size={13} />}</span>
                  <span className="pal-text"><b>{it.label}</b><FoundWhy r={it.thread} /><span>{it.sub}</span></span>
                  {it.hint && <span className="pal-do">{it.hint}</span>}
                </button>
              )]
            }
            if (it.why) {
              return [head, (
                <button key={it.id} data-id={it.id} role="option" aria-selected={i === sel} className={`pal-item pal-thread ${i === sel ? 'on' : ''}`} onMouseMove={(e) => pointed(e, i)} onClick={() => run(it)}>
                  <span className="pal-ico"><Icon name={it.icon} size={13} /></span>
                  <span className="pal-text">{it.label && <b>{it.label}</b>}<span className="found-why">{it.by ? `${it.by}: ` : ''}<Marked text={it.why} marks={marks(it.why, mineFound.words)} /></span><span>{it.sub}</span></span>
                </button>
              )]
            }
            return [head, (
              <button key={it.id} data-id={it.id} role="option" aria-selected={i === sel} className={`pal-item ${i === sel ? 'on' : ''}`} onMouseMove={(e) => pointed(e, i)} onClick={() => run(it)}>
                <span className="pal-ico">{it.status ? <StatusDot status={it.status} size={8} /> : <Icon name={it.icon || 'command'} size={13} />}</span>
                <span className="pal-text"><b>{it.label}</b>{it.sub && <span>{it.sub}</span>}</span>
                {it.hint && <kbd>{it.hint}</kbd>}
              </button>
            )]
          })}
          {finder.term && <FinderNotes finder={finder} />}
          {mineFound.note && <div className="finder-notes" role="status"><p>{mineFound.note}</p></div>}
        </div>
      </div>
    </div>
  )
}
