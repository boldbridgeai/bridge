import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Icon, { StatusDot } from './Icon.jsx'
import { NeedsItem, onDevice, Why, QuietFold, OutsideItem, SlackItem, LetInItem, FolderItem, SecurityItem, troubleWords } from './NeedsYou.jsx'
import { useAgentMap } from './AgentMap.jsx'
import { useCalendar, shortTitle } from './Agenda.jsx'
import { PrepCard } from './meetings/prep.jsx'
import { ago } from './Machines.jsx'
import { outcomeOf } from './ChiefTasks.jsx'
import { api, hostApi, machineId, usePoll, cloudOnly, settingsChanged } from '../api.js'
import { removeKept } from './trash/kept.js'
import { t, tx, locale } from '../i18n/index.js'
import { sentTo } from '../sendbox.js'
import { split, isQuiet, compare, TOP, QUIET_DAYS } from '../../shared/focus.js'
import { countOf, thingsNeed, needWords, ASK_KEY, SHOWN, askedKey, lookAgain } from '../needs.js'
import { ORDER, PINNABLE, TILE, isWidget, limitsOf, clampSize, reorder, simpleOf, whole as arrangement } from '../../shared/homelayout.js'
import { simplerTop, undoSimplerTop } from '../pins.js'
import { useAppearance } from '../appearance.js'
import { openSettings } from './SignIn.jsx'
import Grid from './tiles/Grid.jsx'
import StartBox from './Home.jsx'
import { NAMES, OPENS, SWITCHES, canHave } from './tiles/tiles.js'
import { Gi, TileHead, switchItems, NowBody, TodosBody, IssuesBody, WeekBody, AgentsBody, ToolsBody, ChiefAsk, AppLine, Loading as PartsLoading } from './tiles/parts.jsx'
import { useTools, useOffered, GROUPS, groupName, offerTools } from './tools/toolsapi.js'
import { useWidgets, WidgetBody, widgetMenu, AddDrawer } from './tiles/Widgets.jsx'
import { RecapBody } from './insights/RecapTile.jsx'
import { Menu } from './Rail.jsx'
import { whole, gist } from '../../shared/excerpt.js'
import { NextStep, store } from './layout.jsx'
import FocusButton from './FocusButton.jsx'
import { useFocus, meetingNow } from '../focusmode.js'
import './needshome.css'
import './tiles/home.css'
import { undoable, undoableAll } from '../undoable.js'

// Home (home.on, on unless you turn it off in Settings › You): tiles you arrange (tiles/Grid.jsx,
// shared/homelayout.js), on a computer and a phone, where the app starts when there's nowhere to go
// back to (App.jsx). Among them Home's own lists, each a tile: Needs You (what needs you first,
// answered right there: Yes, No, the agent's own choices, Reply), Ready to Look At (finished work and
// its pull request, a meeting's notes and the action items not handed on, a whiteboard an agent drew,
// a task the Chief of Staff finished, as short rows, newest first, the last day's few and the rest
// folded away), Coming Up (a day at a time: the next meetings, with the brief and the files in the
// invite, and the tasks that name a day), Chief of Staff (its helpers at work, its other tasks, the
// ones with no day folded away, and Ask Chief of Staff) and Your Other Computers. From every linked
// computer at once (server/home.js, by way of each one's summary, one row per thing), with a filter
// by device and one order for it all: what needs you first, newest, oldest, by computer or by kind.
// Anything you pin goes to the top, over the tiles, as a card like the ones waiting on you, and stays
// there until you unpin it. Everything opens every item on every computer, in lanes as the Agent Map
// has them: by device, or by kind. The other tiles (Now, Your To-dos, Issues and the rest) are
// tiles/parts.jsx's, and the widgets you make tiles/Widgets.jsx's.
//
// What needs you is in the order shared/focus.js gives it (how much it holds up, and how recently
// you or it were on it), the first few said with why ("Blocking", "You were on this 12 min ago").
// What has been quiet for 3 days or more is folded in Needs You by project and not counted, here, in
// the top bar's chip, the badges or the window's title; pinned, it counts. A tile you take off Home
// is still counted, and what needs you in it is said above the tiles.

const KINDS = [['all', tx('All')], ['agent', tx('Agents')], ['meeting', tx('Meetings')], ['chief', tx('Chief of Staff')], ['board', tx('Whiteboards')]]
const HOME_CATS = [
  { id: 'all', label: tx('All'), icon: 'grid' },
  { id: 'agents', label: tx('Agents'), icon: 'bot' },
  { id: 'meetings', label: tx('Meetings'), icon: 'meeting' },
  { id: 'studio', label: tx('Studio'), icon: 'layers' },
  { id: 'tools', label: tx('Tools'), icon: 'toolbox' },
  { id: 'devices', label: tx('Devices'), icon: 'laptop' },
]
const CAT_TILES = {
  agents: ['start', 'needs', 'agents', 'chief', 'issues', 'ready', 'usage', 'recap', 'routines', 'bots'],
  meetings: ['now', 'coming', 'meetings', 'todos', 'dictation', 'insights', 'mail'],
  studio: ['studio', 'links', 'mcp'],
  tools: ['pdf', 'pictures', 'text'],
  devices: ['away', 'remote', 'phone', 'links', 'backup'],
}
const CAT_INFO = {
  agents: { title: tx('Agents'), sub: tx('Start an agent, check what needs you, and manage Chief of Staff'), icon: 'bot', color: 'blue' },
  meetings: { title: tx('Meetings & Voice'), sub: tx('Live meetings, calendar, to-dos, dictation and insights'), icon: 'meeting', color: 'red' },
  studio: { title: tx('Studio'), sub: tx('Files, documents, whiteboards and share links across your computers'), icon: 'layers', color: 'orange' },
  tools: { title: tx('Tools'), sub: tx('Everyday jobs on PDFs, pictures, text, audio and files, on this computer'), icon: 'toolbox', color: 'teal' },
  devices: { title: tx('Devices & Sharing'), sub: tx('Your other computers, paired phone, remote screen, links and backup'), icon: 'laptop', color: 'green' },
}
const TOOL_COLORS = { pdf: 'orange', pictures: 'pink', text: 'teal', media: 'purple', files: 'blue', computer: 'green', dev: 'indigo' }
const TOOL_ABOUT = {
  pdf: tx('Merge, split, compress, OCR and redact'),
  pictures: tx('Convert, resize, remove background and more'),
  text: tx('Capture text, translate, format and read aloud'),
  media: tx('Convert, trim, compress and extract audio'),
  files: tx('Rename, zip, unzip, compare and hash'),
  computer: tx('Network speed, disk space, battery and more'),
  dev: tx('JSON, Base64, JWT, regex, diffs and QR codes'),
}
const asToolFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size } : { blob, name: blob.name, size: blob.size } }
// Chief of Staff's own questions count with its tasks.
const kindOf = (i) => (i.kind === 'task' || (i.kind === 'agent' && i.agent?.chief) ? 'chief' : i.kind)
const DAY = 864e5
// The last day's finished work shown before Show all: a morning's worth, not the whole pile.
const CAP = 6
const fmt = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const mins = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? t('{n} min', { n: m }) : t('{n} h {m} min', { n: Math.floor(m / 60), m: m % 60 }) }
const why = (e, device) => (e?.status === 404 ? t('Update Bridge AI on {name} to do this from here.', { name: device }) : e?.message || t("That didn't work. Open it instead."))
const time = (i) => Date.parse(i.at || 0) || 0
// A project named as the agent is ("GIT" in GIT) is said once.
const same = (a, b) => !a || !b || String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

// An agent's last message, whole, and a line or two of it that ends at a word: in plain words, as
// every excerpt is (shared/excerpt.js).
export { whole, gist }

// Days, as the calendar and the task list have them (YYYY-MM-DD, this computer's own day).
const dayKey = (v) => new Date(v).toLocaleDateString('en-CA')
function dayName(key) {
  const diff = Math.round((new Date(`${key}T12:00:00`) - new Date().setHours(12, 0, 0, 0)) / DAY)
  return diff === 0 ? t('Today') : diff === 1 ? t('Tomorrow') : diff === -1 ? t('Yesterday') : new Date(`${key}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
}

// The list from the device this page comes from, one for the whole window: every view that shows or
// counts it (Home, Everything, and App.jsx's count for the top bar's chip, the sidebar, the phone's
// tabs and the window's title) has the same answer at the same moment, whichever asked for it, so no
// two of them say two numbers. Each asks as often as it needs: every few seconds while it's on
// screen, less often for a count elsewhere. uid: an item's id with its device's, as each device
// numbers its own. An answer that comes after a later one is dropped: asked before a change was saved
// (your other computers can take a while to answer), it would put back what was there before.
// What you've just answered, cleared or let in on Home is out of it for every view at once
// (setHomeGone, by the question itself: askedKey), until the list leaves it out too, or for two minutes:
// still there then, it shows again, as what was done didn't take.
const home = { data: null, error: null, asked: 0, shown: 0, gone: {}, view: null, subs: new Set() }
const GONE_MS = 2 * 60e3
// What's asked of you here besides the list's items (Needs You has each), and how Home keys each gone.
const ASKS = Object.entries(ASK_KEY)
const told = () => home.subs.forEach((fn) => fn())
const subscribe = (fn) => { home.subs.add(fn); return () => home.subs.delete(fn) }
const homeError = () => home.error
// The answer less what's gone, the same object until either changes.
function shownHome() {
  const { data, gone } = home
  if (home.view?.data !== data || home.view?.gone !== gone) {
    const out = data && { ...data, items: (data.items || []).filter((i) => !gone[askedKey(i)]), ...Object.fromEntries(ASKS.map(([k, key]) => [k, (data[k] || []).filter((x) => !gone[`${key}|${x.id}`])])) }
    home.view = { data, gone, out }
  }
  return home.view.out
}
// fn: what's gone ({ key: when }) to what's gone now, as a state setter takes it.
export function setHomeGone(fn) { home.gone = fn(home.gone); told() }
// Told that what needs you changed, here or on another of your computers (api.js feed): one look for
// every view, and the window's title and the Dock's number with it, hidden or not.
let soon = null
const lookSoon = (load) => { if (!soon) soon = setTimeout(() => { soon = null; load() }, 50) }
export function useHome(on = true, every = 5000) {
  const data = useSyncExternalStore(subscribe, shownHome)
  const error = useSyncExternalStore(subscribe, homeError)
  const load = useCallback((q = '') => {
    const n = ++home.asked
    const latest = () => { if (n < home.shown) return false; home.shown = n; return true }
    return hostApi(`/home${typeof q === 'string' && q ? q : every <= 5000 ? '?live=1' : ''}`).then((d) => {
      if (!latest()) return null
      home.data = { ...d, items: (d.items || []).map((i) => ({ ...i, uid: `${i.machine || 'here'}|${i.id}` })) }
      home.error = null
      const has = new Set([...home.data.items.map(askedKey), ...ASKS.flatMap(([k, key]) => (d[k] || []).map((x) => `${key}|${x.id}`))])
      const kept = Object.entries(home.gone).filter(([k, at]) => has.has(k) && Date.now() - at < GONE_MS)
      if (kept.length !== Object.keys(home.gone).length) home.gone = Object.fromEntries(kept)
      told()
      return d
    }, (e) => { if (latest()) { home.error = e.message || String(e); told() } return null })
  }, [every])
  useEffect(() => {
    if (!on) return
    load()
    const id = setInterval(() => { if (!document.hidden) load() }, every)
    // Settings saved (setup's answer among them, which picks a new install's tiles): at once.
    window.addEventListener('bridge-settings', load)
    const changed = (e) => { if (e.detail === 'machines' || e.detail === 'needs') lookSoon(load) }
    const vis = () => { if (!document.hidden) lookSoon(load) }
    window.addEventListener('bridge-changed', changed)
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(id); window.removeEventListener('bridge-settings', load); window.removeEventListener('bridge-changed', changed); document.removeEventListener('visibilitychange', vis) }
  }, [load, on, every])
  return { data, error, refresh: load }
}

// The computer an item is on, as needs.js has it: the list comes from the device this page comes from,
// which is null there (here), and SHOWN is the one this window shows.
const devOf = (i) => i.machine || 'here'
export const onShown = (i) => devOf(i) === SHOWN

// The calendar's part of coming up: the meetings left today and tomorrow's, with the files each
// invite links to. One meeting on two of your calendars is one. Only where the calendar is (a Mac).
function useComing(on) {
  const { data, error, errorCode, refresh } = useCalendar()
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id) }, [])
  if (!on) return { events: [], error: null, now, loading: false, read: false, refresh }
  const seen = new Set()
  const pick = (list) => (list || []).filter((e) => {
    if (e.allDay || e.canceled || e.response === 'declined' || Date.parse(e.end) <= now) return false
    const k = `${String(e.title || '').trim().toLowerCase()}|${Date.parse(e.start)}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const events = [...pick(data?.today), ...pick(data?.tomorrow)].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(0, 6)
  return { events, error: error || (data && data.available === false ? data.error || t('Calendar needs setting up') : null), now, loading: !data && !error, read: !!data && data.available !== false, unset: ['calendarAccess', 'noIcalBuddy'].includes(errorCode) || data?.available === false, refresh }
}

// The meeting before this one that it follows on from (server/meetwork.js), as its brief.
function useBrief(e) {
  const [brief, setBrief] = useState(null)
  useEffect(() => {
    if (!e) return
    const q = new URLSearchParams({ title: e.title || '', start: e.start || '' })
    for (const p of (e.attendees || []).slice(0, 20)) q.append('people', p.email || p.name || String(p))
    let live = true
    api(`/meetings/since?${q}`).then((d) => { if (live) setBrief(d?.last ? d : null) }, () => { if (live) setBrief(null) })
    return () => { live = false }
  }, [e?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  return brief
}

// What you've opened here (a row's whole text, or the thing itself), so Clear read can take those
// off and the rest stand out. Kept in this browser only: it's a convenience, nothing depends on it.
function useRead() {
  const [read, setRead] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('cc-home-read') || '[]')) } catch { return new Set() } })
  const mark = useCallback((uid) => setRead((r) => {
    if (r.has(uid)) return r
    const n = new Set([...r, uid])
    try { localStorage.setItem('cc-home-read', JSON.stringify([...n].slice(-300))) } catch { /* no storage */ }
    return n
  }), [])
  return [read, mark]
}

// What's pinned to the top. Kept on the computer this page comes from (server/home.js), so every
// page and phone it serves has the same. Pinned here at once; one that couldn't be saved goes back
// to where it was and says why.
function usePins(data, refresh, setNote) {
  const [mine, setMine] = useState({}) // uid -> pinned, until the list says so too
  const saved = useMemo(() => new Set((data?.pins || []).map((p) => p.id)), [data])
  useEffect(() => setMine((m) => {
    const left = Object.entries(m).filter(([k, v]) => saved.has(k) !== v)
    return left.length === Object.keys(m).length ? m : Object.fromEntries(left)
  }), [saved])
  const has = (uid) => (uid in mine ? mine[uid] : saved.has(uid))
  const toggle = async (it) => {
    const on = !has(it.uid)
    setMine((m) => ({ ...m, [it.uid]: on }))
    try {
      await hostApi('/home-pins', { method: 'POST', body: { id: it.uid, on } })
      refresh()
    } catch (e) {
      setMine((m) => { const n = { ...m }; delete n[it.uid]; return n })
      setNote({ text: on ? t("Couldn't pin it: {why}", { why: e.message }) : t("Couldn't unpin it: {why}", { why: e.message }) })
    }
  }
  return { has, toggle }
}

// How Home's tiles are arranged: kept on the computer this page comes from (server/home.js), one for
// its own window and one for each phone. Changed here at once and saved in turn; one that couldn't be
// saved goes back to what the computer has and says why. What you arranged shows until the list read
// after the last save is in: one from between two saves has the first only, and arranging from it
// would bring that back.
// Now from a computer on a Bridge AI from before tiles, which doesn't work it out: a quiet hour, the
// rest of Home saying what there is.
const QUIET_NOW = { show: 'quiet', next: null, working: [], workingCount: 0, calendar: 'ok' }

function useLayout(data, refresh, setNote, phone) {
  const which = phone ? 'phone' : 'computer'
  const saved = data?.layouts?.[which] || null
  const [mine, setMine] = useState(null)
  const saving = useRef(0)
  const queue = useRef(Promise.resolve())
  // (A computer on a Bridge AI from before tiles gives no arrangement: it shows as a used computer's
  // Home does, never a blank one, and can't be arranged until it's updated.)
  const used = useMemo(() => arrangement(null), [])
  const now = mine || saved || (data ? used : { tiles: [], size: {}, hidden: [], sidebar: [] })
  const put = (next, body) => {
    setMine(next)
    saving.current++
    queue.current = queue.current
      .then(() => hostApi('/home-layout', { method: 'POST', body: { for: which, ...body } }))
      .then(() => refresh(), (e) => { setMine(null); setNote({ text: t("Couldn't save how Home is arranged: {why}", { why: e.message }) }) })
      .finally(() => { if (!--saving.current) setMine(null) })
  }
  return {
    ...now,
    known: !!saved,
    set: (patch) => { const next = { ...now, ...patch }; put(next, { tiles: next.tiles, size: next.size, hidden: next.hidden, sidebar: next.sidebar }) },
    reset: () => put(null, { reset: true }),
    // Its one offer to be made simpler answered: make, undo, no or ok (server/home.js).
    answer: (answer) => { setMine(null); return (queue.current = queue.current.then(() => hostApi('/home-layout', { method: 'POST', body: { for: which, simpler: answer } }))).then(() => refresh()) },
  }
}

// Make Home simpler on a computer takes the top bar's extras off too (src/pins.js) and closes Today
// (App.jsx, bridge-today); what was there is kept in this browser to put back with Undo.
const SIMPLER_BEFORE = 'cc-simpler-before'
const todayOpen = (open) => window.dispatchEvent(new CustomEvent('bridge-today', { detail: { open } }))
function simplerWindow() {
  simplerTop()
  store.set(SIMPLER_BEFORE, { today: !!store.get('cc-layout', {}).today })
  todayOpen(false)
}
function undoSimplerWindow() {
  undoSimplerTop()
  const b = store.get(SIMPLER_BEFORE, null)
  store.set(SIMPLER_BEFORE, null)
  if (b && (b.today || b.simple === false)) todayOpen(true) // (simple: kept by 3.30, when a setting said it)
}

// ⌘K's Edit Home: Home opens in it, or is already open and goes into it.
let editNext = false
export function editHome() {
  editNext = true
  window.dispatchEvent(new CustomEvent('bridge-home-edit'))
}

// The order, picked once and kept in this browser: what needs you first, newest, oldest, or in a
// group for each computer or each kind.
const SORTS = [['needs', tx('Needs You first')], ['newest', tx('Newest first')], ['oldest', tx('Oldest first')], ['device', tx('By computer')], ['kind', tx('By kind')]]
function useSort() {
  const [by, setBy] = useState(() => { try { const v = localStorage.getItem('cc-home-sort'); return SORTS.some(([k]) => k === v) ? v : 'needs' } catch { return 'needs' } })
  const pick = (v) => { setBy(v); try { localStorage.setItem('cc-home-sort', v) } catch { /* no storage */ } }
  return [by, pick]
}
// Which computer's things to show, kept in this browser: this one (the computer the window shows,
// to start with: one computer's work at a time, the others a line each under Waiting on You), all of
// them, or one of the others.
function useDevicePick() {
  const [v, setV] = useState(() => { try { const x = JSON.parse(localStorage.getItem('cc-home-device') || 'null'); return typeof x === 'string' && x ? x : 'this' } catch { return 'this' } })
  const pick = (x) => { setV(x); try { localStorage.setItem('cc-home-device', JSON.stringify(x)) } catch { /* no storage */ } }
  return [v, pick]
}
// What needs you first, in shared/focus.js's order (how much it holds up, then how recently you or
// it were on it); then what's ready to look at, newest first; then what's coming up.
const GROUP = { needs: 0, ready: 1, coming: 2 }
function sortBy(list, by) {
  const focused = compare()
  const urgent = (x, y) => (GROUP[x.group] ?? 3) - (GROUP[y.group] ?? 3) || (x.group === 'needs' ? focused(x, y) : time(y) - time(x))
  const order = by === 'newest' ? (x, y) => time(y) - time(x) || urgent(x, y) : by === 'oldest' ? (x, y) => time(x) - time(y) || urgent(x, y) : urgent
  return [...list].sort(order)
}
const KIND_ICON = { agent: 'bot', meeting: 'meeting', chief: 'helm', board: 'shapes' }
// By computer or by kind: a group for each, this computer first or in the tabs' order.
function groupsOf(rows, by, devices) {
  if (by !== 'device' && by !== 'kind') return [{ key: 'all', rows }]
  const keyOf = by === 'device' ? (i) => i.machine || 'here' : kindOf
  const keys = by === 'device' ? [...new Set([...devices.map((d) => d.id || 'here'), ...rows.map(keyOf)])] : KINDS.slice(1).map(([k]) => k)
  return keys.map((key) => ({ key, rows: rows.filter((i) => keyOf(i) === key) })).filter((g) => g.rows.length)
}
// A group's heading: the computer (and whether it's offline), or the kind.
function GroupHead({ by, g, devices }) {
  const d = by === 'device' && devices.find((x) => (x.id || 'here') === g.key)
  const label = by === 'device' ? d?.name || g.rows[0]?.device : t(KINDS.find(([k]) => k === g.key)?.[1] || '')
  return (
    <h4 className="hm-ghead">
      <Icon name={by === 'device' ? 'laptop' : KIND_ICON[g.key]} size={12} />{label}
      {d && !d.online && <span className="hm-ghead-off">· {t('offline')}</span>}
      <span className="fcount">{g.rows.length}</span>
    </h4>
  )
}
// Each group under its heading, when there's more than one.
const grouped = (rows, by, devices, render) => {
  const gs = groupsOf(rows, by, devices)
  return gs.length > 1 ? gs.map((g) => <div key={g.key} className="hm-group"><GroupHead by={by} g={g} devices={devices} />{render(g.rows)}</div>) : render(rows)
}

// The computer it's on, as every card has it.
function DeviceChip({ it }) {
  const off = !it.online
  return (
    <span className={`ny-device ${it.machine ? '' : 'here'}`} title={off ? t('{name} is offline', { name: it.device }) : t('On {name}', { name: it.device })}>
      <Icon name="laptop" size={11} />{it.device}{off && <span className="ny-off"> · {t('offline')}</span>}
    </span>
  )
}

// The heading's count (needs.js, as every count has it): everything that needs you on the computers
// shown (offline ones too, as Waiting on You has them), and what's asked of you there (asks), with a
// ring like the Status menu's, filled by the share you can answer now (on a computer that's on) and
// the rest in a quieter tone. on: the one computer shown, named beside its number. Pointed at, reached
// by the keyboard or tapped, what's in it: on each computer and by kind, how many more have gone quiet
// (not counted), and the computers whose part isn't as it is now (offline, older, not letting this
// device in). Escape, a tap elsewhere or a second tap puts it away.
const NEED_KINDS = [['permission', tx('Permissions')], ['question', tx('Questions')], ['signin', tx('Signed out')], ['failed', tx('Failed')], ['meeting', tx('Meetings')], ['task', tx('Chief of Staff tasks')]]
function NeedCount({ list, asks = 0, on: name = null, devices, quiet = 0 }) {
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [stuck, setStuck] = useState(false)
  const box = useRef(null)
  const pointing = useRef(false) // a click or a tap, which opens it itself, rather than the keyboard
  useEffect(() => {
    if (!stuck) return
    const away = (e) => { if (!box.current?.contains(e.target)) setStuck(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [stuck])
  const total = list.length + asks
  const now = list.filter((i) => i.online).length + asks
  const title = thingsNeed(total, name)
  if (!total) return <h2>{title}</h2>
  const open = hover || focus || stuck
  const away = () => { setStuck(false); setHover(false); setFocus(false) }
  const on = devices.map((d) => ({ d, n: list.filter((i) => (i.machine || 'here') === (d.id || 'here')).length + (d.id ? 0 : asks) })).filter((x) => x.n)
  const gaps = name ? [] : devices.map((d) => (d.notLetIn ? t("{name} doesn't let this device in, so it isn't counted.", { name: d.name })
    : !d.online && d.at ? t('{name} is offline. Its count is from {when}.', { name: d.name, when: ago(d.at) })
      : !d.online ? t("{name} is offline and hasn't said what needs you there.", { name: d.name })
        : d.partial ? t('{name} has an older Bridge AI: only its agents are counted.', { name: d.name }) : null)).filter(Boolean)
  const kinds = [...NEED_KINDS.map(([k, label]) => ({ k, label, n: list.filter((i) => (i.kind === 'task' || i.kind === 'meeting' ? i.kind : i.type) === k).length })), { k: 'asks', label: tx('Other requests'), n: asks }].filter((x) => x.n)
  return (
    <div className="hm-count-box" ref={box} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true) }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(false) }}>
      <h2>
        <button type="button" className="hm-count" aria-expanded={open} aria-describedby={open ? 'hm-count-tip' : undefined}
          onPointerDown={() => { pointing.current = true }}
          onFocus={() => { if (!pointing.current) setFocus(true) }}
          onBlur={() => setFocus(false)}
          onClick={() => { pointing.current = false; if (stuck) away(); else setStuck(true) }}
          onKeyDown={(e) => { if (e.key === 'Escape') away() }}>
          {title}
          <span className="mini-ring hm-ring" role="img" aria-label={t('{n} of {m} you can answer now', { n: now, m: total })} style={{ '--p': Math.round((now / total) * 100) }} />
        </button>
      </h2>
      {open && (
        <div id="hm-count-tip" role="tooltip" className="hm-tip">
          <p>{now === total ? (total === 1 ? t('You can answer it now.') : t('You can answer all {n} now.', { n: total }))
            : now === 0 ? t('None can be answered now: each waits for its computer to be back.')
              : t('You can answer {n} of {m} now; the rest wait for their computer to be back.', { n: now, m: total })}</p>
          <div className="hm-tip-cols">
            <dl>
              <dt>{t('By computer')}</dt>
              {on.map(({ d, n }) => <dd key={d.id || 'here'} className={d.online ? '' : 'off'}><span className={`mc-dot ${d.online ? 'on' : ''}`} /><span className="hm-tip-name">{d.name}{!d.online && <small> · {t('offline')}</small>}</span><b>{n}</b></dd>)}
            </dl>
            <dl>
              <dt>{t('By kind')}</dt>
              {kinds.map(({ k, label, n }) => <dd key={k}><span className="hm-tip-name">{t(label)}</span><b>{n}</b></dd>)}
            </dl>
          </div>
          {quiet > 0 && <p className="hm-tip-quiet">{quiet === 1 ? t('1 more has been quiet for {d}+ days: folded under Waiting on You, not counted.', { d: QUIET_DAYS }) : t('{n} more have been quiet for {d}+ days: folded under Waiting on You, not counted.', { n: quiet, d: QUIET_DAYS })}</p>}
          {gaps.map((x) => <p key={x} className="hm-tip-quiet">{x}</p>)}
        </div>
      )}
    </div>
  )
}

// Pin to the top of Home, or unpin: a pin, filled while it's pinned.
function PinBtn({ on, onClick }) {
  return (
    <button type="button" className={`hm-pin ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}
      aria-label={on ? t('Unpin') : t('Pin to the top')} title={on ? t('Unpin: back to where it was') : t('Pin to the top of Home: it stays there until you unpin it')}>
      <Icon name="pin" size={13} />
    </button>
  )
}

// A line about the page itself (it couldn't load, a computer sends only part of it), in the column
// with everything else.
function Notice({ tone = 'info', icon = 'info', role, className = '', children }) {
  return <div className={`hm-notice ${tone} ${className}`} role={role}><Icon name={icon} size={14} /><div className="hm-notice-text">{children}</div></div>
}

// Open, for one on another computer: an agent there (or its Chief of Staff, running) opens in a tab
// here; anything else is that computer's own page, so this window switches to it, and says so.
const switches = (it) => !onShown(it) && (it.kind === 'meeting' || it.kind === 'board' || (it.kind === 'task' && !it.chief))
function openWords(it) {
  if (switches(it)) return { label: t('Open on {name}', { name: it.device }), title: it.kind === 'task' ? t("Shows {name} in this window, at its Chief of Staff (started, as it isn't running). What you have open here is kept, and Back brings you to it.", { name: it.device }) : t('Shows {name} in this window, at it. What you have open here is kept, and Back brings you to it.', { name: it.device }) }
  return { label: t('Open'), title: onShown(it) ? undefined : t('Opens in a tab here, from {name}', { name: it.device }) }
}

// A task of the Chief of Staff's waiting on you: what it needs, since when (it last changed), a reply
// to it, or open the Chief. top: one of the first few that need you now, said with why.
function TaskWaiting({ it, onOpenChief, onGone, setNote, pin, top = false }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const off = !it.online
  const send = async (e) => {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    try {
      const r = await onDevice(it.machine, `/chief/tasks/${encodeURIComponent(it.task.id)}/reply`, { text: text.trim(), shown: it.task.needs || '', title: it.task.title || '' })
      setText(''); setOpen(false)
      onGone(it, r.placed ? t('Placed with your answer.') : sentTo(r, t('Chief of Staff')))
    } catch (x) { setNote({ id: it.id, text: why(x, it.device) }) } finally { setBusy(false) }
  }
  return (
    <article className={`ny-item hm-task ${off ? 'off' : ''} ${top ? 'top' : ''}`} aria-label={t('Chief of Staff task: {title}', { title: it.task.title })}>
      <div className="ny-top">
        <StatusDot status="blocked" size={8} />
        <span className="ny-kind">{t('Chief of Staff task')}</span>
        {(it.since || it.at) && <span className="ny-age" title={new Date(it.since || it.at).toLocaleString(locale())}>{ago(it.since || it.at)}</span>}
        <span className="ny-grow" />
        <DeviceChip it={it} />
        {pin}
      </div>
      {top && <Why it={it} />}
      <p className="ny-text">{it.task.needs || t('Waiting on you')}</p>
      <div className="ny-meta"><Icon name="helm" size={11} /><b className="hm-clamp">{it.task.title}</b></div>
      <div className="ny-acts">
        {!off && <button type="button" className="ghost-btn" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chat" size={12} /> {t('Reply')}</button>}
        <span className="ny-grow" />
        <button type="button" className="ghost-btn strong" onClick={() => onOpenChief(it)} disabled={off} title={openWords(it).title}><Icon name="open" size={12} /> {openWords(it).label}</button>
      </div>
      {open && (
        <form className="ny-reply" onSubmit={send}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Reply to Chief of Staff…')} aria-label={t('Reply to Chief of Staff')} disabled={busy} />
          <button type="submit" className="btn small primary" disabled={busy || !text.trim()}><Icon name="send" size={12} /> {t('Send')}</button>
        </form>
      )}
    </article>
  )
}

// A meeting part of which wasn't transcribed, or whose notes couldn't be written, once nothing more
// happens by itself (server/meetings.js troubleOf): why, trying what it missed again, opening it, or
// Clear, when it's fine as it is.
function MeetingTrouble({ it, onOpenMeeting, onGone, setNote, pin, top = false }) {
  const [busy, setBusy] = useState(false)
  const off = !it.online
  const m = it.meeting
  const go = (op, said) => async () => {
    setBusy(true)
    try { await onDevice(it.machine, `/meetings/${encodeURIComponent(m.id)}/${op}`, {}); onGone(it, said) } catch (x) { setNote({ id: it.id, text: why(x, it.device) }) } finally { setBusy(false) }
  }
  return (
    <article className={`ny-item hm-task hm-meet ${off ? 'off' : ''} ${top ? 'top' : ''}`} aria-label={t('Meeting: {title}', { title: m.title })}>
      <div className="ny-top">
        <StatusDot status="blocked" size={8} />
        <span className="ny-kind">{t('Meeting')}</span>
        {(it.since || it.at) && <span className="ny-age" title={new Date(it.since || it.at).toLocaleString(locale())}>{ago(it.since || it.at)}</span>}
        <span className="ny-grow" />
        <DeviceChip it={it} />
        {pin}
      </div>
      {top && <Why it={it} />}
      <p className="ny-text">{troubleWords(it)}{it.trouble.why && it.trouble.what !== 'model' ? ` ${it.trouble.why}` : ''}</p>
      <div className="ny-meta"><Icon name="meeting" size={11} /><b className="hm-clamp">{m.title}</b></div>
      <div className="ny-acts">
        {!off && it.trouble.again && <button type="button" className="ghost-btn" onClick={go('retry', t('Transcribing it again'))} disabled={busy}><Icon name="refresh" size={12} /> {t('Transcribe Again')}</button>}
        {!off && <button type="button" className="ghost-btn" onClick={go('trouble-seen', null)} disabled={busy} title={t("It's fine as it is: off this list. The meeting stays as it is.")}><Icon name="check" size={12} /> {t('Clear')}</button>}
        <span className="ny-grow" />
        <button type="button" className="ghost-btn strong" onClick={() => onOpenMeeting(it)} disabled={off} title={openWords(it).title}><Icon name="open" size={12} /> {openWords(it).label}</button>
      </div>
    </article>
  )
}

// What a thing ready to look at says, by kind, and what you can do with it: for its row, and for
// its card when it's pinned. The buttons are the same, with the same icons, in either.
function useReady(it, { phone, h, onRead }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [replying, setReplying] = useState(false)
  const [sent, setSent] = useState(null)
  const off = !it.online
  const a = it.agent || {}
  const left = sent ? 0 : it.unsent || 0
  const go = (fn) => () => { onRead(); fn(it) }
  const clear = async () => {
    const name = it.agent?.title || t('It')
    try { await undoable(() => onDevice(it.machine, '/needs-you/clear', { id: it.nid || it.id }), { text: t('Cleared {name}.', { name }), back: t('{title} is back.', { title: name }), changed: (back) => h.onGone(it, null, back), ask: (path, body) => onDevice(it.machine, path, body) }) } catch (x) { h.setNote({ id: it.id, text: why(x, it.device) }) }
  }
  const toChief = async () => {
    setBusy(true)
    try {
      const r = await onDevice(it.machine, `/meetings/${encodeURIComponent(it.meeting.id)}/chief`, {})
      setSent(r.sent === false ? t('On Chief of Staff\'s list. It isn\'t running: it reads them when it starts.') : sentTo(r, t('Chief of Staff')))
      onRead()
      h.refresh()
    } catch (e) { h.setNote({ id: it.id, text: why(e, it.device) }) } finally { setBusy(false) }
  }
  const reply = async (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    setBusy(true)
    try {
      const r = await onDevice(it.machine, `/agents/${encodeURIComponent(it.paneId)}/prompt`, { text: v, typed: 'reply' })
      setText('')
      setReplying(false)
      // In now, or held until it's free: as your computer answered.
      h.onGone(it, null)
      h.setNote({ text: sentTo(r, it.agent?.title || t('the agent')) })
    } catch (x) { h.setNote({ id: it.id, text: why(x, it.device) }) } finally { setBusy(false) }
  }
  const m = it.meeting
  const tk = it.task
  const dueOn = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
  // kind: what it is, on its card; what: beside its title, on its row.
  const l = it.kind === 'agent' ? { dot: 'done', kind: t('Finished'), title: a.title || t('Agent'), what: same(a.project, a.title) ? null : a.project, sub: gist(it.text, phone ? 90 : 140) || t('Finished, with nothing more to say.'), full: whole(it.text) }
    : it.kind === 'meeting' ? { icon: 'meeting', kind: t('Meeting notes'), title: m.title, what: t('Meeting notes'), sub: sent || (left === 1 ? t('1 action item not handed on yet') : left > 1 ? t('{n} action items not handed on yet', { n: left }) : m.hasSummary ? t('The summary is ready') : m.status === 'recording' ? t('Recording') : t('No summary yet')) }
      : it.kind === 'board' ? { icon: 'shapes', kind: t('Whiteboard'), title: it.board.title, what: t('Whiteboard'), sub: it.board.changed === false ? t('Changed {when}', { when: ago(it.at) }) : t('Changed since you last looked') }
        : tk.status === 'done' ? { icon: 'helm', kind: t('Chief of Staff finished'), title: tk.title, what: t('Chief of Staff finished'), sub: whole(outcomeOf(tk.outcome)) || tk.link || t('Done'), full: [whole(outcomeOf(tk.outcome)), tk.link].filter(Boolean).join('\n') }
          : { icon: 'helm', kind: t('Chief of Staff task'), title: tk.title, what: t('Chief of Staff task'), sub: tk.status === 'doing' ? t('On it now') : !tk.due ? t('To do') : tk.due < dayKey(Date.now()) ? t('Was due {date}', { date: dueOn(tk.due) }) : t('Due {date}', { date: dueOn(tk.due) }) }
  const opener = it.kind === 'agent' ? h.onOpen : it.kind === 'meeting' ? h.onOpenMeeting : it.kind === 'board' ? h.onOpenBoard : h.onOpenChief
  const canClear = it.kind === 'agent' && it.type === 'review' && !off && !it.old
  return {
    l, off,
    pr: it.pr && <a className="ghost-btn" href={it.pr} target="_blank" rel="noopener noreferrer" onClick={onRead}><Icon name="external" size={12} /> {t('Pull request')}</a>,
    handOn: it.kind === 'meeting' && left > 0 && !off && <button type="button" className="ghost-btn" disabled={busy} onClick={toChief}><Icon name="helm" size={12} /> {t('To Chief of Staff')}</button>,
    clearBtn: canClear && <button type="button" className="ghost-btn" onClick={clear} title={t('Take it off the list until it has something new')}><Icon name="check" size={12} /> {t('Clear')}</button>,
    openBtn: <button type="button" className="ghost-btn strong" onClick={go(opener)} disabled={off} title={openWords(it).title}><Icon name="open" size={12} /> {openWords(it).label}</button>,
    replyBtn: it.kind === 'agent' && !off && <button type="button" className="ghost-btn" aria-expanded={replying} onClick={() => setReplying(!replying)}><Icon name="chat" size={12} /> {t('Reply')}</button>,
    form: replying && (
      <form className="ny-reply" onSubmit={reply}>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Reply to {name}…', { name: a.title })} aria-label={t('Reply to {name}', { name: a.title })} disabled={busy} />
        <button type="submit" className="btn small primary" disabled={busy || !text.trim()}><Icon name="send" size={12} /> {t('Send')}</button>
      </form>
    ),
  }
}

// One thing ready to look at, as a short row: what it is, a line or two of it that ends at a word,
// and where and when. Opened (a click, or Enter), the whole of it and what you can do with it; on a
// computer the usual ones are also on the row while the pointer or the keyboard is on it.
function ReadyItem({ it, multi, phone, read, open, onToggle, onRead, h, pin }) {
  const r = useReady(it, { phone, h, onRead })
  const { l, off } = r
  // Where and when: on the right on a computer, under it on a phone (where the room is for the words).
  const when = (
    <span className="hm-item-when">
      {multi && <span className="hm-dev" title={it.device}><Icon name="laptop" size={10} /><span>{it.device}{off ? ` · ${t('offline')}` : ''}</span></span>}
      {it.kind === 'task' && it.task.done ? <span>{dayName(it.task.done)}</span>
        : it.at && <time dateTime={it.at} title={new Date(it.at).toLocaleString(locale())}>{ago(it.at)}</time>}
    </span>
  )
  return (
    <li className={`hm-item ${read ? 'read' : ''} ${open ? 'open' : ''} ${off ? 'off' : ''}`} data-kind={it.kind}>
      <button type="button" className="hm-item-main" aria-expanded={open} onClick={() => { onToggle(); onRead() }}>
        <span className="hm-item-ico">{l.dot ? <StatusDot status={l.dot} size={8} /> : <Icon name={l.icon} size={13} />}</span>
        <span className="hm-item-body">
          <span className="hm-item-l1"><b>{l.title}</b>{l.what && <span className="hm-what">{l.what}</span>}{it.pr && <span className="hm-tag"><Icon name="branch" size={10} />{t('PR')}</span>}</span>
          <span className="hm-item-sub">{l.sub}</span>
          {phone && when}
        </span>
        {!phone && when}
      </button>
      {!phone && !open && <div className="hm-quick">{r.pr}{r.handOn}{r.clearBtn}{pin}{r.openBtn}</div>}
      {open && (
        <div className="hm-item-more">
          {l.full && l.full !== l.sub && <p className="hm-full">{l.full}</p>}
          <div className="hm-item-acts">
            {r.replyBtn}{r.pr}{r.handOn}
            <span className="ny-grow" />
            {r.clearBtn}{pin}{r.openBtn}
          </div>
          {r.form}
        </div>
      )}
    </li>
  )
}

// Anything else as a card, when it's pinned: the same look, and the same buttons in the same
// places, as what waits on you.
function ItemCard({ it, phone, onRead, h, pin }) {
  const r = useReady(it, { phone, h, onRead })
  const { l } = r
  const a = it.agent || {}
  const when = it.kind === 'task' ? (it.task.done ? dayName(it.task.done) : null) : it.at ? ago(it.at) : null
  return (
    <article className={`ny-item hm-card k-${it.kind} ${r.off ? 'off' : ''}`} aria-label={`${l.kind}: ${l.title}`}>
      <div className="ny-top">
        {l.dot ? <StatusDot status={l.dot} size={8} /> : <Icon name={l.icon} size={12} />}
        <span className="ny-kind">{l.kind}</span>
        {when && <span className="ny-age">{when}</span>}
        <span className="ny-grow" />
        <DeviceChip it={it} />
        {pin}
      </div>
      {it.kind === 'agent' ? (
        <>
          <p className="ny-text said">{gist(it.text, 220) || l.sub}</p>
          <div className="ny-meta"><b className="ny-agent">{l.title}</b>{l.what && <span>{l.what}</span>}{a.kindLabel && <span className="muted">{a.kindLabel}</span>}</div>
        </>
      ) : (
        <>
          <p className="ny-text">{l.title}</p>
          <div className="ny-meta"><span className="hm-clamp">{l.sub}</span></div>
        </>
      )}
      <div className="ny-acts">
        {r.replyBtn}{r.pr}{r.handOn}
        <span className="ny-grow" />
        {r.clearBtn}{r.openBtn}
      </div>
      {r.form}
    </article>
  )
}

// A meeting coming up: when, the brief from the last in the series (for the next one), the files in
// its invite, Join, and Prepare for one with other people (AI Assist's Prepare for this meeting:
// who's coming, last time, your mail with them, goals to go in with), the whole of it in the
// calendar.
function EventRow({ e, now, next, onOpenMeeting, onCalendar }) {
  const brief = useBrief(next ? e : null)
  const [prep, setPrep] = useState(false)
  const others = e.attendeeCount > 1 || (e.attendees || []).length > 1
  const on = Date.parse(e.start) <= now
  const last = brief?.last
  // Still open: not done, and not ticked in the notes (as Prep counts them).
  const open = (brief?.items || []).filter((x) => x.state !== 'done' && !x.ticked).length
  const was = last && { title: shortTitle(last.title, 40), date: new Date(last.startedAt).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }), n: open }
  const wait = Date.parse(e.start) - now
  const when = on ? t('On now, until {time}', { time: fmt(e.end) }) : wait < 3 * 3600e3 ? t('In {wait}', { wait: mins(wait) }) : null
  const said = next && (!last ? t('No earlier meeting to brief you from') : open ? t('Brief: last time, {title} on {date}, {n} still open', was) : t('Brief: last time, {title} on {date}', was))
  return (
    <li className={`hm-ev ${on ? 'now' : ''}`}>
      <span className="hm-time">{on ? t('Now') : fmt(e.start)}</span>
      <div className="hm-ev-main">
        <b>{e.title}</b>
        {(when || said) && <span className="hm-item-sub">{[when, said].filter(Boolean).join(' · ')}</span>}
        {e.links?.length > 0 && <span className="hm-links">{e.links.slice(0, 4).map((x, i) => <a key={i} href={x.url} target="_blank" rel="noreferrer"><Icon name="file" size={11} />{shortTitle(x.name || x.url, 40)}</a>)}</span>}
        {others && <button type="button" className={`link-btn hm-prep-btn${prep ? ' on' : ''}`} aria-expanded={prep} onClick={() => setPrep(!prep)} title={t("AI Assist: who's coming, last time with them, your mail with them and goals to go in with")}><Icon name="wand" size={11} /> {prep ? t('Hide prep') : t('Prepare')}</button>}
      </div>
      {(e.join || next) && (
        <div className="hm-ev-acts">
          {e.join && <a className="btn small" href={e.join} target="_blank" rel="noreferrer"><Icon name="video" size={12} /> {t('Join')}</a>}
          {next && (last ? <button type="button" className="btn small" onClick={() => onOpenMeeting({ machine: machineId || null, online: true, meeting: { id: last.id } })}><Icon name="doc" size={12} /> {t('Open brief')}</button>
            : <button type="button" className="btn small" onClick={onCalendar}><Icon name="calendar" size={12} /> {t('Calendar')}</button>)}
        </div>
      )}
      {prep && (
        <div className="hm-prep">
          <PrepCard e={e} size="compact" invite={false} onOpenEvent={() => window.dispatchEvent(new CustomEvent('bridge-open-event', { detail: { date: dayKey(e.start), id: e.id } }))} />
        </div>
      )}
    </li>
  )
}

// One of the Chief of Staff's tasks, as a row that opens the Chief of Staff it's with. lead: what
// goes where a meeting's time does (Due, Overdue, On it now). Its pin: on the row while the pointer
// is on it, and always on a phone (where there's no pointer).
function TaskRow({ it, lead, multi, phone, onOpenChief, pin }) {
  const off = !it.online
  const dev = multi && <span className="hm-item-when"><span className="hm-dev" title={it.device}><Icon name="laptop" size={10} /><span>{it.device}{off ? ` · ${t('offline')}` : ''}</span></span></span>
  return (
    <li className={`hm-item hm-trow ${off ? 'off' : ''}`}>
      <button type="button" className="hm-item-main" onClick={() => onOpenChief(it)} disabled={off} title={off ? t('{name} is offline', { name: it.device }) : switches(it) ? openWords(it).title : t('Open Chief of Staff')}>
        {lead ? <span className={`hm-time ${lead.cls || ''}`}>{lead.text}</span> : <span className="hm-item-ico"><Icon name="helm" size={13} /></span>}
        <span className="hm-item-body">
          <span className="hm-item-l1"><b>{it.task.title}</b></span>
          {lead?.sub && <span className="hm-item-sub">{lead.sub}</span>}
          {phone && dev}
        </span>
        {!phone && dev}
      </button>
      {phone ? <span className="hm-trow-pin">{pin}</span> : <div className="hm-quick">{pin}</div>}
    </li>
  )
}

// One of your reminders ("Remind me to…", from any app), at its time: Done ticks it off on the
// computer it's on (said there, and gone from here).
function ReminderRow({ it, multi, phone, onGone, setNote }) {
  const r = it.reminder
  const off = !it.online
  const late = !!r.fired
  const time = new Date(r.at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
  const dev = multi && <span className="hm-item-when"><span className="hm-dev" title={it.device}><Icon name="laptop" size={10} /><span>{it.device}{off ? ` · ${t('offline')}` : ''}</span></span></span>
  const tick = async () => {
    try { await onDevice(it.machine, `/reminders/${encodeURIComponent(r.id)}`, { done: true }); onGone(it, null) } catch (x) { setNote({ id: it.id, text: x.message }) }
  }
  return (
    <li className={`hm-item hm-trow hm-rem ${off ? 'off' : ''}`} data-reminder={r.id}>
      <div className="hm-item-main">
        <span className={`hm-time ${late ? 'late' : ''}`}>{late ? t('Now') : time}</span>
        <span className="hm-item-body">
          <span className="hm-item-l1"><b>{r.text}</b></span>
          <span className="hm-item-sub">{late ? t('Reminder · was for {time}', { time }) : t('Reminder')}</span>
          {phone && dev}
        </span>
        {!phone && dev}
      </div>
      <div className="hm-quick hm-rem-acts"><button type="button" className="ghost-btn" onClick={tick} disabled={off} aria-label={t('Done')} title={t('Done')}><Icon name="check" size={13} /></button></div>
    </li>
  )
}

// The other computers' things while Home shows this one's: a line each (how many, and what needs you
// there first), opened one at a time to see them and answer them right here, as yours are. rows:
// { d, key, n (what needs you there, as every count has it), list, asks (how many it asks of you
// besides them), needs, quiet, ready, coming } for each; cards, askCards, list, task, quiet: how Home
// shows each kind (what has gone quiet there is said quietly on its line, and folded when it's opened).
// press: a long press on its name, for Edit Home.
function Away({ rows, open, setOpen, cards, askCards, list, task, quiet }) {
  const total = rows.reduce((n, r) => n + r.list.length + r.asks, 0)
  const head = rows.length === 1 ? (total === 1 ? t('1 more on another computer') : t('{n} more on another computer', { n: total })) : t('{n} more on {m} other computers', { n: total, m: rows.length })
  return (
    <section className="hm-sec hm-away" aria-label={t('Your Other Computers')}>
      {total > 0 && <p className="hm-hint hm-away-head">{head}</p>}
      <ul className="hm-away-list">
        {rows.map((r) => {
          const some = r.list.length + r.asks > 0
          const on = !!open[r.key] && some
          const bits = [
            r.n > 0 && needWords(r.n),
            r.ready.length > 0 && t('{n} ready to look at', { n: r.ready.length }),
            r.coming.length > 0 && t('{n} coming up', { n: r.coming.length }),
            r.quiet.length > 0 && t('{n} quiet', { n: r.quiet.length }),
          ].filter(Boolean)
          return (
            <li key={r.key} className={`hm-away-row ${r.n ? 'needs' : ''} ${r.d.online ? '' : 'off'} ${on ? 'open' : ''}`}>
              <button type="button" className="hm-away-line" aria-expanded={on} disabled={!some} onClick={() => setOpen((o) => ({ ...o, [r.key]: !on }))}>
                <Icon name="chevron" size={12} className={`caret ${on ? 'rot90' : ''}`} />
                <span className={`mc-dot ${r.d.online ? 'on' : ''}`} />
                <b className="hm-away-name">{r.d.name}</b>
                <span className="hm-away-sub">{bits.length ? bits.join(' · ') : t('Nothing needs you there')}{r.d.online ? '' : ` · ${t('offline')}`}</span>
                {some && <span className="hm-away-show">{on ? t('Hide') : t('Show')}</span>}
              </button>
              {r.d.partial && r.d.online && <p className="muted small hm-away-note">{t('Only what needs you, for now: update Bridge AI on it to see its meetings, tasks and whiteboards here.')}</p>}
              {on && (
                <div className="hm-away-items">
                  {r.asks > 0 && askCards}
                  {r.needs.length > 0 && cards(r.needs)}
                  {r.ready.length > 0 && list(r.ready)}
                  {r.coming.length > 0 && <ul className="hm-list">{r.coming.map(task)}</ul>}
                  {r.quiet.length > 0 && quiet(r.quiet)}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// What has gone quiet on one of your other computers, folded under its line until you open it.
function QuietThere(props) {
  const [open, setOpen] = useState(false)
  return <QuietFold {...props} open={open} setOpen={setOpen} />
}

// An Agent widget's run that failed (as a routine's does): what happened, Try again, and its routine.
function WidgetFailed({ it, onRetry }) {
  return (
    <article className="ny-item hm-card k-widget" aria-label={t('{name} couldn\'t run', { name: it.widget.title })}>
      <div className="ny-top"><StatusDot status="unknown" size={8} /><span className="ny-kind">{t('Widget')}</span>{it.at && <span className="ny-age">{ago(it.at)}</span>}</div>
      <p className="ny-text">{t('{name} couldn\'t run: {why}', { name: it.widget.title, why: it.text })}</p>
      <div className="ny-acts">
        <button type="button" className="ghost-btn" onClick={() => openSettings('scheduled-routines')}><Icon name="repeat" size={12} /> {t('Scheduled Routines')}</button>
        <span className="ny-grow" />
        <button type="button" className="ghost-btn strong" onClick={onRetry}><Icon name="refresh" size={12} /> {t('Try again')}</button>
      </div>
    </article>
  )
}

// Home itself: tiles you arrange (Grid.jsx), calm by default. phone: the phone's Home tab. onOpen(item):
// an agent wherever it runs; onOpenMeeting, onOpenBoard, onOpenChief: the rest, here or on their own
// device; onEverything, onCalendar; onView(id): a place (view:…); onMeetingsTab(tab); fleet: this
// computer's agents; onLaunched, onMoreAgent: Start an Agent's, as Home.jsx's.
// What needs you, what's ready to look at, what's coming up, Chief of Staff and your other computers
// are tiles among the rest, each answered in place as the sections they were; what you pinned is at
// the top, over the tiles.
export default function NeedsHome({ phone = false, calendar = false, fleet = null, onOpen, onOpenMeeting, onOpenBoard, onOpenChief, onEverything, onCalendar, onView = () => {}, onMeetingsTab = () => {}, onLaunched, onMoreAgent }) {
  const { data, error, refresh } = useHome(true)
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  const [look] = useAppearance()
  const [picked, setDevice] = useDevicePick()
  const [awayOpen, setAwayOpen] = useState({}) // the other computers whose things are out, in Your Other Computers
  const [sort, setSort] = useSort()
  const [note, setNote] = useState(null)
  const [openId, setOpenId] = useState(null) // the ready row whose whole text is out
  const [more, setMore] = useState(false) // the last day's finished work, all of it
  const [older, setOlder] = useState(false) // what's older than a day, unfolded
  const [todo, setTodo] = useState(false) // the Chief of Staff's tasks with no day, unfolded
  const [sure, setSure] = useState(false) // Clear all older, asked once more
  const [quietOpen, setQuietOpen] = useState(false) // what has gone quiet, unfolded
  const [read, markRead] = useRead()
  const [adding, setAdding] = useState(null) // Add to Home: {} or { edit: a widget }
  const [simplerBusy, setSimplerBusy] = useState(false) // Make Home simpler (or Undo) going
  const [homeMenu, setHomeMenu] = useState(false) // ⋯: Edit Home, See Everything
  const [cat, setCat] = useState('all') // Top category bar: all, agents, meetings, studio, tools, devices
  // On a phone each category has a third of the bar. Where a name doesn't fit beside its icon in this
  // language (Spanish's Herramientas, Japanese's エージェント at 320 px), the bar goes without its
  // icons and with less padding (.tight), rather than a name running past its third or cut short.
  // Measured as the bar has it with its icons, so going tight doesn't undo itself.
  const [catsEl, setCatsEl] = useState(null)
  const [catsTight, setCatsTight] = useState(false)
  useEffect(() => {
    if (!phone || !catsEl) { setCatsTight(false); return undefined }
    const fit = () => setCatsTight([...catsEl.querySelectorAll('.hm-cat')].some((b) => {
      const name = b.querySelector(':scope > span')
      // Its name, the icon (13 px) and the gap beside it, the padding with its icon (6 px a side) and its border.
      return !!name && name.offsetWidth + 13 + (parseFloat(getComputedStyle(b).columnGap) || 0) + 12 + 2 > b.offsetWidth + 0.5
    }))
    fit()
    document.fonts?.ready.then(fit).catch(() => {})
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    ro?.observe(catsEl)
    return () => ro?.disconnect()
  }, [phone, catsEl, cat])
  const [dropOver, setDropOver] = useState(false)
  const [fromApps, setFromApps] = useState(false) // dictation from other apps here (Tidy What I Say's switch)
  const toolsCat = useTools()
  const toolsOffered = useOffered() // what the Tools page offers here (each group's count is the page's)
  useEffect(() => { window.bridgeApp?.dictateStatus?.().then((st) => setFromApps(!!st?.mode), () => {}) }, [])
  // What other apps ask of you here (Bridge AI as an MCP Server), first in Needs You, and
  // the Slack Bot's answers to send or discard.
  // (What you've just answered or cleared is out of the list already: useHome.)
  const outside = data?.outside || []
  const slack = data?.slack || []
  const letIn = data?.letIn || []
  const folders = data?.folders || []
  const security = data?.security || []
  const pins = usePins(data, refresh, setNote)
  const lay = useLayout(data, refresh, setNote, phone)
  const wd = useWidgets(!!data)
  // Edit Home: from Edit Home in the header, a long press on a tile (a finger), or ⌘K (now or as Home
  // opens). It opens once the computer's arrangement has come: before, a move would be saved over the
  // one the computer has.
  const [editing, setEditing] = useState(() => editNext)
  const arranging = editing && lay.known
  // Focus (src/focusmode.js): Needs You, and Now only while a meeting is on now, with a line saying so.
  // Edit Home shows every tile, as arranging needs them all.
  const focusMode = useFocus()
  const inFocus = focusMode.on && !arranging
  useEffect(() => { if (focusMode.on) setCat('all') }, [focusMode.on])
  const editBtn = useRef(null)
  const edit = useCallback((on) => {
    setEditing(on)
    if (on) { setAdding(null); setCat('all') }
    // Back from it, the keyboard is where it was (Edit Home), without jumping scroll on a phone.
    if (!on) setTimeout(() => editBtn.current?.focus({ preventScroll: true }), 0)
  }, [])
  useEffect(() => {
    editNext = false
    const go = () => { editNext = false; edit(true) }
    window.addEventListener('bridge-home-edit', go)
    return () => window.removeEventListener('bridge-home-edit', go)
  }, [edit])
  // Esc: done arranging (not while a field, a menu or a dialog has it).
  useEffect(() => {
    if (!arranging) return undefined
    const key = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest?.('input, textarea, select, [role="dialog"], [role="menu"], .modal, .palette')) edit(false) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [arranging, edit])
  useEffect(() => { if (!note) return; const id = setTimeout(() => setNote(null), 6000); return () => clearTimeout(id) }, [note])
  // The phone's large Home scrolls under a fixed-height sticky bar; hysteresis keeps its compact
  // title from flickering near the threshold without changing header height or shifting scroll.
  const scroller = useRef(null)
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const el = scroller.current
    if (!el || !phone) { setScrolled(false); return undefined }
    const on = () => {
      const y = el.scrollTop
      setScrolled((was) => (was ? y > 44 : y > 60))
    }
    on()
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  }, [phone])
  useEffect(() => {
    const el = scroller.current
    if (!el || !phone) return
    const y = el.scrollTop
    setScrolled((was) => (was ? y > 44 : y > 60))
  }, [phone, cat, arranging])
  const cal = useComing(calendar)
  const devices = data?.devices || []
  const multi = devices.length > 1
  const here = devices.find((d) => (d.id || 'here') === SHOWN)
  // This computer, all of them, or one of the others (this one picked by its name is this one; one
  // no longer linked is this one again).
  const device = !multi || picked === SHOWN ? 'this' : picked === 'all' || devices.some((d) => (d.id || 'here') === picked) ? picked : 'this'
  const deviceChoices = [['this', t('This computer')], ['all', t('All devices')], ...devices.filter((d) => (d.id || 'here') !== SHOWN).map((d) => [d.id || 'here', d.online ? d.name : t('{name} (offline)', { name: d.name })])]
  const focus = multi && device === 'this'
  // The calendar is the computer this window shows (the page asks it).
  const events = cal.events.map((e) => ({ id: `cal:${e.id}`, uid: `${SHOWN}|cal:${e.id}`, kind: 'meeting', group: 'coming', event: e, machine: machineId || null, online: true, device: here?.name || devices[0]?.name, at: e.start }))
  // What needs you, is ready or is coming up, and what you pinned (a whiteboard you've opened since too).
  const all = [...(data?.items || []), ...events].filter((i) => i.group || pins.has(i.uid))
  const onDev = (i) => device === 'all' || devOf(i) === (device === 'this' ? SHOWN : device)
  const ofKind = () => true
  // Pinned: at the top, as cards, and nowhere else, from any computer while it's this one's things
  // (you put each there yourself). A meeting on the calendar keeps its time.
  const isPinned = (i) => !i.event && pins.has(i.uid)
  const shown = all.filter((i) => (onDev(i) || (focus && isPinned(i))) && ofKind(i))
  const count = (k) => all.filter((i) => (onDev(i) || (focus && isPinned(i))) && (k === 'all' || kindOf(i) === k)).length
  const pinned = sortBy(shown.filter(isPinned), sort)
  const rest = shown.filter((i) => !isPinned(i))
  const counted = countOf(data)
  // This computer's things: the others' are a line each (what needs you there, what's ready, what's
  // coming up), opened one at a time, rather than among yours.
  const away = focus ? all.filter((i) => !onShown(i) && !isPinned(i) && ofKind(i)) : []
  const awayBy = devices.filter((d) => (d.id || 'here') !== SHOWN).map((d) => {
    const list = away.filter((i) => devOf(i) === (d.id || 'here'))
    const waits = split(list.filter((i) => i.group === 'needs'))
    return { d, key: d.id || 'here', n: counted.by[d.id || 'here'] || 0, asks: d.id ? 0 : counted.asks, list, needs: sortBy(waits.now, sort), quiet: waits.quiet, ready: sortBy(list.filter((i) => i.group === 'ready'), sort), coming: list.filter((i) => i.group === 'coming' && i.kind === 'task') }
    // (With every computer's things shown, an older Bridge AI's are among them, said at the top.)
  }).filter((x) => x.list.length || x.asks || (focus && x.d.partial && x.d.online))
  // What needs you now, in the order picked, the first few of it (in shared/focus.js's order,
  // whatever the order picked) said with why; what has gone quiet folded under it.
  const waits = split(rest.filter((i) => i.group === 'needs'))
  const needs = sortBy(waits.now, sort)
  const quiet = waits.quiet
  const top = new Set(waits.now.slice(0, TOP).map((i) => i.uid))
  // Ready to look at: newest first (or as picked); the last day's few, then Show all; anything older folded away.
  const ready = sortBy(rest.filter((i) => i.group === 'ready'), sort)
  const recent = ready.filter((i) => Date.now() - time(i) < DAY)
  const old = ready.filter((i) => Date.now() - time(i) >= DAY)
  const clearable = (i) => i.kind === 'agent' && i.type === 'review' && i.online && !i.old
  const readOnes = ready.filter((i) => read.has(i.uid) && clearable(i))
  // Coming up, a day at a time: the meetings at their times, then the tasks that name that day (one
  // overdue is today's). The Chief of Staff's other tasks: the ones it's on, and the rest folded, in
  // its list's order or as picked (each row says its computer, so by computer is in their order).
  const tasks = rest.filter((i) => i.kind === 'task' && i.group === 'coming')
  const today = dayKey(Date.now())
  const days = new Map()
  const put = (k, row) => { if (!days.has(k)) days.set(k, []); days.get(k).push(row) }
  for (const i of rest.filter((x) => x.kind === 'meeting' && x.group === 'coming')) put(dayKey(i.event.start), i)
  for (const i of tasks.filter((x) => x.task.due).sort((x, y) => x.task.due.localeCompare(y.task.due))) put(i.task.due < today ? today : i.task.due, i)
  // Your reminders with a time (Ask From Any App's "Remind me to…"), by their time; one that came due, today.
  for (const i of rest.filter((x) => x.kind === 'reminder' && x.group === 'coming').sort((x, y) => x.reminder.at.localeCompare(y.reminder.at))) { const k = dayKey(i.reminder.at); put(k < today ? today : k, i) }
  const coming = [...days.keys()].sort().map((k) => ({ key: k, label: dayName(k), rows: days.get(k) }))
  const devAt = (i) => devices.findIndex((d) => (d.id || 'here') === (i.machine || 'here'))
  const inOrder = (list) => (sort === 'newest' || sort === 'oldest' ? sortBy(list, sort) : sort === 'device' ? [...list].sort((x, y) => devAt(x) - devAt(y)) : list)
  const doing = inOrder(tasks.filter((i) => !i.task.due && i.task.status === 'doing'))
  const todos = inOrder(tasks.filter((i) => !i.task.due && i.task.status !== 'doing'))
  // Everything that needs you now on the computers shown, on or not, of every kind (the heading
  // counts it all, whichever kind is picked below it); and what's asked of you by the computer this
  // page comes from, when it's among them. on: the one shown, said beside the number.
  const needing = counted.items.filter(onDev)
  const asksShown = onDev({ machine: null })
  const asksHere = asksShown ? counted.asks : 0
  const needN = needing.length + asksHere
  const on = multi && device !== 'all' ? devices.find((d) => (d.id || 'here') === (device === 'this' ? SHOWN : device))?.name || null : null
  const quietHere = all.filter((i) => onDev(i) && i.group === 'needs' && !isPinned(i) && isQuiet(i)).length
  const onGone = (it, said, back = false) => { // (back: Undo; 'keep': only looked at again; 'moved': it wasn't asked any more, as in the inbox)
    const show = () => setHomeGone((g) => { const n = { ...g }; delete n[askedKey(it)]; return n })
    if (back === true) show()
    else if (back !== 'keep') setHomeGone((g) => ({ ...g, [askedKey(it)]: Date.now() }))
    if (said) setNote({ text: `${said} · ${it.agent?.title || it.task?.title || it.meeting?.title || ''}` })
    if (back === 'moved') { lookAgain(refresh, it.machine).then(show); return }
    for (const ms of [0, 1500, 4000]) setTimeout(refresh, ms)
  }
  // Clear several (read ones, or all that are older than a day), each on its own device: off the
  // list at once, and back with a note for any its device couldn't clear.
  const clearAll = async (list) => {
    setSure(false)
    setHomeGone((g) => ({ ...g, ...Object.fromEntries(list.map((i) => [askedKey(i), Date.now()])) }))
    const missed = [], keys = []
    await Promise.all(list.map((i) => onDevice(i.machine, '/needs-you/clear', { id: i.nid || i.id }).then((r) => { if (r?.undo) keys.push([i, r.undo, (path, body) => onDevice(i.machine, path, body)]) }, () => missed.push(i))))
    if (missed.length) setHomeGone((g) => { const n = { ...g }; for (const i of missed) delete n[askedKey(i)]; return n })
    const done = list.length - missed.length
    const text = missed.length ? t("Cleared {n}; {m} couldn't be cleared from here. Open them instead.", { n: done, m: missed.length }) : done === 1 ? t('Cleared 1') : t('Cleared {n}', { n: done })
    if (!keys.length) setNote({ text })
    else undoableAll(keys, { text, back: keys.length === 1 ? t('{n} is back.', { n: 1 }) : t('{n} are back.', { n: keys.length }), changed: (back) => { setHomeGone((g) => { const n = { ...g }; for (const i of back) delete n[askedKey(i)]; return n }); refresh() } })
    refresh()
  }
  const offline = devices.filter((d) => !d.online).length
  // A computer that sends only what needs you (an older Bridge AI): said once, at the top for the
  // computers shown, or on its line among the others.
  const partial = devices.filter((d) => d.partial && d.online && (device === 'all' || (d.id || 'here') === (device === 'this' ? SHOWN : device)))
  const pickedDev = devices.find((d) => (d.id || 'here') === device)
  // (With one of them shown, the heading names it.)
  const where = !multi || focus ? t('On this computer') : pickedDev ? (pickedDev.online ? t('On another computer') : t('Offline')) : offline ? t('On {n} computers · {m} offline', { n: devices.length, m: offline }) : t('On {n} computers', { n: devices.length })
  // One computer's things, while more needs you on the others: how many on all of them (the number
  // everywhere else), and the way to see them.
  const allLink = on && counted.total > needN ? <button type="button" className="link-btn hm-all" onClick={() => setDevice('all')}>{t('{n} on all your computers', { n: counted.total })}</button> : null
  const date = new Date().toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })
  const h = { onOpen, onOpenMeeting, onOpenBoard, onOpenChief, onGone, setNote, refresh }
  const pinOf = (it) => <PinBtn on={pins.has(it.uid)} onClick={() => pins.toggle(it)} />
  const row = (it) => <ReadyItem key={it.uid} it={it} multi={multi} phone={phone} read={read.has(it.uid)} open={openId === it.uid} onToggle={() => setOpenId(openId === it.uid ? null : it.uid)} onRead={() => markRead(it.uid)} h={h} pin={pinOf(it)} />
  const rows = (list) => <ul className="hm-list hm-ready">{list.map(row)}</ul>
  // A card for each: the inbox's own for an agent waiting (with its own id: Clear and the answers
  // take it), a task's, or the one for anything else that's pinned. quiet: one opened in the quiet
  // fold, which Clear can take off the list whatever it is.
  const card = (it, quiet = false) => (it.kind === 'widget' ? <WidgetFailed key={it.uid} it={it} onRetry={() => api(`/home-widgets/${encodeURIComponent(it.widget.id)}/refresh`, { method: 'POST' }).then(() => { wd.refresh(); refresh() }, (e) => setNote({ text: e.message }))} />
    : it.group === 'needs' && it.kind === 'task' ? <TaskWaiting key={it.uid} it={it} top={top.has(it.uid)} onOpenChief={onOpenChief} onGone={onGone} setNote={setNote} pin={pinOf(it)} />
    : it.group === 'needs' && it.kind === 'meeting' ? <MeetingTrouble key={it.uid} it={it} top={top.has(it.uid)} onOpenMeeting={onOpenMeeting} onGone={onGone} setNote={setNote} pin={pinOf(it)} />
    : it.group === 'needs' ? <NeedsItem key={it.uid} it={{ ...it, id: it.nid || it.id }} top={top.has(it.uid)} quiet={quiet} onOpen={onOpen} onGone={(x, said, soft) => onGone(it, said, soft === 'back' || (soft === true ? 'keep' : soft))} setNote={setNote} pin={pinOf(it)} />
      : <ItemCard key={it.uid} it={it} phone={phone} onRead={() => markRead(it.uid)} h={h} pin={pinOf(it)} />)
  const cards = (list) => <div className="hm-grid">{list.map((it) => card(it))}</div>
  // The quiet fold's rows, each opening to its card; Clear all takes each agent's off its device's list.
  const quietProps = { uid: (i) => i.uid, multi: multi && device === 'all', card: (it) => card(it, true), onClearAll: clearAll }
  const lead = (i) => {
    const late = i.task.due < today
    const on = i.task.status === 'doing'
    const sub = late ? t('Chief of Staff · was due {date}', { date: new Date(`${i.task.due}T12:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) }) : on ? t('Chief of Staff · on it now') : t('Chief of Staff · to do')
    return { text: late ? t('Overdue') : t('Due'), cls: late ? 'late' : 'due', sub }
  }
  const taskRow = (i, lead) => <TaskRow key={i.uid} it={i} lead={lead} multi={multi} phone={phone} onOpenChief={onOpenChief} pin={pinOf(i)} />
  const shownRecent = more ? recent : recent.slice(0, CAP)
  const pinnedOf = (g) => pinned.some((i) => i.group === g)
  // Each section as it shows; what's in each, for Edit Home; and what needs you in one you hid, said
  // where it was (it's counted all the same).
  const awayNeeds = awayBy.reduce((n, r) => n + r.needs.length, 0)
  const comingN = coming.reduce((n, d) => n + d.rows.length, 0)
  const tasksN = doing.length + todos.length
  // ---------- The tiles ----------
  const desktop = !!window.bridgeApp?.desktop
  const mac = conf?.platform === 'darwin'
  const offered = ORDER.filter((id) => canHave(id, { conf, desktop, cloud: cloudOnly }))
  const ws = wd.data?.widgets || []
  const widgetOf = (id) => ws.find((w) => `w:${w.id}` === id) || null
  const widgetsKnown = Object.fromEntries(ws.map((w) => [`w:${w.id}`, { view: w.view, size: w.size }]))
  // (Focus: in Home's own order, Needs You there even if it was taken off, and what needs you on your
  // other computers where it's on Home.)
  const focusIds = ['needs', ...(lay.tiles.includes('away') && offered.includes('away') ? ['away'] : []), ...(meetingNow(data?.now) && offered.includes('now') ? ['now'] : [])]
  const shownIds = inFocus ? [...lay.tiles.filter((id) => focusIds.includes(id)), ...focusIds.filter((id) => !lay.tiles.includes(id))]
    : lay.tiles.filter((id) => (isWidget(id) ? !wd.data || !!widgetOf(id) : offered.includes(id)))
  const nameOf = (id) => (isWidget(id) ? widgetOf(id)?.title || t('Widget') : t(NAMES[id] || id))
  const sizeOf = (id) => clampSize(id, lay.size?.[id] || limitsOf(id, widgetsKnown).size, widgetsKnown)
  const limits = (id) => limitsOf(id, widgetsKnown)
  const makeOn = conf?.trials?.['home-widgets'] === true
  const compact = look.density === 'compact'
  const turnOn = (id) => async () => { const s = SWITCHES[id]?.[0]; if (!s) return; try { await api('/settings', { method: 'PATCH', body: s.patch(true) }); settingsChanged() } catch (e) { setNote({ text: e.message }) } }
  const openToolsGroup = (g) => {
    try {
      if (g) sessionStorage.setItem('bridge-tools-at', g)
      else sessionStorage.removeItem('bridge-tools-at')
    } catch { /* no storage */ }
    if (g) window.dispatchEvent(new CustomEvent('bridge-tools-group', { detail: { group: g } }))
    onView('view:tools')
  }
  const openPlace = (id) => {
    const o = OPENS[id]
    if (!o) return
    if (id === 'insights' && conf?.features?.['meeting-insights'] !== true) { openSettings('meeting-insights'); return }
    if (o.group) { openToolsGroup(o.group); return }
    if (id === 'tools') { openToolsGroup(null); return }
    if (o.chief) onOpenChief({ machine: null, online: true })
    else if (o.calendar) { if (calendar) onCalendar(); else onView('view:meetings') }
    else if (o.everything) onEverything()
    else if (o.tab) onMeetingsTab(o.tab)
    else if (o.view) onView(o.view)
    else if (o.settings) openSettings(o.settings)
  }
  const hideTile = (id) => lay.set({ tiles: lay.tiles.filter((x) => x !== id), hidden: [...new Set([...lay.hidden, id])] })
  const addTile = (id) => {
    lay.set({ tiles: [...lay.tiles.filter((x) => x !== id), id], hidden: lay.hidden.filter((x) => x !== id) })
    setNote({ text: t('{name} is on Home.', { name: nameOf(id) }) })
    setTimeout(() => document.querySelector(`[data-tile="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 400)
  }
  const pinSide = (id) => lay.set({ sidebar: lay.sidebar.includes(id) ? lay.sidebar.filter((x) => x !== id) : [...lay.sidebar, id] })
  const deleteWidget = async (w) => {
    try { await removeKept(`/home-widgets/${encodeURIComponent(w.id)}`, w.title, { changed: () => { wd.refresh(); refresh() } }) } catch (e) { setNote({ text: t("Couldn't delete it: {why}", { why: e.message }) }) }
  }
  const retryWidget = async (w) => {
    try { await api(`/home-widgets/${encodeURIComponent(w.id)}/refresh`, { method: 'POST' }) } catch (e) { setNote({ text: e.message }) }
    wd.refresh()
  }
  const menuOf = (id) => [
    OPENS[id] && { label: t('Open {name}', { name: nameOf(id) }), icon: 'open', run: () => openPlace(id) },
    ...switchItems(id, { conf, setNote, mac, fromApps }),
    id === 'away' && multi && { label: t('Show Every Computer Together'), icon: 'laptop', run: () => setDevice('all') },
    PINNABLE.includes(id) && !phone && { label: lay.sidebar.includes(id) ? t('Unpin From the Sidebar') : t('Pin to the Sidebar'), icon: lay.sidebar.includes(id) ? 'pin-off' : 'pin', run: () => pinSide(id) },
    '-',
    lay.tiles.includes(id)
      ? { label: t('Take Off Home'), icon: 'minus', run: () => hideTile(id) }
      : { label: t('Add to Home'), icon: 'plus', run: () => addTile(id) },
  ]
  const helpers = (fleet?.agents || []).filter((a) => a.helper)
  const askCards = (
    <>
      {letIn.map((x) => <LetInItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setHomeGone((g) => ({ ...g, [`letin|${o.id}`]: Date.now() })); setTimeout(refresh, 300) }} />)}
      {folders.map((x) => <FolderItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setHomeGone((g) => ({ ...g, [`folder|${o.id}`]: Date.now() })); setTimeout(refresh, 300) }} />)}
      {security.map((x) => <SecurityItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setHomeGone((g) => ({ ...g, [`security|${o.id}`]: Date.now() })); setTimeout(refresh, 300) }} />)}
      {slack.map((x) => <SlackItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setHomeGone((g) => ({ ...g, [`slack|${o.id}`]: Date.now() })); setTimeout(refresh, 300) }} />)}
      {outside.map((x) => <OutsideItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setHomeGone((g) => ({ ...g, [`outside|${o.id}`]: Date.now() })); setTimeout(refresh, 300) }} />)}
    </>
  )
  const bodies = {
    needs: (
      <section className="hm-sec hm-waiting" aria-label={t('Needs You')}>
        {asksShown && askCards}
        {needs.length > 0 ? grouped(needs, sort, devices, cards) : asksHere ? null
          : pinnedOf('needs') ? <p className="muted small hm-none">{t('Pinned, at the top.')}</p>
            : (
              <NextStep inline className="hm-empty" icon="check" color="green" title={on ? t('Nothing needs you on {name} right now.', { name: on }) : t('Nothing needs you right now.')}
                actions={<button type="button" className="btn small" onClick={() => (onMoreAgent ? onMoreAgent({ mode: 'project' }) : onView('view:new'))}><Icon name="edit" size={12} /> {t('Start an agent')}</button>}>
                {t('Questions, approvals and finished work appear here.')}
              </NextStep>
            )}
        {(needs.length > 0 || asksHere > 0) && needN > needs.length + asksHere && <p className="muted small hm-none">{needN - needs.length - asksHere === 1 ? t('1 more is pinned, at the top.') : t('{n} more are pinned, at the top.', { n: needN - needs.length - asksHere })}</p>}
        <QuietFold items={quiet} open={quietOpen} setOpen={setQuietOpen} {...quietProps} />
      </section>
    ),
    ready: (
      <section className="hm-sec" aria-label={t('Ready to Look At')}>
        {readOnes.length > 0 && <button type="button" className="ghost-btn hm-clear-read" onClick={() => clearAll(readOnes)} title={t('Take the finished work you\'ve opened off the list until each has something new')}><Icon name="check" size={12} /> {t('Clear read · {n}', { n: readOnes.length })}</button>}
        {recent.length > 0 && grouped(shownRecent, sort, devices, rows)}
        {recent.length > CAP && (
          <button type="button" className="hm-more-btn" aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? 'up' : 'down'} size={12} />{more ? t('Show fewer') : t('Show all {n}', { n: recent.length })}</button>
        )}
        {!recent.length && old.length > 0 && <p className="muted small hm-none">{t('Nothing new in the last day.')}</p>}
        {old.length > 0 && (
          <div className="hm-fold-box">
            <div className="hm-fold-row">
              <button type="button" className="hm-fold" aria-expanded={older} onClick={() => { setOlder(!older); setSure(false) }}>
                <Icon name="chevron" size={12} />{t('Older than a day')}<span className="fcount">{old.length}</span>
              </button>
              {old.some(clearable) && (sure
                ? <span className="hm-sure">{t('Clear {n}? Each comes back when it has something new.', { n: old.filter(clearable).length })}<button type="button" className="btn small" onClick={() => clearAll(old.filter(clearable))}><Icon name="check" size={12} /> {t('Clear')}</button><button type="button" className="ghost-btn" onClick={() => setSure(false)}>{t('Cancel')}</button></span>
                : <button type="button" className="ghost-btn hm-clear-old" onClick={() => setSure(true)}><Icon name="check" size={12} /> {t('Clear all')}</button>)}
            </div>
            {older && grouped(old, sort, devices, rows)}
          </div>
        )}
        {!ready.length && (pinnedOf('ready') ? <p className="muted small hm-none">{t('Pinned, at the top.')}</p> : (
          <div className="hm-none">
            <p>{t('Nothing new to look at.')}</p>
            <small className="muted">{t('Finished work, meeting notes and whiteboards an agent changed show here.')}</small>
          </div>
        ))}
      </section>
    ),
    coming: (
      <section className="hm-sec" aria-label={t('Coming Up')}>
        {coming.map((d) => (
          <div key={d.key} className="hm-day">
            <h4>{d.label}</h4>
            <ul className="hm-list">
              {d.rows.map((i) => (i.event
                ? <EventRow key={i.uid} e={i.event} now={cal.now} next={i === coming[0].rows.find((x) => x.event)} onOpenMeeting={onOpenMeeting} onCalendar={onCalendar} />
                : i.kind === 'reminder' ? <ReminderRow key={i.uid} it={i} multi={multi} phone={phone} onGone={onGone} setNote={setNote} />
                  : taskRow(i, lead(i))))}
            </ul>
          </div>
        ))}
        {cal.loading && !coming.length && <p className="muted small hm-none">{t('Looking at your calendar…')}</p>}
        {cal.error && <p className="muted small hm-none">{t('Your calendar: {why}', { why: cal.error })} <button type="button" className="link-btn" onClick={cal.unset ? onCalendar : () => cal.refresh('?refresh=1')}>{cal.unset ? t('Set up') : t('Try again')}</button></p>}
        {!coming.length && !cal.error && !cal.loading && <p className="muted small hm-none">{calendar ? t('Nothing on your calendar for the rest of today or tomorrow, and no task with a day.') : t('No task with a day coming up.')}</p>}
      </section>
    ),
    chief: (
      <section className="hm-sec" aria-label={t('Chief of Staff')}>
        {helpers.length > 0 && <p className="hm-helpers small">{helpers.filter((a) => a.status === 'working').length === 1 ? t('1 helper at work') : t('{n} helpers at work', { n: helpers.filter((a) => a.status === 'working').length })}{helpers.some((a) => a.status === 'blocked') ? ` · ${t('{n} waiting on you', { n: helpers.filter((a) => a.status === 'blocked').length })}` : ''}</p>}
        {doing.length > 0 && <ul className="hm-list">{doing.map((i) => taskRow(i, { text: t('On it'), cls: 'doing' }))}</ul>}
        {todos.length > 0 && (
          <div className="hm-fold-box">
            <button type="button" className="hm-fold" aria-expanded={todo} onClick={() => setTodo(!todo)}>
              <Icon name="chevron" size={12} />{todos.length === 1 ? t('1 to do, with no day set') : t('{n} to do, with no day set', { n: todos.length })}
            </button>
            {todo && <ul className="hm-list">{todos.map((i) => taskRow(i, null))}</ul>}
          </div>
        )}
        {!doing.length && !todos.length && <p className="muted small hm-none">{tasks.length ? t('Each of its tasks has a day: they\'re under Coming Up.') : pinned.some((i) => i.kind === 'task') ? t('Pinned, at the top.') : t('Nothing on Chief of Staff\'s list.')}</p>}
        <div className="if-h2"><ChiefAsk fleet={fleet} setNote={setNote} /></div>
      </section>
    ),
    away: awayBy.length > 0
      ? <Away rows={awayBy} open={awayOpen} setOpen={setAwayOpen} cards={cards} askCards={askCards} list={rows} task={(i) => taskRow(i, i.task.due ? lead(i) : i.task.status === 'doing' ? { text: t('On it'), cls: 'doing' } : null)} quiet={(list) => <QuietThere items={list} {...quietProps} multi={false} />} onShowAll={() => setDevice('all')} />
      : <p className="ht-none">{!multi ? t('No other computer is linked to this one.') : !focus ? t("Shown while Home shows this computer's things") : t('Nothing needs you on your other computers.')}</p>,
  }
  const [emptyTiles, setEmptyTiles] = useState({})
  const markEmpty = useCallback((id, val) => setEmptyTiles((s) => (!!s[id] === !!val ? s : { ...s, [id]: !!val })), [])
  const onTodosEmpty = useCallback((val) => markEmpty('todos', val), [markEmpty])
  const onIssuesEmpty = useCallback((val) => markEmpty('issues', val), [markEmpty])
  const counts = { needs: needN, ready: ready.length, coming: coming.reduce((n, d) => n + d.rows.length, 0), chief: doing.length + todos.length, away: awayBy.reduce((n, r) => n + r.n, 0) }
  const tile = (id, lk) => {
    if (isWidget(id)) {
      const w = widgetOf(id)
      if (!w) return { head: <TileHead icon="sparkle" color="gray" name={t('Widget')} />, body: <PartsLoading /> }
      return {
        cls: `wdg k-${w.kind}`,
        head: <TileHead icon={w.icon} color={w.color} name={w.title} mine menu={widgetMenu(w, { onChange: () => setAdding({ edit: w }), onDelete: () => deleteWidget(w), onRetry: () => retryWidget(w), setNote })} />,
        body: <WidgetBody w={w} data={w.data} d={{ at: w.at, error: w.error, old: w.old, cost: w.cost }} setNote={setNote} onRetry={() => retryWidget(w)} />,
      }
    }
    const open = OPENS[id] && !arranging ? () => openPlace(id) : null
    const head = (o = {}) => <TileHead id={id} menu={menuOf(id)} onOpen={open} {...o} />
    switch (id) {
      case 'now': return { cls: 'now', head: head({ right: lk.roomy ? <span className="muted small">{t('Follows your day')}</span> : null }), body: <NowBody now={data ? data.now || QUIET_NOW : null} items={all} waiting={needN} on={on} card={card} onOpenMeeting={onOpenMeeting} onCalendar={onCalendar} calendarHere={!!conf?.calendar} cal={cal} onStart={() => (onMoreAgent ? onMoreAgent({ mode: 'project' }) : onView('view:new'))} setNote={setNote} /> }
      case 'needs': return { head: head({ badge: counts.needs }), body: bodies.needs }
      case 'ready': return { head: head({ right: counts.ready ? <span className="ht-count">{counts.ready}</span> : null }), body: bodies.ready, empty: !!data && counts.ready === 0 }
      case 'coming': return { head: head({ right: counts.coming ? <span className="ht-count">{counts.coming}</span> : null }), body: bodies.coming, empty: !!data && counts.coming === 0 }
      case 'chief': return { head: head({ right: counts.chief ? <span className="ht-count">{counts.chief}</span> : null }), body: bodies.chief }
      case 'away': return { head: head({ badge: counts.away }), body: bodies.away, empty: !!data && !awayBy.length }
      case 'todos': return { head: head(), body: <TodosBody setNote={setNote} onOpenMeeting={onOpenMeeting} onEmpty={onTodosEmpty} />, empty: !!emptyTiles.todos }
      case 'issues': return { head: head(), body: <IssuesBody setNote={setNote} onView={onView} onEmpty={onIssuesEmpty} />, empty: !!emptyTiles.issues }
      case 'usage': return { head: head(), body: <WeekBody conf={conf} onTurnOn={turnOn('usage')} /> }
      case 'recap': return { onClick: open, head: head(), body: <RecapBody /> }
      case 'agents': {
        const n = (fleet?.agents || []).filter((a) => !a.chief && !a.shellTab)
        return { head: head({ right: n.length ? <span className="ht-count">{n.length}</span> : null }), body: <AgentsBody fleet={fleet} onOpen={(paneId) => onView(paneId)} /> }
      }
      case 'start': return { cls: 'start', head: head(), body: <StartBox fleet={fleet} tile onLaunched={onLaunched} onMore={onMoreAgent} autoFocus={false} /> }
      case 'tools': return { app: true, onClick: open, head: head(), body: lk.w === 1 && lk.h === 1 ? <AppLine id="tools" conf={conf} /> : <ToolsBody on={conf?.features?.tools !== false} onOpen={openToolsGroup} onTurnOn={turnOn('tools')} /> }
      default: return { app: true, onClick: open, head: head({ beta: id === 'bots' }), body: <AppLine id={id} conf={conf} big={!(lk.w === 1 && lk.h === 1)} /> }
    }
  }
  const toolsOn = conf?.features?.tools !== false
  const renderCatTile = (id) => {
    const isApp = !!TILE[id]?.app
    const lk = isApp ? { w: 1, h: 1, px: 220, roomy: false, wide: false, narrow: false } : { w: 2, h: 2, px: 420, roomy: true, wide: false, narrow: false }
    const x = tile(id, lk)
    if (!x) return null
    const onHome = lay.tiles.includes(id)
    const clickable = !!x.onClick
    const cls = ['ht', !isApp && 'h2 roomy', isApp && 'ht-app', clickable && 'ht-click', 'hm-cat-tile', x.cls].filter(Boolean).join(' ')
    return (
      <div key={id} data-cat-tile={id} className={cls}
        onClick={clickable ? (e) => {
          if (e.target.closest('button, a, input, textarea, select, [role="menu"], .ht-menu')) return
          x.onClick()
        } : undefined}>
        {x.head}
        <div className="ht-b">{x.body}</div>
        {!onHome && lay.known && (
          <div className="hm-cat-tile-foot">
            <button type="button" className="hm-cat-pin" onClick={(e) => { e.stopPropagation(); addTile(id) }} aria-label={t('Add {name} to Home', { name: nameOf(id) })}>
              <Icon name="plus" size={12} /> {t('Add to Home')}
            </button>
          </div>
        )}
      </div>
    )
  }
  const renderCategory = () => {
    const info = CAT_INFO[cat]
    if (!info) return null
    const ids = (CAT_TILES[cat] || []).filter((id) => offered.includes(id))
    const liveIds = ids.filter((id) => !TILE[id]?.app)
    const appIds = ids.filter((id) => !!TILE[id]?.app)
    const toolGroups = cat === 'tools' ? (toolsCat?.groups || GROUPS).map((g) => {
      const its = (toolsOffered || []).filter((r) => r.x.group === g.id)
      return { g, total: its.length, samples: its.slice(0, 3).map((r) => t(r.x.name)) }
    }).filter(({ total }) => !toolsOffered || total > 0) : []
    const studioCards = cat === 'studio' ? [
      { id: 'open-studio', icon: 'layers', color: 'orange', title: t('Open Studio'), desc: t('Browse files, documents, spreadsheets and decks across your computers'), run: () => onView('view:studio') },
      { id: 'whiteboards', icon: 'shapes', color: 'purple', title: t('Whiteboards'), desc: t('Draw diagrams, flowcharts and canvases with agents'), run: () => onView('view:whiteboards') },
      { id: 'share-links', icon: 'link', color: 'green', title: t('Share Links'), desc: t('Encrypted links for files, folders and live previews'), run: () => openSettings('sharing') },
    ] : []
    return (
      <section className="hm-cat-view" data-cat-view={cat} aria-label={t(info.title)}>
        <div className="hm-cat-head">
          <div className="hm-cat-title">
            <Gi icon={info.icon} color={info.color} size={16} />
            <div>
              <h3>{t(info.title)}</h3>
              <p className="muted small">{t(info.sub)}</p>
            </div>
          </div>
          <div className="hm-cat-acts">
            {cat === 'agents' && (
              <>
                <button type="button" className="btn small primary" onClick={() => (onMoreAgent ? onMoreAgent({ mode: 'project' }) : onView('view:new'))}><Icon name="plus" size={12} /> {t('Start an Agent')}</button>
                <button type="button" className="btn small" onClick={() => onView('view:map')}><Icon name="map" size={12} /> {t('Agent Map')}</button>
                <button type="button" className="btn small" onClick={() => onOpenChief({ machine: null, online: true })}><Icon name="helm" size={12} /> {t('Chief of Staff')}</button>
              </>
            )}
            {cat === 'meetings' && (
              <>
                <button type="button" className="btn small primary" onClick={() => onView('view:meetings')}><Icon name="meeting" size={12} /> {t('Open Meetings')}</button>
                {calendar && <button type="button" className="btn small" onClick={onCalendar}><Icon name="calendar" size={12} /> {t('Calendar')}</button>}
              </>
            )}
            {cat === 'studio' && (
              <button type="button" className="btn small primary" onClick={() => onView('view:studio')}><Icon name="layers" size={12} /> {t('Open Studio')}</button>
            )}
            {cat === 'tools' && (toolsOn
              ? <button type="button" className="btn small primary" onClick={() => openToolsGroup(null)}><Icon name="toolbox" size={12} /> {t('Browse All Tools')}</button>
              : <button type="button" className="btn small primary" onClick={turnOn('tools')}><Icon name="power" size={12} /> {t('Turn On Tools')}</button>)}
            {cat === 'devices' && (
              <>
                <button type="button" className="btn small primary" onClick={() => openSettings('machines')}><Icon name="laptop" size={12} /> {t('Link a Device')}</button>
                <button type="button" className="btn small" onClick={() => openSettings('phone')}><Icon name="phone" size={12} /> {t('Pair Your Phone')}</button>
              </>
            )}
          </div>
        </div>
        {cat === 'tools' && !toolsOn && (
          <div className="hm-cat-off">
            <Gi icon="toolbox" color="teal" size={20} />
            <div>
              <b>{t('Tools is turned off.')}</b>
              <p className="muted small">{t('Turn on Tools to work with PDFs, pictures, text, audio, files and developer utilities on this computer.')}</p>
            </div>
            <button type="button" className="btn primary" onClick={turnOn('tools')}>{t('Turn On Tools')}</button>
          </div>
        )}
        {cat === 'tools' && toolsOn && (
          <>
            <div className="hm-tool-cats">
              {toolGroups.map(({ g, total, samples }) => (
                <button key={g.id} type="button" className="hm-tcat" data-tool-group={g.id} onClick={() => openToolsGroup(g.id)}>
                  <Gi icon={g.icon} color={g.color || TOOL_COLORS[g.id] || 'teal'} size={20} />
                  <span className="hm-tcat-body">
                    <span className="hm-tcat-top">
                      <b>{groupName(toolsCat, g.id)}</b>
                      {toolsOffered && <span className="hm-tcat-n">{total === 1 ? t('1 tool') : t('{n} tools', { n: total })}</span>}
                    </span>
                    <small>{samples.length ? samples.join(' · ') : t(TOOL_ABOUT[g.id] || '')}</small>
                  </span>
                  <Icon name="chevron" size={14} className="hm-tcat-go" />
                </button>
              ))}
            </div>
            <div className={`hm-cat-drop${dropOver ? ' over' : ''}`}
              onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDropOver(true) } }}
              onDragLeave={() => setDropOver(false)}
              onDrop={(e) => { setDropOver(false); if (!e.dataTransfer?.files?.length) return; e.preventDefault(); e.stopPropagation(); offerTools([...e.dataTransfer.files].map(asToolFile), 'drop') }}>
              <Icon name="upload" size={15} />
              <span>{dropOver ? t('Drop to pick a tool') : t('Drop files here to pick a tool — runs right on this computer')}</span>
            </div>
          </>
        )}
        {studioCards.length > 0 && (
          <div className="hm-quick-cards">
            {studioCards.map((c) => (
              <button key={c.id} type="button" className="hm-qcard" data-quick={c.id} onClick={c.run}>
                <Gi icon={c.icon} color={c.color} size={20} />
                <span className="hm-qcard-body">
                  <b>{c.title}</b>
                  <small>{c.desc}</small>
                </span>
                <Icon name="chevron" size={14} className="hm-tcat-go" />
              </button>
            ))}
          </div>
        )}
        {liveIds.length > 0 && (
          <div className="hm-cat-grid">{liveIds.map(renderCatTile)}</div>
        )}
        {appIds.length > 0 && (cat !== 'tools' || toolsOn) && (
          <>
            {(cat === 'tools' || studioCards.length > 0 || liveIds.length > 0) && (
              <h4 className="hm-cat-subhead">{cat === 'tools' ? t('Home Shortcuts') : t('Apps & Settings')}</h4>
            )}
            <div className="hm-cat-apps">{appIds.map(renderCatTile)}</div>
          </>
        )}
      </section>
    )
  }
  const hiddenSaid = {
    needs: counts.needs > 0 && (counts.needs === 1 ? t('Needs You is off Home: 1 needs you.') : t('Needs You is off Home: {n} need you.', { n: counts.needs })),
    away: counts.away > 0 && (counts.away === 1 ? t('Your Other Computers is off Home: 1 needs you there.') : t('Your Other Computers is off Home: {n} need you there.', { n: counts.away })),
  }
  const hiddenNotes = (inFocus ? ['away'] : ['needs', 'away']).filter((id) => !lay.tiles.includes(id) && hiddenSaid[id])
  // Its one offer to be made simpler (a Home from before 3.29 with more than three tiles), and once
  // made simpler, Undo until it's put back or said OK to (server/home.js).
  const simplerNow = !cloudOnly && lay.known ? lay.simpler || null : null
  const answerSimpler = async (answer) => {
    setSimplerBusy(true)
    try {
      if (answer === 'make' && !phone) simplerWindow()
      if (answer === 'undo' && !phone) undoSimplerWindow()
      await lay.answer(answer)
      if (answer === 'undo') setNote({ text: t('Home is back as it was.') })
    } catch (e) { setNote({ text: t("Couldn't change Home: {why}", { why: e.message }) }) } finally { setSimplerBusy(false) }
  }
  const simpleNames = simpleOf(conf?.use).map((id) => t(NAMES[id]))
  const simplerSaid = simplerNow === 'offer'
    ? (phone ? t('Make Home simpler? {a}, {b} and {c}, with the rest in Add. You can undo it.', { a: simpleNames[0], b: simpleNames[1], c: simpleNames[2] })
      : t('Make Home simpler? {a}, {b} and {c}, with the rest in Add, and the top bar without the weather, clock and usage. You can undo it.', { a: simpleNames[0], b: simpleNames[1], c: simpleNames[2] }))
    : simplerNow === 'made' ? t('Home is simpler. Everything else is in Add.') : null
  const glass = look.homeTiles === 'glass' && look.wallpaper && look.wallpaper !== 'none'
  const endTile = !arranging && !inFocus && (
    <button type="button" className="ht-make" onClick={() => setAdding({})} aria-label={makeOn ? t('Make a Widget') : t('Add to Home')}>
      <Icon name="plus" size={18} /><span>{makeOn ? t('Make a Widget') : t('Add to Home')}</span>
    </button>
  )
  const headActs = (
    <div className="hm-acts">
      {arranging ? (
        <>
          <button type="button" className="btn small hm-reset" onClick={() => { lay.reset(); setNote({ text: t('Home is back as it started') }) }} title={t('Every tile back, in its first place and size')}><Icon name="undo" size={12} /> {!phone && t('Reset')}</button>
          <button type="button" className="btn small primary hm-done" onClick={() => edit(false)} autoFocus={!phone}>{t('Done')}</button>
        </>
      ) : (
        <>
          {/* Add, the one main action; Edit Home and See Everything under ⋯ (in ⌘K too). */}
          <button type="button" className={`btn small hm-add${phone ? ' round' : ''}`} disabled={!data} onClick={() => setAdding({})} aria-label={t('Add to Home')} title={t('Add a tile, or make a widget')}><Icon name="plus" size={13} />{!phone && ` ${t('Add')}`}</button>
          <span className="menu-anchor">
            <button type="button" ref={editBtn} className={`btn small hm-menu-btn${phone ? ' round' : ''}`} onClick={() => setHomeMenu(!homeMenu)} aria-label={t('More')} aria-haspopup="menu" aria-expanded={homeMenu} title={t('Edit Home, See Everything')}><Icon name="more" size={14} /></button>
            {homeMenu && <Menu onClose={() => setHomeMenu(false)} items={[
              { icon: 'edit', label: t('Edit Home'), disabled: !lay.known, run: () => edit(true) },
              { icon: 'grid', label: t('See Everything'), run: onEverything },
            ]} />}
          </span>
        </>
      )}
    </div>
  )
  return (
    <div className={`hm by-${sort} ${phone ? 'phone' : ''} ${arranging ? 'editing' : ''} ${glass ? 'glass' : ''} ${compact ? 'compact' : ''}`} ref={scroller}>
      <div className="hm-in">
        {phone && (
          <div className={`hm-bar-top${scrolled ? ' scrolled' : ''}`}>
            <span className="hm-mini" aria-hidden={!scrolled}>{t('Home')}</span>
            {!inFocus && headActs}
          </div>
        )}
        <header className={`hm-head${phone && scrolled ? ' scrolled' : ''}`}>
          <div className="hm-title">
            {phone && <p className="muted hm-date">{date}</p>}
            {phone && <h1 className="hm-big">{t('Home')}</h1>}
            {/* Until the list has come (or when it can't), no count: "Nothing needs you" would be a guess. */}
            {/* (On a phone, under the large Home, only when something needs you: Now and Needs You say the rest.) */}
            {!data ? (!phone && <h2>{t('Home')}</h2>) : (!phone || counted.total > 0) && <NeedCount list={needing} asks={asksHere} on={on} devices={devices} quiet={quietHere} />}
            {phone && allLink}
            {!phone && <p className="muted">{date}{data && <><span className="hm-sep"> · </span><span className="hm-where">{allLink || where}</span></>}</p>}
          </div>
          {!phone && !inFocus && headActs}
        </header>
        {inFocus && <FocusButton line via="home" />}
        {arranging && <p className="hm-hint" role="note">{phone ? t('Drag a tile to move it, or its corner to resize it; − takes it off Home.') : t('Drag a tile to move it, or its corner to resize it; it snaps to the grid. With the keyboard: arrows move, Shift and arrows resize, Delete takes it off.')}</p>}
        {/* Categories on the left, sort & device controls aligned on the right inside one full-width bar. */}
        {data && !arranging && !inFocus && (!cloudOnly || (cat === 'all' && (all.length > 0 || multi || phone))) && (
          <div className="hm-bar">
            {!cloudOnly && (
              <div ref={setCatsEl} className={`hm-cats${catsTight ? ' tight' : ''}`} role="tablist" aria-label={t('Home categories')}>
                {HOME_CATS.map((c) => (
                  <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} className={`hm-cat${cat === c.id ? ' on' : ''}`} data-cat={c.id} onClick={() => setCat(c.id)}>
                    <Icon name={c.icon} size={13} />
                    <span>{t(c.label)}</span>
                  </button>
                ))}
              </div>
            )}
            {cat === 'all' && (all.length > 0 || multi || phone) && (
              <div className="hm-bar-right">
                <div className="hm-tools">
                  {all.length > 0 && (
                    <label className="hm-pick" title={t('Sort')}>
                      <Icon name="sort" size={13} />
                      <select className="hm-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('Sort')}>
                        {SORTS.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
                      </select>
                      <span className="pick-face" aria-hidden="true">{t(SORTS.find(([id]) => id === sort)?.[1] || '')}</span>
                      <Icon name="down" size={12} />
                    </label>
                  )}
                  {multi && (
                    <label className="hm-pick" title={t('Device')}>
                      <Icon name="laptop" size={13} />
                      <select className="hm-device" value={device} onChange={(e) => setDevice(e.target.value)} aria-label={t('Device')}>
                        {deviceChoices.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </select>
                      <span className="pick-face" aria-hidden="true">{deviceChoices.find(([id]) => id === device)?.[1]}</span>
                      <Icon name="down" size={12} />
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        {(error || (cat === 'all' && !arranging && (partial.length > 0 || hiddenNotes.length > 0 || (simplerSaid && !inFocus)))) && (
          <div className="hm-notices">
            {cat === 'all' && !arranging && !inFocus && simplerSaid && (
              <Notice icon={simplerNow === 'made' ? 'check' : 'sparkle'} className="hm-simpler">
                <span data-simpler={simplerNow}>{simplerSaid}</span>
                {simplerNow === 'offer' ? (
                  <>
                    <button type="button" className="btn small" disabled={simplerBusy} onClick={() => answerSimpler('make')}>{t('Make Home Simpler')}</button>
                    <button type="button" className="link-btn" disabled={simplerBusy} onClick={() => answerSimpler('no')}>{t('No Thanks')}</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn small" disabled={simplerBusy} onClick={() => answerSimpler('undo')}><Icon name="undo" size={12} /> {t('Undo')}</button>
                    <button type="button" className="link-btn" disabled={simplerBusy} onClick={() => answerSimpler('ok')}>{t('OK')}</button>
                  </>
                )}
              </Notice>
            )}
            {error && (
              <Notice tone="error" icon="alert" role="alert" className="hm-err">
                {data ? t("Home couldn't update: {why}. This is what it had last.", { why: error }) : t("Home couldn't load: {why}", { why: error })}
                <button type="button" className="link-btn" onClick={refresh}>{t('Try again')}</button>
              </Notice>
            )}
            {cat === 'all' && partial.length > 0 && (
              <Notice className="hm-partial">
                {partial.map((d) => <span key={d.id} className="ny-device"><Icon name="laptop" size={11} />{d.name}</span>)}
                {partial.length === 1 ? t('Only what needs you, for now: update Bridge AI on it to see its meetings, tasks and whiteboards here.') : t('Only what needs you, for now: update Bridge AI on them to see their meetings, tasks and whiteboards here.')}
              </Notice>
            )}
            {cat === 'all' && hiddenNotes.map((id) => <Notice key={id} tone="needs" icon="eye-off" className="hm-hid">{hiddenSaid[id]}<button type="button" className="link-btn" onClick={() => addTile(id)}>{t('Put It Back')}</button></Notice>)}
          </div>
        )}
        {!data && !error && (
          <div className="hm-loading" role="status" aria-label={t('Loading what needs you on each computer…')}>
            <div className="hm-skel hm-skel-h" />
            <div className="hm-grid"><div className="hm-skel hm-skel-card" /><div className="hm-skel hm-skel-card" /></div>
            <div className="hm-skel hm-skel-list" />
          </div>
        )}
        {data && pinned.length > 0 && !arranging && !inFocus && cat === 'all' && (
          <section className="hm-sec hm-pinned" aria-label={t('Pinned')}>
            <h3><Icon name="pin" size={13} />{t('Pinned')}<span className="fcount">{pinned.length}</span><span className="hm-hint">{t('at the top until you unpin it')}</span></h3>
            {grouped(pinned, sort, devices, cards)}
          </section>
        )}
        {data && lay.known && (arranging || cat === 'all') && (
          <Grid ids={shownIds} sizeOf={sizeOf} limitsOf={limits} nameOf={nameOf} tile={tile} editing={arranging} onEdit={(on) => edit(on)}
            onOrder={(ids) => lay.set({ tiles: reorder(lay.tiles, ids) })} onSize={(id, size) => lay.set({ size: { ...lay.size, [id]: size } })} onHide={hideTile}
            compact={compact} phone={phone} end={endTile} label={t('Home')} />
        )}
        {data && !arranging && !cloudOnly && cat !== 'all' && renderCategory()}
        {note && <p className="hm-toast" role="status">{note.text}</p>}
      </div>
      {adding && (
        <AddDrawer open onClose={() => setAdding(null)} on={lay.tiles} offered={offered} widgets={ws} mcp={wd.data?.mcp || []} makeOn={makeOn} edit={adding.edit || null} phone={phone}
          onAddTile={(id) => { addTile(id); setAdding(null) }}
          onKept={(w, isNew) => { wd.refresh(); if (isNew) { lay.set({ tiles: [...lay.tiles, `w:${w.id}`], size: { ...lay.size, [`w:${w.id}`]: w.size } }); setNote({ text: t('{name} is on Home.', { name: w.title }) }) } else setNote({ text: t('{name} is saved.', { name: w.title }) }) }}
          onDelete={deleteWidget} />
      )}
    </div>
  )
}

// ---------- Everything ----------
// Every item on every computer: each computer's agents (the Agent Map's), what waits on you, its
// meetings this week, the Chief of Staff's tasks and its whiteboards, in a lane per computer, or a
// lane per kind. A computer that's offline keeps its lane with what it last said.
const LANES = [['agent', tx('Agents')], ['needs', tx('Questions')], ['meeting', tx('Meetings')], ['task', tx('Chief of Staff tasks')], ['board', tx('Whiteboards')]]
export function Everything({ phone = false, onOpenAgent, onOpenMeeting, onOpenBoard, onOpenChief, onBack, onView = null, onMoreAgent = null }) {
  const home = useHome(true)
  const map = useAgentMap(true)
  const [by, setBy] = useState(() => { try { return localStorage.getItem('cc-every-by') || 'device' } catch { return 'device' } })
  const [kind, setKind] = useState('all')
  const [mine, setMine] = useState(false)
  const pick = (v) => { setBy(v); try { localStorage.setItem('cc-every-by', v) } catch { /* no storage */ } }
  const devices = useMemo(() => {
    const ds = home.data?.devices || (map.data?.devices || []).map((d) => ({ id: d.id, name: d.name, online: d.online, here: d.here, os: d.os }))
    // The computer this window shows first.
    return [...ds].sort((x, y) => ((y.id || 'here') === SHOWN) - ((x.id || 'here') === SHOWN)).map((d) => ({ ...d, agents: (map.data?.devices || []).find((x) => (x.id || null) === (d.id || null))?.agents || [] }))
  }, [home.data, map.data])
  // One list of things: each agent (not one that only waits on you: that's its question), then the
  // rest of Home's items.
  const things = useMemo(() => {
    const items = home.data?.items || []
    const asking = new Set(items.filter((i) => i.kind === 'agent' && i.group === 'needs').map((i) => `${i.machine || ''}:${i.paneId}`))
    const agents = devices.flatMap((d) => d.agents.filter((a) => !asking.has(`${d.id || ''}:${a.paneId}`)).map((a) => ({ id: `a:${d.id || ''}:${a.paneId}`, lane: 'agent', a, machine: d.id || null, device: d.name, online: !!d.online, needs: a.status === 'blocked' })))
    const rest = items.filter((i) => i.kind !== 'agent' || i.group === 'needs').map((i) => ({ ...i, lane: i.kind === 'agent' ? 'needs' : i.kind, needs: i.group === 'needs' }))
    return [...agents, ...rest]
  }, [devices, home.data])
  const counts = Object.fromEntries(LANES.map(([k]) => [k, things.filter((x) => x.lane === k).length]))
  const shown = things.filter((x) => (kind === 'all' || x.lane === kind) && (!mine || x.needs))
  // What needs you now, as Home counts it: one that has gone quiet is here too, said to be quiet.
  const hush = (x) => x.needs && x.lane !== 'agent' && isQuiet(x)
  const counted = useMemo(() => countOf(home.data), [home.data])
  const needN = counted.ready ? counted.total : things.filter((x) => x.needs).length
  const open = (x) => {
    if (x.lane === 'agent') return onOpenAgent(x)
    if (x.lane === 'needs') return onOpenAgent({ ...x, a: { paneId: x.paneId, name: x.agent?.title, kind: x.agent?.kind } })
    if (x.lane === 'meeting') return onOpenMeeting(x)
    if (x.lane === 'board') return onOpenBoard(x)
    return onOpenChief(x)
  }
  const line = (x) => {
    if (x.lane === 'agent') return { dot: x.a.status, title: [same(x.a.project, x.a.name || x.a.title) ? null : x.a.project, x.a.name || x.a.title].filter(Boolean).join(' · '), sub: whole(x.a.asking) || whole(x.a.doing?.text) || x.a.kindLabel || x.a.kind }
    if (x.lane === 'needs') return { dot: x.type === 'failed' ? 'unknown' : 'blocked', title: [same(x.agent?.project, x.agent?.title) ? null : x.agent?.project, x.agent?.title].filter(Boolean).join(' · '), sub: whole(x.text) || t('Waiting on you') }
    if (x.lane === 'meeting') return { icon: 'meeting', title: x.meeting.title, sub: x.meeting.status === 'recording' ? t('Recording') : x.trouble ? troubleWords(x) : x.unsent ? (x.unsent === 1 ? t('1 action item not handed on yet') : t('{n} action items not handed on yet', { n: x.unsent })) : x.meeting.hasSummary ? t('Notes ready') : ago(x.meeting.startedAt) }
    if (x.lane === 'board') return { icon: 'shapes', title: x.board.title, sub: x.board.changed ? t('Changed {when}, since you last looked', { when: ago(x.at) }) : t('Changed {when}', { when: ago(x.at) }) }
    return { icon: 'helm', title: x.task.title, sub: x.task.status === 'waiting' ? x.task.needs || t('Waiting on you') : x.task.status === 'done' ? outcomeOf(x.task.outcome) || t('Done') : x.task.status === 'doing' ? t('On it now') : t('To do') }
  }
  const item = (x, showDev) => {
    const l = line(x)
    return (
      <button key={x.uid || x.id} type="button" className={`ey-item ${x.needs && !hush(x) ? 'needs' : ''}`} onClick={() => open(x)} disabled={!x.online} title={x.online ? t('Open') : t('{name} is offline', { name: x.device })}>
        {l.dot ? <StatusDot status={x.online ? l.dot : 'unknown'} size={8} /> : <span className="hm-ico"><Icon name={l.icon} size={12} /></span>}
        <span className="ey-text"><b>{l.title}</b>{(l.sub || showDev) && <small>{showDev ? [x.device, l.sub].filter(Boolean).join(' · ') : l.sub}</small>}{hush(x) && <em className="ey-quiet">{t('Quiet for {n}+ days', { n: QUIET_DAYS })}</em>}</span>
      </button>
    )
  }
  // By kind, filtered (Only what needs me): the kinds with something in them.
  const kinds = LANES.filter(([k]) => kind === 'all' || kind === k).map(([k, label]) => ({ key: k, label: t(label), list: shown.filter((x) => x.lane === k) }))
  const lanes = by === 'device'
    ? devices.map((d) => ({ key: d.id || 'here', d, list: shown.filter((x) => (x.machine || null) === (d.id || null)) }))
    : mine && kinds.some((l) => l.list.length) ? kinds.filter((l) => l.list.length) : kinds
  const error = home.error && map.error ? home.error : null
  // Both asked and answered (or failed): until then an empty list is only half the story, so it
  // isn't said to be empty.
  const settled = !!(home.data || home.error) && !!(map.data || map.error)
  return (
    <div className={`ey ${phone ? 'phone' : ''}`}>
      <div className="hm-in">
        <header className="ey-head">
          {onBack && <button type="button" className="ghost-btn m-view-back" onClick={onBack}><Icon name="back" size={14} /> {t('Home')}</button>}
          <div className="hm-title">
            <h2>{t('Everything')}</h2>
            <p className="muted">{[
              devices.length > 1 ? (things.length === 1 ? t('1 thing on {m} computers', { m: devices.length }) : t('{n} things on {m} computers', { n: things.length, m: devices.length }))
                : things.length === 1 ? t('1 thing on this computer') : t('{n} things on this computer', { n: things.length }),
              needWords(needN),
              counted.asks > 0 && t('{n} of them on Home', { n: counted.asks }),
            ].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="ey-seg" role="tablist" aria-label={t('Lanes')}>
            <button type="button" role="tab" aria-selected={by === 'device'} className={by === 'device' ? 'on' : ''} onClick={() => pick('device')}>{t('By device')}</button>
            <button type="button" role="tab" aria-selected={by === 'kind'} className={by === 'kind' ? 'on' : ''} onClick={() => pick('kind')}>{t('By kind')}</button>
          </div>
        </header>
        <div className="ey-filters">
          <div className="chips" role="tablist" aria-label={t('Kind')}>
            <button type="button" role="tab" aria-selected={kind === 'all'} className={`fchip ${kind === 'all' ? 'on' : ''}`} onClick={() => setKind('all')}>{t('All')}<span className="fcount">{things.length}</span></button>
            {LANES.map(([k, label]) => (counts[k] || kind === k) && <button key={k} type="button" role="tab" aria-selected={kind === k} className={`fchip ${kind === k ? 'on' : ''}`} onClick={() => setKind(kind === k ? 'all' : k)}>{t(label)}<span className="fcount">{counts[k]}</span></button>)}
          </div>
          <label className="st-check ey-mine"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> {t('Only what needs me')}</label>
        </div>
        {error && (
          <div className="hm-notices">
            <Notice tone="error" icon="alert" role="alert" className="hm-err">
              {t("Everything couldn't load: {why}", { why: error })}
              <button type="button" className="link-btn" onClick={() => { home.refresh(); map.refresh() }}>{t('Try again')}</button>
            </Notice>
          </div>
        )}
        {!error && !settled && !things.length && <div className="skeleton-rows pad" role="status" aria-label={t('Loading everything on each computer…')}><div /><div /><div /></div>}
        {/* Nothing anywhere yet, on the only computer: what shows here, and the way to start. A
            filter that lets nothing through: said, with the way back to everything. */}
        {error && !things.length ? null : settled && !things.length && devices.length <= 1 ? (
          <NextStep className="ey-empty" icon="grid" title={t('No agents, and nothing needs you yet.')}
            actions={onView && <>
              <button type="button" className="btn small primary" onClick={() => (onMoreAgent ? onMoreAgent({ mode: 'project' }) : onView('view:new'))}><Icon name="edit" size={12} /> {t('Start an agent')}</button>
              <button type="button" className="btn small" onClick={() => onView('view:tools')}><Icon name="toolbox" size={12} /> {t('Open Tools')}</button>
            </>}>
            {t('Agents, questions, meetings, tasks and whiteboards across your computers show up here.')}
          </NextStep>
        ) : things.length > 0 && !shown.length ? (
          <NextStep className="ey-empty" icon="search" color="gray" title={t('Nothing matches this filter.')}
            actions={<button type="button" className="btn small" onClick={() => { setKind('all'); setMine(false) }}>{t('Show all')}</button>}>
            {t('Show everything across your computers to see agents, meetings and tasks again.')}
          </NextStep>
        ) : (settled || things.length > 0) && (
          <div className="ey-lanes">
            {lanes.map((l) => (
              <section key={l.key} className={`ey-lane ${l.d && !l.d.online ? 'off' : ''}`} aria-label={l.d ? l.d.name : l.label}>
                <header className="ey-lane-head">
                  {l.d ? <span className={`mc-dot ${l.d.online ? 'on' : ''}`} /> : null}
                  <div className="am-lane-name">
                    <b>{l.d ? l.d.name : l.label}</b>
                    {l.d && <small className="muted">{(l.d.id || 'here') === SHOWN ? t('this computer') : l.d.online ? t('Online') : (l.d.at || l.d.lastSeen) ? t('Offline · as of {when}', { when: ago(l.d.at || l.d.lastSeen) }) : t('Offline')}</small>}
                  </div>
                  <span className="am-lane-count">{l.list.length}</span>
                </header>
                {l.d && !l.d.online && l.list.length > 0 && <p className="am-said">{t('What it last said. Answers go through once it\'s back.')}</p>}
                {l.d?.partial && l.d.online && <p className="am-said">{t('Only what needs you, for now: update Bridge AI on it to see its meetings, tasks and whiteboards here.')}</p>}
                {by === 'device'
                  ? LANES.map(([k, label]) => {
                    const xs = l.list.filter((x) => x.lane === k)
                    return xs.length > 0 && <div key={k} className="ey-group"><h4>{t(label)}<span className="fcount">{xs.length}</span></h4>{xs.map((x) => item(x, false))}</div>
                  })
                  : l.list.map((x) => item(x, true))}
                {!l.list.length && <p className="muted am-none">{t('Nothing here right now.')}</p>}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
