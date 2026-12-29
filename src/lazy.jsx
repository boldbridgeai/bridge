import { lazy, Suspense, useEffect, useState } from 'react'
import { untilLoaded, restyle } from './lazyRetry.js'
import { t } from './i18n/index.js'

// Views that aren't on the first screen load on demand, so the app opens faster: the terminal
// (xterm), the file viewer (highlighter, markdown), Settings, onboarding, calendar, usage stats,
// meetings and dictations.
// preloadViews() fetches them all once the first screen has its data and the app is idle (App.jsx),
// so opening one later is still instant.
// Each export is a drop-in for the component it wraps.
// The first few are what's likely pressed first on a phone's Home.
const LOADERS = {
  // A phone's one card, under its icon in the top bar.
  PhoneCard: () => import('./card/Phone.jsx'),
  NewAgent: () => import('./components/NewAgent.jsx'),
  Palette: () => import('./components/Palette.jsx'),
  SignInSheet: () => import('./components/SignInSheet.jsx'),
  MailView: () => import('./components/MailView.jsx'),
  Settings: () => import('./components/Settings.jsx'),
  Onboarding: () => import('./components/Onboarding.jsx'),
  HerdrView: () => import('./components/HerdrView.jsx'),
  Terminals: () => import('./components/Terminals.jsx'),
  ShellTab: () => import('./components/ShellTab.jsx'),
  Terminal: () => import('./components/Terminal.jsx'),
  Files: () => import('./components/Files.jsx'),
  Preview: () => import('./components/Preview.jsx'),
  CalendarView: () => import('./components/CalendarView.jsx'),
  UsageNow: () => import('./components/UsageNow.jsx'),
  Meetings: () => import('./components/meetings/Meetings.jsx'),
  Dictations: () => import('./components/dictations/Dictations.jsx'),
  BotPage: () => import('./components/bots/BotPage.jsx'),
  Issues: () => import('./components/Issues.jsx'),
  Insights: () => import('./components/insights/Insights.jsx'),
  OpenModels: () => import('./components/models/OpenModels.jsx'),
  History: () => import('./components/History.jsx'),
  FileMapPanel: () => import('./components/FileMapPanel.jsx'),
  ExportMeetings: () => import('./components/meetings/exportall.jsx'),
  Smart: () => import('./components/meetings/smart.jsx'),
  // The model picker behind its button, in Home and New Agent, and in a chat (components/picker/).
  LaunchOpen: () => import('./components/picker/LaunchOpen.jsx'),
  ChatOpen: () => import('./components/picker/ChatOpen.jsx'),
  SelectOpen: () => import('./components/picker/SelectOpen.jsx'),
  ShareMeeting: () => import('./components/meetings/share.jsx'),
  Merge: () => import('./components/meetings/merge.jsx'),
  AddAccount: () => import('./components/AddAccount.jsx'),
  Tour: () => import('./components/Tour.jsx'),
  Manual: () => import('./components/Manual.jsx'),
}

// Once a view's code is loaded (by preloadViews, or the first time it's opened) it renders
// directly. Only a view that isn't loaded yet goes through Suspense, which React holds back for a
// few hundred milliseconds before showing.
const loaded = new Map() // loader -> module
const ensure = (load) => (loaded.has(load) ? Promise.resolve(loaded.get(load)) : restyle().then(() => load()).then((m) => { loaded.set(load, m); return m }))

// While one that opens over the page is on its way: that it's opening, once it has taken a moment (it's
// there at once when it was fetched before), and a way out. In a tab of its own (inline), the words.
const LATE_MS = 300
function Coming({ onClose, inline = false }) {
  const [late, setLate] = useState(false)
  useEffect(() => { const id = setTimeout(setLate, LATE_MS, true); return () => clearTimeout(id) }, [])
  useEffect(() => {
    if (inline || !onClose) return
    const k = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [inline, onClose])
  if (!late) return null
  if (inline) return <p className="part-coming inline" role="status">{t('Opening…')}</p>
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="modal part-coming"><span role="status">{t('Opening…')}</span>{onClose && <button type="button" className="btn small" onClick={onClose}>{t('Cancel')}</button>}</div>
    </div>
  )
}

// Wait: what shows in its place while it isn't here yet (none: nothing).
function wrap(load, name = 'default', Wait = null) {
  // Its code asked for until it comes (lazyRetry.js). React keeps a lazy view's failure for good: one
  // that failed all the same is made anew, so Try again, or opening it later, loads it then.
  const make = () => lazy(() => untilLoaded(() => ensure(load)).then((m) => ({ default: m[name] }), (e) => { C = make(); throw e }))
  let C = make()
  return function Lazy(props) {
    // Which way is decided once: a view opened while still loading would otherwise start over
    // (losing what you'd done in it) the next time it's drawn, once loaded.
    const [direct] = useState(() => !!loaded.get(load)?.[name])
    if (direct) { const Ready = loaded.get(load)[name]; return <Ready {...props} /> }
    return <Suspense fallback={Wait ? <Wait onClose={props.onClose} inline={props.inline} /> : null}><C {...props} /></Suspense>
  }
}

export const Settings = wrap(LOADERS.Settings)
export const LaunchOpen = wrap(LOADERS.LaunchOpen)
export const ChatOpen = wrap(LOADERS.ChatOpen)
export const SelectOpen = wrap(LOADERS.SelectOpen)
export const MeetingsHome = wrap(LOADERS.Meetings, 'MeetingsHome')
export const MeetingPage = wrap(LOADERS.Meetings, 'MeetingPage')
export const Dictations = wrap(LOADERS.Dictations)
export const Onboarding = wrap(LOADERS.Onboarding)
export const HerdrView = wrap(LOADERS.HerdrView)
export const Terminals = wrap(LOADERS.Terminals)
export const ShellTab = wrap(LOADERS.ShellTab)
export const Terminal = wrap(LOADERS.Terminal)
export const FilesView = wrap(LOADERS.Files, 'FilesView')
export const ChangesView = wrap(LOADERS.Files, 'ChangesView')
export const PrDialog = wrap(LOADERS.Files, 'PrDialog')
export const PreviewView = wrap(LOADERS.Preview)
export const CalendarView = wrap(LOADERS.CalendarView)
export const UsageNow = wrap(LOADERS.UsageNow)
// Bots (a beta feature): Bots itself, a bot's page and a session, in one module.
export const BotPage = wrap(LOADERS.BotPage)
export const BotsHome = wrap(LOADERS.BotPage, 'BotsHome')
export const SessionView = wrap(LOADERS.BotPage, 'SessionView')
// From an issue to merged: the GitHub issues and pull requests beside your agents.
export const IssuesView = wrap(LOADERS.Issues)
// Insights: every session with your coding agents, the week's recap and its share card.
export const InsightsPage = wrap(LOADERS.Insights)
// Open Models: the open models this computer can run, and Hugging Face's.
export const OpenModels = wrap(LOADERS.OpenModels)
export const History = wrap(LOADERS.History)
export const FileMapPanel = wrap(LOADERS.FileMapPanel)
export const AddAccount = wrap(LOADERS.AddAccount)
export const NewAgent = wrap(LOADERS.NewAgent, 'default', Coming)
export const Palette = wrap(LOADERS.Palette, 'default', Coming)
export const SignInSheet = wrap(LOADERS.SignInSheet, 'default', Coming)
export const Manual = wrap(LOADERS.Manual, 'default', Coming)
export const MailView = wrap(LOADERS.MailView, 'default', () => <div className="skeleton-rows" role="status" aria-label={t('Loading…')}><div /><div /></div>)
export const Tour = wrap(LOADERS.Tour)
export const PhoneCard = wrap(LOADERS.PhoneCard)
// The meetings list in the sidebar opens these, so they'd come with the first screen otherwise.
export const ExportDialog = wrap(LOADERS.ExportMeetings)
export const SmartMany = wrap(LOADERS.Smart, 'SmartMany')
export const ShareMeeting = wrap(LOADERS.ShareMeeting)
export const MergePick = wrap(LOADERS.Merge, 'MergePick')

// Whiteboards load only when one is opened, never ahead (Excalidraw is the biggest part of the app),
// and aren't in the demo or the phone apps' Cloud agents.
const whiteboard = import.meta.env.MODE !== 'demo' && import.meta.env.MODE !== 'cloud' ? () => import('./components/whiteboard/Whiteboard.jsx') : null
export const WhiteboardsHome = whiteboard && wrap(whiteboard, 'WhiteboardsHome')
export const WhiteboardPage = whiteboard && wrap(whiteboard, 'WhiteboardPage')
export const FileDrawing = whiteboard && wrap(whiteboard, 'FileDrawing')

// Studio loads only when it's opened too (its home, every folder on your computers, with it), and
// each kind's editor only when a file of that kind does (Univer, Tiptap and Marp are big); not in the
// demo or the phone apps' Cloud agents.
const studio = import.meta.env.MODE !== 'demo' && import.meta.env.MODE !== 'cloud' ? () => import('./components/studio/Studio.jsx') : null
export const StudioHome = studio && wrap(studio, 'StudioHome')
export const StudioPage = studio && wrap(studio, 'StudioPage')

// Remote Screen and Tools dialogs load on demand when opened, keeping initial phone loads light.
const screenView = () => import('./components/remote/ScreenView.jsx')
export const ScreenView = wrap(screenView)
const screenPilot = () => import('./components/ScreenPilot.jsx')
export const ScreenPilot = wrap(screenPilot)
// The Permissions panel at a feature's first use: loaded once something asks for it.
export const PermissionsSheet = wrap(() => import('./components/PermissionsSheet.jsx'))
// A terminal in place (a sign-in that asks something only it can answer): with the first one shown.
export const LiveShell = wrap(() => import('./components/LiveShell.jsx'))
const toolDialog = () => import('./components/tools/ToolDialog.jsx')
export const ToolDialog = wrap(toolDialog)
export const ToolPicker = wrap(toolDialog, 'ToolPicker')
export const AskForm = wrap(toolDialog, 'AskForm')
export const JobView = wrap(toolDialog, 'JobView')
const machineTool = () => import('./components/tools/MachineTool.jsx')
export const MachineTool = wrap(machineTool)
const securityCheck = () => import('./components/tools/SecurityCheck.jsx')
export const SecurityCheck = wrap(securityCheck)
const screenshotStudio = () => import('./components/tools/ScreenshotStudio.jsx')
export const ScreenshotStudio = wrap(screenshotStudio)

// Not while the page is offline (it waits until it's back on). A few at a time: if one doesn't come
// (the computer out of reach for a moment), the rest wait and are fetched a little later. Asked for all
// at once, a link that dropped then failed every one, and WebKit can keep a download that failed until
// the page loads again (lazyRetry.js).
const AGAIN_MS = 30000
const AT_ONCE = 3
// On a computer these are fetched with the page, as they were when they were part of it: a click or a key
// opens them at once. On a phone they come first of the rest, once the page is at rest.
if (typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches) for (const l of [LOADERS.MailView, LOADERS.Palette, LOADERS.NewAgent, LOADERS.Manual, LOADERS.SignInSheet]) ensure(l).catch(() => {})
let preloaded = false
export function preloadViews() {
  if (preloaded) return
  preloaded = true
  const go = () => {
    if (!navigator.onLine) { preloaded = false; window.addEventListener('online', preloadViews, { once: true }); return }
    const left = Object.values(LOADERS)
    let failed = false
    const next = async () => { while (left.length && !failed) await ensure(left.shift()).catch(() => { failed = true }) }
    Promise.all(Array.from({ length: AT_ONCE }, next)).then(() => {
      if (failed) { preloaded = false; setTimeout(preloadViews, AGAIN_MS) }
    })
  }
  if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 })
  else setTimeout(go, 1200)
}
