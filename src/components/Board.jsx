import { useState } from 'react'
import Icon, { StatusDot } from './Icon.jsx'
import { awayWord } from './Reopening.jsx'
import { SignedOutNotes, SpaceAccountTag, spaceAccounts } from './SpaceAccounts.jsx'
import { PaneHeader, NextStep, usePersisted } from './layout.jsx'
import { Menu } from './Rail.jsx'
import { api, usePoll, fmtRelative } from '../api.js'
import { t, tx, renamed } from '../i18n/index.js'
import { agentName } from '../agentTitle.js'
import { useNeeds, stateOf, agentFailed, needWords, SHOWN, HERE } from '../needs.js'
import AgentFind, { SearchEverything, matchesAgent } from './AgentFind.jsx'
import { plainOf } from '../../shared/excerpt.js'
import { standing } from '../../shared/standing.js'
import { split, settleItems, EarlierFold, Since } from '../settled.jsx'
import { Dialog } from './meetings/tools.jsx'
import { DraftMark } from '../drafts.jsx'
import './board-mobile.css'

const FILTERS = [
  ['all', tx('All')],
  ['blocked', tx('Needs You')],
  ['working', tx('Working')],
  ['done', tx('Done')],
  ['idle', tx('Idle')],
]
const GROUP_MODES = [
  ['status', tx('Status')],
  ['space', tx('Space')],
  ['none', tx('None')],
]
const SORT_MODES = [
  ['needs', tx('Needs You')],
  ['recent', tx('Recent')],
  ['name', tx('Name A–Z')],
  ['space', tx('Space')],
]
const STATUS_RANK = { blocked: 0, working: 1, done: 2, idle: 3 }
const when = (iso) => (Date.now() - Date.parse(iso) < 60000 ? t('just now') : fmtRelative(iso))
// Its subagents at work, each with what it's doing, and the ones that just finished. They can
// still be at work after its own turn is over (sent off in the background), so this shows
// whatever its state.
export function SubagentRows({ s, className = 'tile-subs' }) {
  if (!s) return null
  const items = Array.isArray(s.items) ? s.items : []
  const more = (s.running || 0) - items.length
  // (Waiting on you, all of them: subagents whose check or changes need your OK, multisubagent.js.)
  const asks = s.waiting && s.waiting === s.running
  const head = asks ? (s.waiting === 1 ? t('1 subagent needs your OK') : t('{n} subagents need your OK', { n: s.waiting }))
    : s.running === 1 ? t('{n} subagent running', { n: 1 }) : t('{n} subagents running', { n: s.running })
  return (
    <span className={className} role="list" aria-label={s.running ? head : t('Subagents')}>
      {s.running > 0 && <span className="ts-head" role="listitem"><span className={`sa-dot ${asks ? 's-waiting' : 's-running'}`} aria-hidden="true" />{head}</span>}
      {items.map((i) => (
        <span key={i.id} className="ts-row" role="listitem">
          {i.type && <b>{i.type}</b>}<span className="ts-title">{i.title}</span>
          {i.doing && <span className="ts-doing">{i.doing}</span>}
        </span>
      ))}
      {more > 0 && <span className="ts-row muted" role="listitem">{t('and {n} more', { n: more })}</span>}
      {(s.done || []).map((i) => (
        <span key={i.id} className={`ts-row ts-done s-${i.status}`} role="listitem">
          <Icon name={i.status === 'done' ? 'check' : 'x'} size={11} /><span className="ts-title">{i.title}</span>
          <span className="ts-when">{i.status === 'done' ? t('finished {when}', { when: when(i.at) }) : i.status === 'failed' ? t('failed {when}', { when: when(i.at) }) : t('stopped {when}', { when: when(i.at) })}</span>
        </span>
      ))}
    </span>
  )
}

// An agent with nothing going on, idle or under Earlier: one line, with its ⋯.
function Line({ a, selected, onOpen }) {
  return (
    <div className={`aline ${selected ? 'on' : ''} ${a.settled || a.snoozed ? 'tucked' : ''}`} data-agent-line={a.paneId}>
      <button type="button" className="aline-main" onClick={() => onOpen(a.paneId)} title={awayWord(a) || undefined}>
        <StatusDot status={standing(a)} />
        <span className="tile-title">{agentName(a)}</span>
        {!selected && <DraftMark id={a.paneId} />}
        <span className="aline-where">{awayWord(a) || a.workspace}</span>
        <Since agent={a} />
      </button>
      <AgentMenu a={a} />
    </div>
  )
}
function AgentMenu({ a }) {
  const [open, setOpen] = useState(false)
  const items = settleItems({ ...a, name: agentName(a) })
  if (!items.length) return null
  return (
    <span className="menu-anchor">
      <button type="button" className="ghost-btn aline-more" onClick={() => setOpen(!open)} aria-label={t('{name} actions', { name: agentName(a) })} aria-haspopup="menu" aria-expanded={open} title={t('More')}><Icon name="more" size={14} /></button>
      {open && <Menu onClose={() => setOpen(false)} items={items} />}
    </span>
  )
}

// failed: its last run failed, so it's among what needs you though it has stopped.
function Tile({ a, p, failed = false, selected, onOpen, onOpenInHerdr, onOpenSide }) {
  return (
    <article className={`tile tile-${standing(a)} ${selected ? 'on' : ''}`}>
      <button className="tile-main" onClick={() => onOpen(a.paneId)}>
        <div className="tile-top">
          <StatusDot status={standing(a)} />
          <span className="tile-title">{agentName(a)}</span>
          {!selected && <DraftMark id={a.paneId} />}
          {failed && <span className="tile-failed">{t('Failed')}</span>}
        </div>
        <div className="tile-meta">
          <span>{a.workspace}</span>
          {a.tab && !/^\d+$/.test(a.tab) && <><Icon name="chevron" size={10} /><span>{a.tab}</span></>}
          {a.cloud?.repo && <><Icon name="chevron" size={10} /><span>{a.cloud.repo}</span></>}
          <span className={`tile-kind ${a.crew ? 'crew' : ''}`}>{a.crew ? t('crew · {kind}', { kind: a.kind }) : a.cloud ? t('{label} cloud', { label: a.cloud.label }) : a.kind}</span>
          {a.local ? <span className="here-tag" role="img" title={t('On this computer: {model}', { model: a.local.label || '' })} aria-label={t('On this computer')}><Icon name="laptop" size={12} /></span> : a.account && <span className="acct-tag" title={t('On the {account} account', { account: a.account })}>{a.account}</span>}
        </div>
        {awayWord(a) ? <p className="tile-preview">{awayWord(a)}</p> : p?.tool && a.status === 'working'
          ? <p className="tile-preview mono"><Icon name="tool" size={11} /> {p.tool}</p>
          : <p className="tile-preview">{plainOf(p?.text) || <span className="muted">{t('No messages yet')}</span>}</p>}
        <SubagentRows s={a.subagents} />
      </button>
      <footer className="tile-foot">
        <span className="muted">{a.activity || p?.ts ? fmtRelative(a.activity || p.ts) : ''}</span>
        <div className="tile-acts">
          {onOpenInHerdr && !a.cloud && <button className="ghost-btn" onClick={() => onOpenInHerdr(a.paneId)} title={t('Open in Herdr view')}><Icon name="external" size={12} /> Herdr</button>}
          {onOpenSide && <button className="ghost-btn" onClick={() => onOpenSide(a.paneId)} title={t('Open beside the current tab')}><Icon name="split" size={12} /> {t('Side')}</button>}
          <button className="ghost-btn strong" onClick={() => onOpen(a.paneId)}><Icon name="chat" size={12} /> {t('Open')}</button>
          <AgentMenu a={a} />
        </div>
      </footer>
    </article>
  )
}

// title, icon, action (in the header), empty (instead of the plain note) and tally (what each is
// doing rather than how many run, as agents in the cloud end): the phone's Cloud agents.
// onMap: the agent map, with every computer's agents (AgentMap.jsx). onIssues: Issues, the GitHub
// issues and pull requests of the repos these agents work in (Issues.jsx).
export default function Board({ fleet, selected, onOpen, onOpenInHerdr, onMap, onIssues, onNewHere = null, minimized, maximized, onMinimize, onMaximize, compact, onSearch = null, title = t('Agents'), icon = 'grid', action = null, empty = null, tally = false }) {
  const [rawFilter, setFilter] = usePersisted('cc-board-filter', 'all')
  const [rawSpace, setSpace] = usePersisted('cc-board-space', 'all')
  const [rawGroup, setGroup] = usePersisted(compact ? 'cc-board-group-phone' : 'cc-board-group', compact ? 'status' : 'none')
  const [rawSort, setSort] = usePersisted('cc-board-sort', 'needs')
  const [addingSpace, setAddingSpace] = useState(false)
  const [more, setMore] = useState(false) // ⋯: Issues and the Agent Map
  const [newSpaceName, setNewSpaceName] = useState('')
  const [savingSpace, setSavingSpace] = useState(false)
  const [spaceErr, setSpaceErr] = useState('')

  // On a phone, the box at the top: agents by name, whatever space or state is picked (AgentFind.jsx).
  const [find, setFind] = useState('')
  const finding = !!onSearch && !!find.trim()

  const filter = FILTERS.some(([id]) => id === rawFilter) ? rawFilter : 'all'
  const groupBy = GROUP_MODES.some(([id]) => id === rawGroup) ? rawGroup : (compact ? 'status' : 'none')
  const sortBy = SORT_MODES.some(([id]) => id === rawSort) ? rawSort : 'needs'
  const previews = usePoll('/previews', 5000, { enabled: !minimized })
  const all = (fleet?.agents || []).filter((a) => !a.chief)
  // What needs you, as every count has it (needs.js): a wait gone quiet isn't, a failed run is.
  const need = useNeeds()
  const bucket = (a) => stateOf(a, need)
  // With more than one computer, whose agents these are (the number that needs you counts them all).
  const on = !tally && need.devices.length > 1 ? need.devices.find((d) => (d.id || HERE) === SHOWN)?.name : null

  // Spaces from fleet (same filtering as desktop sidebar: hide bot-only spaces that have no visible agents/tabs).
  const hasSpaces = !tally && Array.isArray(fleet?.workspaces)
  const bots = new Set((fleet?.tabs || []).filter((x) => x.bot).map((x) => x.tabId))
  const visibleTabs = (fleet?.tabs || []).filter((x) => !x.bot && !x.chief)
  const spaces = hasSpaces
    ? fleet.workspaces.filter((w) => {
      const wsTabs = (fleet?.tabs || []).filter((x) => x.workspaceId === w.id)
      const wsAgents = (fleet?.agents || []).filter((a) => a.workspaceId === w.id)
      const chiefOnly = (wsTabs.length > 0 && wsTabs.every((x) => x.chief)) || (wsAgents.length > 0 && wsAgents.every((a) => a.chief))
      if (chiefOnly && !all.some((a) => a.workspaceId === w.id)) return false
      return !bots.size || visibleTabs.some((x) => x.workspaceId === w.id) || all.some((a) => a.workspaceId === w.id) || !wsTabs.length
    })
    : []
  const spaceOrder = new Map(spaces.map((w, i) => [w.id, i]))
  const activeSpace = rawSpace === 'all' || spaces.some((w) => w.id === rawSpace) ? rawSpace : 'all'

  // Counts for the status pills reflect the currently selected space (or all spaces).
  const everyone = activeSpace === 'all' ? all : all.filter((a) => a.workspaceId === activeSpace)
  // The quiet ones (settled or snoozed) under one line at the end, Earlier; counted there, not above.
  const { shown: inSpace, earlier } = split(everyone)
  const [earlierOpen, setEarlierOpen] = usePersisted('cc-board-earlier', false)
  const [arranging, setArranging] = useState(false) // the phone's Group and Sort, from its ⋯
  const here = activeSpace === 'all' ? null : spaces.find((w) => w.id === activeSpace)
  const counts = inSpace.reduce((c, a) => ({ ...c, [bucket(a)]: (c[bucket(a)] || 0) + 1 }), {})

  const tsOf = (a) => {
    const raw = a.activity || previews.data?.[a.paneId]?.ts
    if (!raw) return 0
    const n = typeof raw === 'number' ? raw : Date.parse(raw)
    return Number.isFinite(n) ? n : 0
  }
  const titleOf = (a) => agentName(a).toLowerCase()
  const spaceIdxOf = (a) => (spaceOrder.has(a.workspaceId) ? spaceOrder.get(a.workspaceId) : 9999)

  const shown = (finding ? all.filter((a) => matchesAgent(a, find)) : filter === 'all' ? inSpace : inSpace.filter((a) => bucket(a) === filter))
    .slice()
    .sort((x, y) => {
      if (sortBy === 'recent') {
        const dt = tsOf(y) - tsOf(x)
        if (dt) return dt
      } else if (sortBy === 'name') {
        const cmp = titleOf(x).localeCompare(titleOf(y))
        if (cmp) return cmp
      } else if (sortBy === 'space') {
        const ds = spaceIdxOf(x) - spaceIdxOf(y)
        if (ds) return ds
      } else {
        // Default: Needs you first, then crew, then recent activity.
        const dr = STATUS_RANK[bucket(x)] - STATUS_RANK[bucket(y)]
        if (dr) return dr
        const dc = (y.crew ? 1 : 0) - (x.crew ? 1 : 0)
        if (dc) return dc
        const dt = tsOf(y) - tsOf(x)
        if (dt) return dt
      }
      return (y.crew ? 1 : 0) - (x.crew ? 1 : 0) || titleOf(x).localeCompare(titleOf(y))
    })

  const createSpace = async (e) => {
    e.preventDefault()
    const label = newSpaceName.trim()
    if (!label || savingSpace) return
    setSavingSpace(true)
    setSpaceErr('')
    try {
      const res = await api('/workspaces', { method: 'POST', body: { label } })
      setNewSpaceName('')
      setAddingSpace(false)
      if (res?.id) setSpace(res.id)
    } catch (err) {
      setSpaceErr(err?.message || t("Couldn't create space"))
    } finally {
      setSavingSpace(false)
    }
  }

  const tile = (a) => bucket(a) === 'idle' ? <Line key={a.paneId} a={a} selected={selected === a.paneId} onOpen={onOpen} /> : <Tile key={a.paneId} a={a} failed={agentFailed(a, need)} p={previews.data?.[a.paneId]} selected={selected === a.paneId} onOpen={onOpen} onOpenInHerdr={onOpenInHerdr} onOpenSide={compact ? null : (id) => onOpen(id, { toSide: true })} />

  const showEarlier = earlier.length > 0 && (filter === 'all' || filter === 'idle')
  const underMore = compact && typeof action === 'function'
  const controls = (
    <div className="board-controls" aria-label={t('Group and sort agents')}>
      <label className="board-ctrl">
        <Icon name="layers" size={13} />
        <span className="board-ctrl-label">{t('Group')}</span>
        <select className="board-group-select" value={groupBy} onChange={(e) => setGroup(e.target.value)} aria-label={t('Group by')}>
          {GROUP_MODES.filter(([id]) => id !== 'space' || hasSpaces).map(([id, label]) => (
            <option key={id} value={id}>{t(label)}</option>
          ))}
        </select>
      </label>
      <label className="board-ctrl">
        <Icon name="sort" size={13} />
        <span className="board-ctrl-label">{t('Sort')}</span>
        <select className="board-sort-select" value={sortBy} onChange={(e) => setSort(e.target.value)} aria-label={t('Sort by')}>
          {SORT_MODES.filter(([id]) => id !== 'space' || hasSpaces).map(([id, label]) => (
            <option key={id} value={id}>{t(label)}</option>
          ))}
        </select>
      </label>
    </div>
  )

  // Build grouped sections according to groupBy ('status' | 'space' | 'none').
  const renderGrouped = () => {
    if (groupBy === 'status' && filter === 'all') {
      return FILTERS.slice(1).map(([id, label]) => {
        const group = shown.filter((a) => bucket(a) === id)
        return group.length > 0 && (
          <section key={id} className="board-group" aria-label={t(label)}>
            <h3 className="bgroup-head"><StatusDot status={id} size={7} />{t(label)}<span className="fcount">{group.length}</span></h3>
            {group.map(tile)}
          </section>
        )
      })
    }
    if (groupBy === 'space' && hasSpaces) {
      const buckets = []
      const seen = new Set()
      for (const w of spaces) {
        const group = shown.filter((a) => a.workspaceId === w.id)
        if (!group.length) continue
        seen.add(w.id)
        buckets.push({ id: w.id, label: w.label, group })
      }
      const rest = shown.filter((a) => !seen.has(a.workspaceId))
      if (rest.length) buckets.push({ id: '__other', label: t('Other'), group: rest })
      return buckets.map(({ id, label, group }) => {
        const needN = group.filter((a) => bucket(a) === 'blocked').length
        return (
          <section key={id} className="board-group" data-space-group={id} aria-label={label}>
            <h3 className="bgroup-head">
              <Icon name="folder" size={12} className="bgroup-space-icon" />
              <span>{label}</span>
              <span className="fcount">{group.length}</span>
              {needN > 0 && <span className="bgroup-needs">{needWords(needN)}</span>}
            </h3>
            {group.map(tile)}
          </section>
        )
      })
    }
    return shown.map(tile)
  }

  return (
    <section className={`pane board ${minimized ? 'is-min' : ''}`} aria-label={t('Agents')}>
      <PaneHeader icon={icon} title={title} subtitle={[on && t('On {name}', { name: on }), minimized || tally ? summary(counts) : agentsSaid(inSpace.length)].filter(Boolean).join(' · ')}
        minimized={minimized} maximized={maximized} onMinimize={onMinimize} onMaximize={onMaximize}>
        {!minimized && !compact && (
          <div className="chips" role="tablist" aria-label={t('Filter agents')}>
            {FILTERS.map(([id, label]) => {
              const n = id === 'all' ? inSpace.length : counts[id] || 0
              if (id !== 'all' && !n && filter !== id) return null
              return (
                <button key={id} role="tab" aria-selected={filter === id} className={`fchip ${filter === id ? 'on' : ''} f-${id}`} onClick={() => setFilter(filter === id ? 'all' : id)}>
                  {id !== 'all' && <StatusDot status={id} size={7} />}{t(label)}<span className="fcount">{n}</span>
                </button>
              )
            })}
          </div>
        )}
        {/* Issues and the Agent Map under ⋯ (in ⌘K too): the filters are what's needed here. */}
        {!compact && (onIssues || onMap) && (
          <span className="menu-anchor">
            <button type="button" className="win-btn board-more" onClick={() => setMore(!more)} aria-label={t('More')} aria-haspopup="menu" aria-expanded={more} title={t('Issues and the Agent Map')}><Icon name="more" size={14} /></button>
            {more && <Menu onClose={() => setMore(false)} items={[
              onIssues && { icon: 'issue', label: t('Issues'), run: onIssues },
              onMap && { icon: 'grid', label: t('Agent Map'), run: onMap },
            ]} />}
          </span>
        )}
        {underMore ? action([{ icon: 'sort', label: t('Group and sort…'), run: () => setArranging(true) }]) : action}
      </PaneHeader>
      {!minimized && onSearch && <AgentFind value={find} onChange={setFind} />}
      {!minimized && compact && <SignedOutNotes agents={fleet?.agents} />}
      {/* Spaces strip on phone (where there is no desktop sidebar) so users can browse, filter, and create Spaces. */}
      {!minimized && compact && !finding && hasSpaces && (
        <>
          <div className="board-spaces" role="tablist" aria-label={t('Spaces')}>
            <button type="button" role="tab" aria-selected={activeSpace === 'all'} className={`bspace-chip ${activeSpace === 'all' ? 'on' : ''}`} onClick={() => setSpace('all')}>
              <span>{t('All spaces')}</span>
              <span className="fcount">{split(all).shown.length}</span>
            </button>
            {spaces.map((w) => {
              const list = split(all).shown.filter((a) => a.workspaceId === w.id)
              const hasNeed = list.some((a) => bucket(a) === 'blocked')
              return (
                <button key={w.id} type="button" role="tab" aria-selected={activeSpace === w.id} data-space-chip={w.id} className={`bspace-chip ${activeSpace === w.id ? 'on' : ''}`} title={w.label} onClick={() => setSpace(activeSpace === w.id ? 'all' : w.id)}>
                  {hasNeed && <span className="bspace-dot" aria-hidden="true" />}
                  <span className="bspace-name">{w.label}</span>
                  <span className="fcount">{list.length}</span>
                </button>
              )
            })}
            <button type="button" className="bspace-chip bspace-add" onClick={() => { setAddingSpace((v) => !v); setSpaceErr('') }} aria-label={t('New space')} title={t('New space (group agents by folder or topic)')}>
              <Icon name="folder-plus" size={13} /><span>{renamed(tx('New Space'), tx('New space'))}</span>
            </button>
          </div>
          {addingSpace && (
            <form className="bspace-new" onSubmit={createSpace}>
              <input type="text" value={newSpaceName} onChange={(e) => setNewSpaceName(e.target.value)} placeholder={t('New space name…')} aria-label={t('New space name')} maxLength={60} autoFocus />
              <button type="submit" className="btn small primary" disabled={!newSpaceName.trim() || savingSpace}>{t('Add')}</button>
              <button type="button" className="btn small" onClick={() => { setAddingSpace(false); setNewSpaceName(''); setSpaceErr('') }}>{t('Cancel')}</button>
            </form>
          )}
          {/* The space picked: a new agent in it, and its account. */}
          {here && onNewHere && (
            <div className="bspace-here">
              <button type="button" className="btn small" onClick={() => onNewHere({ workspaceId: here.id, cwd: inSpace.find((a) => !a.cloud)?.cwd })}><Icon name="agent-plus" size={13} /> {t('New agent here')}</button>
              {here.accounts ? <SpaceAccountTag space={here} /> : <button type="button" className="ghost-btn" onClick={() => spaceAccounts(here.id)}><Icon name="users" size={12} /> {t('Accounts…')}</button>}
            </div>
          )}
          {spaceErr && <p className="muted small" style={{ padding: '2px 14px 0', color: 'var(--needs)' }} role="alert">{spaceErr}</p>}
        </>
      )}
      {/* A phone: every state at a glance, all five in one row that fits, each a filter. */}
      {!minimized && compact && !finding && (
        <div className="board-stats" role="tablist" aria-label={t('Filter agents')}>
          {FILTERS.map(([id, label]) => {
            const n = id === 'all' ? inSpace.length : counts[id] || 0
            return (
              <button key={id} role="tab" aria-selected={filter === id} className={`bstat s-${id} ${filter === id ? 'on' : ''} ${n ? '' : 'none'}`} onClick={() => setFilter(id)}>
                <b>{n}</b><span>{t(label)}</span>
              </button>
            )
          })}
        </div>
      )}
      {/* Group by and Sort by: under the phone's ⋯, so its agents start near the top; here otherwise. */}
      {!minimized && !underMore && !finding && (compact || all.length > 1) && controls}
      {!minimized && underMore && arranging && (
        <Dialog title={t('Group and sort')} onClose={() => setArranging(false)}>
          {controls}
          <div className="mt-dialog-acts"><button type="button" className="btn small primary" onClick={() => setArranging(false)}>{t('Done')}</button></div>
        </Dialog>
      )}
      {!minimized && (
        <div className={`board-grid ${compact ? 'compact' : ''}`}>
          {finding ? <>{shown.map(tile)}<SearchEverything q={find.trim()} none={!shown.length} onSearch={onSearch} /></> : renderGrouped()}
          {showEarlier && !finding && (
            <section className="board-group board-earlier" aria-label={t('Earlier')}>
              <EarlierFold n={earlier.length} open={earlierOpen} onToggle={() => setEarlierOpen(!earlierOpen)} />
              {earlierOpen && earlier.map((a) => <Line key={a.paneId} a={a} selected={selected === a.paneId} onOpen={onOpen} />)}
            </section>
          )}
          {fleet && !finding && !shown.length && !showEarlier && (filter === 'all' && activeSpace === 'all' && empty ? empty
            : activeSpace !== 'all' ? (
              <NextStep inline className="empty-note" icon="folder" color="gray" title={t('No agents in this space right now.')}
                actions={<button type="button" className="btn small" onClick={() => setSpace('all')}>{t('Show all spaces')}</button>}>
                {t('Start an agent in it, or pick another space.')}
              </NextStep>
            ) : filter === 'all' ? (
              <NextStep inline icon="grid" color="blue" title={t('No other agents yet.')}
                actions={<button type="button" className="btn small primary" onClick={() => onOpen('view:new')}><Icon name="agent-plus" size={13} /> {t('Start an agent')}</button>}>
                {t('Give one a task in a folder of yours, or ask Chief of Staff to hand it to the right one.')}
              </NextStep>
            ) : (
              <NextStep inline className="empty-note" icon="search" color="gray" title={t('Nothing matches this filter.')}
                actions={<button type="button" className="btn small" onClick={() => setFilter('all')}>{t('Show all')}</button>}>
                {t('No agent is in this state right now.')}
              </NextStep>
            ))}
        </div>
      )}
    </section>
  )
}

const agentsSaid = (n) => (n === 0 ? t('No agents') : n === 1 ? t('1 agent') : t('{n} agents', { n }))
function summary(c) {
  const parts = []
  if (c.blocked) parts.push(needWords(c.blocked))
  if (c.working) parts.push(t('{n} working', { n: c.working }))
  if (c.done) parts.push(t('{n} done', { n: c.done }))
  if (c.idle) parts.push(t('{n} idle', { n: c.idle }))
  return parts.join(' · ') || t('No agents')
}

// The phone's Agents tab: New, its one main action, and Issues and the Agent Map under ⋯ (in ⌘K too).
export function AgentsActs({ onIssues, onMap, onNew, more: extra = [] }) {
  const [more, setMore] = useState(false)
  return (
    <span className="m-acts">
      <button type="button" className="btn small primary" onClick={onNew}><Icon name="agent-plus" size={13} /> {renamed(tx('New Agent'), tx('New agent'))}</button>
      <span className="menu-anchor">
        <button type="button" className="btn small m-acts-more" onClick={() => setMore(!more)} aria-label={t('More')} aria-haspopup="menu" aria-expanded={more} title={t('Issues, the Agent Map, and how agents are grouped and sorted')}><Icon name="more" size={14} /></button>
        {more && <Menu onClose={() => setMore(false)} items={[
          { icon: 'issue', label: t('Issues'), run: onIssues },
          { icon: 'map', label: t('Agent Map'), run: onMap },
          ...extra,
        ]} />}
      </span>
    </span>
  )
}
