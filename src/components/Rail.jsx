import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon, { StatusDot, NavIcon } from './Icon.jsx'
import { usePersisted } from './layout.jsx'
import { api, usePoll, fmtRelative, openInTerminal, cloudOnly } from '../api.js'
import { useFolders, useFolderShown } from '../folders.js'
import { CloudMark, linkOf, whereOf } from './cloudBits.jsx'
import SessionSwitcher from './Sessions.jsx'
import RailMeetings from './meetings/RailMeetings.jsx'
import RailBots, { MiniBots } from './bots/RailBots.jsx'
import { RailMachines, MiniMachines } from './Machines.jsx'
import { useNeeds, agentNeeds } from '../needs.js'
import { Quiet } from './ErrorBoundary.jsx'
import { openMeeting, useMeetings } from './meetings/recording.jsx'
import { Dialog } from './meetings/tools.jsx'
import { ConductorSpaces } from './Conductor.jsx'
import { whiteboards } from './whiteboard/links.js'
import { t, tn, tx, renamed } from '../i18n/index.js'
import { awayWord } from './Reopening.jsx'
import { SignedOutNotes, SpaceAccountTag, spaceAccountItems } from './SpaceAccounts.jsx'
import MoveFolder from './MoveFolder.jsx'
import { useFeature } from '../trials.js'
import { plainOf } from '../../shared/excerpt.js'
import { standing } from '../../shared/standing.js'
import { openComputerUse } from './remote/remote.js'
import { openProjectMemory, openSpaceMemory } from './memory/open.js'
import { agentName as plainName } from '../agentTitle.js'
import { useFocus } from '../focusmode.js'
import { DraftMark } from '../drafts.jsx'
import { tucked, say, split, settleItems, EarlierFold, Since } from '../settled.jsx'
import { did } from '../undo.js'

// Mirrors herdr's sidebar: numbered workspaces, each with its tabs. Spaces fold,
// every row shows the folder it works in, and a ⋯ menu covers rename/close/copy.
const RANK = { blocked: 0, done: 1, working: 2, idle: 3, unknown: 4 }
const STATUS_LABEL = { blocked: tx('Needs You'), done: tx('Done'), working: tx('Working'), idle: tx('Idle'), unknown: tx('Unknown') }

function worst(agents) {
  return agents.map(standing).reduce((w, s) => ((RANK[s] ?? 9) < (RANK[w] ?? 9) ? s : w), 'unknown')
}

export const tildePath = (p) => (p || '').replace(/^\/Users\/[^/]+/, '~')
// "~/code/acme/api-server" -> "acme/api-server" (full path stays in the tooltip)
export const shortPath = (p) => {
  const t = tildePath(p)
  const parts = t.split('/').filter(Boolean)
  return parts.length <= 2 ? t : parts.slice(-2).join('/')
}

// Rows follow herdr's tab order: an agent tab shows its agents, a shell-only tab
// (dev servers, editors) shows as one row that opens the tab's panes.
export function groupByWorkspace(fleet) {
  // (A bot's session pane is Bots › Sessions', never a row here.)
  const bots = new Set((fleet?.botSessions || []).map((a) => a.paneId))
  const agents = (fleet?.agents || []).filter((a) => !bots.has(a.paneId))
  const tabs = (fleet?.tabs || []).filter((x) => !(x.panes?.length && x.panes.every((p) => bots.has(p.paneId))))
  const spaces = (fleet?.workspaces || []).filter((w) => !bots.size || tabs.some((x) => x.workspaceId === w.id) || agents.some((a) => a.workspaceId === w.id) || !(fleet?.tabs || []).some((x) => x.workspaceId === w.id))
  return spaces.map((w, i) => {
    const list = agents.filter((a) => a.workspaceId === w.id)
    const rows = []
    // herdr's own order (its tab numbers don't change when a tab is moved).
    for (const t of tabs.filter((x) => x.workspaceId === w.id)) {
      const inTab = list.filter((a) => a.tabId === t.tabId)
      if (inTab.length) rows.push(...inTab.map((a) => ({ kind: 'agent', id: a.paneId, agent: a, tab: t })))
      else if (t.panes.length) rows.push({ kind: 'shell', id: `tab:${t.tabId}`, tab: t })
    }
    for (const a of list) if (!rows.some((r) => r.id === a.paneId)) rows.push({ kind: 'agent', id: a.paneId, agent: a, tab: null })
    return { ...w, number: i + 1, agents: list, rows, status: list.length ? worst(list) : 'unknown', cloud: w.id === 'cloud' }
  })
}

const rowCwd = (r) => (r.kind === 'agent' ? r.agent.cwd : r.tab?.panes.find((p) => !p.agent)?.cwd || r.tab?.panes[0]?.cwd)
// On its own branch (a worktree Bridge AI made): { repo, branch, base }, else null.
const rowTree = (r) => (r.kind === 'agent' ? r.agent.worktree : (r.tab?.panes.find((p) => !p.agent) || r.tab?.panes[0])?.worktree) || null
// What an agent is called wherever it's listed (shared/agentname.js); a Chief of Staff thread by its
// topic.
export const agentName = (a) => (a.chief ? (a.thread && !a.thread.main ? a.title : t('Chief of Staff')) : plainName(a))
const rowName = (r) => (r.kind === 'agent' ? agentName(r.agent) : (r.tab.label && !/^\d+$/.test(r.tab.label) ? r.tab.label : t('shell')))

// own: it works on its own branch, in a worktree Bridge AI made.
function GitBit({ g, own }) {
  if (!g?.branch) return null
  return (
    <span className={`git-bit ${own ? 'own' : ''}`} title={`${own ? `${t('Own branch, in its own folder:')} ` : ''}${g.branch}${g.dirty ? `, ${g.dirty === 1 ? t('{n} uncommitted change', { n: g.dirty }) : t('{n} uncommitted changes', { n: g.dirty })}` : g.dirty === 0 ? `, ${t('clean')}` : g.skipped ? `, ${t('changes not read')}` : ''}`}>
      <Icon name="branch" size={10} /><span className="gb-name">{g.branch}</span>{g.dirty > 0 && <b>+{g.dirty}</b>}
    </span>
  )
}
// A folder's branch and changes, asked for while they're on screen (src/folders.js).
function FolderLine({ r, className = 'tab-path', children }) {
  const pane = r.kind === 'agent' ? r.agent.paneId : (r.tab?.panes.find((p) => !p.agent) || r.tab?.panes[0])?.paneId
  return <span ref={useFolderShown(pane, rowCwd(r))} className={className}>{children}</span>
}
// What a close did with the worktrees of the agents in it (server: worktrees.tidy).
// And how its Conductor archive script went (conductor.js), or why it didn't run.
const archiveNote = (a) => (!a ? null : a.skipped ? t("Its Conductor archive script didn't run: {why}.", { why: a.skipped })
  : a.status === 'done' ? t('Its Conductor archive script ran.') : a.code != null ? t('Its Conductor archive script failed (exit code {code}).', { code: a.code }) : t('Its Conductor archive script was stopped.'))
const closedNote = (label, r) => [t('Closed {name}.', { name: label }), ...(r?.worktrees || []).flatMap((w) => [w.removed
  ? t('Its branch {branch} is kept; its folder is removed.', { branch: w.branch })
  : t('Kept its folder on {branch}: {path}.', { branch: w.branch, path: w.kept }), archiveNote(w.archive)].filter(Boolean))].join(' ')

// Small dropdown that closes on outside click or Esc.
export function Menu({ items, onClose, align = 'right' }) {
  const ref = useRef(null)
  // Upwards where what it's in ends just below (the last row of a list, over a phone's tabs).
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    let box = el.parentElement
    while (box && box !== document.body && !/auto|scroll|hidden|clip/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    const r = el.getBoundingClientRect(), in_ = box && box !== document.body ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight }
    const from = el.parentElement.getBoundingClientRect()
    if (r.bottom > Math.min(in_.bottom, window.innerHeight) && from.top - r.height > Math.max(in_.top, 0)) setUp(true)
  }, [])
  useEffect(() => {
    const down = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const key = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [onClose])
  return (
    <div className={`menu ${align}${up ? ' up' : ''}`} ref={ref} role="menu">
      {items.filter(Boolean).map((it, i) => it === '-' ? <div key={i} className="menu-sep" /> : (
        <button key={it.label} type="button" role="menuitem" className={`menu-item ${it.danger ? 'danger' : ''}`} disabled={!!it.disabled} aria-busy={it.busy || undefined} onClick={() => { onClose(); it.run() }}>
          <Icon name={it.icon} size={13} /> {it.label}
        </button>
      ))}
    </div>
  )
}

// A name edited where it shows: Enter keeps it (null when it's empty or the same), Esc or a click
// elsewhere puts it back. The tabs above the agents (TabStrip.jsx) rename a tab with it too.
export function InlineRename({ value, onDone, className = 'rail-rename' }) {
  const [v, setV] = useState(value)
  return (
    <input className={className} autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === 'Enter') onDone(v.trim() && v.trim() !== value ? v.trim() : null); if (e.key === 'Escape') onDone(null) }}
      onBlur={() => onDone(null)} aria-label={t('New name')} />
  )
}

// Hover card for the closed sidebar: what the dot stands for, at a glance.
function HoverCard({ row, rect, git, preview }) {
  if (!row || !rect) return null
  const a = row.agent
  const cwd = rowCwd(row)
  // Rendered on <body> so no panel's stacking layer can cover it.
  return createPortal(
    <div className="hover-card" style={{ top: Math.min(rect.top - 6, window.innerHeight - 200), left: rect.right + 10 }} role="tooltip">
      <div className="hc-crumb">{row.tab?.workspace || a?.workspace}{row.tab && ` › ${row.tab.label}`}</div>
      <div className="hc-title">
        {a ? <StatusDot status={standing(a)} size={8} /> : <Icon name="terminal" size={12} />}
        <b>{rowName(row)}</b>
      </div>
      <div className="hc-meta">
        {a ? <span>{a.cloud?.failed ? t('Failed') : awayWord(a) || t(STATUS_LABEL[standing(a)])} · {a.cloud ? t('{name} cloud', { name: a.cloud.label }) : a.kind}</span> : <span>{row.tab.panes.length === 1 ? t('{n} pane', { n: row.tab.panes.length }) : t('{n} panes', { n: row.tab.panes.length })}</span>}
        {preview?.ts && <span>{fmtRelative(preview.ts)}</span>}
      </div>
      {preview?.text && <p className="hc-preview">{plainOf(preview.text)}</p>}
      {a?.cloud
        ? <div className="hc-path"><Icon name="cloud" size={11} /> <span>{a.cloud.label}{whereOf(a.cloud) ? ` · ${whereOf(a.cloud)}` : ''}</span></div>
        : <div className="hc-path"><Icon name="folder" size={11} /> <FolderLine r={row} className="">{tildePath(cwd)}</FolderLine></div>}
      {git && <div className="hc-path"><GitBit g={git} own={!!rowTree(row)} /></div>}
    </div>,
    document.body,
  )
}

// New (Home: start something) and Meetings sit above the spaces, and Bots with your bots just over
// them; a red dot while a meeting records.
// With Home on (unless you turn it off), Home is the first row, with what needs you on every device (needs).
// Dictations are a tab of Meetings (Meetings.jsx), so Meetings is marked while they show.
// pinned: with Home on, the places pinned back to the sidebar from their tiles' menus (Studio, Tools,
// Your Other Computers): the sidebar is Home, Chief of Staff, Meetings, Computer Use, Bots and your
// spaces, and the rest are tiles on Home, in ⌘K, or pinned back. With Home off (null), every place
// has its row.
export default function Rail({ fleet, live, collapsed, onToggle, selected, onOpen, onOpenInHerdr, onOpenFiles, onNewAgent, onNewTerminal, onHistory, onMeetings, recording, needs = 0, pinned = null }) {
  const need = useNeeds() // which agents need you, as every count has it (needs.js)
  const focused = useFocus().on // Focus (src/focusmode.js): only what needs you is counted
  const sideHas = (id) => !pinned || pinned.includes(id)
  // Studio, where there's a computer to keep files on (not the demo or the phone apps' Cloud agents):
  // its home is every file on your computers. Whiteboards are one of Studio's kinds and Folders its
  // home, so neither has a row of its own.
  const inStudio = String(selected || '').startsWith('view:studio')
  const home = useFeature('home') // Settings › You › Home
  // Tools (Your Features): its page, one row under Studio; not in the phone apps' Cloud agents.
  const tools = useFeature('tools') && !cloudOnly
  // Computer Use: its box (ScreenPilot.jsx), one row under Tools, always there as Meetings is (not in
  // the phone apps' Cloud agents). Where this screen can't be used, the box says why.
  const computerUse = !cloudOnly
  // Insights: every session with your coding agents and your week, one row under Computer Use, always
  // there (not in the phone apps' Cloud agents, which have no logs of yours to read).
  const insights = !cloudOnly
  // Open Models: the open models this computer can run, one row under Insights, always there (not in
  // the phone apps' Cloud agents, which have no computer to run one on).
  const openModels = !cloudOnly
  const quota = usePoll('/quota', 5 * 60 * 1000, { enabled: !cloudOnly }) // your accounts, for a space's menu
  const [launching, setLaunching] = useState(false)
  const [error, setError] = useState(null)
  const [closedWs, setClosedWs] = usePersisted('cc-rail-closed', {})
  // Spaces fold under their heading, as Slack's and Linear's sections do, out of sight but for how
  // many there are (or how many need you); open to start with, kept on this computer. The rows above
  // them (Home to Studio, and Devices) don't fold: there are few, and each is a way in. The sidebar
  // scrolls as one with Spaces' heading kept in sight (styles.css .rail-head).
  const [spacesOpen, setSpacesOpen] = usePersisted('cc-rail-spaces', true)
  // Meetings, listed under their row like a space's tabs: open once you go to Meetings.
  const [meetingsOpen, setMeetingsOpen] = usePersisted('cc-rail-meetings', false)
  // Studio, Tools, Computer Use, Insights and Open Models are under More, as they are on a phone.
  // More is open while you're finding your way; from your fourth agent on, it starts folded, so your
  // agents are in sight as the app opens. Never folded while you're looking (settled as the page
  // loads), and as you left it once you've opened or folded it yourself.
  const [placesOpen, setPlacesOpen] = usePersisted('cc-rail-places', null)
  const crowd = useRef(null)
  if (crowd.current === null && fleet?.agents) crowd.current = fleet.agents.filter((a) => !a.chief && !a.shellTab).length >= 4
  const moreOpen = placesOpen ?? !crowd.current
  const underMore = [whiteboards && sideHas('studio'), tools && sideHas('tools'), computerUse, insights, openModels].filter(Boolean).length
  const [menu, setMenu] = useState(null) // row id or `ws:<id>`
  const [renaming, setRenaming] = useState(null) // { kind: 'tab'|'ws', id }
  const [hover, setHover] = useState(null) // { row, rect }
  const [flash, setFlash] = useState(null)
  const [drag, setDrag] = useState(null) // { kind: 'ws'|'tab', id, ws, name, rowId }
  const [naming, setNaming] = useState(false) // the "New space" name box
  const [moving, setMoving] = useState(null) // a tab whose "Move to space" list is open
  const [movingFolder, setMovingFolder] = useState(null) // the agent being moved to another folder, as it was then
  const [over, setOver] = useState(null) // { id, after }
  const [pending, setPending] = useState(null) // optimistic order of space ids until the server confirms
  // Record a meeting now, from beside Meetings (for the calendar event on now, if there is one).
  // While one records, it asks first: stop that one and record a new one, or open it.
  const meet = useMeetings()
  const [recAsk, setRecAsk] = useState(false)
  const [recErr, setRecErr] = useState(null)
  const [recBusy, setRecBusy] = useState(false)
  useEffect(() => { if (!recErr) return; const t = setTimeout(() => setRecErr(null), 8000); return () => clearTimeout(t) }, [recErr])
  const recordNow = async ({ fresh = false } = {}) => {
    setRecErr(null)
    if (meet?.rec && !fresh) { setRecAsk(true); return }
    setRecBusy(true)
    try {
      if (fresh && meet?.rec) await meet.stop()
      setMeetingsOpen(true)
      await meet.startNow()
    } catch (e) { setRecErr(e.message) } finally { setRecBusy(false); setRecAsk(false) }
  }
  let groups = groupByWorkspace(fleet)
  if (pending) {
    const pos = Object.fromEntries(pending.map((id, i) => [id, i]))
    if (groups.every((g) => g.id in pos)) groups = [...groups].sort((a, b) => pos[a.id] - pos[b.id]).map((g, i) => ({ ...g, number: i + 1 }))
  }
  useEffect(() => { setPending(null) }, [fleet])
  // The chief of staff has one place: its row at the top, like New and Meetings, which opens its Main
  // thread or starts it (and ⌘K). Its other threads are listed under that row, so its own space
  // isn't listed again with the others (unless something else is in it). The row says what it does
  // until you've opened it from there once.
  const chief = fleet?.agents?.find((a) => a.chief && a.thread?.main) || fleet?.agents?.find((a) => a.chief)
  const chiefOn = !!chief && selected === chief.paneId
  const threads = (fleet?.agents || []).filter((a) => a.chief && a !== chief)
    .sort((x, y) => (Number(String(x.thread?.id || '').replace(/^t/, '')) || 1e9) - (Number(String(y.thread?.id || '').replace(/^t/, '')) || 1e9))
  const [chiefKnown, setChiefKnown] = usePersisted('cc-chief-known', false)
  const chiefWhat = t('Tell it what you need. It sends the work to the right agent, starts new ones when nothing fits, and tells you when they finish.')
  const isChiefRow = (r) => r.kind === 'agent' && !!r.agent.chief
  // A space's rows, less the chief's; a space that held only the chief's isn't listed.
  const rowsOf = (g) => g.rows.filter((r) => !isChiefRow(r))
  const listed = (g) => !g.rows.length || g.rows.some((r) => !isChiefRow(r))
  // A space's way into its project's memory (BR-299): its ⋯ always has Project Memory. The project is
  // the one of its agents' folders with something in it, else the one they're in (openSpaceMemory),
  // with nothing in it yet. (The list is told again as memory changes: api.js, event memory.)
  const memProjects = usePoll('/memory/projects', 120_000, { quiet: 600_000 }).data?.projects || []
  const within = (dir, root) => !!dir && !!root && (dir === root || dir.startsWith(root.endsWith('/') || root.endsWith('\\') ? root : `${root}${root.includes('\\') ? '\\' : '/'}`))
  const memoryOf = (g) => memProjects.filter((p) => p.path).sort((x, y) => (y.kept > 0) - (x.kept > 0)).find((p) => g.rows.some((r) => within(rowTree(r)?.repo || rowCwd(r), p.path))) || null
  const toMemory = (g) => {
    const known = memoryOf(g)
    if (known) { openProjectMemory(known.id); return }
    setError(null)
    openSpaceMemory(g.label, [...new Set(g.rows.map((r) => rowTree(r)?.repo || rowCwd(r)).filter(Boolean))]).catch((e) => setError({ message: t("Project Memory can't be opened: {why}", { why: e.message }) }))
  }
  const previews = usePoll('/previews', 10000, { enabled: collapsed })
  const git = useFolders()
  // An agent on its own branch shows it from the start, before the folder's git status is in.
  const gitOf = (r) => git(rowCwd(r)) || (rowTree(r) ? { branch: rowTree(r).branch } : null)
  // Longer notes (what a close kept, and why) stay up long enough to read.
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), Math.max(2500, flash.length * 60)); return () => clearTimeout(t) }, [flash])

  const launch = async () => {
    setLaunching(true)
    setError(null)
    try { onOpen((await api('/chief/launch', { method: 'POST' })).paneId) } catch (e) { setError({ message: e.message, install: String(e.code || '').startsWith('install:') }) } finally { setLaunching(false) }
  }
  const goChief = () => { setChiefKnown(true); if (chief) onOpen(chief.paneId); else launch() }
  // Its board (the Tasks view): one click from its row, with how many of its helpers are at work.
  const helpersAtWork = (fleet?.agents || []).filter((a) => a.helper && standing(a) === 'working').length
  const goBoard = () => { setChiefKnown(true); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: chief.paneId, view: 'tasks' } })) }
  const chiefTab = chief && (fleet?.tabs || []).find((x) => x.tabId === chief.tabId)
  // A space's quiet agents fold under one line, Earlier (settled.jsx), closed to start with; a space
  // with nothing else in sight folds to its heading, until you open it (closedWs[id] false).
  const [earlierOpen, setEarlierOpen] = usePersisted('cc-rail-earlier', {})
  const allQuiet = (g) => { const rows = rowsOf(g); return rows.length > 0 && !split(rows, (r) => r.agent).shown.length }
  const isClosed = (g) => (g.id in closedWs ? !!closedWs[g.id] : allQuiet(g))
  const earlierShown = (g) => (g.id in earlierOpen ? !!earlierOpen[g.id] : allQuiet(g))
  const toggleEarlier = (g) => { const v = !earlierShown(g); setEarlierOpen((o) => ({ ...o, [g.id]: v })) }
  const allClosed = groups.length > 0 && groups.every(isClosed)
  const setAll = (closed) => setClosedWs(Object.fromEntries(groups.map((g) => [g.id, closed])))
  const toggleWs = (g) => { const v = !isClosed(g); setClosedWs((c) => ({ ...c, [g.id]: v })) }

  // ok: the note to show after, or a function of the reply that makes it.
  const act = async (fn, ok) => { try { const r = await fn(); if (ok) setFlash(typeof ok === 'function' ? ok(r) : ok) } catch (e) { setFlash(e.message) } }
  const copy = (text) => { navigator.clipboard?.writeText(text).then(() => setFlash(t('Path copied')), () => setFlash(text)) }
  const rename = async (label) => {
    const r = renaming
    setRenaming(null)
    if (!label) return
    await act(() => api(r.kind === 'ws' ? `/workspaces/${encodeURIComponent(r.id)}/rename` : `/tabs/${encodeURIComponent(r.id)}/rename`, { method: 'POST', body: { label } }))
  }
  // What closing does to the agents in it: each one's conversation is kept, or why it can't be opened
  // again. (Not said by a Bridge AI from before: reopens isn't there.)
  const keptWords = (list) => {
    const agents = list.filter((a) => !a.cloud && a.reopens !== undefined)
    if (!agents.length) return ''
    const lost = agents.filter((a) => !a.reopens)
    if (!lost.length) return agents.length === 1 ? t('Its conversation is kept, and you can open it again from History.') : t('Their conversations are kept, and you can open them again from History.')
    const names = lost.map(agentName).join(', ')
    const why = lost.length > 1 ? t("These can't be opened again once closed: {names}.", { names }) : lost[0].sessionId ? t("{name} can't be opened again once closed: {kind} doesn't go back to an earlier conversation.", { name: names, kind: lost[0].kindLabel || lost[0].kind }) : t("{name} can't be opened again once closed: Bridge AI knows of no conversation of its own to go back to.", { name: names })
    return lost.length < agents.length ? `${why} ${t('The others are kept, and you can open them again from History.')}` : why
  }
  // What's still held for them (server/notsent.js): not sent once they're closed, and where it is then.
  const waitsWords = (list) => {
    const n = (reopens) => list.filter((a) => !a.cloud && !!a.reopens === reopens).reduce((s, a) => s + (fleet?.queue?.[a.paneId] || []).filter((x) => !x.pick).length, 0)
    const back = n(true), start = n(false)
    return [
      back === 1 ? t('1 message still waits to be sent. It won\'t be once this is closed: it\'s there when you open the agent again.') : back > 1 ? t('{n} messages still wait to be sent. They won\'t be once this is closed: they\'re there when you open the agent again.', { n: back }) : '',
      start === 1 ? t('1 message still waits to be sent. It won\'t be once this is closed: it goes back in the box where you start an agent.') : start > 1 ? t('{n} messages still wait to be sent. They won\'t be once this is closed: they go back in the box where you start an agent.', { n: start }) : '',
    ].filter(Boolean).join('\n\n')
  }
  // told: what waits for them was said as you closed them.
  const closeAndSay = async (path, label, told) => {
    try {
      const r = await api(path, { method: 'POST', body: { told: !!told } })
      const kept = r?.closed || []
      did({ text: closedNote(label, r), ...(kept.length ? { undo: async () => {
        let first = null, fresh = 0
        for (const c of kept) { const out = await api('/sessions/resume', { method: 'POST', body: c }); first ||= out.paneId; if (out.fresh) fresh++ }
        if (first) onOpen(first)
        return fresh ? t('Opened {name} again. It had no conversation yet, so it starts fresh.', { name: label }) : t('Opened {name} again, in its conversation.', { name: label })
      } } : {}) })
    } catch (e) { say(e.message) }
  }
  const closeTab = (tab) => {
    const n = tab.panes.length
    const own = tab.panes.some((p) => p.worktree)
    const mine = (fleet?.agents || []).filter((a) => a.tabId === tab.tabId)
    const kept = keptWords(mine), waits = waitsWords(mine)
    if (!window.confirm(`${t('Close the tab "{name}"?', { name: tab.label })}\n\n${n === 1 ? t('This ends the process running in it, the same as closing it in the terminal.') : t('This ends all {n} processes running in it, the same as closing it in the terminal.', { n })}${kept ? `\n\n${kept}` : ''}${waits ? `\n\n${waits}` : ''}${own ? `\n\n${t('Its own branch stays. Its folder is removed only if nothing would be lost (no uncommitted changes, no commits that are only there).')}` : ''}`)) return
    closeAndSay(`/tabs/${encodeURIComponent(tab.tabId)}/close`, tab.label, waits)
  }
  // Reorder spaces (and tabs inside a space); herdr gets the same order.
  const moveWs = (id, to) => {
    const ids = groups.map((g) => g.id)
    const from = ids.indexOf(id)
    if (from < 0 || to === from || to === from + 1) return
    const next = ids.filter((x) => x !== id)
    next.splice(to > from ? to - 1 : to, 0, id)
    setPending(next)
    act(() => api(`/workspaces/${encodeURIComponent(id)}/move`, { method: 'POST', body: { index: to } }))
  }
  const moveTab = (g, tabId, to) => {
    const tabs = [...new Set(g.rows.filter((r) => r.tab).map((r) => r.tab.tabId))]
    const from = tabs.indexOf(tabId)
    if (from < 0 || to === from || to === from + 1) return
    act(() => api(`/tabs/${encodeURIComponent(tabId)}/move`, { method: 'POST', body: { index: to } }))
  }
  // Move a tab into another space (at `index` among its tabs, or last), or into a new space
  // (newSpace: its name). herdr gives moved panes new ids, so the open one is followed there.
  const moveToSpace = (d, { workspaceId, newSpace, index }) => act(async () => {
    const out = await api(`/tabs/${encodeURIComponent(d.id)}/move`, { method: 'POST', body: { workspaceId, newSpace, index } })
    if (selected && selected === d.rowId) {
      const next = d.rowId.startsWith('tab:') ? `tab:${out.tabId}` : out.moved?.[d.rowId]
      if (next && next !== d.rowId) onOpen(next)
    }
  }, newSpace ? t('Moved to a new space, {name}', { name: newSpace }) : groups.find((g) => g.id === workspaceId)?.label ? t('Moved to {name}', { name: groups.find((g) => g.id === workspaceId).label }) : t('Moved to that space'))
  const createSpace = async (label) => {
    setNaming(false)
    if (!label) return
    await act(() => api('/workspaces', { method: 'POST', body: { label } }), t('Made {name}. Start an agent in it with +, or drag one in.', { name: label }))
  }
  const dropOn = (e, id) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { id, after: e.clientY > r.top + r.height / 2 }
  }
  const endDrag = () => { setDrag(null); setOver(null) }

  // A cloud agent's ⋯ menu: its pull request or page, notifications, Stop, and no longer following it.
  const cloudItems = (a) => {
    const c = a.cloud
    const link = linkOf(c)
    const pid = encodeURIComponent(a.paneId)
    return [
      link && { icon: 'external', label: link.label, run: () => window.open(link.href, '_blank', 'noopener') },
      c.prUrl && c.url && { icon: 'external', label: c.urlLabel || t('Open in {name}', { name: c.label }), run: () => window.open(c.url, '_blank', 'noopener') },
      { icon: a.muted ? 'bell' : 'bell-off', label: a.muted ? t('Unmute notifications') : t('Mute notifications'),
        run: () => act(() => api(`/agents/${pid}/mute`, { method: 'POST', body: { muted: !a.muted } }), a.muted ? t('Notifications back on') : t('Muted until you unmute it')) },
      ...settleItems(a),
      a.status === 'working' && c.canStop && { icon: 'stop', label: t('Stop'), run: () => act(() => api(`/cloud/agents/${pid}/stop`, { method: 'POST' }), t('Asked it to stop')) },
      '-',
      { icon: 'x', label: t('Remove from Bridge AI…'), danger: true, run: () => {
        if (!window.confirm(`${t('Stop following "{name}" in Bridge AI?', { name: a.title })}\n\n${t('The agent stays in {where}, with its branch and any pull request.', { where: c.label })}`)) return
        act(() => api(`/cloud/agents/${pid}`, { method: 'DELETE' }), t("Removed {name}. It's still in {where}.", { name: a.title, where: c.label }))
      } },
    ]
  }

  const closeWs = (g) => {
    const waits = waitsWords(g.agents)
    if (!window.confirm(`${t('Close the space "{name}" and all {n} of its tabs?', { name: g.label, n: g.rows.length })}\n\n${t('Everything running in it stops, the same as closing it in the terminal.')}${keptWords(g.agents) ? `\n\n${keptWords(g.agents)}` : ''}${waits ? `\n\n${waits}` : ''}`)) return
    closeAndSay(`/workspaces/${encodeURIComponent(g.id)}/close`, g.label, waits)
  }

  const spaceOf = (id) => (fleet?.workspaces || []).find((w) => w.id === id) || { id }
  if (collapsed) {
    return (
      <nav className="rail collapsed" aria-label={t('Workspaces')} data-tour="agents" onMouseLeave={() => setHover(null)}>
        <button className={`mini-nav mini-new ${selected === 'view:new' ? 'on' : ''}`} data-tour="new-agent" onClick={() => onNewAgent?.()} aria-label={renamed(tx('New Agent'), tx('New agent'))} title={renamed(tx('New Agent'), tx('New agent'))}><Icon name="agent-plus" size={16} /></button>
        {home && <button className={`mini-nav ${selected === 'view:home' ? 'on' : ''}`} onClick={() => onOpen('view:home')} aria-label={needs ? t('Home ({n} need you)', { n: needs }) : t('Home')} title={t('Home')}><NavIcon icon="home" />{needs > 0 && <span className="mini-needs" />}</button>}
        {!fleet?.down && <button className={`mini-nav ${chiefOn ? 'on' : ''}`} data-tour="chief" onClick={goChief} disabled={launching} aria-label={t('Chief of Staff')} title={`${t('Chief of Staff')}\n${chiefWhat}`}><NavIcon icon="helm" />{(chief?.status === 'blocked' || threads.some((a) => a.status === 'blocked')) && <span className="mini-needs" />}</button>}
        <button className={`mini-nav ${String(selected || '').startsWith('view:meeting') ? 'on' : ''}`} onClick={() => onMeetings?.()} aria-label={recording ? t('Meetings (recording)') : t('Meetings')} title={t('Meetings')}><NavIcon icon="meeting" />{recording && <span className="rec-dot mini-rec" />}</button>
        {whiteboards && sideHas('studio') && <button className={`mini-nav ${inStudio ? 'on' : ''}`} onClick={() => onOpen('view:studio')} aria-label={t('Studio')} title={t('Studio')}><NavIcon icon="layers" /></button>}
        {tools && sideHas('tools') && <button className={`mini-nav ${selected === 'view:tools' ? 'on' : ''}`} onClick={() => onOpen('view:tools')} aria-label={t('Tools')} title={t('Tools')}><NavIcon icon="toolbox" /></button>}
        {computerUse && <button className="mini-nav" data-place="computer-use" onClick={() => openComputerUse(fleet?.computer)} aria-label={t('Computer Use')} title={t('Computer Use')}><NavIcon icon="pointer" /></button>}
        {insights && <button className={`mini-nav ${selected === 'view:insights' ? 'on' : ''}`} data-place="insights" onClick={() => onOpen('view:insights')} aria-label={t('Insights')} title={t('Insights')}><NavIcon icon="sparkle" color="purple" /></button>}
        {openModels && <button className={`mini-nav ${selected === 'view:models' ? 'on' : ''}`} data-place="models" onClick={() => onOpen('view:models')} aria-label={t('Open Models')} title={t('Open Models')}><NavIcon icon="cube" /></button>}
        {!cloudOnly && sideHas('away') && <Quiet name="Devices"><MiniMachines selected={selected} /></Quiet>}
        <Quiet name="Bots"><MiniBots selected={selected} onOpen={onOpen} /></Quiet>
        <div className="rail-mini">
          {groups.map((g) => [g, split(rowsOf(g), (x) => x.agent).shown]).filter(([, rows]) => rows.length).map(([g, rows]) => (
            <div key={g.id} className="mini-ws">
              <span className="mini-num" title={g.label}>{g.number}</span>
              {rows.map((r) => (
                <button key={r.id} className={`mini-agent ${selected === r.id ? 'on' : ''}`} onClick={() => onOpen(r.id)} aria-label={rowName(r)}
                  onMouseEnter={(e) => setHover({ row: r, rect: e.currentTarget.getBoundingClientRect() })} onFocus={(e) => setHover({ row: r, rect: e.currentTarget.getBoundingClientRect() })} onBlur={() => setHover(null)}>
                  {r.kind === 'agent' ? <StatusDot status={standing(r.agent)} size={9} /> : <Icon name="terminal" size={11} />}
                </button>
              ))}
            </div>
          ))}
        </div>
        <span className={`live-dot ${live ? 'on' : ''}`} title={live ? t('Live') : t('Reconnecting')} />
        {hover && <HoverCard row={hover.row} rect={hover.rect} git={gitOf(hover.row)} preview={hover.row.kind === 'agent' ? previews.data?.[hover.row.id] : null} />}
      </nav>
    )
  }

  const spaceNeeds = groups.filter(listed).reduce((n, g) => n + g.agents.filter((a) => !a.chief && agentNeeds(a, need)).length, 0)
  const spaceCount = groups.filter(listed).length
  const fold = (open, name) => ({ 'aria-expanded': open, 'aria-label': open ? t('Collapse {name}', { name }) : t('Expand {name}', { name }), title: open ? t('Collapse') : t('Expand') })
  return (
    <nav className="rail" aria-label={t('Workspaces')} data-tour="agents">
      {/* The main thing here: always in sight, over what scrolls. */}
      <div className="rail-new"><button type="button" className="btn primary block" data-tour="new-agent" aria-current={selected === 'view:new' ? 'page' : undefined} onClick={() => onNewAgent?.()} title={t('Start an agent')}><Icon name="agent-plus" size={16} /> <span>{renamed(tx('New Agent'), tx('New agent'))}</span></button></div>
      <div className="rail-scroll">
        <div className="rail-nav">
          {home && <button className={`rail-nav-btn rail-home ${selected === 'view:home' || selected === 'view:everything' ? 'on' : ''}`} onClick={() => onOpen('view:home')}><NavIcon icon="home" /> {t('Home')}{needs > 0 && <span className="mc-needs" aria-label={needs === 1 ? t('{n} needs you', { n: needs }) : t('{n} need you', { n: needs })}>{needs}</span>}</button>}
          {!fleet?.down && (
            <div className="rail-nav-row rail-chief-row">
              <button className={`rail-nav-btn rail-chief ${chiefOn ? 'on' : ''}${chiefKnown ? '' : ' fresh'}`} data-tour="chief" onClick={goChief} disabled={launching} title={chiefWhat}>
                <NavIcon icon="helm" />
                <span className="rail-chief-text">
                  <span>{launching ? t('Starting…') : t('Chief of Staff')}</span>
                  {!chiefKnown && <small>{t('Hands work to the right agent')}</small>}
                </span>
                {chief?.status === 'blocked' && <span className="rm-badge" title={t('Needs You')}>!</span>}
              </button>
              {chief && (
                <button type="button" className={`rail-board${helpersAtWork ? ' busy' : ''}`} onClick={goBoard} aria-label={t('Tasks board')}
                  title={!helpersAtWork ? t('Tasks board') : helpersAtWork === 1 ? t('Tasks board: 1 helper at work') : t('Tasks board: {n} helpers at work', { n: helpersAtWork })}>
                  <Icon name="columns" size={13} />{helpersAtWork > 0 && <span className="rail-board-n">{helpersAtWork}</span>}
                </button>
              )}
              {chief && <button className="rail-nav-fold" onClick={() => setMenu(menu === 'chief' ? null : 'chief')} aria-label={t('{name} actions', { name: t('Chief of Staff') })} title={t('More')}><Icon name="more" size={13} /></button>}
              {menu === 'chief' && chief && (
                <Menu onClose={() => setMenu(null)} items={[
                  { icon: 'folder', label: t('Browse folder'), run: () => onOpenFiles?.(chief.paneId) },
                  onOpenInHerdr && { icon: 'external', label: t('Open in Herdr view'), run: () => onOpenInHerdr(chief.paneId) },
                  { icon: chief.muted ? 'bell' : 'bell-off', label: chief.muted ? t('Unmute notifications') : t('Mute notifications'),
                    run: () => act(() => api(`/agents/${encodeURIComponent(chief.paneId)}/mute`, { method: 'POST', body: { muted: !chief.muted } }), chief.muted ? t('Notifications back on') : t('Muted until you unmute it')) },
                  chiefTab && '-',
                  chiefTab && { icon: 'x', label: t('Close tab…'), danger: true, run: () => closeTab(chiefTab) },
                ]} />
              )}
            </div>
          )}
          {/* Its agent not installed yet: said quietly, with where to install it (Settings › Agents). */}
          {error && (
            <p className={`${error.install ? 'muted' : 'error-text'} small rail-rec-err`} role="alert">{error.message}
              {error.install && <> <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'agents' } }))}>{t('Install it')}</button></>}
            </p>
          )}
          {threads.length > 0 && (
            <div className="rail-threads" aria-label={t('Threads')}>
              {threads.map((a) => (
                <button key={a.paneId} type="button" className={`rm-row${selected === a.paneId ? ' on' : ''}`} onClick={() => onOpen(a.paneId)} title={a.title}>
                  <StatusDot status={standing(a)} size={7} /><span className="rm-title">{a.title}</span>
                </button>
              ))}
            </div>
          )}
          <div className="rail-nav-row">
            <button className={`rail-nav-btn ${String(selected || '').startsWith('view:meeting') ? 'on' : ''}`} onClick={() => { setMeetingsOpen(true); onMeetings?.() }}><NavIcon icon="meeting" /> {t('Meetings')}{recording && <span className="rec-dot" aria-label={t('recording')} />}</button>
            {meet && <button className={`rail-rec${meet.rec ? ' busy' : ''}`} onClick={() => recordNow()} disabled={recBusy} aria-label={t('Record a meeting now')} title={meet.rec ? t('Recording "{name}". Click to record a new one', { name: meet.rec.title }) : t('Record a meeting now. Named after the calendar event on now, if there is one')}><Icon name="record" size={13} /></button>}
            <button className="rail-nav-fold" onClick={() => setMeetingsOpen(!meetingsOpen)} aria-expanded={meetingsOpen} aria-label={meetingsOpen ? t('Hide the meetings list') : t('Show the meetings list')} title={meetingsOpen ? t('Hide the list') : t('Show the list')}><Icon name="down" size={12} className={meetingsOpen ? '' : 'rot-up'} /></button>
          </div>
          {recErr && <p className="error-text small rail-rec-err" role="alert">{recErr}</p>}
          {recAsk && meet?.rec && (
            <Dialog title={t('Record a new meeting?')} onClose={() => setRecAsk(false)}>
              <div className="mt-fix">
                <p>{tn('{title} is recording.', { title: <b>{meet.rec.title}</b> })} {t('Stop it and record a new one? It keeps everything recorded so far, and its notes are written as usual.')}</p>
                <div className="mt-dialog-acts">
                  <button type="button" className="ghost-btn" onClick={() => setRecAsk(false)}>{t('Cancel')}</button>
                  <button type="button" className="btn small" onClick={() => { setRecAsk(false); openMeeting(meet.rec.id) }}>{t('Open it')}</button>
                  <button type="button" className="btn small primary" disabled={recBusy} onClick={() => recordNow({ fresh: true })} autoFocus><Icon name="record" size={12} /> {t('Stop it and record a new one')}</button>
                </div>
              </div>
            </Dialog>
          )}
          {meetingsOpen && <Quiet name="Meetings list"><RailMeetings selected={selected} onOpen={openMeeting} /></Quiet>}
          {/* The rest of the places, folded away once there are agents to show (placesOpen); the one you're
              on keeps its row. */}
          {underMore > 1 && (
            <div className="rail-nav-row">
              <button type="button" className="rail-nav-btn rail-more" onClick={() => setPlacesOpen(!moreOpen)} aria-expanded={moreOpen} title={moreOpen ? t('Show fewer') : t('Studio, Tools, Computer Use, Insights and Open Models')}>
                <NavIcon icon="more" /> {t('More')}<Icon name="chevron" size={10} className={`caret ${moreOpen ? 'rot90' : ''}`} />
              </button>
            </div>
          )}
          {whiteboards && sideHas('studio') && (moreOpen || inStudio) && (
            <div className="rail-nav-row">
              <button className={`rail-nav-btn ${inStudio ? 'on' : ''}`} onClick={() => onOpen('view:studio')}><NavIcon icon="layers" /> {t('Studio')}</button>
            </div>
          )}
          {tools && sideHas('tools') && (moreOpen || selected === 'view:tools') && (
            <div className="rail-nav-row">
              <button className={`rail-nav-btn ${selected === 'view:tools' ? 'on' : ''}`} onClick={() => onOpen('view:tools')}><NavIcon icon="toolbox" /> {t('Tools')}</button>
            </div>
          )}
          {computerUse && moreOpen && (
            <div className="rail-nav-row">
              <button className="rail-nav-btn" data-place="computer-use" onClick={() => openComputerUse(fleet?.computer)} title={t('A model of yours uses the screen for a task')}><NavIcon icon="pointer" /> {t('Computer Use')}</button>
            </div>
          )}
          {insights && (moreOpen || selected === 'view:insights') && (
            <div className="rail-nav-row">
              <button className={`rail-nav-btn ${selected === 'view:insights' ? 'on' : ''}`} data-place="insights" onClick={() => onOpen('view:insights')} title={t('What your agents got done, your meetings and usage')}><NavIcon icon="sparkle" color="purple" /> {t('Insights')}</button>
            </div>
          )}
          {openModels && (moreOpen || selected === 'view:models') && (
            <div className="rail-nav-row">
              <button className={`rail-nav-btn ${selected === 'view:models' ? 'on' : ''}`} data-place="models" onClick={() => onOpen('view:models')} title={t('Models that run on this computer, free and offline')}><NavIcon icon="cube" /> {t('Open Models')}</button>
            </div>
          )}
          {!cloudOnly && sideHas('away') && <Quiet name="Devices"><RailMachines /></Quiet>}
          {/* Bots, always here as Meetings is (unless turned off in Settings › Bots): its row, opening
              its Connections, Bots and Sessions, + for a new one, and your bots listed under it. */}
          <Quiet name="Bots"><RailBots selected={selected} onOpen={onOpen} /></Quiet>
        </div>
        <div className="rail-head rail-spaces-head">
          <button type="button" className="rail-sec" onClick={() => setSpacesOpen(!spacesOpen)} {...fold(spacesOpen, t('Spaces'))}>
            <Icon name="chevron" size={10} className={`caret ${spacesOpen ? 'rot90' : ''}`} />
            <span className="rail-label">{t('Spaces')}</span>
          </button>
          {/* Folded: how many need you in them, else how many there are. */}
          {!spacesOpen && spaceCount > 0 && (!focused || spaceNeeds > 0) && <span className="ws-count" title={spaceNeeds ? (spaceNeeds === 1 ? t('{n} needs you', { n: spaceNeeds }) : t('{n} need you', { n: spaceNeeds })) : undefined}>{spaceNeeds ? <b className="needs">{spaceNeeds}</b> : spaceCount}</span>}
          <span className={`live-dot ${live ? 'on' : ''}`} title={live ? t('Live updates') : t('Reconnecting')} />
          <span className="rail-tools">
            {onNewTerminal && !fleet?.down && <button className="rail-tool" onClick={() => onNewTerminal()} aria-label={t('New terminal')} title={t('New terminal, to run commands on this computer')}><Icon name="terminal" size={14} /></button>}
            <button className="rail-tool" onClick={() => onHistory?.()} aria-label={t('History')} title={t('Search every conversation, and closed agents (⌘⇧F)')}><Icon name="clock" size={14} /></button>
            <button className="rail-tool" onClick={() => setAll(!allClosed)} aria-label={allClosed ? t('Expand all spaces') : t('Collapse all spaces')} title={allClosed ? t('Expand all') : t('Collapse all')}>
              <Icon name={allClosed ? 'unfold-all' : 'fold-all'} size={14} />
            </button>
          </span>
        </div>
        {spacesOpen && <SessionSwitcher fleet={fleet} />}

        {spacesOpen && <div className="rail-spaces">
          {!fleet && <div className="skeleton-rows pad"><div /><div /><div /></div>}
          <SignedOutNotes agents={fleet?.agents} />
          {fleet && !fleet.down && !cloudOnly && !naming && <button type="button" className="rail-new-space" onClick={() => setNaming(true)} title={t('New space (group agents by folder or topic)')}><Icon name="folder-plus" size={13} /> <span>{renamed(tx('New Space'), tx('New space'))}</span></button>}
          {naming && (
            <div className="ws-row new-space-row">
              <Icon name="folder-plus" size={13} className="muted" />
              <InlineRename value="" onDone={createSpace} />
            </div>
          )}
          {fleet && !fleet.down && !groups.filter(listed).length && !naming && (
            <button type="button" className="rail-empty-start" onClick={() => onNewAgent?.()}>
              <Icon name="agent-plus" size={14} />
              <span>{t('Start an agent')}</span>
            </button>
          )}
          {groups.filter(listed).map((g) => {
            const closed = isClosed(g)
            const rows = rowsOf(g)
            const { shown, earlier } = split(rows, (x) => x.agent)
            const needs = g.agents.filter((a) => !a.chief && agentNeeds(a, need)).length
            return (
              <section key={g.id} className={`ws ${closed ? 'is-closed' : ''} ${drag?.kind === 'tab' && over?.id === `into:${g.id}` && drag.ws !== g.id ? 'drop-into' : ''} ${drag?.kind === 'ws' && drag.id === g.id ? 'dragging' : ''} ${drag?.kind === 'ws' && over?.id === g.id ? (over.after ? 'drop-after' : 'drop-before') : ''}`}
                onDragOver={(e) => {
                  if (g.cloud) return // cloud agents run elsewhere: nothing moves in or out
                  if (drag?.kind === 'tab') { e.preventDefault(); setOver({ id: `into:${g.id}` }); return }
                  if (drag?.kind !== 'ws') return
                  e.preventDefault(); setOver(dropOn(e, g.id))
                }}
                onDrop={(e) => {
                  // A tab dropped on a space (its name, or anywhere that isn't another tab): to the end of it.
                  if (drag?.kind === 'tab') {
                    e.preventDefault()
                    const d = drag
                    endDrag()
                    if (d.ws === g.id) moveTab(g, d.id, [...new Set(g.rows.filter((x) => x.tab).map((x) => x.tab.tabId))].length)
                    else moveToSpace(d, { workspaceId: g.id })
                    return
                  }
                  if (drag?.kind !== 'ws') return
                  e.preventDefault(); const idx = groups.findIndex((x) => x.id === g.id); moveWs(drag.id, idx + (over?.after ? 1 : 0)); endDrag()
                }}>
                <div className={`ws-row ${rows.length ? '' : 'empty'} ${g.cloud ? 'ws-cloud' : ''}`} draggable={!renaming && !g.cloud}
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', g.label); setDrag({ kind: 'ws', id: g.id }) }} onDragEnd={endDrag}
                  title={t('Drag to reorder')}>
                  <button className="ws-fold" onClick={() => toggleWs(g)} aria-expanded={!closed} aria-label={closed ? t('Expand {name}', { name: g.label }) : t('Collapse {name}', { name: g.label })} title={closed ? t('Expand') : t('Collapse')}>
                    <Icon name="chevron" size={11} className={`caret ${closed ? '' : 'rot90'}`} />
                  </button>
                  <StatusDot status={g.status} />
                  <span className="ws-num">{g.number}</span>
                  {renaming?.kind === 'ws' && renaming.id === g.id
                    ? <InlineRename value={g.label} onDone={rename} />
                    : <span className="ws-label" onDoubleClick={() => !g.cloud && setRenaming({ kind: 'ws', id: g.id })} title={g.cloud ? t("Agents running in a provider's cloud") : g.label}>{g.cloud && <Icon name="cloud" size={12} />}{g.label}</span>}
                  {g.crew && <span className="crew-tag">{t('crew')}</span>}
                  {closed && (!focused || needs > 0) && <span className="ws-count" title={`${rows.length === 1 ? t('{n} tab', { n: rows.length }) : t('{n} tabs', { n: rows.length })}${needs ? `, ${needs === 1 ? t('{n} needs you', { n: needs }) : t('{n} need you', { n: needs })}` : ''}`}>{needs ? <b className="needs">{needs}</b> : rows.length}</span>}
                  <span className="ws-acts">
                    <button className="tab-act" onClick={() => setMenu(menu === `ws:${g.id}` ? null : `ws:${g.id}`)} aria-label={t('{name} actions', { name: g.label })} title={t('More')}><Icon name="more" size={13} /></button>
                    <button className="tab-act ws-new" onClick={() => onNewAgent?.(g.cloud ? { mode: 'cloud' } : { workspaceId: g.id, cwd: rowCwd(g.rows[0] || {}) })} aria-label={g.cloud ? t('New cloud agent') : t('New agent in {name}', { name: g.label })} title={g.cloud ? t('New cloud agent') : t('New agent here')}><Icon name="agent-plus" size={15} /></button>
                  </span>
                  {menu === `ws:${g.id}` && g.cloud && <Menu onClose={() => setMenu(null)} items={[{ icon: 'edit', label: t('New cloud agent'), run: () => onNewAgent?.({ mode: 'cloud' }) }]} />}
                  {menu === `ws:${g.id}` && !g.cloud && (
                    <Menu onClose={() => setMenu(null)} items={[
                      { icon: 'edit', label: t('New agent here'), run: () => onNewAgent?.({ workspaceId: g.id, cwd: rowCwd(g.rows[0] || {}) }) },
                      onNewTerminal && { icon: 'terminal', label: t('New terminal here'), run: () => onNewTerminal({ workspaceId: g.id, cwd: rowCwd(g.rows[0] || {}) || undefined }) },
                      ...spaceAccountItems(spaceOf(g.id), quota.data?.accounts),
                      { icon: 'book', label: t('Project Memory'), run: () => toMemory(g) },
                      { icon: 'edit', label: t('Rename space'), run: () => setRenaming({ kind: 'ws', id: g.id }) },
                      g.number > 1 && { icon: 'chevron', label: t('Move up'), run: () => moveWs(g.id, g.number - 2) },
                      g.number < groups.length && { icon: 'chevron', label: t('Move down'), run: () => moveWs(g.id, g.number + 1) },
                      '-',
                      { icon: 'x', label: t('Close space…'), danger: true, run: () => closeWs(g) },
                    ]} />
                  )}
                </div>
                {!g.cloud && <SpaceAccountTag space={spaceOf(g.id)} />}
                {!closed && [...shown, ...(earlier.length ? [null] : []), ...(earlierShown(g) ? earlier : [])].map((r) => {
                  if (!r) return <EarlierFold key="earlier" n={earlier.length} open={earlierShown(g)} onToggle={() => toggleEarlier(g)} />
                  const cwd = rowCwd(r)
                  const tab = r.tab
                  const isRen = renaming?.kind === 'tab' && tab && renaming.id === tab.tabId
                  return (
                    <div key={r.id} className={`tab-row ${r.kind === 'shell' ? 'shell' : ''} ${tucked(r.agent) ? 'tucked' : ''} ${selected === r.id ? 'on' : ''} ${drag?.kind === 'tab' && tab && drag.id === tab.tabId ? 'dragging' : ''} ${drag?.kind === 'tab' && over?.id === r.id ? (over.after ? 'drop-after' : 'drop-before') : ''}`}
                      draggable={!!tab && !isRen}
                      onDragStart={(e) => { if (!tab) return; e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', rowName(r)); setDrag({ kind: 'tab', id: tab.tabId, ws: g.id, name: rowName(r), rowId: r.id }) }}
                      onDragEnd={endDrag}
                      onDragOver={(e) => { if (drag?.kind !== 'tab' || !tab) return; e.preventDefault(); e.stopPropagation(); setOver(dropOn(e, r.id)) }}
                      onDrop={(e) => {
                        if (drag?.kind !== 'tab' || !tab) return
                        e.preventDefault(); e.stopPropagation()
                        const tabs = [...new Set(g.rows.filter((x) => x.tab).map((x) => x.tab.tabId))]
                        const at = tabs.indexOf(tab.tabId) + (over?.after ? 1 : 0)
                        const d = drag
                        endDrag()
                        // Within the space: reorder. From another space: move it in, here.
                        if (d.ws === g.id) moveTab(g, d.id, at)
                        else moveToSpace(d, { workspaceId: g.id, index: at })
                      }}>
                      <button className="tab-main" onClick={() => onOpen(r.id)} onDoubleClick={() => tab && setRenaming({ kind: 'tab', id: tab.tabId })}
                        title={r.agent?.cloud ? `${r.agent.title}\n${t('{name} cloud', { name: r.agent.cloud.label })}${whereOf(r.agent.cloud) ? ` · ${whereOf(r.agent.cloud)}` : ''}` : `${r.kind === 'agent' ? r.agent.title : tab.label}\n${tildePath(cwd)}${gitOf(r) ? `\n${gitOf(r).branch}${gitOf(r).dirty ? ` +${gitOf(r).dirty}` : ''}` : ''}`}>
                        {r.kind === 'agent' ? <StatusDot status={standing(r.agent)} size={8} /> : <Icon name="terminal" size={12} className="muted" />}
                        <span className="tab-lines">
                          <span className="tab-line1">
                            {isRen ? <InlineRename value={tab.label} onDone={rename} /> : <span className="tab-name">{rowName(r)}</span>}
                            {r.kind === 'agent' && r.agent.chief && <Icon name="helm" size={12} className="tab-badge" />}
                            {r.kind === 'agent' && r.agent.local && <span className="here-tag" role="img" title={t('On this computer: {model}', { model: r.agent.local.label || '' })} aria-label={t('On this computer')}><Icon name="laptop" size={12} /></span>}
                            {r.kind === 'agent' && !r.agent.local && !r.agent.onSpace && (r.agent.offSpace?.label || r.agent.account) && <span className="acct-tag" title={t('On the {name} account', { name: r.agent.offSpace?.label || r.agent.account })}>{r.agent.offSpace?.label || r.agent.account}</span>}
                            {r.kind === 'agent' && r.id !== selected && <DraftMark id={r.agent.paneId} />}
                            {r.kind === 'agent' && r.agent.muted && <Icon name="bell-off" size={11} className="muted" />}
                            {r.kind === 'agent' && r.agent.subagents?.running > 0 && !focused && <span className="tab-subs" title={r.agent.subagents.items.map((i) => i.title).join('\n')} aria-label={r.agent.subagents.running === 1 ? t('{n} subagent running', { n: 1 }) : t('{n} subagents running', { n: r.agent.subagents.running })}><Icon name="layers" size={10} />{r.agent.subagents.running}</span>}
                            {r.kind === 'shell' && tab.panes.length > 1 && !focused && <span className="tab-count">{tab.panes.length}</span>}
                            {r.kind === 'agent' && !isRen && <Since agent={r.agent} />}
                          </span>
                          {r.agent?.cloud
                            ? <span className="tab-path"><span className="tp-dir cloud-where"><CloudMark provider={r.agent.cloud.provider} label={r.agent.cloud.label} size={12} />{r.agent.cloud.repo ? r.agent.cloud.repo.split('/').pop() : r.agent.cloud.label}</span>{r.agent.cloud.branch && <span className="git-bit own" title={t('Branch {name}', { name: r.agent.cloud.branch })}><Icon name="branch" size={10} /><span className="gb-name">{r.agent.cloud.branch}</span></span>}</span>
                            : r.agent?.plainChat
                              ? <span className="tab-path"><span className="tp-dir">{r.agent.kind === 'chat' ? t('Chat, any model') : t('Chat with {name}', { name: r.agent.kindLabel || r.agent.kind })}</span></span>
                              : awayWord(r.agent || tab?.panes?.[0]) ? <span className="tab-path"><span className={`tp-dir ${(r.agent || tab.panes[0]).cantReopen || r.agent?.signIn ? 'tp-away' : ''}`}>{awayWord(r.agent || tab.panes[0])}</span></span>
                              : <FolderLine r={r}><span className="tp-dir">{rowTree(r) ? rowTree(r).repo.split(/[\\/]/).pop() : shortPath(cwd)}</span><GitBit g={gitOf(r)} own={!!rowTree(r)} /></FolderLine>}
                        </span>
                      </button>
                      <button className="tab-act" onClick={() => setMenu(menu === r.id ? null : r.id)} aria-label={t('{name} actions', { name: rowName(r) })} title={t('More')}><Icon name="more" size={13} /></button>
                      {menu === r.id && r.agent?.cloud && <Menu onClose={() => setMenu(null)} items={cloudItems(r.agent)} />}
                      {menu === r.id && !r.agent?.cloud && (
                        <Menu onClose={() => setMenu(null)} items={[
                          { icon: 'folder', label: t('Browse folder'), run: () => onOpenFiles?.(r.id) },
                          { icon: 'copy', label: t('Copy folder path'), run: () => copy(cwd) },
                          { icon: 'terminal', label: t('Open in terminal app'), run: () => openInTerminal(r.id).catch((e) => window.alert(e.message)) },
                          onOpenInHerdr && { icon: 'external', label: t('Open in Herdr view'), run: () => onOpenInHerdr(r.id) },
                          r.kind === 'agent' && r.agent.move && { icon: 'folder-open', label: t('Move to another folder…'), run: () => setMovingFolder(r.agent) },
                          r.kind === 'agent' && { icon: r.agent.muted ? 'bell' : 'bell-off', label: r.agent.muted ? t('Unmute notifications') : t('Mute notifications'),
                            run: () => act(() => api(`/agents/${encodeURIComponent(r.id)}/mute`, { method: 'POST', body: { muted: !r.agent.muted } }), r.agent.muted ? t('Notifications back on') : t('Muted until you unmute it')) },
                          ...(r.kind === 'agent' ? settleItems({ ...r.agent, name: rowName(r) }) : []),
                          tab && '-',
                          tab && { icon: 'edit', label: t('Rename tab'), run: () => setRenaming({ kind: 'tab', id: tab.tabId }) },
                          tab && { icon: 'layers', label: t('Move to space…'), run: () => setMoving({ rowId: r.id, id: tab.tabId, ws: g.id, name: rowName(r) }) },
                          tab && { icon: 'x', label: t('Close tab…'), danger: true, run: () => closeTab(tab) },
                        ]} />
                      )}
                      {moving?.rowId === r.id && (
                        <Menu onClose={() => setMoving(null)} items={[
                          ...groups.filter((x) => x.id !== g.id).map((x) => ({ icon: 'layers', label: `${x.number}. ${x.label}`, run: () => moveToSpace(moving, { workspaceId: x.id }) })),
                          '-',
                          { icon: 'plus', label: t('A new space'), run: () => moveToSpace(moving, { newSpace: moving.name || t('New space') }) },
                        ]} />
                      )}
                    </div>
                  )
                })}
              </section>
            )
          })}
          {drag?.kind === 'tab' && (
            <div className={`new-space-drop ${over?.id === 'new-space' ? 'on' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setOver({ id: 'new-space' }) }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); const d = drag; endDrag(); moveToSpace(d, { newSpace: d.name || t('New space') }) }}>
              <Icon name="plus" size={13} /> {t('Drop here for a new space')}
            </div>
          )}
          {/* Conductor's worktrees of your repositories, offered as spaces (Conductor.jsx). */}
          <Quiet name="Conductor's worktrees"><ConductorSpaces onOpen={(id) => onOpen(id)} /></Quiet>
        </div>}
      </div>
      {flash && <div className="rail-flash" role="status">{flash}</div>}
      {/* (As it is now while it's listed; as it was once it stops, to say how the move went.) */}
      {movingFolder && (
        <MoveFolder agent={fleet?.agents?.find((a) => a.paneId === movingFolder.paneId) || movingFolder} onClose={() => setMovingFolder(null)}
          onMoved={(out, to) => {
            const was = movingFolder.paneId
            setMovingFolder(null)
            // Open where it was, once the pane that takes its place is listed.
            if (selected === was) window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: out.paneId, replace: was } }))
            setFlash(out.fresh ? t('Started fresh in {folder}', { folder: shortPath(to) }) : t('Moved to {folder}', { folder: shortPath(to) }))
          }} />
      )}
    </nav>
  )
}
