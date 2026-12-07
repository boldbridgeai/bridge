import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { PaneHeader, NextStep } from '../layout.jsx'
import { onThisComputer, viaRelay, usePoll } from '../../api.js'
import { t } from '../../i18n/index.js'
import { useTools, groupName, groupColor, openTool, openAsk, fits, filesLabel, GROUPS, useRunning, useKept, useJobs, keptLine, clearKept, fractionOf, stopJob } from './toolsapi.js'
import { JobView } from './ToolDialog.jsx'
import { ago } from '../Machines.jsx'
import { usePhoneTools, PHONE_GROUPS, deviceName } from '../../phonetools/catalog.js'
import './tools.css'

// The Tools page (the sidebar's Tools, ⌘K's Tools, the phone's Tools tab): everything Bridge AI
// does to files and text, and the jobs Chief of Staff does for you, as icons in their groups, quiet:
// a name under each, what it does on hover. A tool opens its form; a job marked with Chief of
// Staff's helm opens its own (what it will do, what it needs), or Chief of Staff with it started
// when it needs nothing. Type to find one, filter by category at the top, or drop files on the page
// to see which fit them (the rest go pale), then pick one. A tool this computer can't run isn't here.
// At the top, once there's any: the jobs running on this computer (wherever they were started: they
// keep going with the window closed) and the ones that just ended, and the tools you used last, as
// you left them, to resume (kept 7 days on this computer), with Clear.
//
// On a phone, what the phone does itself comes first (src/phonetools: offline, nothing sent), then
// what runs on the computer you're looking at; with no computer at all (the page of tools bundled in
// the apps), what needs one is listed last, and says how to pair one.
const ASK_GROUPS = new Set(['files', 'computer', 'dev'])
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size, src: blob } : { blob, name: blob.name, size: blob.size } }
// The groups in the order they show: the phone's first, then the computer's.
const ORDER = [...new Set([...PHONE_GROUPS.map((g) => g.id), 'media', 'files', 'computer'])]
const groupOf = (cat, id) => PHONE_GROUPS.find((g) => g.id === id) || cat?.groups?.find((g) => g.id === id) || GROUPS.find((g) => g.id === id) || { id, icon: 'toolbox' }
// (With no computer, its readings are Your Computer's, not This Mac's.)
const nameOf = (cat, id) => (cat ? groupName(cat, id) : id === 'computer' ? t('Your Computer') : t(groupOf(null, id).label || id))

export default function ToolsPage({ phone = false }) {
  const cat = useTools()
  // Through the relay, the device you're on (a phone, a tablet) has tools of its own.
  const mine = usePhoneTools(viaRelay)
  return <ToolsGrid cat={cat} mine={mine} phone={phone} />
}

// cat: the computer's tools (null with none); mine: the phone's own (catalog.js usePhoneTools);
// away: the tools that need a computer, when there's none (the page of tools in the apps).
export function ToolsGrid({ cat, mine = null, away = null, phone = false }) {
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('all')
  const [files, setFiles] = useState([])
  const [over, setOver] = useState(false)
  const searchRef = useRef(null)
  const bodyRef = useRef(null)
  const here = onThisComputer()

  // "/" or ⌘F looks for one.
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) { e.preventDefault(); searchRef.current?.focus() }
    }
    const el = searchRef.current?.closest('.tl-page')
    el?.addEventListener('keydown', k)
    return () => el?.removeEventListener('keydown', k)
  }, [cat])

  // The computer's name, for its place on a phone.
  const { data: machines } = usePoll(mine && cat ? '/machines' : null, 10 * 60 * 1000)
  const computer = machines?.here?.name || t('your computer')

  // Each place's groups: { place, g, items }. Only the computer's on a computer, as ever.
  const allGroups = useMemo(() => {
    const out = []
    const ids = new Set((mine?.tools || []).map((x) => x.id))
    if (mine) {
      const items = mine.tools.map((x) => ({ kind: 'tool', x, where: 'phone' }))
      for (const id of ORDER) { const its = items.filter((r) => r.x.group === id); if (its.length) out.push({ place: 'phone', g: groupOf(cat, id), items: its }) }
    }
    if (cat) {
      const tools = cat.tools.filter((x) => (!(x.needs || []).includes('here') || here) && !ids.has(x.id)).map((x) => ({ kind: 'tool', x }))
      const asks = cat.asks.map((x) => ({ kind: 'ask', x }))
      for (const g of cat.groups) { const its = [...tools.filter((r) => r.x.group === g.id), ...asks.filter((r) => r.x.group === g.id)]; if (its.length) out.push({ place: 'computer', g, items: its }) }
    } else if (away) {
      const items = away.filter((x) => !ids.has(x.id)).map((x) => ({ kind: 'away', x }))
      for (const id of ORDER) { const its = items.filter((r) => r.x.group === id); if (its.length) out.push({ place: 'away', g: groupOf(null, id), items: its }) }
    }
    return out
  }, [cat, mine, away, here])
  // The categories at the top: each group once, across the places.
  const cats = useMemo(() => {
    const m = new Map()
    for (const { g, items } of allGroups) m.set(g.id, { g, n: (m.get(g.id)?.n || 0) + items.length })
    return [...m.values()]
  }, [allGroups])

  const matchedGroups = useMemo(() => {
    const ql = q.trim().toLowerCase()
    if (!ql) return allGroups
    const hit = (r) => `${t(r.x.name)} ${r.x.name} ${r.x.words || ''} ${t(r.x.about || '')} ${nameOf(cat, r.x.group)}`.toLowerCase().includes(ql)
    return allGroups.map((x) => ({ ...x, items: x.items.filter(hit) })).filter((x) => x.items.length)
  }, [cat, allGroups, q])

  const known = (g) => g === 'all' || cats.some((x) => x.g.id === g)
  // Opened from Home's PDF, Pictures, Text or Tools tile: select that category pill.
  useEffect(() => {
    if (!cats.length) return
    let g = null
    try { g = sessionStorage.getItem('bridge-tools-at'); sessionStorage.removeItem('bridge-tools-at') } catch { /* no storage */ }
    if (g && known(g)) {
      setGroup(g)
      setQ('')
      requestAnimationFrame(() => bodyRef.current?.querySelector(`.tl-cat[data-cat="${CSS.escape(g)}"]`)?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }))
    }
  }, [cats]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live category selection when Tools is already open (e.g. clicking a Home category tile).
  useEffect(() => {
    const onGroup = (e) => {
      const g = typeof e.detail === 'string' ? e.detail : e.detail?.group
      if (!g) return
      if (!cats.length || known(g)) {
        setGroup(g)
        setQ('')
        bodyRef.current?.scrollTo?.({ top: 0 })
        requestAnimationFrame(() => bodyRef.current?.querySelector(`.tl-cat[data-cat="${CSS.escape(g)}"]`)?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' }))
      }
      try { sessionStorage.removeItem('bridge-tools-at') } catch { /* no storage */ }
    }
    window.addEventListener('bridge-tools-group', onGroup)
    return () => window.removeEventListener('bridge-tools-group', onGroup)
  }, [cats]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!cat && !mine) return <section className="tl-page"><div className="skeleton-rows"><div /><div /><div /></div></section>
  const activeGroup = group !== 'all' && known(group) ? group : 'all'
  const groups = activeGroup === 'all' ? matchedGroups : matchedGroups.filter((x) => x.g.id === activeGroup)
  const totalCount = allGroups.reduce((n, x) => n + x.items.length, 0)
  const allMatchCount = matchedGroups.reduce((n, x) => n + x.items.length, 0)
  const shown = groups.reduce((n, x) => n + x.items.length, 0)
  const names = files.map((f) => f.name)
  const fitsNow = (r) => !files.length || (r.kind === 'tool' && r.x.files !== 'none' && fits(r.x, names, r.x))
  const pick = (r) => {
    if (r.kind === 'away') { openTool(r.x.id, [], 'page', { where: 'away' }); return }
    if (r.where === 'phone') { openTool(r.x.id, [], 'page', { where: 'phone' }); return }
    if (r.kind === 'tool') {
      if (files.length && !fitsNow(r)) return
      openTool(r.x.id, files, 'page')
      return
    }
    openAsk(r.x.id, [], 'page')
  }
  // On a phone with tools of its own: a heading for each place.
  const places = mine && (cat || away)
  const device = deviceName()
  const PLACE = {
    phone: { title: t('On {device}', { device }), note: t('Works offline') },
    computer: { title: t('On {computer}', { computer }), note: null },
    away: { title: t('On a computer'), note: t('Pair one to use these') },
  }
  const onDrop = (e) => {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    e.stopPropagation()
    setOver(false)
    setGroup('all')
    setFiles([...e.dataTransfer.files].map(asFile))
  }
  const selectGroup = (id, el) => {
    setGroup(id)
    el?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
  }
  const onCatKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')]
    const i = tabs.indexOf(e.target)
    if (i < 0) return
    e.preventDefault()
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
    next?.focus()
    if (next?.dataset.cat) selectGroup(next.dataset.cat, next)
  }

  return (
    <section className={`tl-page${over ? ' over' : ''}`} data-area="tools"
      onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }} onDrop={onDrop}>
      {!phone && <PaneHeader icon="toolbox" title={t('Tools')} subtitle={mine ? t('Everyday jobs on your files, on {device} or your computer', { device: deviceName() }) : t('Everyday jobs on your files, done on this computer')} />}
      <div className="tl-body" ref={bodyRef}>
        <div className="tl-top">
          <label className="tl-search">
            <Icon name="search" size={14} />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={cat ? t('Find a tool or a job…') : t('Find a tool…')} aria-label={cat ? t('Find a tool or a job') : t('Find a tool')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
            {q && <button type="button" className="win-btn" onClick={() => setQ('')} aria-label={t('Clear')}><Icon name="x" size={12} /></button>}
          </label>
          <div className="tl-cats" role="tablist" aria-label={t('Tool categories')} onKeyDown={onCatKey}>
            <button type="button" role="tab" aria-selected={activeGroup === 'all'} className={`tl-cat${activeGroup === 'all' ? ' on' : ''}`} data-cat="all" onClick={(e) => selectGroup('all', e.currentTarget)}>
              <Icon name="grid" size={13} />
              <span className="tl-cat-label">{t('All')}</span>
              <span className="tl-cat-n num">{totalCount}</span>
            </button>
            {cats.map(({ g, n }) => {
              const on = activeGroup === g.id
              const color = g.color || groupColor(g.id)
              return (
                <button key={g.id} type="button" role="tab" aria-selected={on} className={`tl-cat${on ? ' on' : ''}`} data-cat={g.id} data-c={color} onClick={(e) => selectGroup(g.id, e.currentTarget)}>
                  <Icon name={g.icon} size={13} />
                  <span className="tl-cat-label">{nameOf(cat, g.id)}</span>
                  <span className="tl-cat-n num">{n}</span>
                </button>
              )
            })}
          </div>
          {files.length > 0
            ? <div className="tl-for" role="status"><Icon name="file" size={13} /><span>{t('For {what}: pick a tool', { what: filesLabel(files) })}</span><button type="button" className="win-btn" onClick={() => setFiles([])} aria-label={t('Forget these files')} title={t('Forget these files')}><Icon name="x" size={12} /></button></div>
            : <p className="muted small tl-hint">{mine && !cat ? t('Pick a tool. It works on {device} with what you pick from it, offline: nothing is sent anywhere.', { device }) : mine ? t('Tools on {device} work offline, with nothing sent anywhere; the rest run on {computer}. Jobs with a helm are done by Chief of Staff.', { device, computer }) : phone ? t('Pick a tool. One for files takes them from this phone; jobs with a helm are done by Chief of Staff.') : t('Drop files here to see the tools for them. Jobs with a helm are done by Chief of Staff.')}</p>}
        </div>
        {/* (The computer's jobs and kept work: none on the phone with no computer.) */}
        {cat && !q.trim() && !files.length && <RunningRecent cat={cat} here={here} />}
        {!shown && (
          <NextStep className="tl-none-wrap" icon="search" color="gray"
            title={<span className="tl-none">{activeGroup !== 'all' && allMatchCount > 0
              ? t('Nothing in {group} matches “{q}”.', { group: nameOf(cat, activeGroup), q: q.trim() })
              : t('Nothing matches “{q}”.', { q: q.trim() })}</span>}
            actions={<>
              {activeGroup !== 'all' && allMatchCount > 0 && (
                <button type="button" className="btn small primary" onClick={() => setGroup('all')}>
                  {allMatchCount === 1 ? t('Show 1 match in All') : t('Show {n} matches in All', { n: allMatchCount })}
                </button>
              )}
              {q.trim() && <button type="button" className="btn small" onClick={() => { setQ(''); searchRef.current?.focus() }}><Icon name="x" size={12} /> {t('Clear search')}</button>}
              {cat && <button type="button" className="btn small" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief' } }))}><Icon name="helm" size={12} /> {t('Ask Chief of Staff')}</button>}
            </>}>
            {cat ? t('Try another word, clear the search, or ask Chief of Staff to do a one-off job.') : t('Try another word, or clear the search.')}
          </NextStep>
        )}
        {groups.map(({ place, g, items }, i) => {
          const gc = g.color || groupColor(g.id)
          const head = places && place !== groups[i - 1]?.place
          return (
            <section key={`${place}:${g.id}`} className={`tl-group${head ? ' tl-first' : ''}`} data-group={g.id} data-place={places ? place : undefined} aria-label={nameOf(cat, g.id)}>
              {head && (
                <h2 className="tl-place" data-place={place}>
                  <span>{PLACE[place].title}</span>
                  {PLACE[place].note && <span className={`tl-place-note${place === 'phone' ? ' ok' : ''}`}>{place === 'phone' && <Icon name="check" size={11} />}{PLACE[place].note}</span>}
                </h2>
              )}
              <div className="tl-group-head">
                <span className="tl-group-ico" data-c={gc} aria-hidden="true"><Icon name={g.icon} size={12} /></span>
                <h3 className="tl-group-name">{nameOf(cat, g.id)}{place === 'computer' && ASK_GROUPS.has(g.id) && !items.some((r) => r.kind === 'tool') && <span className="muted"> · {t('Chief of Staff does these')}</span>}</h3>
                <span className="tl-group-count num" aria-hidden="true">{items.length}</span>
              </div>
              <div className="tl-grid">
                {items.map((r) => {
                  const ok = fitsNow(r)
                  const color = r.x.color || groupOf(cat, r.x.group).color || groupColor(r.x.group)
                  return (
                    <button key={`${r.kind}:${r.x.id}`} type="button" className={`tl-tile${r.kind === 'ask' ? ' ask' : ''}${r.kind === 'away' ? ' away' : ''}${ok ? '' : ' pale'}`} data-tool={r.kind !== 'ask' ? r.x.id : undefined} data-ask={r.kind === 'ask' ? r.x.id : undefined} data-where={r.where || (r.kind === 'away' ? 'away' : undefined)}
                      title={r.kind === 'ask' ? `${t(r.x.about)} ${t('(Chief of Staff does it, with the computer\'s own commands.)')}` : r.kind === 'away' ? `${t(r.x.about)} ${t('(It runs on your computer.)')}` : t(r.x.about)} disabled={!ok} onClick={() => pick(r)}>
                      <span className="tl-ico" data-c={color}><Icon name={r.x.icon} size={22} />{r.kind === 'ask' && <span className="tl-helm" aria-hidden="true"><Icon name="helm" size={10} /></span>}</span>
                      <span className="tl-name">{t(r.x.name)}</span>
                      {r.kind === 'ask' && <span className="tl-sr">{t('Ask Chief of Staff')}</span>}
                      {r.kind === 'away' && <span className="tl-sr">{t('Needs a computer')}</span>}
                    </button>
                  )
                })}
              </div>
            </section>
          )
        })}
        <p className="muted small tl-foot">{mine && !cat ? t('A tool makes a new file and never changes yours. Nothing leaves {device}: save what a tool makes to Files, or hand it to another app.', { device }) : t('A tool makes a new file beside yours and never changes it. Nothing is sent anywhere, but what you translate, which goes to your AI Assist model. Chief of Staff asks before it changes anything.')}</p>
      </div>
    </section>
  )
}


// ---------- Running and Recent ----------
// The jobs on this computer now and just ended (each a bar and Stop; what one made, or why not), and
// the tools you used last with what you left in them, each to resume. Nothing at all when there's
// neither. (Not the jobs this window started: its own corner shows those, JobTray.)
function RunningRecent({ cat, here }) {
  const run = useRunning()
  const kept = useKept()
  const own = new Set(useJobs().map((j) => j.id))
  const [busy, setBusy] = useState(false)
  const running = (run?.running || []).filter((j) => !own.has(j.id))
  const ended = (run?.ended || []).filter((j) => !own.has(j.id)).slice(0, 3)
  const items = (kept?.items || []).map((w) => ({ w, tool: cat.tools.find((x) => x.id === w.tool) })).filter((x) => x.tool).slice(0, 6)
  if (!running.length && !ended.length && !items.length) return null
  const clear = async () => { setBusy(true); try { await clearKept() } finally { setBusy(false) } }
  const toolOf = (id) => cat.tools.find((x) => x.id === id)
  return (
    <section className="tl-recent" aria-label={t('Running and Recent')}>
      {(running.length > 0 || ended.length > 0) && (
        <div className="tl-rr">
          <div className="tl-group-head">
            <span className="tl-group-ico" data-c="teal" aria-hidden="true"><Icon name="working" size={12} /></span>
            <h3 className="tl-group-name">{running.length ? t('Running') : t('Just Finished')}</h3>
            {running.length > 0 && <span className="muted small tl-rr-sub">{run?.awake ? t('Keeps going with the window closed, and keeps this computer awake') : t('Keeps going with the window closed')}</span>}
          </div>
          <ul className="tl-rr-list">
            {running.map((j) => {
              const f = fractionOf(j)
              const tool = toolOf(j.tool)
              return (
                <li key={j.id} className="tl-rr-row running" data-job={j.id}>
                  <span className="tl-ico sm" data-c={tool?.color || groupColor(tool?.group)} aria-hidden="true"><Icon name={tool?.icon || 'toolbox'} size={14} /></span>
                  <span className="tl-rr-text">
                    <b>{t(j.name)}{j.files?.length ? <span className="muted"> · {j.files.length > 1 ? t('{n} files', { n: j.files.length }) : j.files[0]}</span> : null}</b>
                    <span className={`tl-bar${f == null ? ' busy' : ''}`}><i style={f == null ? undefined : { width: `${Math.round(f * 100)}%` }} /></span>
                  </span>
                  <span className="muted small num tl-rr-pct">{f == null ? t('Working…') : `${Math.round(f * 100)}%`}</span>
                  <button type="button" className="btn small" onClick={() => stopJob(j)}>{t('Stop')}</button>
                </li>
              )
            })}
            {ended.map((j) => (
              <li key={j.id} className={`tl-rr-row ended s-${j.state}`} data-job={j.id}>
                <div className="tl-rr-end-head"><b>{t(j.name)}</b><span className="muted small">{j.state === 'done' ? t('Done {when}', { when: ago(j.ended) }) : j.state === 'stopped' ? t('Stopped') : t('Couldn\'t finish')}</span></div>
                <JobView job={j} here={here} compact />
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.length > 0 && (
        <div className="tl-rr">
          <div className="tl-group-head">
            <span className="tl-group-ico" data-c="gray" aria-hidden="true"><Icon name="clock" size={12} /></span>
            <h3 className="tl-group-name">{t('Recent')}<span className="muted"> · {t('kept {n} days on this computer', { n: kept?.days || 7 })}</span></h3>
            <button type="button" className="link-btn tl-rr-clear" disabled={busy} onClick={clear}>{t('Clear')}</button>
          </div>
          <ul className="tl-rr-list">
            {items.map(({ w, tool }) => (
              <li key={w.tool} className="tl-rr-row kept" data-kept={w.tool}>
                <span className="tl-ico sm" data-c={tool.color || groupColor(tool.group)} aria-hidden="true"><Icon name={tool.icon} size={14} /></span>
                <span className="tl-rr-text"><b>{t(tool.name)}</b><span className="muted small">{keptLine(w)} · {ago(w.at)}</span></span>
                <button type="button" className="btn small" onClick={() => openTool(tool.id, [], 'page')}>{t('Resume')}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
