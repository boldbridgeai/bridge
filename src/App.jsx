import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { lazyRetry } from './lazyRetry.js'
import SoundButton from './components/SoundButton.jsx'
import StatusMenu, { UsageChip, WeatherChip, ClockChip } from './components/StatusMenu.jsx'
import Icon, { StatusDot, Gi, areaColor } from './components/Icon.jsx'
import { useAppearance, fillFor } from './appearance.js'
import { usePins, simpleTop } from './pins.js'
import FocusButton from './components/FocusButton.jsx'
import { useFocus } from './focusmode.js'
import ErrorBoundary, { Quiet } from './components/ErrorBoundary.jsx'
import { CrashNotice } from './components/CrashReport.jsx'
import StatsNotice from './components/StatsNotice.jsx'
import ModelLoading from './components/ModelLoading.jsx'
import Rail, { agentName } from './components/Rail.jsx'
import { ConductorSpaces } from './components/Conductor.jsx'
import Board, { AgentsActs } from './components/Board.jsx'
import TabStrip from './components/TabStrip.jsx'
import Dock from './components/Dock.jsx'
import Console, { MateEmpty, showChat, showView, carryAgentView } from './components/Console.jsx'
import { carryDraft } from './components/Composer.jsx'
import { NewAgent, Palette, Manual, Settings, Onboarding, HerdrView, Terminals, ShellTab, MeetingsHome, MeetingPage, StudioHome, StudioPage, UsageNow, BotPage, BotsHome, SessionView, IssuesView, ScreenView, ScreenPilot, PermissionsSheet, InsightsPage, OpenModels, History, FileMapPanel, AddAccount, Tour, preloadViews } from './lazy.jsx'
import { showIssue } from './issuesLink.js'
import { useBots, needsCount, firstTab, botPlace, isBotsPlace, BOT_VIEW, BOTS_VIEW, SESSION_VIEW, botView, botsView, sessionView } from './components/bots/bots.js'
import { sessionTitle } from './components/bots/sessions.js'
import Home from './components/Home.jsx'
import { FirstRunAnswers } from './components/FirstRun.jsx'
import { MeetingsProvider, RecordingPill, CallPrompt, useMeetings } from './components/meetings/recording.jsx'
import TranscribeHost from './components/meetings/transcribehost.jsx'
import ToolHost from './components/tools/ToolHost.jsx'
import CalcHost from './components/tools/CalcHost.jsx'
import { pick as pickToTranscribe, canPickFolder } from './components/meetings/transcribefiles.js'
import { memoryTab, meetingsAt, openToKeep, setMemoryFocus } from './components/memory/open.js'
import { openInsights } from './components/insights/open.js'
import { openModels } from './components/models/open.js'
import { openFirst, tidyNotes } from './pwa.js'
import SignInHost from './components/SignInHost.jsx'
import { SpaceAccounts } from './components/SpaceAccounts.jsx'
import { warm } from './known.js'
import { RoutineDialog } from './components/Routines.jsx'
import UpdateChip, { withApp } from './components/UpdateChip.jsx'
import RestartChip from './components/RestartChip.jsx'
import SetupChip from './components/SetupChip.jsx'
import TopNotes, { useUpdateNote, FreshChip } from './components/TopNotes.jsx'
import { useFresh, oldApp } from './fresh.js'
import { useRelayMove } from './moved.js'
import RuntimeNotice from './components/RuntimeNotice.jsx'
import { agentIn, nameOf, popOut } from './components/Solo.jsx'
import { CHANNEL, STUDIO, studioId, studioOf, tell } from './components/windows.js'
import './components/filemap.css' // Palette's, and Manual's below: both load later, but styles.css goes over their styles as ever
import { TodayButton } from './components/Agenda.jsx'
import { TodayTabs, TodayBody, openToday, todayTabOf } from './components/Dock.jsx'
import { mailDo } from './components/today.js'
import { shareRoom } from './components/room.js'
import { tellRoom, useBesideOf, wishFile, isAlone } from './components/besideStore.js'
import { Handle, usePersisted, useMedia, useHotkey, useWidth, useShared, store } from './components/layout.jsx'
import { api, useFleet, usePoll, relayActivity, clearLockCard, cloudOnly, refetch, viaRelay, machineId, signsLive } from './api.js'
import { SettleHost, PinsSaid } from './settled.jsx'
import { openComputerUse } from './components/remote/remote.js'
import { heard as heardKey } from './computerUseKey.js'
import { takeReturn } from './permissions.js'
import { takeEarlyLink } from './earlyLink.js'
import CloudHome from './components/CloudHome.jsx'
import SessionSwitcher from './components/Sessions.jsx'
import { MachineMenu, AskBanner, AwayNote, SwitchedHere, useMachines, goMachine, isRemote, remoteOf, openRemote, useAsksIn } from './components/Machines.jsx'
import { useNeedsYou, NeedsYouChip, NeedsYouPanel } from './components/NeedsYou.jsx'
import { countOf, setNeeds, agentNeeds } from './needs.js'
import { send as sendNow, backInBox } from './sendbox.js'
import { notSentWaits } from './components/StartBox.jsx'
import PhoneButton from './card/PhoneButton.jsx'
import { isQuiet } from '../shared/focus.js'
import { standing } from '../shared/standing.js'
import { canShare, useShared as useSharedFromApps } from './share/shared.js'
import { DEFAULT_SIDEBAR } from '../shared/homelayout.js'
import AgentMap from './components/AgentMap.jsx'
import NeedsHome, { Everything, useHome, editHome } from './components/NeedsHome.jsx'
import PhoneTabs from './components/PhoneTabs.jsx'
import './components/manual.css'
import RemoteAgent from './components/RemoteAgent.jsx'
import { RemoteHere, ScreenLive } from './components/remote/Here.jsx'
import AiConsent from './components/AiConsent.jsx'
import OpenInApp from './components/OpenInApp.jsx'
import TerminalCode from './components/TerminalCode.jsx'
import { consentSetup } from './aiconsent.js'
import Dictation from './dictation/Dictation.jsx'
import { TalkCard, TalkKeys, TalkButton, PhoneTalkButton } from './voice/Talk.jsx'
import { talkPress, talkRelease, setTalkChief } from './voice/talk.js'
import BackForward from './components/BackForward.jsx'
import { start as navStart, stop as navStop, seen as navSeen, recheck as navRecheck, usePlaces, placeOf, placeLabel, showPlaceIn, replacedWith, renamedTab, slotOf } from './backForward.js'
import { start as phoneStart, stop as phoneStop, seen as phoneSeen, backward as phoneBackward } from './phoneBack.js'
import { WHERE_KEY, SHELF, toStudio } from './components/files/fsapi.js'
import { t, tn, tx } from './i18n/index.js'
import { where } from './components/settings/search.js'

const MIN_PANE = 420
const TOUR_ON_START = false
const LAYOUT = { railW: 232, railOpen: true, dockW: 380, boardH: 280, boardMin: false, sideW: 560, max: null }
const WS = { tabs: [], active: null, side: null, split: false, group: 'main' }

// Your own tab groups and pinned tabs (TabStrip.jsx), kept with the window's tabs as their colors
// are: tabGroups is { key: { name, tabs } }, a group's color and whether it's folded kept by its key
// (colors, folded) as a space's are; pinned is the pinned tabs' ids. A group goes with its last tab
// (its color and fold too), and a tab closed is no longer pinned.
function tidyTabs(w) {
  const open = new Set(w.tabs)
  const was = w.tabGroups || {}
  const tabGroups = {}
  for (const [k, g] of Object.entries(was)) {
    const tabs = (g?.tabs || []).filter((id) => open.has(id))
    if (tabs.length) tabGroups[k] = tabs.length === g.tabs.length ? g : { ...g, tabs }
  }
  const pinned = (w.pinned || []).filter((id) => open.has(id))
  const gone = Object.keys(was).filter((k) => !tabGroups[k])
  if (!gone.length && Object.keys(tabGroups).every((k) => tabGroups[k] === was[k]) && pinned.length === (w.pinned || []).length) return w
  const colors = { ...(w.colors || {}) }, folded = { ...(w.folded || {}) }
  for (const k of gone) { delete colors[k]; delete folded[k] }
  return { ...w, tabGroups, pinned, colors, folded }
}
const outOfGroups = (groups, id) => Object.fromEntries(Object.entries(groups || {}).map(([k, g]) => [k, g?.tabs?.includes(id) ? { ...g, tabs: g.tabs.filter((x) => x !== id) } : g]))
// A tab into one of your groups (made, if it's a new one), at its end as in Chrome, or where it is
// (keep: dropped there); or, key null, out of its group. A pinned tab is unpinned.
function inGroup(w, id, key, keep = false) {
  if (!w.tabs.includes(id)) return w
  const tabGroups = outOfGroups(w.tabGroups, id)
  const tabs = [...w.tabs]
  if (key) {
    const g = { name: '', ...tabGroups[key], tabs: tabGroups[key]?.tabs || [] }
    const last = tabs.filter((x) => g.tabs.includes(x)).pop()
    if (last && !keep) { tabs.splice(tabs.indexOf(id), 1); tabs.splice(tabs.indexOf(last) + 1, 0, id) }
    tabGroups[key] = { ...g, tabs: [...g.tabs, id] }
  }
  return tidyTabs({ ...w, tabs, tabGroups, pinned: (w.pinned || []).filter((x) => x !== id) })
}
// Pinned: to the end of the pinned tabs, out of its group; unpinned, to just after them (Chrome's way).
function pinTab(w, id, on) {
  if (!w.tabs.includes(id)) return w
  const pinned = (w.pinned || []).filter((x) => x !== id && w.tabs.includes(x))
  const tabs = w.tabs.filter((x) => x !== id)
  tabs.splice(tabs.reduce((n, x, i) => (pinned.includes(x) ? i + 1 : n), 0), 0, id)
  return tidyTabs({ ...w, tabs, pinned: on ? [...pinned, id] : pinned, tabGroups: on ? outOfGroups(w.tabGroups, id) : w.tabGroups })
}
// One tab taking another's place (a meeting in Meetings' tab, a whiteboard renamed): it's the same
// tab, so it stays in its group, pinned and in its color.
function follow(w, from, to) {
  if (!w.tabGroups && !w.pinned && !w.colors?.[from]) return w
  const colors = { ...(w.colors || {}) }
  if (from in colors) { colors[to] = colors[from]; delete colors[from] }
  const swap = (x) => (x === from ? to : x)
  return { ...w, colors, pinned: (w.pinned || []).map(swap), tabGroups: Object.fromEntries(Object.entries(w.tabGroups || {}).map(([k, g]) => [k, g?.tabs?.includes(from) ? { ...g, tabs: g.tabs.map(swap) } : g])) }
}

function useRuntimeTheme() {
  useEffect(() => {
    api('/runtime-theme').then((t) => {
      const root = document.documentElement.style
      // (Badges are white on --needs-fill: a shade of it dark enough to read.)
      if (t.red) { root.setProperty('--needs', t.red); if (fillFor(t.red).on === '#ffffff') root.setProperty('--needs-fill', fillFor(t.red).fill) }
      if (t.teal) root.setProperty('--done', t.teal)
      if (t.yellow) root.setProperty('--working', t.yellow)
    }).catch(() => {})
  }, [])
}

function useLaunchMate(onOpen) {
  const [state, setState] = useState({ launching: false, error: null })
  const launch = async () => {
    setState({ launching: true, error: null })
    try { onOpen((await api('/chief/launch', { method: 'POST' })).paneId); setState({ launching: false, error: null }) } catch (e) { setState({ launching: false, error: e.message, code: e.code }) }
  }
  return { ...state, launch }
}

// The iPhone or Android app this page is in, when it's older than this page needs (src/fresh.js).
const appTooOld = oldApp()

// The phone apps' way back to their start screen, from the phone's Cloud agents (cloudOnly).
const toStart = !cloudOnly ? null : window.bridgeAndroid?.home ? () => window.bridgeAndroid.home()
  : window.bridgeNative?.post ? () => window.bridgeNative.post({ type: 'home' }) : null

// The top bar never squeezes, cuts off or wraps what's in it. It has three places that are always
// there: which computer, search, and what's happening now (what needs you, a recording or the
// meeting on now, the next meeting); usage, setup, updates, a restart to apply, sounds, the weather
// and the clock are in the Status menu (StatusMenu.jsx), and each of those that's pinned
// (src/pins.js: all but sounds, unless you change it) shows in the bar too while there's room. When
// it doesn't all fit (a laptop's screen, a busy day), the bar gives way a step at a time, least
// needed first: the time, then the weather (the menu bar and Status have both); the pinned chips'
// words (Update, Restart to apply, usage's account), so each is its icon and value; then their long
// values (which limit usage's figure is, setup's how far it is); the next meeting's title; the word
// Status; the Bridge and Herdr tabs' words; then the other pinned chips themselves, one at a time:
// setup, sounds, a restart to apply, usage, the update and Updated (the news among them then
// counted on the Status button; all of them still in its menu); the recording's title, the words
// after what's waiting, the next meeting (in the Status menu too), the computer's name, and last the
// search's width. Each step is a class on the bar (fit-1 to fit-18, styles.css). The search's words
// are picked after: whole, shorter, or none, never cut off.
//
// It's tried again whenever anything in the bar changes size, not only the bar: text that grows
// while the bar stays the same (a font arriving after the first try, a font or text size picked in
// Appearance) once left chips past the window's edge until something else in the bar changed.
const FIT_STEPS = 18
// The bar's pinned news chips, counted on the Status button while out of the bar. Unpinned ones
// aren't counted: you chose to see them in Status alone.
const FOLDS = '.top-x[data-fold]'
function useFit(onFold) {
  const stop = useRef(null)
  const told = useRef(onFold)
  told.current = onFold
  return useCallback((bar) => {
    stop.current?.()
    stop.current = null
    if (!bar || typeof ResizeObserver !== 'function') return
    let frame = 0
    const over = () => bar.scrollWidth > bar.clientWidth
    const fit = () => {
      frame = 0
      for (let i = 1; i <= FIT_STEPS; i++) bar.classList.remove(`fit-${i}`)
      for (let i = 1; i <= FIT_STEPS && over(); i++) bar.classList.add(`fit-${i}`)
      const search = bar.querySelector('.search-btn')
      if (search) {
        search.classList.remove('s-short', 's-none')
        if (search.scrollWidth > search.clientWidth) search.classList.add('s-short')
        if (search.scrollWidth > search.clientWidth) search.classList.add('s-none')
      }
      told.current?.([...bar.querySelectorAll(FOLDS)].filter((x) => x.firstElementChild && getComputedStyle(x).display === 'none').map((x) => x.dataset.fold).join(','))
    }
    const soon = () => { if (!frame) frame = requestAnimationFrame(fit) }
    // Each thing in the bar as well as the bar, so one that grows is seen as soon as it does.
    const size = new ResizeObserver(soon)
    const watch = () => { size.disconnect(); size.observe(bar); for (const el of bar.querySelectorAll('.top-left > *, .top-right > *, .top-x > *, .search-btn')) size.observe(el) }
    watch()
    fit()
    const words = new MutationObserver((list) => { if (list.some((m) => m.type === 'childList')) watch(); soon() })
    words.observe(bar, { childList: true, subtree: true, characterData: true })
    document.fonts?.addEventListener?.('loadingdone', soon)
    stop.current = () => { cancelAnimationFrame(frame); size.disconnect(); words.disconnect(); document.fonts?.removeEventListener?.('loadingdone', soon) }
  }, [])
}

// Views that open in tabs beside the agents: Home (start something new), Meetings (and Dictations,
// a tab of it), a meeting, Studio (every file on your computers; Folders was a place of its own
// through 3.19: placeNow) and a file in it (a whiteboard too), and the agent map (what runs on which
// of your computers).
// With Home on (a trial): Home (what needs you, NeedsHome.jsx) and Everything. Issues: the GitHub
// issues and pull requests of the repos your agents work in (Issues.jsx), beside them.
const VIEWS = { 'view:home': { title: tx('Home'), icon: 'home' }, 'view:everything': { title: tx('Everything'), icon: 'grid' }, 'view:new': { title: tx('New'), icon: 'plus' }, 'view:meetings': { title: tx('Meetings'), icon: 'meeting' }, 'view:studio': { title: tx('Studio'), icon: 'layers' }, 'view:map': { title: tx('Agent Map'), icon: 'grid' }, 'view:tools': { title: tx('Tools'), icon: 'toolbox' }, 'view:issues': { title: tx('Issues'), icon: 'issue' }, 'view:insights': { title: tx('Insights'), icon: 'sparkle' }, 'view:models': { title: tx('Open Models'), icon: 'cube' } }
// A whiteboard's place before whiteboards were in Studio (its id after it): placeNow.
const BOARD = 'view:whiteboard:'
// A Studio file's tab: its root (an agent's pane, or place:<id>) and path, each encoded. A
// whiteboard in Studio's Preview is root board, its name the path.
// A beta feature's tab, or Home's or Bots', left open from before it was turned off (or opened on
// another computer where it's on): says so, with the way to turn it on. setting: its own switch, for
// one that isn't a beta feature (Home's, in Settings › You; Bots', in Settings › Bots). icon: its
// place's, as its squircle.
function TrialOff({ name, icon = 'bot', setting = null }) {
  return (
    <div className="trial-off" role="status">
      <Gi icon={icon} color={areaColor(icon)} size={22} className="gi-l" />
      <b>{setting ? t('{name} is turned off here.', { name }) : t('{name} is a beta feature, off here.', { name })}</b>
      <p className="muted small">{t('Turn it on in {place}.', { place: where(setting || 'beta') })}</p>
      <button type="button" className="btn small" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: setting || 'about' } }))}>{t('Open Settings')}</button>
    </div>
  )
}
// Whether the meeting, file or whiteboard a tab was left at has been deleted since (Home opens in its
// place: App's opening). Only a plain "not there" counts, never a computer that couldn't be asked.
const notThere = (e) => e?.status === 404 || e?.code === 'ENOENT' || /no such|not found|no pane/i.test(e?.message || '')
async function placeGone(id) {
  let ask = null
  if (id.startsWith('view:meeting:')) ask = `/meetings/${encodeURIComponent(id.slice(13))}`
  else if (id.startsWith(STUDIO)) {
    const f = studioOf(id)
    if (f.root && f.path) ask = f.root === 'board' ? `/boards/${encodeURIComponent(f.path)}` : `/studio/changed?root=${encodeURIComponent(f.root)}&path=${encodeURIComponent(f.path)}`
  }
  if (!ask) return false
  return api(ask).then(() => false, notThere)
}
const isView = (id) => typeof id === 'string' && id.startsWith('view:')
// The part of Bridge AI a view is, for usage stats' time in each (activeTime.js).
const viewArea = (id) => (id === 'view:map' || id === 'view:issues' ? 'agents' : id === 'view:tools' ? 'tools' : id === 'view:insights' ? 'insights' : id === 'view:models' ? 'settings' : id.startsWith('view:meeting') ? 'meetings' : id.startsWith('view:studio') ? 'studio' : id.startsWith(BOT_VIEW) || id.startsWith(BOTS_VIEW) || id.startsWith(SESSION_VIEW) ? 'bots' : 'home')
// Whiteboards are one of Studio's kinds: its Files lists them and one opens in its Preview, so they
// have no page or tab of their own. Folders is Studio's home, every file on your computers. Whatever
// still asks for an old place (a tab kept from before, a link, ⌘K, Home, a meeting's board, an agent)
// gets the one in Studio: Folders' at the folder it was in, which Studio's home keeps where Folders
// did (files/fsapi.js WHERE_KEY). (None is in the demo or the phone apps' Cloud agents, which have no
// computer to keep them on.)
const FOLDERS = 'view:files'
function placeNow(id) {
  // (Bots' own pages before its three tabs: the overview, Connections, a connection's Routing.)
  if (typeof id === 'string' && id.startsWith(BOT_VIEW)) return botPlace(id)
  if (typeof id !== 'string' || !StudioHome) return id
  return id === 'view:whiteboards' || id === FOLDERS ? 'view:studio' : id.startsWith(BOARD) ? studioId({ root: 'board', path: id.slice(BOARD.length) }) : id
}
// A window's tabs, each where it is now: one whose place is open already gives way to that tab.
function tabsNow(w) {
  for (const from of w.tabs) {
    const to = placeNow(from)
    if (to === from) continue
    const swap = (x) => (x === from ? to : x)
    if (!w.tabs.includes(to)) { w = { ...follow(w, from, to), tabs: w.tabs.map(swap), active: swap(w.active), side: swap(w.side) }; continue }
    const active = swap(w.active)
    const side = swap(w.side) === active ? null : swap(w.side)
    w = tidyTabs({ ...w, tabs: w.tabs.filter((x) => x !== from), active, side, split: !!w.split && !!side })
  }
  return w
}
// Studio's Files at one of its kinds (Whiteboards, for what asked for the list of them): where its
// home opens, or goes now while it's open.
const showStudioKind = (kind) => {
  try { localStorage.setItem(WHERE_KEY, JSON.stringify({ machine: null, root: `${SHELF}kind:${kind}`, path: '' })) } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('bridge-studio-show', { detail: { group: `kind:${kind}` } }))
}
// Typing in a Studio document, where ⌘K is a link and ⌘, subscript, as in Google Docs and Word.
const writingDoc = (e) => !!e.target?.closest?.('.sd-doc .ProseMirror')

// Memory had a tab of its own, and a row in the phone's More, through 3.13; Dictations had both
// through 3.18. Each is a tab of Meetings now. What a window kept from then, before anything shows:
// Meetings in that tab (or Meetings' own, when that was open too), at Memory (all of it, as the page
// showed) or at Dictations.
const MEMORY = 'view:memory'
const DICTATIONS = 'view:dictations'
function intoMeetings(from, show) {
  let shown = false
  const move = (w, here) => {
    if (!w?.tabs?.includes(from)) return w
    if (here) shown ||= w.active === from || w.side === from || !w.tabs.includes('view:meetings')
    const to = (id) => (id === from ? 'view:meetings' : id)
    if (!w.tabs.includes('view:meetings')) return { ...w, tabs: w.tabs.map(to), active: to(w.active), side: to(w.side) }
    const active = to(w.active)
    const side = to(w.side) === active ? null : to(w.side)
    return { ...w, tabs: w.tabs.filter((id) => id !== from), active, side, split: !!w.split && !!side }
  }
  const ws = store.get('cc-ws', null)
  if (ws?.tabs?.includes(from)) store.set('cc-ws', move(ws, true))
  const bySession = store.get('cc-ws-sessions', null)
  if (bySession && Object.values(bySession).some((w) => w?.tabs?.includes(from))) store.set('cc-ws-sessions', Object.fromEntries(Object.entries(bySession).map(([k, w]) => [k, move(w)])))
  if (store.get('cc-more-view', null) === from) {
    store.set('cc-more-view', null)
    if (store.get('cc-mtab', null) === 'more') { store.set('cc-mtab', 'meetings'); shown = true }
  }
  if (shown) show()
}
intoMeetings(MEMORY, () => memoryTab({ all: true }))
intoMeetings(DICTATIONS, () => meetingsAt('dictations'))

// Folders asked for (a link, ⌘K or a tab kept from before it was Studio's home): Studio's home at the
// folder Folders was in, or at your home folder (as Folders opened) while it shows one of its lists.
function showFolders() {
  let w = null
  try { w = JSON.parse(localStorage.getItem(WHERE_KEY)) } catch { /* none kept */ }
  if (w?.root && !String(w.root).startsWith(SHELF)) return
  const home = { machine: null, root: 'home', path: '' }
  try { localStorage.setItem(WHERE_KEY, JSON.stringify(home)) } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('bridge-studio-show', { detail: { where: home } }))
}

// What a window kept from before whiteboards and Folders were in Studio, before anything shows: its
// tabs (each herdr session's too) and the phone's More, each where it is now (placeNow). Whiteboards
// on screen becomes Studio's Files at Whiteboards; Folders, Studio's home at its folder (its tab, when
// it had Studio's place, or was the one on screen).
function placesMoved() {
  const old = (w) => !!w?.tabs?.some((id) => placeNow(id) !== id)
  const onScreen = (w, id) => w.active === id || (!!w.split && w.side === id)
  const ws = store.get('cc-ws', null)
  if (old(ws)) {
    if (StudioHome && onScreen(ws, 'view:whiteboards')) showStudioKind('board')
    if (StudioHome && ws.tabs.includes(FOLDERS) && (!ws.tabs.includes('view:studio') || onScreen(ws, FOLDERS))) showFolders()
    store.set('cc-ws', tabsNow(ws))
  }
  const bySession = store.get('cc-ws-sessions', null)
  if (bySession && Object.values(bySession).some(old)) store.set('cc-ws-sessions', Object.fromEntries(Object.entries(bySession).map(([k, w]) => [k, old(w) ? tabsNow(w) : w])))
  const more = store.get('cc-more-view', null)
  if (typeof more === 'string' && placeNow(more) !== more) {
    if (StudioHome && more === 'view:whiteboards') showStudioKind('board')
    if (StudioHome && more === FOLDERS) showFolders()
    store.set('cc-more-view', placeNow(more))
  }
}
placesMoved()

// The phone's places (App's phone layout, PhoneTabs.jsx): four on its tabs, six in More's sheet,
// and the rest reached from them, a link or Search. The More tab of 3.24 and before, a list in a tab
// of its own, is gone (its places are each a place now). fromMore: where a view it showed is now, as
// a phone's place: its id, and in Studio's and Bots' the view it shows (in; IN_TAB keeps it,
// cc-mtab-in). What a window kept from then, before anything shows: left at one of them, or with one
// open in More, that place at that view; at More's list, it opens as a first open does (Home, or
// Chief of Staff). The Terminals tab of 3.8.3 and before (herdr) is Terminals again.
const IN_TAB = ['studio', 'bots']
// Each phone tab's part of Bridge AI, for your own time (activeTime.js keepMyTime); the rest are named so.
const PHONE_AREA = { mate: 'chief', map: 'agents', terminals: 'agents', needs: 'agents', history: 'agents', help: 'other' }
const MOBILE_TABS = new Set(['home', 'mate', 'agents', 'meetings', 'today', 'needs', 'studio', 'tools', 'terminals', 'map', 'bots', 'insights', 'models', 'usage', 'history', 'settings', 'help'])
function fromMore(v) {
  if (v === 'today' || v === 'usage' || v === 'terminals') return { tab: v }
  if (v === 'view:map') return { tab: 'map' }
  if (v === 'view:tools') return { tab: 'tools' }
  if (typeof v === 'string' && v.startsWith('view:studio')) return { tab: 'studio', in: v === 'view:studio' ? null : v }
  if (v === 'bots' || isBotsPlace(v)) return { tab: 'bots', in: v === 'bots' ? null : v }
  return null
}
function moreMoved() {
  const tab = store.get('cc-mtab', null)
  const more = store.get('cc-more-view', null)
  if (tab !== 'more' && tab !== 'herdr' && more == null) return
  const to = tab === 'herdr' ? { tab: 'terminals' } : fromMore(more)
  if (to?.in) store.set('cc-mtab-in', { ...store.get('cc-mtab-in', {}), [to.tab]: to.in })
  if (tab === 'more' || tab === 'herdr') store.set('cc-mtab', to?.tab || (store.get('cc-home-on', null) === true ? 'home' : 'mate'))
  store.set('cc-more-view', null)
}
moreMoved()
const noop = () => {}

// Sign on Phone, on a phone: the pad over the whole screen when your computer asks this phone to
// sign (PhoneSign.jsx), loaded only once there's a request (the feed's event: sign, or a
// notification's ?sign=).
const PhoneSign = lazyRetry(() => import('./components/studio/pdf/PhoneSign.jsx'))
// Tools (Your Features: on unless turned off): the page of them, loaded the first time it's opened.
const ToolsPage = lazyRetry(() => import('./components/tools/ToolsPage.jsx'))
// What you shared to Bridge AI from another app on the phone (src/share): where it goes, in a sheet
// loaded the first time something is shared.
const SharedHost = lazyRetry(() => import('./share/SharedSheet.jsx'))
function SharedFromApps() {
  const batch = useSharedFromApps()
  const [on, setOn] = useState(false)
  useEffect(() => { if (batch) setOn(true) }, [batch])
  return on ? <Suspense fallback={null}><SharedHost /></Suspense> : null
}
function SignHere() {
  const [on, setOn] = useState(() => signsLive.get().length > 0 || !!signsLive.opened())
  useEffect(() => signsLive.subscribe((l) => { if (l.length || signsLive.opened()) setOn(true) }), [])
  return on ? <Suspense fallback={null}><PhoneSign /></Suspense> : null
}

// The recording of a meeting lives above everything else, so it goes on while you move around.
export default function Root() {
  return <MeetingsProvider><App /></MeetingsProvider>
}

function App() {
  const { fleet, live } = useFleet()
  // The phone's Cloud agents keep the phone layout on any screen.
  const wide = useMedia('(min-width: 900px)') && !cloudOnly
  // The phone's layout, with its tabs (not its Cloud agents, which keep their own).
  const phoneTabs = !wide && !cloudOnly
  // The page under the banner asking to keep a new device or allow a link is shown once that banner
  // has its first answer, so the two come together and nothing moves under your finger after.
  const asksIn = useAsksIn()
  const untilAsks = asksIn ? undefined : { visibility: 'hidden' }
  const [savedView, setView] = usePersisted('cc-view', 'command')
  // The live herdr view exists only when herdr is the runtime (see server/runtime).
  const confPoll = usePoll('/config', 10 * 60 * 1000)
  const conf = confPoll.data
  // Meeting Insights and People, tabs of Meetings: ⌘K opens Meetings at either.
  const insightsOn = conf?.features?.['meeting-insights'] === true
  const toolsOn = conf?.features?.tools === true && !cloudOnly
  // Home, on unless you turn it off (Settings › You): what needs you opens there, and the app starts
  // there when there's nowhere to go back to. Until the settings come, as this computer last said
  // (homeSaid null: never yet, a first open): the phone's tabs are another set with Home, so they
  // moved along as the settings came, and a tap on Agents landed on Chief, which took its place.
  const homeSaid = conf ? conf.features?.home === true : store.get('cc-home-on', null)
  const homeOn = homeSaid === true
  useEffect(() => { if (conf) store.set('cc-home-on', homeOn) }, [conf, homeOn])
  // (Never past a few seconds, nor once the settings can't be had: then its tabs as they are.)
  const [tabsWaited, setTabsWaited] = useState(false)
  useEffect(() => { const t = setTimeout(() => setTabsWaited(true), 4000); return () => clearTimeout(t) }, [])
  const tabsHeld = homeSaid == null && !confPoll.error && !tabsWaited
  const routinesOn = conf?.features?.routines === true // Scheduled Routines
  // Onboarding stays up from the first sign that setup is needed until you close it, so its last
  // screen (how Bridge AI works) isn't swept away the moment setup is saved.
  const [onboarding, setOnboarding] = useState(false)
  useEffect(() => { if (conf && !conf.setupDone) setOnboarding(true) }, [conf])
  // The other screens' code, a second after this one has its data (or once 10 s have gone by): on a
  // phone away from the computer they'd share the link, and what you're waiting for would come later.
  const firstData = !!conf && !!fleet
  useEffect(() => {
    const t = setTimeout(preloadViews, firstData ? 1000 : 10000)
    return () => clearTimeout(t)
  }, [firstData])
  const liveView = !!conf?.runtime?.liveView
  // Set up since setup asked what it's for (3.29): the top bar starts without its extras (src/pins.js).
  useEffect(() => { if (conf) simpleTop(!!conf.use) }, [conf])
  const focusMode = useFocus() // Focus: quiet but for what needs you and a meeting on now (src/focusmode.js)
  const view = liveView ? savedView : 'command'
  const [look, saveLook] = useAppearance()
  const theme = look.mode
  const setTheme = (mode) => saveLook({ mode })
  const [settings, setSettings] = useState(null) // null = closed, else where it opens: 'all' (Settings itself) or a section
  const [manual, setManual] = useState(null) // Help, Bridge AI's manual: null = closed, else { at: a part of it }
  const [screenOf, setScreenOf] = useState(null) // another computer's screen, seen here: { machine, name } (remote/ScreenView.jsx)
  const [pilotOpen, setPilotOpen] = useState(false)
  const [L, setL] = usePersisted('cc-layout', LAYOUT)
  const [W, setW] = usePersisted('cc-ws', WS)
  const [primary, setPrimary] = useShared('cc-primary', 'claude')
  const [todayAt, setTodayTab] = useShared('cc-today-tab', 'overview')
  const todayTab = todayTabOf(todayAt)
  const [mtab, setMtab] = usePersisted('cc-mtab', 'mate')
  const [mobileAgent, setMobileAgent] = useState(null)
  const [mobileMeeting, setMobileMeeting] = useState(null) // the meeting open in the phone's Meetings tab
  // What the phone's Studio and Bots show, each by its place's id (IN_TAB): a file in Studio, a bot's
  // page or a session, Bots at one of its tabs; none, their home. Kept, as a computer keeps its tabs,
  // so a reload comes back to it. (They were the old More tab's, with Terminals, the agent map, Tools,
  // Usage and the rest, through 3.24: moreMoved.)
  const [tabIn, setTabIn] = usePersisted('cc-mtab-in', {})
  const showIn = (tab, v) => setTabIn((m) => ((m[tab] || null) === (v || null) ? m : { ...m, [tab]: v || null }))
  const [homeView, setHomeView] = useState('home') // the phone's Home tab: Home, or Everything
  // With Home off, Home's tab goes (Studio's in a build without it).
  useEffect(() => {
    if (mtab === 'studio' && !StudioHome) setMtab('mate')
    if (!conf) return
    if (!homeOn && mtab === 'home') setMtab('mate')
  }, [homeOn, mtab, conf]) // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone, Needs You, History, Settings and Help are places too: asked for from anywhere (the
  // top bar, ⌘K, a link, a notification), each shows in the page, at what was asked for (n: shown
  // afresh). Left and come back to, Settings and Help are where they were (said by them: settingsWas,
  // helpWas). More's Devices is Settings at Devices & Access (via: which of More's two opened it, so
  // that one is marked there), and each keeps where it was left on its own (devicesWas); Devices is
  // Settings once it leaves Devices & Access (‹ Settings, say). Settings says which section it shows
  // (settingsIn).
  const [settingsTab, setSettingsTab] = useState({ at: 'all', n: 0, via: 'settings' })
  const [settingsIn, setSettingsIn] = useState(null)
  const devicesWas = useRef('machines')
  const [helpTab, setHelpTab] = useState({ at: null, n: 0 })
  const [needsTab, setNeedsTab] = useState({ focus: null, n: 0 })
  const [historyN, setHistoryN] = useState(0)
  const settingsWas = useRef('all')
  const helpWas = useRef(null)
  const leftTab = useRef(mtab)
  useEffect(() => {
    const was = leftTab.current
    leftTab.current = mtab
    if (was === mtab) return
    if (was === 'settings') setSettingsTab((x) => ({ ...x, at: x.via === 'devices' ? devicesWas.current : settingsWas.current }))
    if (was === 'help') setHelpTab((x) => ({ ...x, at: helpWas.current, q: '' }))
    if (was === 'needs') setNeedsTab((x) => (x.focus ? { ...x, focus: null } : x))
  }, [mtab])
  const [mateId, setMateId] = useState(null) // the phone's Chief tab: which thread it shows
  const [palette, setPalette] = useState(false)
  const [fileMap, setFileMap] = useState(false)
  const [spaceAccts, setSpaceAccts] = useState(null) // a space's own accounts: { workspaceId, kind }
  useEffect(() => { const id = setTimeout(() => warm('/agent-kinds', '/config', '/subscriptions'), 800); return () => clearTimeout(id) }, []) // what New Agent opens with
  const [newAgent, setNewAgent] = useState(null) // null = closed, {} = open with defaults
  const [history, setHistory] = useState(false) // search every conversation, closed agents
  const [routineDraft, setRoutineDraft] = useState(null) // the New Routine dialog, filled in (Routines.jsx makeRoutine)
  const [addAcct, setAddAcct] = useState(null) // the Add another account dialog: { kind, account }
  const [tour, setTour] = useState(false)
  const [toured, setToured] = usePersisted('cc-toured', {}) // { desktop, phone }: seen on this device
  const [cmdRef, cmdW] = useWidth()
  const [rowRef, rowW] = useWidth()
  const quota = usePoll('/quota', 5 * 60 * 1000)
  const updates = usePoll('/updates', 6 * 60 * 60 * 1000)
  useEffect(() => {
    const on = () => updates.refresh()
    window.addEventListener('bridge-updates-changed', on)
    return () => window.removeEventListener('bridge-updates-changed', on)
  }, [updates.refresh]) // eslint-disable-line react-hooks/exhaustive-deps
  // The desktop app this window is in counts too: it can be behind the server it shows.
  const update = { ...updates, data: withApp(updates.data) }
  const upNote = useUpdateNote(update.data)
  const prevStatus = useRef({})
  const askNotes = useRef({}) // paneId -> this browser's notification that it needs you
  useRuntimeTheme()

  const set = (patch) => setL((l) => ({ ...l, ...patch }))
  const agents = fleet?.agents || []
  // Editor tabs hold agents (by pane id) and shell-only herdr tabs (as "tab:<id>").
  const shellTabs = (fleet?.tabs || []).filter((tab) => tab.panes.some((p) => !p.agent))
    .map((tab) => ({ ...tab, shellTab: true, paneId: `tab:${tab.tabId}`, title: tab.label || t('shell'), cwd: tab.panes.find((p) => !p.agent)?.cwd || '', ...(({ reopening, cantReopen }) => ({ reopening, cantReopen }))(tab.panes.find((p) => !p.agent)) }))
  // Home and meetings in tabs too: always there while their tab is open.
  const meetingTabs = W.tabs.some((id) => id.startsWith('view:meeting:'))
  const meetingList = usePoll(meetingTabs ? '/meetings' : null, 20 * 1000).data?.meetings || []
  // A bot's page: named as the sidebar names it.
  const bots = useBots()
  // Tools and Bots in the phone's More come and go with their settings: until those are in, as this
  // computer last had them, so none moves under a finger as they come.
  const shownTabs = conf ? { tools: toolsOn, bots: bots.on } : store.get('cc-mtab-shown', { tools: !cloudOnly, bots: false })
  useEffect(() => { if (conf) store.set('cc-mtab-shown', { tools: toolsOn, bots: bots.on }) }, [conf, toolsOn, bots.on])
  const views = [...new Set([...W.tabs, mobileAgent].filter(isView))].map((id) => {
    const m = id.startsWith('view:meeting:') ? meetingList.find((x) => x.id === id.slice(13)) : null
    if (id.startsWith(STUDIO)) return { paneId: id, view: true, title: studioOf(id).path.split('/').pop(), icon: studioOf(id).root === 'board' ? 'shapes' : 'layers' }
    // Bots (its three tabs in one), a bot's page, a session.
    if (id.startsWith(BOTS_VIEW)) return { paneId: id, view: true, title: t('Bots'), icon: 'bot' }
    if (id.startsWith(SESSION_VIEW)) return { paneId: id, view: true, title: sessionTitle(id.slice(SESSION_VIEW.length)) || t('Session'), icon: 'chat' }
    if (id.startsWith(BOT_VIEW)) return { paneId: id, view: true, title: id === botView('new') ? t('New bot') : bots.list?.find((b) => botView(b.id) === id)?.name || t('Bot'), icon: 'bot' }
    return { paneId: id, view: true, title: VIEWS[id] ? t(VIEWS[id].title) : m?.title || t('Meeting'), icon: VIEWS[id]?.icon || 'meeting' }
  })
  // Agents on your other devices, in tabs here: named from what each device last said about them
  // (or, while that's loading or the device is away, from when the tab was opened).
  const [remoteInfo, setRemoteInfo] = usePersisted('cc-remote-tabs', {})
  const remoteTabs = W.tabs.some(isRemote)
  const devices = useMachines(10000, remoteTabs && !viaRelay).data
  const remotes = W.tabs.filter(isRemote).map((id) => {
    const r = remoteOf(id)
    const d = r.machine ? devices?.machines?.find((m) => m.id === r.machine) : null
    const live = d?.agents?.find((x) => x.paneId === r.pane)
    const info = remoteInfo[id] || {}
    // name: what that device's sidebar calls it (its tab's name; older devices send only a title).
    return { paneId: id, remote: r, title: live ? live.name || agentName(live) : info.title || t('Agent'), device: d?.name || info.device || '', kind: live?.kind || info.kind, status: live?.status || (d && !d.online ? 'unknown' : info.status || 'unknown') }
  })
  const byId = Object.fromEntries([...shellTabs, ...agents, ...views, ...remotes].map((a) => [a.paneId, a]))
  // ---------- A computer's window, side to side (components/room.js) ----------
  // Today (Dock.jsx) is beside the page once its button in the top bar opened it: L.today, kept with
  // the layout. A layout kept from before that button says so as it was left then: open where the
  // Layout setting said Everything, unless it was closed there; closed in Simple, unless opened.
  const todayWas = L.today ?? (conf?.setupDone ? (conf.simple ? !!L.todayOpen : !L.dockMin) : null)
  useEffect(() => { if (wide && L.today === undefined && todayWas != null) set({ today: todayWas }) }, [wide, todayWas]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = (e) => set({ today: !!e.detail?.open })
    window.addEventListener('bridge-today', on)
    return () => window.removeEventListener('bridge-today', on)
  }, [])
  // Home (and Everything) is full size, and starts without it; opened there, it's beside Home too.
  const onHome = L.max === 'main' && (W.active === 'view:home' || W.active === 'view:everything')
  const [todayHere, setTodayHere] = useState(false)
  useEffect(() => { if (!onHome) setTodayHere(false) }, [onHome])
  // Until you drag it, Today widens with big screens (24% of the window, 380 to 520px).
  const dockW = L.dockW === LAYOUT.dockW && cmdW > 0 ? Math.round(Math.min(520, Math.max(LAYOUT.dockW, cmdW * 0.24))) : L.dockW
  const inFront = wide && !(W.split && W.side) && !byId[W.active]?.view ? W.active : null
  const besideNow = useBesideOf(inFront) // what the agent in front has open beside its chat
  const share = {
    width: cmdW, railW: L.railW, railOpen: L.railOpen, railKept: !!L.railKept, todayW: dockW, today: !!todayWas && (onHome ? todayHere : !L.max), todayAsked: !!L.todayT,
    beside: !!besideNow.at && !isAlone(besideNow.at) && besideNow.over !== 'full' && (!L.max || L.max === 'main'), besideLast: (besideNow.t || 0) > (L.todayT || 0),
  }
  const room = shareRoom(share)
  const roomIf = shareRoom({ ...share, beside: true, besideLast: true }).beside
  useLayoutEffect(() => tellRoom(inFront, room.beside, roomIf), [inFront, room.beside, roomIf])
  const railOpen = room.rail
  const todayShown = room.today || L.max === 'dock'
  // Its button: closed, or opened again where it had folded itself to make room.
  const toggleRail = () => set(railOpen ? { railOpen: false, railKept: false } : { railOpen: true, railKept: L.railOpen })
  // The chief of staff: Main, of its threads (each thread is a chief of its own).
  const mate = agents.find((a) => a.chief && a.thread?.main) || agents.find((a) => a.chief)
  const mateShown = byId[mateId]?.chief ? byId[mateId] : mate
  // The needs-you inbox: what waits on you on every device (NeedsYou.jsx).
  // inbox: null when closed, else { focus }.
  const [inbox, setInbox] = useState(null)
  const ny = useNeedsYou({ fleet, open: !!inbox || (phoneTabs && mtab === 'needs'), on: !cloudOnly })
  useEffect(() => { tidyNotes(ny.data, ny.at) }, [ny.data]) // eslint-disable-line react-hooks/exhaustive-deps
  // (On a phone, each into its place: phoneTabs, above.)
  useEffect(() => {
    if (!phoneTabs) return
    if (settings) { setSettingsTab((x) => ({ at: settings, n: x.n + 1, via: 'settings' })); setMtab('settings'); setSettings(null) }
    if (manual) { setHelpTab((x) => ({ at: manual.at || null, q: manual.q || '', n: x.n + 1 })); setMtab('help'); setManual(null) }
    if (history) { setHistoryN((n) => n + 1); setMtab('history'); setHistory(false) }
    if (inbox) { setNeedsTab((x) => ({ focus: inbox.focus || null, n: x.n + 1 })); setMtab('needs'); setInbox(null) }
  }, [phoneTabs, settings, manual, history, inbox]) // eslint-disable-line react-hooks/exhaustive-deps
  const toReview = (ny.data?.items || []).filter((i) => i.type === 'review' && i.online && (i.machine || null) === (machineId || null) && !isQuiet(i)).length
  const homeCount = useHome(homeOn && !cloudOnly, 12000)
  // What needs you, on every computer: one number (needs.js), from Home's list, or the inbox's while
  // Home is off or hasn't come. The chip, the sidebar, the phone's tab, Devices and the window's title
  // (so the Dock's badge) all say it.
  const needsData = (homeOn && homeCount.data) || ny.data
  const counted = useMemo(() => countOf(needsData), [needsData])
  useEffect(() => setNeeds(counted), [counted])
  // Asked again as soon as an agent here starts or stops waiting (and once the server's own list,
  // kept 3 s, has it too), not at Home's next look.
  const waitsKey = fleet ? agents.filter((a) => a.status === 'blocked').map((a) => `${a.paneId}:${a.seq}`).join() : null
  const waitsWas = useRef(null)
  useEffect(() => {
    const was = waitsWas.current
    waitsWas.current = waitsKey
    if (was === null || waitsKey === null || !homeOn || cloudOnly) return
    const ids = [300, 3400].map((ms) => setTimeout(homeCount.refresh, ms))
    return () => ids.forEach(clearTimeout)
  }, [waitsKey, homeOn]) // eslint-disable-line react-hooks/exhaustive-deps
  const needsYou = agents.filter((a) => a.status === 'blocked' && agentNeeds(a, counted))
  const needN = counted.ready ? counted.total : needsYou.length
  // The places pinned back to the sidebar from their tiles on Home (this computer's window's Home):
  // as last said here until Home's answer comes, so the sidebar doesn't change as the page opens.
  const pinsSaid = homeCount.data?.layouts?.computer?.sidebar
  useEffect(() => { if (Array.isArray(pinsSaid)) store.set('cc-side-pins-v2', pinsSaid) }, [JSON.stringify(pinsSaid || null)]) // eslint-disable-line react-hooks/exhaustive-deps
  const sidePins = homeOn && !cloudOnly ? (Array.isArray(pinsSaid) ? pinsSaid : store.get('cc-side-pins-v2', DEFAULT_SIDEBAR)) : null

  // herdr sessions each have their own agents (and number panes alike), so each keeps its own open
  // tabs, and a switch announces nothing: the last session's agents only left the view.
  const [wsBySession, setWsBySession] = usePersisted('cc-ws-sessions', {})
  useEffect(() => {
    if (!fleet) return
    const s = fleet.session || ''
    if (W.session === undefined) { if (s) setW((w) => ({ ...w, session: s })); return }
    if (W.session === s) return
    prevStatus.current = {}
    setMobileAgent(null)
    setWsBySession((m) => ({ ...m, [W.session]: W }))
    setW({ ...WS, ...wsBySession[s], session: s })
  }, [fleet]) // eslint-disable-line react-hooks/exhaustive-deps

  // Follow any in-place restart chain (oldPaneId -> newPaneId) reported by the server in fleet.replaced.
  const pendingOpenRef = useRef(new Map()) // paneId -> expiresAt while an in-place replacement settles
  const isPendingOpen = (id) => (pendingOpenRef.current.get(id) || 0) > Date.now()
  const resolveReplaced = (id, map) => {
    if (!id || !map) return null
    let cur = id
    const seen = new Set([cur])
    while (map[cur] && !seen.has(map[cur])) { cur = map[cur]; seen.add(cur) }
    return cur !== id && byId[cur] ? cur : null
  }

  // The chief of staff is the first tab that loads, not a fixture: it's added only when no tabs are open.
  // (Not while the herdr session is stopped: its tabs come back with it.) When an agent restarted in
  // place (model switch, account switch, move folder), swap its old paneId to the replacement right
  // in its existing tab / split pane / mobile view so the window never closes or jumps away.
  useEffect(() => {
    if (!fleet || fleet.down) return
    for (const [id, until] of pendingOpenRef.current) if (byId[id] || until <= Date.now()) pendingOpenRef.current.delete(id)
    const rep = fleet.replaced || null
    if (mobileAgent && !isView(mobileAgent) && !byId[mobileAgent] && !isPendingOpen(mobileAgent)) {
      const next = resolveReplaced(mobileAgent, rep)
      if (next) { carryDraft(mobileAgent, next); carryAgentView(mobileAgent, next); setMobileAgent(next) }
      else setMobileAgent(null)
    }
    if (rep) {
      setPopped((s) => {
        let changed = false
        const n = new Set()
        for (const id of s) {
          const next = !byId[id] ? resolveReplaced(id, rep) : null
          if (next) { changed = true; n.add(next) } else n.add(id)
        }
        return changed ? n : s
      })
    }
    setW((w) => {
      let cur = w
      if (rep) {
        let swapped = false
        let tabs = [...cur.tabs]
        let active = cur.active
        let side = cur.side
        for (const id of [...cur.tabs]) {
          if (isView(id) || isRemote(id) || byId[id]) continue
          const next = resolveReplaced(id, rep)
          if (!next) continue
          swapped = true
          carryDraft(id, next)
          carryAgentView(id, next)
          cur = follow(cur, id, next)
          if (tabs.includes(next)) tabs = tabs.filter((t) => t !== id)
          else tabs = tabs.map((t) => (t === id ? next : t))
          if (active === id) active = next
          if (side === id) side = next
        }
        if (swapped) cur = { ...cur, tabs, active, side }
      }
      const open = (id) => isView(id) || isRemote(id) || !!byId[id] || isPendingOpen(id)
      const tabs = cur.tabs.filter(open)
      if (!tabs.length && mate) return tidyTabs({ ...cur, tabs: [mate.paneId], active: mate.paneId, side: null, split: false })
      const active = open(cur.active) ? cur.active : tabs[0] || null
      const side = open(cur.side) ? cur.side : null
      return cur === w && tabs.length === w.tabs.length && active === w.active && side === w.side ? w : tidyTabs({ ...cur, tabs, active, side })
    })
  }, [fleet]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    for (const a of agents) {
      if (a.reopening || a.cantReopen) continue // (not back yet: no news of it)
      const before = prevStatus.current[a.paneId]
      const now = standing(a) // (at work until what it started is over too)
      // (Answered, wherever: what said it needs you goes.)
      if (a.status !== 'blocked') { askNotes.current[a.paneId]?.close(); delete askNotes.current[a.paneId] }
      // In the Mac app, Bridge itself posts these (so they work while the window is hidden).
      if (before && before !== now && (now === 'blocked' || now === 'done') && document.hidden && !window.bridgeApp && !a.muted &&
        'Notification' in window && Notification.permission === 'granted') {
        const name = a.chief ? nameOf(a) : agentName(a)
        const show = (q) => {
          if (a.status === 'blocked' && prevStatus.current[a.paneId] !== 'blocked') return
          const n = new Notification(a.status === 'blocked' ? (q?.text ? t('{name} needs you', { name }) : t('Agent needs you')) : t('Agent finished'), { body: q?.text || name, tag: a.paneId, silent: conf?.alertSounds === false })
          n.onclick = () => { window.focus(); if (a.status === 'blocked') showChat(a.paneId); openAgentRef.current?.(a.paneId); n.close() }
          if (a.status === 'blocked') askNotes.current[a.paneId] = n
        }
        // Say what it's asking.
        if (a.status === 'blocked') api(`/agents/${encodeURIComponent(a.paneId)}/question`).then(show, () => show(null))
        else show(null)
      }
      prevStatus.current[a.paneId] = now
    }
  }, [fleet]) // eslint-disable-line react-hooks/exhaustive-deps

  // The window's title counts what waits on you, on every device, and with other computers linked,
  // says which one this window shows: the Dock and the Window menu list each window by it.
  const { data: macs } = useMachines(60_000, !cloudOnly)
  const shownName = !macs?.machines?.length ? null : machineId ? macs.machines.find((x) => x.id === machineId)?.name : macs.here?.name
  // (This computer's name, for Computer Use's box: a phone's computer, from the phone.)
  const hereName = macs?.here?.name || fleet?.computer || ''
  useEffect(() => { document.title = `${needN ? `(${needN}) ` : ''}Bridge AI${shownName ? ` · ${shownName}` : ''}` }, [needN, shownName])
  // A notification about an agent that needs you (pwa.js openLink, ?inbox=1): the inbox, at it.
  useEffect(() => {
    if (cloudOnly) return
    // The agent is the sending computer's: the one this page comes from.
    const on = (e) => setInbox({ focus: e.detail?.paneId ? { paneId: e.detail.paneId, machine: e.detail.machine || null } : null })
    window.addEventListener('bridge-needs-you', on)
    return () => window.removeEventListener('bridge-needs-you', on)
  }, [])

  useEffect(() => clearLockCard(), []) // (an iPhone's, from before)
  // In the Android app: the agents at work, for the lock screen. One whose turn is over while its
  // subagents still work is at work. Those at work on your other computers too, each named with its
  // computer, as this computer last heard from it (the card covers every one).
  useEffect(() => {
    if (!relayActivity || !fleet || fleet.down) return
    const there = machineId ? [] : (macs?.machines || []).filter((m) => m.state === 'linked' && m.online && !m.notLetIn && Array.isArray(m.agents))
      .flatMap((m) => m.agents.filter((a) => a?.paneId && (a.status === 'working' || a.status === 'blocked')).map((a) => ({ id: `${m.id}:${a.paneId}`, name: `${a.name || agentName(a)} · ${m.name}`, status: a.status, computer: m.name })))
    // With the herdr session: another session's agents left the view, they didn't finish.
    relayActivity([...agents.map((a) => ({ id: a.paneId, name: nameOf(a), status: a.subagents?.running && (a.status === 'done' || a.status === 'idle') ? 'working' : standing(a) })), ...there], { session: fleet.session || null })
  }, [fleet, macs]) // eslint-disable-line react-hooks/exhaustive-deps

  // Where the window opens (below): whether that's been settled yet, whether you've picked a place
  // first (picked: a tap, a click, a key, or something opened here before then), and the place it was
  // left at, as this computer's tabs and phone tab were saved (none: it never had one).
  const homed = useRef(false)
  const picked = useRef(false)
  const soon = useRef([]) // agents to open once they're listed: { paneId, opts, until }
  const lastPlace = useRef(null)
  if (lastPlace.current === null) lastPlace.current = { wide: W.active || null, phone: store.get('cc-mtab', null) }
  // replace: the chief's thread bar shows another thread in the same tab.
  // then: what else to do once it's open (its place in a tab group, the one compared beside it).
  const openAgent = useCallback((paneId, { toSide = false, replace = null, then = null } = {}) => {
    picked.current = true
    // One just started, which the list here doesn't have yet: asked for now, and opened the moment
    // it's in it (a few tenths of a second), rather than after a wait long enough for any computer.
    // (One that took another's place, a model or account switched, opens in its tab right away.)
    if (fleet && !fleet.down && !isView(paneId) && !isRemote(paneId) && !byIdRef.current[paneId] && !(replace && !isView(replace))) {
      soon.current = [...soon.current.filter((x) => x.paneId !== paneId), { paneId, opts: { toSide, replace, then }, until: Date.now() + 8000 }]
      refetch()
      return
    }
    // (An agent opened, whose word you'd want when it needs you; not a page, setup's New among them.)
    if (!String(paneId).startsWith('view:') && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission()
    // Memory is a tab of Meetings and of Dictations, no longer a page of its own: ⌘K's Memory,
    // Settings › Voice & Meetings' Open Memory and anything else that still asks for view:memory get
    // Meetings at Memory, all of it, as the page showed.
    if (paneId === MEMORY) { setMemoryFocus(null); memoryTab({ all: true }); paneId = 'view:meetings' }
    // Dictations are a tab of Meetings too: ⌘K's Dictations, a dictation in Memory, a link or a tab
    // kept from before get Meetings at Dictations.
    if (paneId === DICTATIONS) { meetingsAt('dictations'); paneId = 'view:meetings' }
    // Whiteboards and a whiteboard are in Studio (placeNow): the list of them is Studio's Files at
    // Whiteboards. Folders is Studio's home, at the folder it was in.
    if (paneId === 'view:whiteboards' && StudioHome) showStudioKind('board')
    if (paneId === FOLDERS && StudioHome) showFolders()
    paneId = placeNow(paneId)
    replace = placeNow(replace)
    setView('command')
    // Not on a phone, or in the phone apps (their page holds this one): there, that device is shown.
    if (isRemote(paneId) && (!wide || viaRelay)) { const r = remoteOf(paneId); goMachine(r.machine, { agent: r.pane, back: byId[paneId]?.title || true }); return }
    if (!wide) {
      const a = byId[paneId]
      // On the phone's Cloud agents, Back (Android's) closes the agent first.
      if (cloudOnly && paneId !== mobileAgent) { if (window.history.state?.agent) window.history.replaceState({ agent: paneId }, ''); else window.history.pushState({ agent: paneId }, '') }
      // Meetings (Dictations too) and a meeting open in the phone's own Meetings tab; Studio (and a
      // file or whiteboard in it), Tools, the agent map, and Bots (a bot's page, a session) in theirs.
      if (typeof paneId === 'string' && paneId.startsWith('view:meeting')) { setMtab('meetings'); setMobileMeeting(paneId === 'view:meetings' ? null : paneId); return }
      if (typeof paneId === 'string' && paneId.startsWith('view:studio')) { setMtab('studio'); showIn('studio', paneId === 'view:studio' ? null : paneId); return }
      if (paneId === 'view:tools' || paneId === 'view:map') { setMtab(paneId === 'view:tools' ? 'tools' : 'map'); return }
      if (paneId === 'view:insights') { setMtab('insights'); return }
      if (paneId === 'view:models') { setMtab('models'); return }
      if (isBotsPlace(paneId)) { setMtab('bots'); showIn('bots', paneId); return }
      if (paneId === 'view:home' || paneId === 'view:everything') { setMtab('home'); setHomeView(paneId === 'view:home' ? 'home' : 'everything'); return }
      if (a?.chief) { setMtab('mate'); setMobileAgent(null); setMateId(paneId) } else { setMtab('agents'); setMobileAgent(paneId) }
      return
    }
    // Bots is one tab, whichever of its tabs it shows: Bots at another tab takes its place.
    if (typeof paneId === 'string' && paneId.startsWith(BOTS_VIEW) && !replace) replace = wsRef.current.tabs.find((x) => x.startsWith(BOTS_VIEW) && x !== paneId) || null
    // Carry draft & Chat/Terminal view when replacing an agent pane in place, and hold it in
    // pendingOpenRef for 5s so an in-flight stale fleet event can't prune it before the fresh one arrives.
    if (replace && replace !== paneId && !isView(replace) && !isView(paneId)) {
      carryDraft(replace, paneId)
      carryAgentView(replace, paneId)
      pendingOpenRef.current.set(paneId, Date.now() + 5000)
      refetch()
    }
    // Back from it shows the one it replaced in that tab again (src/backForward.js); not Home's New,
    // which an agent started there takes for good.
    if (replace && replace !== 'view:new' && wsRef.current.tabs.includes(replace) && !wsRef.current.tabs.includes(paneId)) replacedWith(replace, paneId)
    setW((w) => {
      // In the tab it replaces: where that one was, or, when that one was behind another (a meeting
      // opened from Home while Meetings waits in a tab), to the front as any tab opened is.
      if (replace && replace !== paneId && w.tabs.includes(replace)) {
        if (!w.tabs.includes(paneId)) {
          const tabs = w.tabs.map((t) => (t === replace ? paneId : t))
          w = follow(w, replace, paneId)
          if (w.active === replace || w.side === replace) return { ...w, tabs, active: w.active === replace ? paneId : w.active, side: w.side === replace ? paneId : w.side }
          w = { ...w, tabs }
        } else if (!isView(replace) && !isView(paneId)) {
          // Already swapped into place (e.g. via fleet.replaced): clean any stale `replace` entry.
          const tabs = w.tabs.filter((t) => t !== replace)
          const active = w.active === replace ? paneId : (w.side === paneId ? w.active : paneId)
          const side = w.side === replace ? paneId : w.side
          return { ...w, tabs, active, side }
        }
      }
      const tabs = w.tabs.includes(paneId) ? w.tabs : [...w.tabs, paneId]
      if (toSide || (w.split && w.group === 'side')) return { ...w, tabs, side: paneId, split: true, group: 'side' }
      if (w.split && w.side === paneId) return { ...w, tabs, group: 'side' }
      return { ...w, tabs, active: paneId, group: 'main' }
    })
    setL((l) => (l.max ? { ...l, max: null } : l))
    then?.()
  }, [wide, fleet, mobileAgent]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const now = soon.current.filter((x) => byId[x.paneId])
    soon.current = soon.current.filter((x) => !byId[x.paneId] && x.until > Date.now())
    for (const x of now) openAgent(x.paneId, x.opts)
    if (!soon.current.length) return undefined
    const t = setTimeout(() => refetch(), 250)
    return () => clearTimeout(t)
  }, [fleet]) // eslint-disable-line react-hooks/exhaustive-deps
  // An agent wherever it runs (the needs-you inbox, Home, the agent map): here, on the device this
  // window shows; or in a tab here for one elsewhere (the device this page comes from too, while it
  // shows another), so what you're doing here stays. chat: at its Chat, where a question's card is; read: at its Terminal,
  // where all of what it asks can be read.
  const shownHere = (machine) => (machine || null) === (machineId || null)
  const openOn = (machine, paneId, { device, title, kind, chat = false, read = false } = {}) => {
    if (shownHere(machine)) { if (read) showView(paneId, 'terminal'); else if (chat) showChat(paneId); openAgent(paneId) }
    else openRemote({ id: machine || null, name: device }, { paneId, title, kind })
  }
  const openItem = (it, how) => { setInbox(null); openOn(it.machine, it.paneId, { device: it.device, title: it.agent?.title, kind: it.agent?.kind, chat: true, read: how === 'read' && !it.agent?.cloud }) }
  // The map opens full size on a computer (Esc, or its own button, puts the rest back).
  const openMap = () => { openAgent('view:map'); if (wide) set({ max: W.split && W.group === 'side' ? 'side' : 'main' }) }
  const openMapRef = useRef(null)
  openMapRef.current = openMap
  // Issues, beside the agents (on a phone, in the Agents tab).
  const openIssues = () => openAgent('view:issues')
  useEffect(() => {
    if (!cloudOnly) return
    const back = () => setMobileAgent(null)
    window.addEventListener('popstate', back)
    // The iPhone app's swipe from the edge asks the page for Back (src/phoneBack.js): an agent open
    // closes, as Back does; with none, it's the app's (to the start).
    const phoneBack = () => { if (!window.history.state?.agent) return false; window.history.back(); return true }
    window.bridgePhoneBack = phoneBack
    return () => {
      window.removeEventListener('popstate', back)
      if (window.bridgePhoneBack === phoneBack) delete window.bridgePhoneBack
    }
  }, [])

  // Clicking a notification (browser or the Mac app) opens the agent it was about.
  const openAgentRef = useRef(null)
  const fleetRef = useRef(null)
  fleetRef.current = fleet
  const wsRef = useRef(W)
  wsRef.current = W
  openAgentRef.current = openAgent
  const openFilesRef = useRef(null)
  const startChiefRef = useRef(null)
  const wideRef = useRef(wide)
  useEffect(() => {
    // "chief" (the home-screen shortcut) means whichever agent is the chief of staff.
    const on = (e) => {
      let id = e.detail?.paneId
      // An agent on another of your devices: in a tab here (remembering what to call it).
      if (isRemote(id) && e.detail.remote) setRemoteInfo((m) => ({ ...Object.fromEntries(Object.entries(m).filter(([k]) => wsRef.current?.tabs.includes(k))), [id]: e.detail.remote }))
      if (id === 'chief') {
        const all = fleetRef.current?.agents || []
        id = (all.find((a) => a.chief && a.thread?.main) || all.find((a) => a.chief))?.paneId
        // No chief running: on a phone, its Chief tab, which offers to start one; on a computer it's
        // started, as the sidebar's Chief of Staff row does, and opens at its Chat, where its tasks
        // are (Home's Open on one of them, here or switched to from another computer).
        if (!id) { if (wideRef.current) startChiefRef.current?.(); else setMtab('mate'); return }
      }
      if (!id) return
      if (id === 'view:map') { openMapRef.current?.(); return }
      // (To Keep, in Memory: from a browser tab's Open in Bridge AI, shared/appplaces.js.)
      if (id === 'view:to-keep') { setSettings(null); setInbox(null); openToKeep(); return }
      // (Asked for from Settings, or a list over the page: it comes to the front.)
      if (id === 'view:models') { setSettings(null); setInbox(null); setNewAgent(null) }
      // From a "needs you" notification: at its Chat, where the question card is. From a finished
      // one about a video it made: its Files, at the video.
      if (e.detail.view === 'files') return openFilesRef.current?.(id, e.detail.path || undefined)
      if (e.detail.view === 'chat') showChat(id)
      // (All of a long command, from the one card: where it can be read.)
      if (e.detail.view === 'terminal') showView(id, 'terminal')
      // The chief of staff's board (the sidebar's Tasks by its row).
      if (e.detail.view === 'tasks') showView(id, 'tasks')
      openAgentRef.current?.(id, { replace: e.detail.replace || null })
    }
    window.addEventListener('bridge-open-agent', on)
    return () => window.removeEventListener('bridge-open-agent', on)
  }, [])
  // A meeting opened from anywhere (the recording pill, starting a recording, the list).
  useEffect(() => {
    const on = (e) => {
      if (e.detail?.id) openAgentRef.current?.(`view:meeting:${e.detail.id}`, { replace: 'view:meetings' })
      else if (e.detail?.list) openAgentRef.current?.('view:meetings')
    }
    window.addEventListener('bridge-open-meeting', on)
    return () => window.removeEventListener('bridge-open-meeting', on)
  }, [])
  // A bot's page, from anywhere (Settings › Bots, Needs You): replace, the tab it takes the place of
  // (the new bot's chat, once its draft is made).
  useEffect(() => {
    const on = (e) => { if (e.detail?.id) { setSettings(null); setInbox(null); openAgentRef.current?.(botView(e.detail.id), { replace: e.detail.replace || null }) } }
    window.addEventListener('bridge-open-bot', on)
    return () => window.removeEventListener('bridge-open-bot', on)
  }, [])
  // Bots at one of its tabs, or a session, from anywhere (Settings › Bots, Needs You, a bot's page).
  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {}
      setSettings(null)
      setInbox(null)
      openAgentRef.current?.(d.session ? sessionView(d.session) : botsView(d.tab || 'bots'))
    }
    window.addEventListener('bridge-open-bots', on)
    return () => window.removeEventListener('bridge-open-bots', on)
  }, [])
  // Issues, from anywhere (a pull request's ready card: at that pull request).
  useEffect(() => {
    const on = (e) => { if (e.detail?.pr) showIssue(e.detail.pr); setSettings(null); setInbox(null); openAgentRef.current?.('view:issues') }
    window.addEventListener('bridge-open-issues', on)
    return () => window.removeEventListener('bridge-open-issues', on)
  }, [])
  // Dictations, from Memory (with one to open) or anywhere else: Meetings at Dictations.
  useEffect(() => {
    const on = () => openAgentRef.current?.(DICTATIONS)
    window.addEventListener('bridge-open-dictations', on)
    return () => window.removeEventListener('bridge-open-dictations', on)
  }, [])
  // A whiteboard opened from anywhere (the list, a chat's Mermaid, a renamed board taking its tab).
  // One renamed in the list keeps its tab, if it has one open, under the new name.
  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {}
      // In Studio's tab, where it's open.
      if (d.id) openAgentRef.current?.(`${BOARD}${d.id}`, { replace: d.replace || (wsRef.current?.tabs.includes('view:studio') ? 'view:studio' : null) })
      else if (d.list) openAgentRef.current?.('view:whiteboards', { replace: d.replace || null })
      else if (d.renamed) {
        const from = placeNow(`${BOARD}${d.renamed.from}`), to = placeNow(`${BOARD}${d.renamed.to}`)
        renamedTab(from, to)
        setW((w) => (!w.tabs.includes(from) || w.tabs.includes(to) ? w : { ...follow(w, from, to), tabs: w.tabs.map((x) => (x === from ? to : x)), active: w.active === from ? to : w.active, side: w.side === from ? to : w.side }))
      }
    }
    window.addEventListener('bridge-open-board', on)
    return () => window.removeEventListener('bridge-open-board', on)
  }, [])
  // A file opened in Studio from anywhere (Files, a chat's link), or Studio itself. On a phone, where
  // Studio is a tab of its own, its Back goes to where it was opened: the agent's chat, a meeting.
  const [studioFrom, setStudioFrom] = useState(null) // { id, tab }
  const nowRef = useRef(null)
  nowRef.current = { wide, tab: mtab }
  useEffect(() => {
    const on = (e) => {
      if (!StudioHome) return
      const d = e.detail || {}
      const now = nowRef.current
      setStudioFrom(d.root && d.path && !now.wide && now.tab !== 'studio' ? { id: studioId(d), tab: now.tab } : null)
      if (d.root && d.path) openAgentRef.current?.(studioId(d), { replace: wsRef.current?.tabs.includes('view:studio') ? 'view:studio' : null })
      else openAgentRef.current?.('view:studio')
    }
    window.addEventListener('bridge-open-studio', on)
    return () => window.removeEventListener('bridge-open-studio', on)
  }, [])
  // Agents and Studio's files open in a window of their own: their tab here says so, with Show and
  // Bring back. A file is back once its window has gone, as what's unsaved there is saved first (one
  // that doesn't answer has gone already).
  const comingBack = useRef(new Map()) // a file's id -> the wait for its window to answer
  const [popped, setPopped] = useState(() => new Set())
  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL)
    ch.onmessage = (e) => {
      const { type, paneId } = e.data || {}
      if (type === 'show') {
        if (e.data.what === 'settings') window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: e.data.detail }))
        else if (e.data.what === 'studio') window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: e.data.detail }))
        return
      }
      if (!paneId) return
      clearTimeout(comingBack.current.get(paneId))
      comingBack.current.delete(paneId)
      if (type === 'open') setPopped((s) => new Set(s).add(paneId))
      if (type === 'closed' || type === 'back') setPopped((s) => { const n = new Set(s); n.delete(paneId); return n })
      if (type === 'back') window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } }))
    }
    ch.postMessage({ type: 'ping' }) // windows already open (after a reload) say so
    return () => ch.close()
  }, [])
  const showPopped = async (id) => { if (!(await window.bridgeApp?.focusPopout?.(id))) tell({ type: 'focus', paneId: id }) }
  const bringBack = (id) => {
    const here = () => setPopped((s) => { const n = new Set(s); n.delete(id); return n })
    tell({ type: 'close', paneId: id })
    if (!id.startsWith(STUDIO)) { here(); return }
    clearTimeout(comingBack.current.get(id))
    comingBack.current.set(id, setTimeout(() => { comingBack.current.delete(id); here() }, 1500))
  }
  const poppedPane = (id, name) => (
    <section className="pane popped-pane">
      <div className="viewer-empty">
        <Icon name="popout" size={26} />
        <p>{tn('{name} is open in its own window.', { name: <b>{name}</b> })}</p>
        <div className="popped-acts">
          <button className="btn small" onClick={() => showPopped(id)}>{t('Show window')}</button>
          <button className="btn small primary" onClick={() => bringBack(id)}>{t('Bring back here')}</button>
        </div>
      </div>
    </section>
  )
  const showCardRef = useRef(null)
  // Any part of the app can open a section of Settings (a fix that lives there). Opened before the
  // page's first answers, it's where you are: they don't take you Home from it (picked, above).
  useEffect(() => {
    const on = (e) => { picked.current = true; setSettings(e.detail?.section || 'all') }
    window.addEventListener('bridge-open-settings', on)
    return () => window.removeEventListener('bridge-open-settings', on)
  }, [])
  // A feature's first use, something it needs not on yet (askPermissions, src/permissions.js): the
  // Permissions panel at its rows, in this computer's own window only.
  const [permAsk, setPermAsk] = useState(null)
  useEffect(() => {
    const on = (e) => { const d = e.detail || {}; if (window.bridgeApp?.desktop && !machineId) setPermAsk((x) => ({ feature: d.feature, needs: Array.isArray(d.needs) ? d.needs : null, ask: typeof d.ask === 'string' ? d.ask : null, then: typeof d.then === 'function' ? d.then : null, n: (x?.n || 0) + 1 })) }
    window.addEventListener('bridge-permissions', on)
    return () => window.removeEventListener('bridge-permissions', on)
  }, [])
  // ...or Help, at a part of the manual (⌘K's answers to a question: Palette.jsx).
  useEffect(() => {
    const on = (e) => { picked.current = true; setSettings(null); setManual({ at: e.detail?.at || null, q: e.detail?.q || '' }) }
    window.addEventListener('bridge-open-manual', on)
    return () => window.removeEventListener('bridge-open-manual', on)
  }, [])
  useEffect(() => {
    const on = () => { picked.current = true; setFileMap(true) }
    window.addEventListener('bridge-open-filemap', on)
    return () => window.removeEventListener('bridge-open-filemap', on)
  }, [])
  // ...or another computer's screen (View screen, in Settings and the devices menu), over everything.
  useEffect(() => {
    // (pilot: with Computer Use's box open beside it, as a phone opens Computer Use: a new number each
    // time, so it opens again over a screen already showing.)
    const on = (e) => { setSettings(null); setScreenOf({ machine: e.detail?.machine || null, name: e.detail?.name || '', pilot: e.detail?.pilot ? Date.now() : 0 }) }
    window.addEventListener('bridge-view-screen', on)
    return () => window.removeEventListener('bridge-view-screen', on)
  }, [])
  // Computer Use's box (screenpilot.js): from the sidebar, ⌘K, Settings, the @screen row, or its key
  // from any app (desktop/macmode.js: tapped, the box; held, the box listening for the task, kept in
  // computerUseKey.js until the box takes it). (A phone's opens beside its computer's screen: remote.js
  // openComputerUse.)
  useEffect(() => {
    const on = () => { setSettings(null); setPilotOpen(true) }
    const key = (e) => { heardKey(e.detail); if (e.detail?.type === 'down') on() }
    window.addEventListener('bridge-open-screen-pilot', on)
    window.addEventListener('bridge-computer-use-key', key)
    return () => { window.removeEventListener('bridge-open-screen-pilot', on); window.removeEventListener('bridge-computer-use-key', key) }
  }, [])
  // Back from a restart to apply a permission: Settings where it was asked for, to see it's on (the
  // agent you had open comes back by itself).
  // (Back after a restart asked for: where it was asked, Settings' section or Computer Use's box, which
  // opens again by itself once it can be heard.)
  useEffect(() => {
    const r = takeReturn()
    if (r?.section) setSettings(r.section)
    // (With a task said with the key that was waiting: put in the box to start, never started by itself.)
    if (r?.box === 'computer-use') {
      window.__bridgePilotTask = typeof r.task === 'string' && r.task.trim() ? r.task.slice(0, 2000) : null
      const tm = setTimeout(() => window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot')), 800)
      return () => clearTimeout(tm)
    }
    return undefined
  }, [])
  // An early-access link (?early=, with or without a code): About & Updates, at the Update Channel.
  useEffect(() => { if (takeEarlyLink()) setSettings('channel') }, [])
  // Restart to apply, asked for in Settings: the top bar's Restart to apply decides it (with what it
  // means for agents at work), so Settings steps aside for it rather than covering it.
  useEffect(() => {
    const on = () => setSettings(null)
    window.addEventListener('bridge-restart', on)
    return () => window.removeEventListener('bridge-restart', on)
  }, [])
  useEffect(() => {
    const on = (e) => setAddAcct(e.detail || {})
    const onSpace = (e) => setSpaceAccts(e.detail)
    window.addEventListener('bridge-add-account', on)
    window.addEventListener('bridge-space-accounts', onSpace)
    return () => { window.removeEventListener('bridge-add-account', on); window.removeEventListener('bridge-space-accounts', onSpace) }
  }, [])
  useEffect(() => {
    const on = (e) => { if (e.detail?.id) showCardRef.current?.(e.detail.id) }
    window.addEventListener('bridge-open-card', on)
    return () => window.removeEventListener('bridge-open-card', on)
  }, [])
  // Make a routine of a message you sent (its chat, History › Commands, a suggestion).
  useEffect(() => {
    const on = (e) => setRoutineDraft(e.detail || {})
    window.addEventListener('bridge-new-routine', on)
    return () => window.removeEventListener('bridge-new-routine', on)
  }, [])
  // A new agent, its dialog filled in (Insights › Worth Trying: on its own branch).
  useEffect(() => {
    const on = (e) => setNewAgent({ mode: 'project', ...(e.detail || {}) })
    window.addEventListener('bridge-new-agent', on)
    return () => window.removeEventListener('bridge-new-agent', on)
  }, [])
  // A calendar event, with its prep (the floating card's Open prep, Home's Coming Up): Today ›
  // Calendar on its day, with it open.
  const showTodayRef = useRef(null)
  useEffect(() => {
    const on = (e) => { if (e.detail?.date) showTodayRef.current?.('calendar', { date: e.detail.date, event: e.detail.id || null }) }
    window.addEventListener('bridge-open-event', on)
    return () => window.removeEventListener('bridge-open-event', on)
  }, [])
  // Where the window opens: where you were. The app starting (after a restart or an update too), a
  // reload, or this window switched to another of your computers and back opens the place it was
  // left at: each computer keeps its own tabs, layout and phone tab (layout.jsx). Home is never put
  // over that; it's a click away (the sidebar, the phone's first tab). With Home on (as it is unless
  // turned off), it's where the window starts only where there's no place to go back to: a new
  // install, a window with no place of its own yet (another computer shown for the first time), the
  // phone app's very first open, or a place that's gone (a closed agent, a meeting or a file deleted
  // since), which says nothing and shows Home. Nor once you've tapped, clicked or pressed a key here
  // before the page's first answers came, or something was opened meanwhile (an agent, a card, a
  // Today tab: the desktop app's notification, say; Settings or Help): you've picked where you are, or
  // it was picked for you (picked, above). An agent a link names still comes after.
  useEffect(() => {
    const on = (e) => { if (e.isTrusted) picked.current = true }
    window.addEventListener('pointerdown', on, true)
    window.addEventListener('keydown', on, true)
    return () => { window.removeEventListener('pointerdown', on, true); window.removeEventListener('keydown', on, true) }
  }, [])
  useEffect(() => {
    if (homed.current || !fleet || !conf || cloudOnly) return
    homed.current = true
    if (!homeOn || picked.current) return
    const toHome = () => {
      if (wide) { setW((w) => ({ ...w, tabs: w.tabs.includes('view:home') ? w.tabs : ['view:home', ...w.tabs], active: 'view:home', group: 'main' })); set({ max: 'main' }) }
      else { setMtab('home'); setHomeView('home') }
    }
    if (!wide) { if (lastPlace.current.phone == null) toHome(); return }
    const at = lastPlace.current.wide
    if (!at || (!isView(at) && !isRemote(at) && !byId[at])) { toHome(); return }
    // A meeting, a file or a whiteboard it showed: Home instead if it's been deleted since (asked
    // once; and only while it's still what's shown, with nothing picked meanwhile).
    placeGone(at).then((gone) => { if (gone && !picked.current && wsRef.current?.active === at) toHome() })
  }, [fleet, conf]) // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from a notification link (?agent=... or ?card=...): go there once agents have loaded.
  const linked = useRef(false)
  useEffect(() => { if (fleet && !linked.current) { linked.current = true; openFirst() } }, [fleet])

  // then: the tab to show in its place (the strip's next one, as in a browser), when it isn't already
  // on screen; else the first that isn't.
  const closeTab = (id, then = null) => setW((w) => {
    const tabs = w.tabs.filter((t) => t !== id)
    const free = (t) => t !== w.active && t !== w.side
    const next = (cur) => (cur === id ? (tabs.includes(then) && free(then) ? then : tabs.find(free)) || null : cur)
    let active = next(w.active)
    let side = next(w.side)
    if (!active && side) { active = side; side = null }
    return tidyTabs({ ...w, tabs, active, side, split: w.split && !!side })
  })

  const toggleSplit = () => setW((w) => {
    if (w.split) return { ...w, split: false, side: null, group: 'main' }
    const side = w.tabs.find((t) => t !== w.active) || null
    return { ...w, split: true, side, group: 'side' }
  })

  const openInHerdr = !liveView && wide ? undefined : async (id) => {
    const url = id.startsWith('tab:') ? `/tabs/${encodeURIComponent(id.slice(4))}/focus` : `/agents/${encodeURIComponent(id)}/focus`
    try { await api(url, { method: 'POST' }) } catch { /* still switch */ }
    if (!wide) { setMtab('terminals'); return }
    setView('herdr')
  }

  // Today on a computer (its button in the top bar): beside the page, on its overview, or full size
  // where there's no room beside it. L.today: whether it's open, kept with the layout, and L.todayT
  // when it was opened (room.js). Home is full size and starts without it (todayHere: opened there).
  const underToday = W.active === 'view:home' || W.active === 'view:everything' ? 'main' : null
  const openTodayBeside = () => {
    setTodayTab('overview')
    setTodayHere(true)
    set({ today: true, todayT: Date.now(), max: L.max === 'dock' || !room.todayFits ? 'dock' : underToday })
  }
  const closeToday = () => { setTodayHere(false); set({ today: false, max: L.max === 'dock' ? underToday : L.max }) }
  // The phone's Today and Usage (what's left now): their tabs.
  const phoneToday = () => setMtab('today')
  const phoneUsage = () => setMtab('usage')
  const showCard = (id) => {
    picked.current = true
    store.set(`cc-card-${id}`, true)
    setView('command')
    if (!wide) { setTodayTab('overview'); phoneToday() }
    else openTodayBeside()
    setTimeout(() => document.getElementById(`card-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80)
  }
  showCardRef.current = showCard

  // Open a Today tab full size (desktop) or in the phone's Today tab.
  const showToday = (tab, detail) => {
    picked.current = true
    setView('command')
    setTodayTab(tab)
    if (!wide) phoneToday()
    else set({ max: 'dock' })
    if (detail) setTimeout(() => openToday(tab, detail), 60)
  }
  showTodayRef.current = showToday

  // Open an agent (or shell tab) straight into its Files view, optionally at a file.
  const openFiles = (id, filePath) => {
    if (filePath && toStudio(id, filePath)) return // (Word, Excel, PowerPoint)
    if (id.startsWith('tab:')) store.set(`cc-shell-view-${id.slice(4)}`, 'files')
    else {
      try { const v = JSON.parse(localStorage.getItem('cc-agent-views') || '{}'); localStorage.setItem('cc-agent-views', JSON.stringify({ ...v, [id]: 'files' })) } catch { /* private mode */ }
    }
    if (filePath) wishFile(id, filePath)
    openAgent(id)
    setTimeout(() => window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: id, view: 'files', path: filePath } })), 60)
  }
  openFilesRef.current = openFiles
  // A compare launch opens the second agent beside the first.
  // One started from a tab group's menu (New agent in group) goes in that group, while it's there.
  const onLaunched = (out) => {
    const into = newAgent?.group
    setNewAgent(null)
    if (out?.paneId) openAgent(out.paneId, { then: () => { if (into) setW((w) => (w.tabGroups?.[into] ? inGroup(w, out.paneId, into) : w)); if (out.alsoPaneId) openAgentRef.current?.(out.alsoPaneId, { toSide: true }) } })
  }
  // Started from Home: the agent takes Home's tab, as the thread takes the new-thread page in T3.
  const fromHome = (out) => { if (out?.paneId) openAgent(out.paneId, wide ? { replace: 'view:new' } : {}) }
  const openNew = () => openAgent('view:new')
  useEffect(() => { if (!cloudOnly) notSentWaits(fleet?.notSent || 0) }, [fleet?.notSent])
  const queuedFor = (id) => fleet?.queue?.[id] || []
  const deliveredFor = (id) => fleet?.delivered?.[id] || []
  // A plain terminal on the device on screen, for anything you'd type yourself (brew upgrade, a
  // dev server): in a space's folder ("New terminal here"), else your home folder in a space of its
  // own. Its tab opens once the fleet has it.
  const [termFor, setTermFor] = useState(null) // the new terminal's pane, until its tab shows
  // Not in the demo: it has no computer to run a shell on.
  const newTerminal = import.meta.env.MODE === 'demo' ? null : async ({ workspaceId, cwd } = {}) => {
    const ws = workspaceId || (fleet?.workspaces || []).find((w) => w.label === 'Terminals')?.id
    try {
      const out = await api('/agents/launch', { method: 'POST', body: { kind: 'shell', cwd: cwd || '~', label: 'Terminal', ...(ws ? { workspaceId: ws } : { newSpace: 'Terminals' }) } })
      if (out?.paneId) setTermFor(out.paneId)
    } catch (e) { window.alert(e.message) }
  }
  useEffect(() => {
    const t = termFor && (fleet?.tabs || []).find((x) => x.panes.some((p) => p.paneId === termFor))
    if (t) { setTermFor(null); openAgent(`tab:${t.tabId}`) }
  }, [fleet, termFor]) // eslint-disable-line react-hooks/exhaustive-deps

  const mateLaunch = useLaunchMate(openAgent)
  const startChief = async () => {
    try { const r = await api('/chief/launch', { method: 'POST' }); showChat(r.paneId); openAgent(r.paneId) } catch (e) { window.alert(t("Chief of Staff couldn't start: {why}", { why: e.message })) }
  }
  startChiefRef.current = startChief
  // Asked from the one card (src/card/, the menu bar's or a phone's): sent, and its chat opened at it,
  // started first if it isn't running. What couldn't go is back in its message box, or said.
  const askChiefRef = useRef(null)
  askChiefRef.current = async (text) => {
    const all = fleetRef.current?.agents || []
    let pane = (all.find((a) => a.chief && a.thread?.main) || all.find((a) => a.chief))?.paneId
    const running = !!pane
    if (!pane) {
      try { pane = (await api('/chief/launch', { method: 'POST' })).paneId } catch (e) { window.alert(`${t("Chief of Staff couldn't start: {why}", { why: e.message })}\n\n${t('You asked: {text}', { text })}`); return }
    }
    showChat(pane)
    openAgent(pane)
    try { await sendNow(pane, running ? 'prompt' : 'queue', text, undefined, { typed: 'new' }).sent } catch (e) {
      backInBox({ pane, text })
      window.alert(t("Couldn't send it to your Chief of Staff: {why}. It's in its message box.", { why: String(e.message || '').replace(/\.$/, '') }))
    }
  }
  useEffect(() => {
    const on = (e) => { const text = String(e.detail?.text || '').trim(); if (text) askChiefRef.current?.(text) }
    window.addEventListener('bridge-ask-chief', on)
    return () => window.removeEventListener('bridge-ask-chief', on)
  }, [])
  wideRef.current = wide
  const meetings = useMeetings()
  // The computer updated while this page was open: the new one loads by itself when nothing's under
  // way, or a line under the top bar says so with Reload (src/fresh.js).
  const fresh = useFresh({ hold: !!meetings?.rec })
  // On a phone that reached this computer at a relay it moved from: it follows it (src/moved.js).
  useRelayMove()
  // ⌘K, but where something on the page has it for its own (a sheet's Insert link, as in Google
  // Sheets and Excel, or a document's link while you write in it): there the top bar's search opens
  // this. ⌘, likewise, but in a document, where it's subscript.
  useHotkey(useCallback((e) => (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !writingDoc(e) && !e.target?.closest?.('[data-own-keys~="mod+k"]'), []), () => setPalette((p) => !p))
  useHotkey(useCallback((e) => (e.metaKey || e.ctrlKey) && e.key === ',' && !writingDoc(e), []), () => setSettings((v) => (v ? null : 'all')))
  useHotkey(useCallback((e) => (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f', []), () => setHistory((v) => !v))
  // ⌥1 and ⌥2 alone: with ⌘ (or Ctrl) they're a document's Heading 1 and 2, in Studio.
  useHotkey(useCallback((e) => e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'Digit1' || e.code === 'Digit2'), []), (e) => setView(e.code === 'Digit1' ? 'command' : 'herdr'))
  // (Not while something open says Esc is its own, data-esc: Mail's AI Assist, say; and an event
  // open in the calendar, or its menu, closes first: Escape is its, then the panel's.)
  useHotkey(useCallback((e) => e.key === 'Escape' && !e.target.closest?.('.beside:not(.tabbed), .xterm, textarea, input, .quick-open, .tour, .excalidraw, .find-bar') && !document.querySelector('[data-esc], .calv .cal-detail, .calv-menu, .modal, .modal-backdrop, .hd-back, .palette'), []), () => set({ max: null }))

  // The tour: once per device after setup (the phone layout has its own), and again on request.
  // It waits while anything else is open on top, and starts from the beginning after.
  const device = wide ? 'desktop' : 'phone'
  // (The card asking about AI providers at setup, AiConsent.jsx, comes first too.)
  const asking = useSyncExternalStore(consentSetup.subscribe, consentSetup.get)
  const covered = !!(onboarding || settings || newAgent || palette || fileMap || history || asking)
  const ready = !!fleet && !!conf?.setupDone && view === 'command'
  // Not over the chief of staff's own setup card (sign-in, trust): that comes first.
  const chiefSetup = !!fleet?.agents?.some((a) => a.chief && a.setup)
  useEffect(() => {
    // Only when asked for now (Take the tour): a new setup lands on Home, with nothing in the way.
    if (tour || toured[device] || covered || chiefSetup || !ready || cloudOnly || !TOUR_ON_START) return
    const t = setTimeout(() => setTour(true), 1500) // let the chief of staff's tab open first
    return () => clearTimeout(t)
  }, [tour, toured[device], device, covered, chiefSetup, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const takeTour = () => { setSettings(null); setView('command'); setTour(true) }
  const takeTourRef = useRef(null)
  takeTourRef.current = takeTour
  useEffect(() => {
    const on = () => takeTourRef.current?.()
    window.addEventListener('bridge-tour', on)
    return () => window.removeEventListener('bridge-tour', on)
  }, [])
  const endTour = () => { setTour(false); setToured((t) => ({ ...t, [device]: true })) }

  const nextTheme = { system: 'dark', dark: 'light', light: 'system' }[theme]
  // Home and Everything open full size on a computer, as the map does (opening anything from them
  // puts the rest back).
  const openHome = () => { openAgent('view:home'); if (wide) set({ max: 'main' }) }
  const openEverything = () => { openAgent('view:everything'); if (wide) set({ max: 'main' }) }
  const meetingsTab = (tab) => { meetingsAt(tab); openAgent('view:meetings') }
  // Meetings itself (the sidebar's row, ⌘K): its meetings, not Dictations, at the tab it was on.
  const openMeetings = () => { if (store.get('cc-meet-kind', 'meetings') === 'dictations') meetingsAt('meetings'); openAgent('view:meetings') }
  const paletteActions = [
    homeOn && { id: 'a:homeview', label: t('Home'), icon: 'home', keywords: 'needs you waiting answer ready review coming up today next meeting tasks inbox start', run: openHome },
    homeOn && { id: 'a:everything', label: t('Everything'), icon: 'grid', keywords: 'all every item device computer meetings tasks whiteboards agents lanes', run: openEverything },
    homeOn && { id: 'a:edithome', label: t('Edit Home'), icon: 'edit', keywords: 'arrange reorder order move hide show sections layout customize organize home screen wiggle', run: () => { editHome(); openHome() } },
    { id: 'a:home', label: t('New…'), icon: 'plus', keywords: 'new thread start build project agent chat what should we build', run: openNew },
    { id: 'a:new', label: t('New agent with all the options…'), icon: 'bot', keywords: 'launch start claude codex gemini copilot opencode project dialog compare account', run: () => setNewAgent({ mode: 'project' }) },
    { id: 'a:record', label: t('Record a meeting'), icon: 'record', keywords: 'meeting notes transcript record call granola minutes', run: () => meetings?.start().catch(() => openAgent('view:meetings')) },
    { id: 'a:meetings', label: t('Meetings'), icon: 'meeting', keywords: 'meeting notes transcripts summaries', run: openMeetings },
    // Transcribe a file or a folder (meetings/transcribefiles.js): the system's picker, straight
    // from the pick, so the browser lets it open; then how, and the file's line in Meetings.
    !cloudOnly && { id: 'a:transcribe', label: t('Transcribe a file…'), sub: t('In Meetings'), icon: 'upload', keywords: 'transcribe transcription audio video file recording mp3 m4a wav mp4 mov podcast interview lecture voice memo subtitles srt vtt captions whisper macwhisper speakers', run: () => pickToTranscribe() },
    !cloudOnly && canPickFolder() && { id: 'a:transcribe-folder', label: t('Transcribe a folder…'), sub: t('In Meetings'), icon: 'folder', keywords: 'transcribe transcription folder batch many files audio video recordings', run: () => pickToTranscribe({ folder: true }) },
    insightsOn && { id: 'a:insights', label: t('Meeting Insights'), sub: t('In Meetings'), icon: 'trend', keywords: 'meetings stats hours talk time share words week kind', run: () => meetingsTab('insights') },
    insightsOn && { id: 'a:people', label: t('People You Meet'), icon: 'users', keywords: 'people attendees contacts who met meetings together', run: () => meetingsTab('people') },
    { id: 'a:dictations', label: t('Dictations'), sub: t('In Meetings'), icon: 'wave', keywords: 'dictation history voice said typed pasted wispr macwhisper', run: () => openAgent(DICTATIONS) },
    { id: 'a:memory', label: t('Memory'), sub: t('In Meetings and Dictations'), icon: 'book', keywords: 'memory people organizations organisations companies projects products terms names words misheard about me about you persona context meeting memory', run: () => openAgent(MEMORY) },
    !cloudOnly && { id: 'a:to-keep', label: t('To Keep'), sub: t('Notes proposed to Memory, to keep or drop'), icon: 'check', keywords: 'memory keep review proposed notes decisions project memory drop', run: () => openToKeep() },
    // Studio is also where your folders are (Folders until 3.19): found by their words too.
    StudioHome && { id: 'a:studio', label: t('Studio'), sub: t('Every file on your computers'), icon: 'layers', keywords: 'studio document word docx sheet excel xlsx spreadsheet deck slides powerpoint pptx pdf page html artifact markdown design pack folders files finder explorer browse desktop documents downloads home drive disk icloud onedrive dropbox quick look get info', run: () => openAgent('view:studio') },
    !cloudOnly && { id: 'a:filemap', label: t('Manage AI File Map'), sub: t('Choose local folders to index for search'), icon: 'map', keywords: 'ai file map index folders onedrive dropbox icloud google drive desktop documents search local files', run: () => setFileMap(true) },
    toolsOn && { id: 'a:tools', label: t('Tools'), sub: t('PDFs, pictures and text, and jobs for Chief of Staff'), icon: 'toolbox', keywords: 'tools toolbox utilities pdf picture image photo text convert compress merge split ocr translate', run: () => openAgent('view:tools') },
    StudioHome && { id: 'a:boards', label: t('Whiteboards'), sub: t('In Studio'), icon: 'shapes', keywords: 'whiteboard board excalidraw draw sketch diagram flowchart architecture sequence org chart mermaid drawio canvas', run: () => openAgent('view:whiteboards') },
    { id: 'a:map', label: t('Agent Map'), icon: 'grid', keywords: 'what is running where devices computers machines all agents overview cloud subagents', run: openMap },
    // On a phone, every agent's terminal, live (a computer has the Herdr view, or each agent's own).
    !wide && !cloudOnly && { id: 'a:terminals', label: t('Terminals'), sub: t('Every agent\'s terminal, live'), icon: 'terminal', keywords: 'terminal terminals shell panes herdr live console', run: () => setMtab('terminals') },
    // Insights: every session with your coding agents, your week and a picture of it to share.
    !cloudOnly && { id: 'a:coding-insights', label: t('Insights'), sub: t('What your agents got done, your meetings and usage'), icon: 'sparkle', keywords: 'insights sessions hours projects week weekly recap share card claude code codex cursor coding agents time spent', run: () => openAgent('view:insights') },
    // Open Models: the open models this computer can run, downloaded and to download.
    !cloudOnly && { id: 'a:open-models', label: t('Open Models'), sub: t('Models that run on this computer, free and offline'), icon: 'cube', keywords: 'open models local model offline private hugging face download gemma llama gpt-oss phi granite nemotron gguf llama.cpp ollama lm studio run on this computer', run: () => openModels() },
    !cloudOnly && { id: 'a:issues', label: t('Issues'), icon: 'issue', keywords: 'github issues pull requests pr checks ci review comments merge fix the checks', run: openIssues },
    // Focus (src/focusmode.js): one switch, the same on this computer and your phones.
    focusMode.known && { id: 'a:focus', label: focusMode.on ? t('Turn Off Focus') : t('Turn On Focus'), sub: focusMode.on ? t('Everything shows again') : t('Only what needs you and a meeting on now'), icon: 'focus', keywords: 'focus quiet calm do not disturb dnd distraction busy simple fewer hide less only needs you', run: () => focusMode.set(!focusMode.on, 'palette').catch((e) => window.alert(t("Couldn't change Focus: {why}", { why: e.message }))) },
    { id: 'a:needs', label: t('Needs You'), icon: 'bell', keywords: 'inbox waiting approve allow permission questions answer review finished failed devices', run: () => setInbox({}) },
    { id: 'a:history', label: t('Search history and closed agents…'), icon: 'clock', keywords: 'search find transcript conversation closed archived resume old past', run: () => setHistory(true) },
    { id: 'a:cloud', label: t('New cloud agent…'), icon: 'cloud', keywords: 'cursor copilot jules claude managed remote github repo pull request', run: () => setNewAgent({ mode: 'cloud' }) },
    { id: 'a:chat', label: t('New chat…'), icon: 'chat', keywords: 'plain vanilla talk ask claude codex gemini assistant', run: () => setNewAgent({ mode: 'chat' }) },
    !cloudOnly && newTerminal && { id: 'a:terminal', label: t('New terminal'), icon: 'terminal', keywords: 'shell command line console bash zsh brew npm run type commands', run: () => newTerminal() },
    { id: 'a:settings', label: t('Settings…'), icon: 'settings', hint: '⌘,', keywords: 'preferences name default agent model location runtime', run: () => setSettings('all') },
    { id: 'a:providers', label: t('Model Providers'), icon: 'layers', keywords: 'api key openai anthropic gemini openrouter bedrock vertex ollama lm studio', run: () => setSettings('providers') },
    { id: 'a:accounts', label: t('Accounts…'), icon: 'users', keywords: 'account switch work personal sign in login claude codex auto', run: () => setSettings('accounts') },
    { id: 'a:add-account', label: t('Add another account…'), icon: 'plus', keywords: 'account second work personal sign in login claude codex both two', run: () => setAddAcct({}) },
    { id: 'a:mcp', label: t('MCP Servers'), icon: 'tool', keywords: 'tools mcp github playwright', run: () => setSettings('mcp') },
    // Pass It (Settings › Devices & Access › Pass It): what you copied, to one of your devices.
    !cloudOnly && { id: 'a:passit', label: t('Pass It'), sub: t('Copy on one of your devices, paste on another'), icon: 'send', keywords: 'pass it send to phone iphone android computer mac windows linux clipboard copy paste universal clipboard link picture photo file another device what i copied', run: () => setSettings('passit') },
    bots.on && { id: 'a:bots', label: t('Bots'), sub: t('Connections, bots and sessions'), icon: 'bot', keywords: 'bot bots slack discord teams sessions threads connections chief specialists', run: () => openAgent(botsView('bots')) },
    bots.on && { id: 'a:new-bot', label: t('New bot'), sub: t('Say what it\'s for: AI Assist proposes the rest'), icon: 'bot', keywords: 'bot bots slack discord teams answer questions people colleagues front desk assistant', run: () => openAgent(botView('new')) },
    { id: 'a:config', label: t('Edit config file'), icon: 'braces', keywords: 'json config.json settings', run: () => setSettings('config') },
    // The chief of staff's one place in ⌘K (its Main thread isn't listed again among the agents).
    { id: 'a:mate', label: t('Chief of Staff'), sub: t('Hands work to the right agent'), status: standing(mate), icon: 'helm', keywords: 'chief staff dispatch route go to open start', run: () => (mate ? openAgent(mate.paneId) : mateLaunch.launch()) },
    wide && liveView && { id: 'a:view', label: view === 'herdr' ? t('Switch to Bridge view') : t('Switch to Herdr view'), icon: 'layers', hint: view === 'herdr' ? 'Alt 1' : 'Alt 2', run: () => setView(view === 'herdr' ? 'command' : 'herdr') },
    wide && { id: 'a:rail', label: railOpen ? t('Collapse sidebar') : t('Expand sidebar'), icon: 'panel-left', run: toggleRail },
    wide && { id: 'a:today', label: t('Today'), icon: 'today', keywords: 'day schedule inbox brief routines ideas quota usage weather panel', run: () => { picked.current = true; setView('command'); openTodayBeside() } },
    { id: 'a:appearance', label: t('Appearance…'), icon: 'palette', keywords: 'theme color colour dark light mode font text size density compact sidebar slack', run: () => setSettings('appearance') },
    wide && { id: 'a:topbar', label: t("Choose what's in the top bar…"), icon: 'pin', keywords: 'pin unpin top bar status menu weather temperature clock time usage update restart setup sounds', run: () => setSettings('topbar') },
    { id: 'a:theme', label: nextTheme === 'dark' ? t('Color mode: switch to dark') : nextTheme === 'light' ? t('Color mode: switch to light') : t('Color mode: switch to system'), icon: theme === 'dark' ? 'sun' : 'moon', keywords: 'dark light mode', run: () => setTheme(nextTheme) },
    { id: 'a:ideas', label: t('Add an idea'), icon: 'bulb', keywords: 'backlog todo', run: () => { showCard('bulb'); setTimeout(() => document.querySelector('.idea-add input')?.focus(), 250) } },
    conf?.calendar !== false && { id: 'a:cal', label: t('Open calendar'), icon: 'calendar', keywords: 'week month year schedule meetings', run: () => showToday('calendar') },
    conf?.mail && { id: 'a:mail', label: t('Open mail'), icon: 'mail', keywords: 'inbox email outlook needs you', run: () => showToday('mail') },
    conf?.mail && { id: 'a:triage', label: t('Triage my inbox with an agent'), icon: 'sparkle', keywords: 'mail email', run: async () => { try { const o = await api('/mail/triage', { method: 'POST' }); if (o.paneId) openAgent(o.paneId) } catch { showToday('mail') } } },
    // Mail's keys, taught here: each action with its key beside it. Mail is only where it can be read.
    wide && conf?.mail && { id: 'a:mail-done', label: t('Mail: Done'), icon: 'check', hint: 'E', keywords: 'mail email archive done finished mark inbox zero clear', run: () => { showToday('mail'); mailDo('done') } },
    wide && conf?.mail && { id: 'a:mail-later', label: t('Mail: Remind me…'), icon: 'clock', hint: 'H', keywords: 'mail email snooze later remind reminder set aside nobody answers follow up', run: () => { showToday('mail'); mailDo('later') } },
    wide && conf?.mail && { id: 'a:mail-reply', label: t('Mail: Draft a reply'), icon: 'wand', hint: 'R', keywords: 'mail email reply draft answer write respond voice tone schedule free times ai assist', run: () => { showToday('mail'); mailDo('reply') } },
    wide && conf?.mail && { id: 'a:mail-keys', label: t('Mail: every key'), icon: 'keyboard', hint: '?', keywords: 'mail email keys keyboard shortcuts hotkeys j k next previous', run: () => { showToday('mail'); mailDo('keys') } },
    { id: 'a:markets', label: t('Markets & news'), icon: 'trend', keywords: 'fed rates treasury mortgage stocks headlines tech', run: () => showToday('markets') },
    { id: 'a:routines', label: t('Show routines'), icon: 'repeat', run: () => showCard('repeat') },
    routinesOn && { id: 'a:new-routine', label: t('New routine…'), icon: 'repeat', keywords: 'schedule scheduled recurring repeat every day weekday week cron automation task later', run: () => setRoutineDraft({}) },
    // What's left now: Today's card, or a phone's own Usage. The history is in Insights.
    { id: 'a:usage', label: t('Show usage'), icon: 'gauge', keywords: 'quota tokens cost', run: () => (wide ? showCard('gauge') : phoneUsage()) },
    { id: 'a:stats', label: t('Usage stats and history'), icon: 'gauge', keywords: 'stats heatmap tokens cost models projects', run: () => openInsights('usage') },
    // (This computer's box; from a phone, beside its computer's screen in Remote Screen. Where the
    // screen can't be used, the box says why.)
    !cloudOnly && { id: 'a:screen-pilot', label: t('Computer Use'), sub: t('A model of yours uses the screen for a task'), icon: 'pointer', keywords: 'computer use control my computer use my screen screen agent operator automate click type do it for me drive dry run voice steer @screen screen pilot', run: () => openComputerUse(hereName) },
    { id: 'a:tour', label: t('Take the tour'), icon: 'sparkle', keywords: 'help guide walkthrough intro getting started how', run: takeTour },
    { id: 'a:help', label: t('Help'), sub: t('Bridge AI\'s manual'), icon: 'help', keywords: 'help manual how do i where is guide docs documentation question faq shortcut keyboard setting explain', run: () => setManual({}) },
  ].filter(Boolean)
  // The phone's Cloud agents: only what it has.
  const actions = cloudOnly ? [
    ...paletteActions.filter((a) => ['a:cloud', 'a:history'].includes(a.id)),
    { id: 'a:settings', label: t('Cloud agent keys…'), icon: 'settings', keywords: 'settings key cursor copilot jules claude', run: () => setSettings('cloud') },
    ...paletteActions.filter((a) => ['a:appearance', 'a:theme', 'a:help'].includes(a.id)),
  ] : paletteActions
  const closeSettings = () => { setSettings(null); if (cloudOnly) refetch('/cloud') }
  // The agent on screen, whose message box dictation fills when nothing else has the focus.
  const onScreen = () => {
    const id = wide ? W.active : mtab === 'mate' ? mateShown?.paneId : mtab === 'agents' ? mobileAgent : null
    return id && byId[id] && !byId[id].view && !byId[id].shellTab ? id : null
  }
  // ...and which device it's on, for the dictation window's "the agent I looked at last": another
  // device's in a tab by this computer's id for it (none: this one), this window's own by the device
  // it shows.
  const shownA = byId[onScreen()] || null
  const looking = !shownA ? null : shownA.remote ? { machine: shownA.remote.machine, pane: shownA.remote.pane, name: shownA.title } : { machine: machineId, pane: shownA.paneId, name: agentName(shownA) }
  // The main Chief of Staff, which Talk talks to: its card's name opens it.
  const talkChief = ((fleet?.agents || []).find((a) => a.chief && a.thread?.main) || (fleet?.agents || []).find((a) => a.chief))?.paneId || null
  useEffect(() => { setTalkChief(talkChief) }, [talkChief])
  const overlays = (
    <>
      {!cloudOnly && <Dictation conf={conf?.dictation} onScreen={onScreen} looking={looking} agentAt={(id) => agentIn(fleetRef.current, id)} list />}
      {/* Talk to Chief of Staff (voice/Talk.jsx): its key anywhere here, and its card over whatever's on screen. */}
      {!cloudOnly && <TalkKeys conf={conf?.talk} />}
      {!cloudOnly && <ErrorBoundary name="Talk"><TalkCard phone={!wide} keys={conf?.talk} sends={fleet?.talkSends} elsewhere={fleet?.listening} at={fleet?.listeningAt} call={fleet?.onCall} by={fleet?.listeningBy} talking={fleet?.talking} meeting={!!meetings?.rec} onOpenChief={talkChief ? () => openAgent(talkChief) : null} /></ErrorBoundary>}
      {screenOf && <ErrorBoundary name="Remote screen" resetKey={screenOf.machine}><ScreenView key={screenOf.machine || 'here'} machine={screenOf.machine} name={screenOf.name} pilot={screenOf.pilot} onClose={() => setScreenOf(null)} /></ErrorBoundary>}
      {pilotOpen && <ErrorBoundary name="Computer Use"><ScreenPilot standalone aside={!!settings} phone={!wide} name={hereName} onClose={() => setPilotOpen(false)} /></ErrorBoundary>}
      {palette && <Palette fleet={fleet} activeId={wide ? W.active : mobileAgent} screenId={wide ? W.active : mtab === 'meetings' ? mobileMeeting || 'view:meetings' : mtab === 'mate' ? mateShown?.paneId : mtab === 'agents' ? mobileAgent : null} onClose={() => setPalette(false)} onOpen={openAgent} onOpenOn={openOn} onOpenFile={openFiles} actions={actions} initial={typeof palette === 'string' ? palette : ''} />}
      {fileMap && <FileMapPanel onClose={() => setFileMap(false)} />}
      {settings && !phoneTabs && <Settings section={settings} onClose={closeSettings} onOpenAgent={openAgent} />}
      {manual && !phoneTabs && <Manual at={manual.at} ask={manual.q} onClose={() => setManual(null)} />}
      {(fleet?.agents || []).filter((a) => a.chief && a.setup).map((a) => <FirstRunAnswers key={a.paneId} agent={a} />)}
      <SettleHost />
      {fleet && !cloudOnly && <PinsSaid panes={(W.pinned || []).filter((id) => byId[id] && !byId[id].remote && !byId[id].view)} />}
      <CallPrompt />
      {/* A feature's first use without what it needs: the Permissions panel at its rows (askPermissions). */}
      {permAsk && <ErrorBoundary name="Permissions"><PermissionsSheet ask={permAsk} onClose={() => setPermAsk(null)} /></ErrorBoundary>}
      <Quiet name="Model loading"><ModelLoading /></Quiet>
      {/* Your OK before what you send goes on to an AI provider (AiConsent.jsx): asked of a phone
          by your computer, by the demo and by Cloud Agents, which sends from this phone, once at
          setup and, for a provider not allowed then, by a line by the message box at its first use. */}
      <Quiet name="AI provider consent"><AiConsent local={cloudOnly} demo={import.meta.env.MODE === 'demo'} /></Quiet>
      {/* What only you can do, asked for in a browser tab beside the app: Open in Bridge AI. */}
      {!cloudOnly && <Quiet name="Open in Bridge AI"><OpenInApp /></Quiet>}
      {!cloudOnly && <Quiet name="Terminal code"><TerminalCode /></Quiet>}
      {/* (Tools' first: what it doesn't take, audio and video, is Transcribe's.) */}
      {toolsOn && <ToolHost />}
      {/* (Calculate and Convert needs none of the computer's tools: with Tools off, or no computer, too.) */}
      <CalcHost />
      {!cloudOnly && <TranscribeHost />}
      {canShare && !cloudOnly && <Quiet name="Shared from another app"><SharedFromApps /></Quiet>}
      {!cloudOnly && <Quiet name="Crash notice"><CrashNotice /></Quiet>}
      {!cloudOnly && conf?.setupDone && !onboarding && <Quiet name="Stats notice"><StatsNotice /></Quiet>}
      {inbox && !cloudOnly && !phoneTabs && <NeedsYouPanel data={ny.data} refresh={ny.refresh} failed={ny.failed} heard={ny.at} phone={!wide} focus={inbox.focus} onClose={() => setInbox(null)} onOpen={openItem} />}
      {/* Setup ends on Home (Today, with what to do next), whatever you came for; on New only when you
          set up an agent in it, to start work with it. (With Home turned off, New.) */}
      {onboarding && <Onboarding onDone={(pane, { agent = false, to = null } = {}) => { setOnboarding(false); confPoll.refresh(); if (to) to(); else if (agent || !homeOn) openAgent('view:new'); else openHome() }} />}
      {newAgent && <NewAgent fleet={fleet} initial={newAgent} onClose={() => setNewAgent(null)} onLaunched={onLaunched} onCloudSettings={() => { setNewAgent(null); setSettings('cloud') }} />}
      {history && !phoneTabs && <History onClose={() => setHistory(false)} onOpenOn={openOn} commands={routinesOn} />}
      {routineDraft && routinesOn && <RoutineDialog initial={routineDraft} onClose={() => setRoutineDraft(null)} onShow={() => { setHistory(false); showCard('repeat') }} />}
      {spaceAccts && <SpaceAccounts {...spaceAccts} fleet={fleet} onClose={() => setSpaceAccts(null)} />}
      <SignInHost />
      {addAcct && <AddAccount initial={addAcct} onClose={() => setAddAcct(null)}
        onStart={(kind, account) => { setAddAcct(null); setSettings(null); if (!newAgent) setNewAgent({ mode: 'project', kind, account }) }} />}
      {tour && !covered && <Tour key={device} phone={!wide} first={!agents.some((a) => !a.chief)} actionLabel={agents.some((a) => !a.chief) ? t('Start an agent') : t('Start your first agent')}
        onClose={endTour} onAction={() => { endTour(); setNewAgent({ mode: 'project' }) }} />}
    </>
  )

  // railBtn: the sidebar's collapse and expand, at the top left on a wide screen. On a phone the bar
  // keeps to Bridge AI's icon, which says how many need you and a recording's time and opens the one card
  // (src/card/), the computer it shows, search and Settings. Usage, the
  // next meeting and the weather are in the Today tab (the phone shows the time itself); setup, a
  // restart to apply and an update are a line under the bar (TopNotes). An update you haven't looked
  // at yet puts a dot on Settings, which then opens at About & Updates.
  const setDot = !wide && !cloudOnly && upNote.dot && !focusMode.on
  const [folded, setFolded] = useState('') // the pinned news chips out of the bar for want of room: 'setup,update'
  const fitBar = useFit(setFolded)
  const foldedList = folded ? folded.split(',') : []
  // Any agent at work, here or on your other computers: the dot on a phone's Bridge AI icon.
  const atWork = !wide && (agents.some((a) => a.kind !== 'shell' && (standing(a) === 'working' || a.subagents?.running)) || (macs?.machines || []).some((m) => m.state === 'linked' && m.online && !m.notLetIn && m.agents?.some?.((a) => a.status === 'working')))
  const pins = usePins() // what's in the desktop's bar besides its three places (src/pins.js)
  const topbarFor = (railBtn = null) => (
    <>
    <header className="topbar" ref={wide ? fitBar : null}>
      <div className="top-left">
      {/* On a phone, Bridge AI's icon opens the one card (src/card/): what needs you, the recording with
          its Stop, Focus and the rest, which were a button each in this bar. */}
      {!wide && !cloudOnly ? <Quiet name="The card"><PhoneButton fleet={fleet} needs={needN} working={atWork} quota={quota.data} primary={primary} onNeeds={() => setInbox({})} onAgents={() => setMtab('agents')} /></Quiet>
        : <img className="mark" src={`${import.meta.env.BASE_URL}mark.svg`} alt="Bridge AI" width="24" height="24" />}
      {railBtn}
      {wide && <BackForward />}
      {!cloudOnly && <Quiet name="Devices menu"><MachineMenu phone={!wide} /></Quiet>}
      {wide && liveView && (
        <nav className="view-tabs" role="tablist" aria-label={t('View')}>
          <button role="tab" aria-selected={view === 'command'} className={view === 'command' ? 'on' : ''} onClick={() => setView('command')} title="Alt+1" aria-label="Bridge">
            <Icon name="helm" size={14} /><span className="vt-word">Bridge</span>
          </button>
          <button role="tab" aria-selected={view === 'herdr'} className={view === 'herdr' ? 'on' : ''} onClick={() => setView('herdr')} title="Alt+2" aria-label="Herdr">
            <Icon name="layers" size={14} /><span className="vt-word">Herdr</span>
          </button>
        </nav>
      )}
      </div>
      <button className="search-btn" data-tour="search" onClick={() => setPalette(true)} aria-label={t('Search and commands')} title={t('Search and commands (⌘K)')}>
        <Icon name="search" size={wide ? 15 : 18} /> <span className="s-long">{t('Search agents, meetings and files')}</span><span className="s-short">{t('Search')}</span> <kbd className="hide-touch">⌘K</kbd>
      </button>
      <div className="top-right">
        {(wide || cloudOnly) && <Quiet name="Recording"><RecordingPill /></Quiet>}
        {/* Talk to Chief of Staff, from anywhere (voice/Talk.jsx): held, it listens. */}
        {!cloudOnly && wide && <TalkButton keys={conf?.talk || null} />}
        {/* What needs you opens Home when it's on, so the chip waits for the settings that say:
            clicked before they were in (just after a reload), it opened the inbox instead. */}
        {cloudOnly
          ? needsYou.length > 0 && (
            <button className="needs-chip" onClick={() => openAgent(needsYou[0].paneId)} aria-label={needsYou.length === 1 ? t('{n} needs you', { n: needsYou.length }) : t('{n} need you', { n: needsYou.length })}>
              <StatusDot status="blocked" size={8} /> {needsYou.length}<span className="needs-word"> {needsYou.length === 1 ? t('needs you') : t('need you')}</span>
            </button>
          )
          : wide && conf && <NeedsYouChip count={needN} counted={counted} review={toReview} open={!!inbox} onClick={() => (homeOn ? openHome() : setInbox(inbox ? null : {}))} />}
        {!cloudOnly && wide && (
          <>
            <Quiet name="Today"><TodayButton open={view === 'command' && todayShown} onClick={() => { if (view === 'command' && todayShown) closeToday(); else { picked.current = true; setView('command'); openTodayBeside() } }} recording={meetings?.rec?.title || null} nowOnly={focusMode.on} /></Quiet>
            {/* What's pinned: in the bar while there's room, and in the Status menu always. The news
                (data-fold) is counted on the Status button while it has no room. With Focus on, none
                of it: it waits in Status, uncounted (src/focusmode.js). */}
            {!focusMode.on && <div className="top-extras">
              {pins.update && <div className="top-x x-fresh" data-fold="fresh"><Quiet name="Updated"><FreshChip fresh={fresh} /></Quiet></div>}
              {pins.setup && <div className="top-x x-setup" data-fold="setup"><Quiet name="Setting up"><SetupChip /></Quiet></div>}
              {pins.update && <div className="top-x x-update" data-fold="update">{(update.data?.available || update.data?.relaunchFailed || (update.data?.held && upNote.line)) && <Quiet name="Update"><UpdateChip u={update.data} onDetails={() => setSettings('about')} onDone={upNote.hide} onRelaunchDismiss={() => updates.refresh()} /></Quiet>}</div>}
              {pins.restart && <div className="top-x x-restart" data-fold="restart"><Quiet name="Restart"><RestartChip fleet={fleet} runtime={conf?.runtime?.name} keep={!!conf?.runtime?.keep} /></Quiet></div>}
              {pins.usage && <div className="top-x x-usage"><Quiet name="Usage"><UsageChip quota={quota.data} primary={primary} onPrimary={setPrimary} onUsage={() => showCard('gauge')} onAddAccount={(kind) => setAddAcct({ kind })} /></Quiet></div>}
              {pins.weather && <div className="top-x x-weather"><Quiet name="Weather"><WeatherChip onClick={() => showCard('sun')} /></Quiet></div>}
              {pins.clock && <div className="top-x x-clock"><Quiet name="Clock"><ClockChip /></Quiet></div>}
              {pins.sounds && <div className="top-x x-sounds"><Quiet name="Sounds"><SoundButton conf={conf} /></Quiet></div>}
            </div>}
            {(pins.focus || focusMode.on) && <Quiet name="Focus"><FocusButton /></Quiet>}
            <Quiet name="Status"><StatusMenu quota={quota.data} primary={primary} onPrimary={setPrimary} update={update.data} upNote={upNote} fresh={fresh} fleet={fleet} conf={conf} folded={focusMode.on ? 0 : foldedList.length} restartFolded={focusMode.on || !pins.restart || foldedList.includes('restart')}
              recording={meetings?.rec?.title || null} onUsage={() => showCard('gauge')} onAddAccount={(kind) => setAddAcct({ kind })} onWeather={() => showCard('sun')} onCalendar={() => showCard('calendar')} onUpdateDetails={() => setSettings('about')} onRelaunchDismiss={() => updates.refresh()} onPins={() => setSettings('topbar')} /></Quiet>
          </>
        )}
        {toStart && <button className="win-btn" onClick={toStart} aria-label={t('Your computer')} title={t('Back to the start: pair or open a computer')}><Icon name="laptop" size={wide ? 15 : 18} /></button>}
        {!cloudOnly && !wide && <PhoneTalkButton />}
        <button className="win-btn settings-btn" data-tour="settings" onClick={() => { if (setDot) { upNote.seen(); setSettings('about') } else setSettings('all') }} aria-label={t('Settings')}
          title={setDot ? t('Bridge AI {latest} is available (you have {current})', { latest: update.data.latest, current: update.data.current }) : t('Settings (⌘,)')}>
          <Icon name="settings" size={wide ? 15 : 18} />
          {setDot && <span className="top-dot" aria-hidden="true" />}
        </button>
      </div>
    </header>
    {!wide && !cloudOnly && !focusMode.on && <TopNotes update={update.data} onUpdate={() => setSettings('about')} onRelaunchDismiss={() => updates.refresh()} fleet={fleet} conf={conf} fresh={fresh} app={appTooOld} />}
    </>
  )
  const topbar = topbarFor()

  // Home, Meetings or a meeting, in a tab.
  const homeProps = {
    phone: !wide, calendar: !!conf?.calendar, fleet,
    onView: (id) => openAgent(id), onMeetingsTab: meetingsTab, onLaunched: fromHome, onMoreAgent: (init) => setNewAgent(init),
    onOpen: openItem,
    // A meeting, a whiteboard or a Chief of Staff that isn't running, on another computer: that
    // computer's own page, at it, saying this window switched (with Back to this one, which opens
    // what you had here).
    onOpenMeeting: (it) => (shownHere(it.machine) ? openAgent(`view:meeting:${it.meeting.id}`) : goMachine(it.machine, { agent: `view:meeting:${it.meeting.id}`, back: it.meeting.title || true })),
    onOpenBoard: (it) => (shownHere(it.machine) ? openAgent(`${BOARD}${it.board.id}`) : goMachine(it.machine, { agent: `${BOARD}${it.board.id}`, back: it.board.title || true })),
    onOpenChief: (it) => (shownHere(it.machine) ? window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief' } }))
      : it.chief ? openOn(it.machine, it.chief, { device: it.device, title: t('Chief of Staff') }) : goMachine(it.machine, { agent: 'chief', back: t('Chief of Staff') })),
    onCalendar: () => showCard('calendar'),
  }
  // Home off says how to turn it on, once the settings say it's off (until they're in, nothing).
  const viewFor = (id, { onBack } = {}) => (
    <ErrorBoundary key={id} name="This view" resetKey={id}>
      {(id === 'view:home' || id === 'view:everything') && !homeOn ? <section className="pane view-pane" data-area={viewArea(id)}>{conf && <TrialOff name={t('Home')} icon="home" setting="home" />}</section>
        : id === 'view:home' ? <section className="pane view-pane" data-area={viewArea(id)}><NeedsHome {...homeProps} onEverything={openEverything} /></section>
        : id === 'view:everything' ? <section className="pane view-pane" data-area={viewArea(id)}><Everything {...homeProps} onOpenAgent={(x) => openOn(x.machine, x.a.paneId, { device: x.device, title: x.a.name || x.a.title, kind: x.a.kind })} onBack={wide ? null : () => setHomeView('home')} /></section>
        : id === 'view:new' ? <Home fleet={fleet} onLaunched={fromHome} onMore={(init) => setNewAgent(init)} />
        : id === 'view:map' ? <section className="pane view-pane" data-area={viewArea(id)}><AgentMap phone={!wide} onOpen={(d, a) => openOn(d.id, a.paneId, { device: d.name, title: a.name || a.title, kind: a.kind })}
          controls={wide ? { maximized: !!L.max, onMaximize: () => set({ max: L.max ? null : 'main' }) } : null} /></section>
        : id === 'view:issues' ? <section className="pane view-pane" data-area={viewArea(id)}><IssuesView phone={!wide} onOpenAgent={(p) => openAgent(p)} /></section>
        : id === 'view:insights' ? <section className="pane view-pane" data-area={viewArea(id)}><InsightsPage phone={!wide} /></section>
        : id === 'view:models' ? <section className="pane view-pane" data-area={viewArea(id)}><OpenModels phone={!wide} onOpenAgent={(p) => openAgent(p)} onNewAgent={(init) => setNewAgent(init)} /></section>
        : id === 'view:meetings' ? <section className="pane view-pane" data-area={viewArea(id)}><MeetingsHome onOpen={(mid) => openAgent(`view:meeting:${mid}`, wide ? { replace: 'view:meetings' } : {})} /></section>
        : id === 'view:tools' ? <section className="pane view-pane" data-area={viewArea(id)}>{toolsOn ? <Suspense fallback={null}><ToolsPage phone={!wide} /></Suspense> : conf && <TrialOff name={t('Tools')} icon="toolbox" setting="features" />}</section>
        : id === 'view:studio' && StudioHome ? <section className="pane view-pane" data-area={viewArea(id)}><StudioHome onOpen={(f) => openAgent(studioId(f), wide ? { replace: 'view:studio' } : {})} /></section>
        : id.startsWith(STUDIO) && popped.has(id) ? poppedPane(id, studioOf(id).path.split('/').pop())
        : id.startsWith(STUDIO) && StudioPage ? <section className="pane view-pane" data-area={viewArea(id)}><StudioPage {...studioOf(id)} onBack={!wide && studioFrom?.id === id ? () => { phoneBackward(); setMtab(studioFrom.tab); showIn('studio', null); setStudioFrom(null) } : () => openAgent('view:studio', { replace: id })}
            backLabel={!wide && studioFrom?.id === id ? t('Back') : t('Back to Studio')} onOpen={(f, o) => openAgent(studioId(f), o?.replace ? { replace: id } : {})} /></section>
        : id.startsWith(BOTS_VIEW) ? <section className="pane view-pane" data-area={viewArea(id)}>{bots.on ? <BotsHome tab={id.slice(BOTS_VIEW.length)} phone={!wide} onTab={(x) => openAgent(botsView(x), wide ? { replace: id } : {})} /> : conf && <TrialOff name={t('Bots')} setting="bots-on" />}</section>
        : id.startsWith(SESSION_VIEW) ? <section className="pane view-pane" data-area={viewArea(id)}>{bots.on ? <SessionView key={id} sid={id.slice(SESSION_VIEW.length)} phone={!wide} fleet={fleet} /> : conf && <TrialOff name={t('Bots')} setting="bots-on" />}</section>
        : id.startsWith(BOT_VIEW) ? <section className="pane view-pane" data-area={viewArea(id)}>{bots.on ? <BotPage id={id.slice(BOT_VIEW.length)} phone={!wide} onOpen={(bid, o) => openAgent(botView(bid), o?.replace ? { replace: id } : {})} onTab={(x) => openAgent(botsView(x), wide ? { replace: id } : {})} onGone={() => { if (wide) closeTab(id); else { phoneBackward(); showIn('bots', botsView('bots')) } }} /> : conf && <TrialOff name={t('Bots')} setting="bots-on" />}</section>
        : <section className="pane view-pane" data-area={viewArea(id)}><MeetingPage id={id.slice(13)} onBack={onBack || (() => openAgent('view:meetings', { replace: id }))} /></section>}
    </ErrorBoundary>
  )

  // ---------- Back and Forward (src/backForward.js) ----------
  // On a computer's layout, once the window has what it shows (its agents and settings). What's on
  // screen is a place: Herdr's view, a section of Settings, Today or the Agents board full size, or
  // the tab in front (and the one beside it), full size or not, with where it is inside itself (an
  // agent's Chat or Terminal, Meetings' Memory or Dictations, the folder or list Studio's home shows).
  const navReady = useRef(false)
  if (fleet && conf) navReady.current = true
  const navOn = wide && !cloudOnly && navReady.current
  usePlaces(navOn)
  // rough: before the view has said where it is (its code on its way): what it says next is the same step.
  const saidIn = W.active ? placeOf(W.active) : null
  const navPlace = !navOn ? null : view === 'herdr' ? { herdr: true }
    : settings ? (placeOf('settings') ? { settings: placeOf('settings') } : { settings, rough: true })
      : L.max === 'dock' ? { max: 'dock', today: todayTab }
        : L.max === 'board' ? { max: 'board' }
          : { tab: W.active || null, side: W.split && W.side && W.side !== W.active ? W.side : null, max: L.max || null, inner: saidIn ?? null, ...(saidIn === undefined ? { rough: true } : {}) }
  const navKey = navPlace ? JSON.stringify(navPlace) : ''
  const byIdRef = useRef(byId)
  byIdRef.current = byId
  const tabOpen = (id) => wsRef.current.tabs.includes(id)
  // Where a view or an agent was inside itself: there again as it shows (an agent's Chat or
  // Terminal kept as the tab keeps it; Meetings' tab and Studio's folder told to the view).
  const showInner = (id, v) => {
    if (v == null) return
    if (id === 'view:meetings') { meetingsAt(v); return }
    if (isView(id) || isRemote(id) || id.startsWith('tab:')) { showPlaceIn(id, v); return }
    try { localStorage.setItem('cc-agent-views', JSON.stringify({ ...JSON.parse(localStorage.getItem('cc-agent-views') || '{}'), [id]: v })) } catch { /* private mode */ }
    setTimeout(() => window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId: id, view: v } })), 60)
  }
  const showPlace = (pl) => {
    if (pl.herdr) { setSettings(null); setView('herdr'); return }
    setView('command')
    if (pl.settings) { window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: pl.settings } })); return }
    setSettings(null)
    if (pl.max === 'dock') { if (pl.today) setTodayTab(pl.today); set({ max: 'dock' }); return }
    if (pl.max === 'board') { set({ max: 'board', boardMin: false }); return }
    set({ max: pl.max || null })
    if (!pl.tab) return
    // Its tab, or the one that took its place since (a meeting in Meetings' tab), which it takes back.
    const slot = slotOf(pl.tab, tabOpen)
    if (!slot) return
    if (slot !== pl.tab) replacedWith(slot, pl.tab)
    showInner(pl.tab, pl.inner)
    setW((w) => {
      const tabs = w.tabs.map((x) => (x === slot ? pl.tab : x))
      const side = pl.side && pl.side !== pl.tab && tabs.includes(pl.side) ? pl.side : null
      return { ...(slot === pl.tab || w.tabs.includes(pl.tab) ? w : follow(w, slot, pl.tab)), tabs, active: pl.tab, side, split: !!side, group: 'main' }
    })
  }
  const TODAY_NAMES = { overview: [tx('Today'), 'today'], calendar: [tx('Calendar'), 'calendar'], mail: [tx('Mail'), 'mail'], markets: [tx('Markets & News'), 'trend'], usage: [tx('Usage'), 'gauge'] }
  // How a place is named in ‹'s and ›'s lists.
  const describePlace = (pl) => {
    if (pl.herdr) return { label: 'Herdr', icon: 'layers' }
    if (pl.settings) return { label: placeLabel('settings') || t('Settings'), icon: 'settings' }
    if (pl.max === 'dock') { const [name, icon] = TODAY_NAMES[pl.today] || TODAY_NAMES.overview; return { label: pl.today && pl.today !== 'overview' ? `${t('Today')} › ${t(name)}` : t('Today'), icon } }
    if (pl.max === 'board') return { label: t('Agents'), icon: 'grid' }
    if (!pl.tab) return { label: t('New'), icon: 'plus' }
    const a = byIdRef.current[pl.tab]
    const name = !a ? null : a.view || a.remote || a.shellTab ? a.title : agentName(a)
    const icon = a?.view ? a.icon : a?.chief ? 'helm' : a?.shellTab ? 'terminal' : a?.remote ? 'laptop' : 'bot'
    return { label: [name || t('Agent'), placeLabel(pl.tab)].filter(Boolean).join(' › '), icon }
  }
  const navHooks = useRef({})
  navHooks.current = { show: showPlace, valid: (pl) => !pl.tab || !!slotOf(pl.tab, tabOpen), describe: describePlace }
  useEffect(() => {
    if (!navOn) return
    navStart({ show: (pl) => navHooks.current.show(pl), valid: (pl) => navHooks.current.valid(pl), describe: (pl) => navHooks.current.describe(pl) })
    return () => navStop()
  }, [navOn])
  useEffect(() => { if (navOn) navSeen(navPlace, navKey) }, [navKey, navOn]) // eslint-disable-line react-hooks/exhaustive-deps
  // A tab closed: its places are passed over, and ‹ or › greyed when there's none left that way.
  const openTabs = W.tabs.join('\n')
  useEffect(() => { navRecheck() }, [openTabs])

  // ---------- The phone's Back (src/phoneBack.js) ----------
  // On a phone's layout (not its Cloud agents, which keep their own), what it shows is a place: its
  // tab and, in it, the view Studio or Bots shows, the agent the Agents tab has open, the meeting
  // Meetings has open, Home or Everything. Each is an entry in the browser's history, so the system's
  // Back goes to the one before and leaves Bridge AI only from the first.
  const safeTab = (id) => {
    const t0 = id === 'herdr' ? 'terminals' : id
    if (t0 === 'home' && !homeOn) return 'mate'
    if (t0 === 'studio' && !StudioHome) return 'mate'
    return MOBILE_TABS.has(t0) ? t0 : (homeOn ? 'home' : 'mate')
  }
  const shownTab = safeTab(mtab)
  const phoneOn = !wide && !cloudOnly && navReady.current
  const liveMobileAgent = shownTab === 'agents' && mobileAgent && (isView(mobileAgent) || !fleet || fleet.down || !!byId[mobileAgent]) ? mobileAgent : null
  const phonePlace = !phoneOn ? null : { tab: shownTab, in: IN_TAB.includes(shownTab) ? tabIn[shownTab] || null : null, agent: liveMobileAgent, meeting: shownTab === 'meetings' ? mobileMeeting || null : null, home: shownTab === 'home' ? homeView : null }
  const phoneKey = phonePlace ? JSON.stringify(phonePlace) : ''
  const phoneShow = useRef(null)
  phoneShow.current = (pl) => {
    if (!pl?.tab) return
    // (A step kept from before More's places were tabs: where that is now.)
    const raw = pl.tab === 'more' ? fromMore(pl.more) || { tab: 'mate' } : pl
    const tab = safeTab(raw.tab)
    setMtab(tab)
    if (IN_TAB.includes(tab)) showIn(tab, raw.in || null)
    if (tab === 'agents') {
      const keep = !raw.agent || isView(raw.agent) || !fleetRef.current || fleetRef.current.down || !!byIdRef.current[raw.agent]
      setMobileAgent(keep ? raw.agent || null : null)
    }
    if (tab === 'meetings') setMobileMeeting(raw.meeting || null)
    if (tab === 'home') setHomeView(raw.home || 'home')
  }
  const mBodyRef = useRef(null)
  useEffect(() => {
    if (wide || cloudOnly) return
    if (mBodyRef.current) mBodyRef.current.scrollTop = 0
    if (document.documentElement) document.documentElement.scrollTop = 0
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0)
    // Returning to the Agents board: dismiss any open keyboard so iOS doesn't keep a shifted viewport.
    if (shownTab === 'agents' && !mobileAgent && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) document.activeElement.blur?.()
  }, [wide, cloudOnly, shownTab, mobileAgent])
  useEffect(() => {
    if (!phoneOn) return undefined
    phoneStart({ show: (pl) => phoneShow.current(pl) })
    return () => phoneStop()
  }, [phoneOn])
  useEffect(() => { if (phoneOn) phoneSeen(phonePlace, phoneKey) }, [phoneKey, phoneOn]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Phone ----------
  // The phone's Cloud agents: their list (or the first key), and one agent at a time.
  if (cloudOnly) {
    const mAgent = byId[mobileAgent]
    const back = () => { if (window.history.state?.agent) window.history.back(); else setMobileAgent(null) }
    return (
      <div className="app narrow cloud-only">
        {topbar}
        <main className="m-body">
          {mAgent
            ? <ErrorBoundary name="This agent's view" resetKey={mAgent.paneId}><Console agent={mAgent} variant="mobile" onBack={back} /></ErrorBoundary>
            : <CloudHome fleet={fleet} onOpen={openAgent} onNew={() => setNewAgent({ mode: 'cloud' })} />}
        </main>
        {overlays}
      </div>
    )
  }
  if (!wide) {
    const rawAgent = byId[mobileAgent]
    const mAgent = rawAgent?.remote ? null : rawAgent
    // Five tabs that never scroll (PhoneTabs.jsx): Home (Today while Home is turned off), Chief,
    // Agents, Meetings and More, whose sheet has Tools, Computer Use, Studio, Devices, Bots, Insights, Open Models, Usage and
    // Settings (a place turned off isn't in it; Computer Use opens its box over the page instead). Each place shows in the page; one tapped again goes to its top
    // (pickTab): an agent, a meeting, a file or a bot closed, Settings' list, Devices at Computers.
    // The rest are reached from these, a link, Search or the top bar, each lighting the tab it's
    // reached from (slotOf): Needs You Home's (Agents' with Home off, which has its count then),
    // Today Home's, Terminals, the agent map and History Agents', Help More's.
    const tabs = [
      homeOn ? { id: 'home', icon: 'home', label: t('Home'), count: needN } : { id: 'today', icon: 'today', label: t('Today') },
      { id: 'mate', icon: 'helm', label: t('Chief'), tour: 'chief' },
      { id: 'agents', icon: 'grid', label: t('Agents'), count: homeOn ? 0 : needN, tour: 'agents' },
      { id: 'meetings', icon: 'meeting', label: t('Meetings'), rec: !!meetings?.rec, tour: 'meetings' },
    ]
    // (Devices is Settings at Devices & Access, as a computer's sidebar has it with no other device.)
    const moreItems = [
      shownTabs.tools && { id: 'tools', icon: 'toolbox', label: t('Tools') },
      // Computer Use: its box, beside the computer's screen (a phone's), or over the page (this
      // computer's own narrow window). Where that screen can't be used, the box says why.
      !cloudOnly && { id: 'computer-use', icon: 'pointer', label: t('Computer Use') },
      StudioHome && { id: 'studio', icon: 'layers', label: t('Studio') },
      { id: 'devices', icon: 'laptop', label: t('Devices') },
      // Bots (on unless turned off in Settings › Bots): its Connections, Bots and Sessions, as the computer's.
      shownTabs.bots && { id: 'bots', icon: 'bot', color: 'purple', label: t('Bots'), count: focusMode.on ? 0 : needsCount(bots.list) },
      // Insights: every session with your coding agents, and your week (the sidebar's on a computer).
      { id: 'insights', icon: 'sparkle', color: 'purple', label: t('Insights') },
      // Open Models: the open models the computer this phone is paired with can run.
      !cloudOnly && { id: 'models', icon: 'cube', label: t('Open Models') },
      // Memory (a tab of Meetings) and To Keep, what waits in it: each opens there.
      !cloudOnly && { id: 'memory', icon: 'book', label: t('Memory') },
      !cloudOnly && { id: 'to-keep', icon: 'check', color: 'green', label: t('To Keep') },
      // Usage: what the desktop's usage chip and Today's usage show, a phone's top bar having no room.
      { id: 'usage', icon: 'gauge', label: t('Usage') },
      { id: 'settings', icon: 'settings', label: t('Settings') },
    ].filter(Boolean)
    const devicesShown = shownTab === 'settings' && settingsIn === 'devices' && settingsTab.via === 'devices'
    const inMore = devicesShown ? 'devices' : ['tools', 'studio', 'bots', 'insights', 'models', 'usage', 'settings'].includes(shownTab) ? shownTab : null
    const slotOf = (id) => (id === 'home' || id === 'today' ? (homeOn ? 'home' : 'today') : id === 'needs' ? (homeOn ? 'home' : 'agents')
      : ['map', 'terminals', 'history'].includes(id) ? 'agents' : id === 'mate' || id === 'agents' || id === 'meetings' ? id : 'more')
    const slot = slotOf(shownTab)
    // Where Settings is: kept for Devices while it's in Devices & Access, else for Settings.
    const settingsAt = (x, sec) => {
      setSettingsIn(sec || null)
      if (settingsTab.via === 'devices' && sec === 'devices') { devicesWas.current = x; return }
      if (settingsTab.via === 'devices') setSettingsTab((t0) => ({ ...t0, via: 'settings' }))
      settingsWas.current = x || 'all'
    }
    const pickTab = (id) => {
      if (id === 'computer-use') { openComputerUse(hereName); return }
      if (id === 'memory') { openAgent(MEMORY); return }
      if (id === 'to-keep') { openToKeep(); return }
      // Devices: Settings at Devices & Access, where Devices was left (tapped again, at Computers).
      if (id === 'devices') {
        setSettingsTab((x) => ({ at: devicesShown ? 'machines' : devicesWas.current, n: x.n + 1, via: 'devices' }))
        setMtab('settings')
        return
      }
      const again = shownTab === id && !(id === 'settings' && devicesShown)
      setMtab(id)
      if (id === 'home') setHomeView('home')
      // (Bots at the tab it opens at, said, so ‹ Bots back to it is the step before: phoneBack.js.)
      if (id === 'bots' && (again || !tabIn.bots)) showIn('bots', botsView(firstTab(bots.list)))
      // Settings from Devices: where Settings was left.
      if (id === 'settings' && settingsTab.via !== 'settings') setSettingsTab((x) => ({ at: settingsWas.current, n: x.n + 1, via: 'settings' }))
      if (!again) return
      if (id === 'agents') setMobileAgent(null)
      if (id === 'meetings') { setMobileMeeting(null); if (store.get('cc-meet-kind', 'meetings') === 'dictations') meetingsAt('meetings') }
      if (id === 'studio') showIn('studio', null)
      if (id === 'settings') setSettingsTab((x) => ({ at: 'all', n: x.n + 1, via: 'settings' }))
    }
    const botsIn = tabIn.bots || botsView(firstTab(bots.list))
    return (
      <div className="app narrow">
        {topbar}
        <RuntimeNotice runtime={conf?.runtime?.name} fellBack={conf?.runtime?.fellBack} />
        <Quiet name="Away"><AwayNote live={live} /></Quiet>
        <Quiet name="Link requests"><AskBanner /></Quiet>
        <Quiet name="Switched computer"><SwitchedHere /></Quiet>
      <Quiet name="Sign on Phone"><SignHere /></Quiet>
      <Quiet name="Remote screen"><RemoteHere /></Quiet>
      <Quiet name="Screens being viewed"><ScreenLive /></Quiet>
        <main ref={mBodyRef} className="m-body" id="m-panel" role="tabpanel" aria-labelledby={`m-tab-${slot}`} data-place={shownTab} data-area={PHONE_AREA[shownTab] || shownTab} data-on={shownTab === 'mate' ? mateShown?.paneId : shownTab === 'agents' && mAgent && !mAgent.view ? mAgent.paneId : undefined} style={untilAsks}>
          {shownTab === 'home' && homeOn && viewFor(homeView === 'everything' ? 'view:everything' : 'view:home')}
          {shownTab === 'mate' && (mateShown ? <ErrorBoundary name="Chief of Staff" resetKey={mateShown.paneId}><Console key={mateShown.paneId} agent={mateShown} variant="mobile" queued={queuedFor(mateShown.paneId)} delivered={deliveredFor(mateShown.paneId)} agents={agents} onThread={(id) => setMateId(id)} /></ErrorBoundary> : <MateEmpty onLaunch={mateLaunch.launch} {...mateLaunch} />)}
          {shownTab === 'agents' && (mAgent
            ? mAgent.view
              ? <div className="m-view">{!mAgent.paneId.startsWith('view:meeting:') && <button type="button" className="ghost-btn m-view-back" onClick={() => { phoneBackward(); setMobileAgent(null) }}><Icon name="back" size={14} /> {t('Agents')}</button>}{viewFor(mAgent.paneId, { onBack: () => openAgent('view:meetings') })}</div>
              : mAgent.shellTab
                ? <ErrorBoundary name="This terminal" resetKey={mAgent.paneId}><ShellTab key={mAgent.paneId} tab={mAgent} onBack={() => { phoneBackward(); setMobileAgent(null) }} /></ErrorBoundary>
                : <ErrorBoundary name="This agent's view" resetKey={mAgent.paneId}><Console key={mAgent.paneId} agent={mAgent} variant="mobile" onBack={() => { phoneBackward(); setMobileAgent(null) }} queued={queuedFor(mAgent.paneId)} delivered={deliveredFor(mAgent.paneId)} /></ErrorBoundary>
            : <><Quiet name="Sessions"><SessionSwitcher fleet={fleet} phone /></Quiet><Quiet name="Conductor's worktrees"><ConductorSpaces phone onOpen={openAgent} /></Quiet><ErrorBoundary name="Agents" resetKey="board"><Board fleet={fleet} compact onOpen={openAgent} onSearch={(q) => setPalette(q)}
              action={(more) => <AgentsActs onIssues={openIssues} onMap={openMap} onNew={openNew} more={more} />} onNewHere={(init) => setNewAgent({ mode: 'project', ...init })} /></ErrorBoundary></>)}
          {shownTab === 'meetings' && (
            <div className="m-view m-meetings">
              {/* Meetings, with Dictations a tab of it (Meetings.jsx), or a meeting. */}
              {viewFor(mobileMeeting || 'view:meetings', { onBack: () => { phoneBackward(); setMobileMeeting(null) } })}
            </div>
          )}
          {shownTab === 'today' && (
            <div className="m-today">
              <TodayTabs tab={todayTab} setTab={setTodayTab} compact />
              <div className={`m-today-body tab-${todayTab}`}><TodayBody onOpenAgent={openAgent} tab={todayTab} setTab={setTodayTab} stackClass="m-stack" /></div>
            </div>
          )}
          {shownTab === 'needs' && <NeedsYouPanel key={needsTab.n} inline data={ny.data} refresh={ny.refresh} failed={ny.failed} heard={ny.at} focus={needsTab.focus} onClose={noop} onOpen={openItem} />}
          {/* A file in Studio has its own way back, to Studio. */}
          {shownTab === 'studio' && StudioHome && <div className="m-view m-place">{viewFor(tabIn.studio || 'view:studio')}</div>}
          {shownTab === 'tools' && <div className="m-view m-place">{viewFor('view:tools')}</div>}
          {shownTab === 'terminals' && <div className="m-view m-place"><Terminals key={fleet?.session || ''} onChat={(id) => openAgent(id)} /></div>}
          {shownTab === 'map' && <div className="m-view m-place">{viewFor('view:map')}</div>}
          {shownTab === 'bots' && (
            <div className="m-view m-place">
              {(botsIn.startsWith(BOT_VIEW) || botsIn.startsWith(SESSION_VIEW)) && <button type="button" className="ghost-btn m-view-back" onClick={() => { phoneBackward(); showIn('bots', botsView(botsIn.startsWith(SESSION_VIEW) ? 'sessions' : 'bots')) }}><Icon name="back" size={14} /> {t('Bots')}</button>}
              {viewFor(botsIn)}
            </div>
          )}
          {shownTab === 'insights' && <div className="m-view m-place">{viewFor('view:insights')}</div>}
          {shownTab === 'models' && <div className="m-view m-place">{viewFor('view:models')}</div>}
          {shownTab === 'usage' && <div className="m-view m-place"><ErrorBoundary name="Usage"><UsageNow /></ErrorBoundary></div>}
          {shownTab === 'history' && <History key={historyN} inline onClose={noop} onOpenOn={openOn} commands={routinesOn} />}
          {shownTab === 'settings' && <Settings key={settingsTab.n} inline section={settingsTab.at} onAt={settingsAt} onClose={noop} onOpenAgent={openAgent} />}
          {shownTab === 'help' && <Manual key={helpTab.n} inline at={helpTab.at} ask={helpTab.q} onAt={(x) => { helpWas.current = x }} onClose={noop} />}
        </main>
        {/* (On a first open, held until the settings say which tabs it has: homeSaid.) */}
        {/* (The Chief tab held down: Talk to Chief of Staff, without leaving what's on screen.) */}
        <PhoneTabs tabs={tabs} items={moreItems} on={slot} current={inMore} onPick={pickTab} held={tabsHeld} onHold={cloudOnly ? null : { mate: { down: talkPress, up: talkRelease, label: t('Hold to talk to your Chief of Staff') } }} />
        {overlays}
      </div>
    )
  }

  // ---------- Desktop ----------
  const canSplit = !rowW || rowW >= MIN_PANE * 2 + 10
  const split = W.split && !!byId[W.side] && W.side !== W.active && canSplit
  // The Agents board sits under an agent's chat (its Terminal and the rest too, and one on another of
  // your computers): not under Home, Meetings, Chief of Staff or any other page, which the sidebar and
  // Agent Map are beside anyway.
  const showBoard = L.max === 'board' || (agents.some((a) => !a.chief && !a.shellTab) && [W.active, split && W.side].some((id) => byId[id] && !byId[id].view && !byId[id].chief && !byId[id].shellTab))
  // It starts as one line, so the chat has the room (the sidebar has the same agents), until you
  // open, close or size it yourself: then it's as you left it (boardSet; a size dragged before there
  // was one says so too).
  const boardMin = L.boardMin || (!L.boardSet && L.boardH === LAYOUT.boardH)
  const sideW = Math.max(MIN_PANE, Math.min(L.sideW, rowW ? rowW - MIN_PANE - 10 : L.sideW))

  // A pane id names another agent in another herdr session: its views start afresh.
  const sessionKey = fleet?.session ? `${fleet.session}/` : ''
  const paneFor = (id, group) => {
    const a = byId[id]
    // Nothing open: Home, to start something (unless herdr's session is down).
    if (!a) {
      if (!fleet?.down) return <Home fleet={fleet} onLaunched={fromHome} onMore={(init) => setNewAgent(init)} autoFocus={false} />
      return (
        <section className="pane empty-pane">
          <div className="viewer-empty"><Icon name="terminal" size={24} /><p>{fleet.session ? <>{tn('The herdr session {name} isn\'t running.', { name: <b>{fleet.session}</b> })} {t('Start it from the sidebar.')}</> : t('No herdr session is running.')}</p></div>
        </section>
      )
    }
    if (a.view) return viewFor(id)
    if (a.remote) {
      return (
        <div data-area="agents" className={`group ${split && W.group === group ? 'focused' : ''}`} onMouseDown={() => split && W.group !== group && setW((w) => ({ ...w, group }))}>
          <ErrorBoundary key={a.paneId} name="This agent's view" resetKey={a.paneId}><RemoteAgent a={a} /></ErrorBoundary>
        </div>
      )
    }
    const controls = { maximized: L.max === group, onMaximize: () => set({ max: L.max === group ? null : group }) }
    return (
      <div data-area={a.chief ? 'chief' : 'agents'} data-on={a.paneId} className={`group ${split && W.group === group ? 'focused' : ''}`} onMouseDown={() => split && W.group !== group && setW((w) => ({ ...w, group }))}>
        {a.shellTab
          ? <ShellTab key={sessionKey + a.paneId} tab={a} onOpenInHerdr={openInHerdr} controls={controls} />
          : popped.has(a.paneId)
            ? poppedPane(a.paneId, nameOf(a))
            : <ErrorBoundary key={sessionKey + a.paneId} name="This agent's view" resetKey={a.paneId}><Console agent={a} variant={a.chief ? 'mate' : 'focus'} onOpenInHerdr={openInHerdr} onPopOut={() => popOut(a)} controls={controls} queued={queuedFor(a.paneId)} delivered={deliveredFor(a.paneId)}
              agents={a.chief ? agents : undefined} onThread={(id) => openAgent(id, { replace: a.paneId })} /></ErrorBoundary>}
      </div>
    )
  }

  // Drag a tab to reorder, or Ctrl+Shift+←/→ on the focused one (TabStrip works out where, by what it
  // shows). The order is saved with the layout.
  const moveTab = (id, target, after) => setW((w) => {
    if (id === target) return w
    const rest = w.tabs.filter((t) => t !== id)
    const i = rest.indexOf(target)
    if (i < 0) return w
    rest.splice(after ? i + 1 : i, 0, id)
    return { ...w, tabs: rest }
  })

  // The tabs above the agents (TabStrip.jsx), in Tab Groups. A color picked in a tab's or a group's
  // right-click menu is kept with them as a folded group is: a group's by its key, a tab's by its id;
  // none takes it off. Your own groups and pinned tabs are kept the same way (tidyTabs, above).
  const foldGroup = (key) => setW((w) => ({ ...w, folded: { ...(w.folded || {}), [key]: !w.folded?.[key] } }))
  const colorTab = (key, color) => setW((w) => {
    const colors = { ...(w.colors || {}) }
    if (color) colors[key] = color
    else delete colors[key]
    return { ...w, colors }
  })
  const nameGroup = (key, name) => setW((w) => (w.tabGroups?.[key] ? { ...w, tabGroups: { ...w.tabGroups, [key]: { ...w.tabGroups[key], name } } } : w))
  // Ungroup: the group goes, its tabs stay where they are.
  const ungroup = (key) => setW((w) => tidyTabs({ ...w, tabGroups: { ...(w.tabGroups || {}), [key]: { tabs: [] } } }))
  const tabStrip = (
    <TabStrip ids={W.tabs} byId={byId} active={W.active} side={split ? W.side : null} focus={W.group} folded={W.folded} colors={W.colors} own={W.tabGroups} pinned={W.pinned} spaces={fleet?.workspaces}
      onOpen={openAgent} onClose={closeTab} onMove={moveTab} onFold={foldGroup} onColor={colorTab} onSide={canSplit ? (id) => openAgent(id, { toSide: true }) : null} onNewAgent={(init) => setNewAgent(init)}
      onGroup={(id, key, keep) => setW((w) => inGroup(w, id, key, keep))} onName={nameGroup} onUngroup={ungroup} onPin={(id, on) => setW((w) => pinTab(w, id, on))}>
      <button className={`win-btn ${split ? 'on' : ''}`} onClick={toggleSplit} disabled={!canSplit || W.tabs.length < 2}
        title={!canSplit ? t('Not enough room to split') : W.tabs.length < 2 ? t('Open a second agent to split') : split ? t('Unsplit') : t('Split side by side')} aria-label={t('Split')}>
        <Icon name="split" size={15} />
      </button>
    </TabStrip>
  )

  const boardEl = (
    <Board fleet={fleet} selected={W.active} onOpen={openAgent} onOpenInHerdr={openInHerdr} onMap={openMap} onIssues={openIssues}
      minimized={boardMin && L.max !== 'board'} maximized={L.max === 'board'}
      onMinimize={() => set({ boardMin: L.max === 'board' || !boardMin, boardSet: true, max: null })} onMaximize={() => set({ max: L.max === 'board' ? null : 'board', boardMin: false })} />
  )
  const dockEl = (
    <Dock maximized={L.max === 'dock'} onOpenAgent={openAgent} onClose={closeToday}
      onMaximize={L.max !== 'dock' ? () => set({ max: 'dock' }) : room.todayFits ? () => { setTodayHere(true); set({ today: true, todayT: Date.now(), max: underToday }) } : null} />
  )
  const todaySlot = room.today && (
    <>
      <Handle axis="x" size={dockW} min={320} max={720} invert onSize={(v) => set({ dockW: v === LAYOUT.dockW ? v + 1 : v })} onToggle={() => set({ dockW: LAYOUT.dockW })} label={t('Resize Today panel')} />
      <div className="slot dock-slot" style={{ width: dockW }}>{dockEl}</div>
    </>
  )
  const maxEl = { main: paneFor(W.active, 'main'), side: split && paneFor(W.side, 'side'), board: boardEl, dock: dockEl }[L.max]

  return (
    <div className="app wide">
      {topbarFor(view === 'command' && (
        <button className="win-btn rail-btn" onClick={toggleRail} aria-label={railOpen ? t('Collapse sidebar') : t('Expand sidebar')} aria-expanded={railOpen} title={railOpen ? t('Collapse sidebar') : t('Expand sidebar')}>
          <Icon name="panel-left" size={16} />
        </button>
      ))}
      <RuntimeNotice runtime={conf?.runtime?.name} fellBack={conf?.runtime?.fellBack} />
      <Quiet name="Away"><AwayNote live={live} /></Quiet>
      <Quiet name="Link requests"><AskBanner /></Quiet>
      <Quiet name="Switched computer"><SwitchedHere /></Quiet>
      <Quiet name="Sign on Phone"><SignHere /></Quiet>
      <Quiet name="Remote screen"><RemoteHere /></Quiet>
      <Quiet name="Screens being viewed"><ScreenLive /></Quiet>
      <div className="views" style={untilAsks}>
        <main className="cmd" hidden={view !== 'command'} ref={cmdRef}>
          <div className="slot rail-slot" style={{ width: railOpen ? L.railW : 52 }}>
            <Rail fleet={fleet} live={live} collapsed={!railOpen} onToggle={toggleRail}
              selected={W.active} onOpen={(id) => (id === 'view:home' ? openHome() : openAgent(id))} onOpenInHerdr={openInHerdr} onOpenFiles={openFiles} onNewAgent={(init) => (init ? setNewAgent(init) : openNew())} onNewTerminal={newTerminal} onHistory={() => setHistory(true)}
              onMeetings={openMeetings} recording={!!meetings?.rec} needs={needN} pinned={sidePins} />
          </div>
          {railOpen && <Handle axis="x" size={L.railW} min={180} max={380} onSize={(v) => set({ railW: v })} onToggle={toggleRail} label={t('Resize sidebar')} />}

          {maxEl ? (
            <><div className="work maxed">{maxEl}</div>{todaySlot}</>
          ) : (
            <>
              <div className="work">
                {tabStrip}
                <div className="top-row" ref={rowRef}>
                  <div className="slot grow">{paneFor(W.active, 'main')}</div>
                  {split && (
                    <>
                      <Handle axis="x" size={sideW} min={MIN_PANE} max={Math.max(MIN_PANE, rowW - MIN_PANE - 10)} invert onSize={(v) => set({ sideW: v })} label={t('Resize split')} />
                      <div className="slot" style={{ width: sideW }}>{paneFor(W.side, 'side')}</div>
                    </>
                  )}
                </div>
                {showBoard && !boardMin && <Handle axis="y" size={L.boardH} min={150} max={900} invert onSize={(v) => set({ boardH: v, boardSet: true })} onToggle={() => set({ boardMin: true, boardSet: true })} label={t('Resize agents board')} />}
                {showBoard && <div className={`slot board-slot ${boardMin ? 'min' : ''}`} style={boardMin ? undefined : { height: L.boardH }}>{boardEl}</div>}
              </div>
              {todaySlot}
            </>
          )}
        </main>
        {liveView && <HerdrView active={view === 'herdr'} onViewHotkey={setView} session={fleet?.session} />}
      </div>
      {overlays}
    </div>
  )
}
