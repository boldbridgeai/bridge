import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, BASE, onThisComputer, refetch, machineId } from '../../api.js'
import { record, microphone } from './recorder.js'
import { micRefused, micBlocked } from '../../audio/pcm.js'
import { watch as watchShare, sendPicture, sendGlance } from './screen.js'
import { recordVideo, canRecordScreen, sizeOf, sizeAsked, filmSizeOf, SIZES } from './videorec.js'
import { RECORD_SCREEN } from './video.jsx'
import { store } from '../layout.jsx'
import { useScreenAccess, useAllowCall, allowSteps } from './allowcall.jsx'
import { helperStream } from '../remote/helperStream.js'
import { cropKept } from './cropping.jsx'
import { t, locale } from '../../i18n/index.js'
import { Among, useCallEvents, MeetingName } from './cardparts.jsx'
import { where as placeIn } from '../settings/search.js'
import './meetings.css'
import { callEvent } from './callevent.js'
import { plainError } from '../../../shared/failures.js'
import { failed as countFailed } from '../../counts.js'
import { ruleFor, cleanRules } from '../../../shared/capture.js'
import { CallChoice, Skipped, choose, startWords } from './choice.jsx'
import { setRecordingHere } from './first.jsx'

// The top bar's pill says a long title in short, not cut off by the pill (the whole is in its tooltip).
const shortTitle = (s, n = 24) => { const x = String(s || '').trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x }

// Meeting notes: Start recording, write your own notes beside the live transcript if you like,
// Stop. The notes come back as a summary with decisions and action items, written by any model,
// which you can ask questions of, hand to the chief of staff, or save as Markdown.
//
// The recording lives here, above the views, so it keeps going while you look at anything else;
// the top bar shows it as a small pill (RecordingPill).

const Ctx = createContext(null)
export const useMeetings = () => useContext(Ctx)
// The calls on this computer and the recording as the server sees it (/api/calls), every two and a
// half seconds: apart from the rest, so only what shows them (CallPrompt) is drawn again each time.
const CallsCtx = createContext({ calls: null, refreshCalls: () => {} })
export const useCalls = () => useContext(CallsCtx)

// The mic's level and the recording's time, apart from the rest too: the level comes ten times a
// second and the time each second, and when they were part of the recording's state, everything
// that knows a meeting is recording (the window itself, the meeting's page with every line of its
// transcript) was drawn again each time, more of it the longer the meeting ran. Now only the meters
// (useBars) and the clocks (useElapsed) follow them.
const levelSubs = new Set()
let levelsNow = {}
const setLevelsNow = (v) => { levelsNow = v; for (const f of levelSubs) f() }
const onLevels = (f) => { levelSubs.add(f); return () => levelSubs.delete(f) }
// How many of a meter's five bars a level (0 to 1) lights.
export const barsOf = (v = 0) => Math.min(5, Math.round(Math.sqrt(v || 0) * 5 * 1.4))
// The bars lit for a source's level now ('you': your mic), drawn again only when that changes.
export const useBars = (src) => useSyncExternalStore(onLevels, () => barsOf(levelsNow[src]))
// How far into the recording it is, in seconds (paused: where it was paused).
export const elapsedOf = (rec, now = Date.now()) => (rec ? Math.max(0, (rec.paused ? rec.pausedAt : now) - rec.startedAt - rec.pausedMs) / 1000 : 0)
// The same, ticking each second while it records.
export function useElapsed(rec) {
  const [now, setNow] = useState(Date.now())
  const going = !!rec && !rec.paused
  useEffect(() => { if (!going) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [going, rec?.startedAt])
  return elapsedOf(rec, going ? Date.now() : now)
}
// A time that changes each second (the recording's), in a box as wide as it is, measured again only
// when it gets another digit: its change is then laid out inside that box alone (contain: strict),
// not with the whole page, which with an hour's transcript beside it took a few milliseconds each
// second. Its width is kept in ems, so a larger text size keeps it whole.
export function Tick({ text }) {
  const ref = useRef(null)
  const [w, setW] = useState(null) // { shape, em }
  const shape = String(text).replace(/\d/g, '0')
  const sized = w?.shape === shape
  useLayoutEffect(() => {
    const el = ref.current
    if (sized || !el) return
    const px = el.getBoundingClientRect().width
    const fs = parseFloat(getComputedStyle(el).fontSize) || 0
    if (px > 0 && fs > 0) setW({ shape, em: Math.ceil(((px + 1) / fs) * 1000) / 1000 })
  })
  return <span ref={ref} className={`rec-tick${sized ? ' sized' : ''}`} style={sized ? { width: `${w.em}em` } : undefined}>{text}</span>
}
// The screen's video while the computer is under strain (server/strain.js): 5 frames a second and
// no wider than 1280, which is most of what making it costs.
const LIGHT_VIDEO = { frameRate: { max: 5 }, width: { max: 1280 }, height: { max: 800 } }
// The screen asked for when it's recorded too (pick): as many frames a second as the video's size
// (videorec.js SIZES; Small with Settings at Off, for Record screen), and as big as the pictures kept
// of it as it changes have been (1920 × 1200), or the video's size if that's bigger. The video's own
// copy of it is made smaller (recordVideo).
const pickAsked = (k) => { const s = SIZES[filmSizeOf(k)]; return { frameRate: { ideal: s.fps, max: s.fps }, width: { max: Math.max(1920, s.w) }, height: { max: Math.max(1200, s.h) } } }
// A meeting opened from anywhere; at: a minute of it (seconds, or "12:40" / "1:02:03" as a source
// cites it: project memory), where its transcript opens, that line marked (takeAt, MeetingPage).
const pendingAt = new Map() // id -> seconds
const secondsOf = (at) => { if (typeof at === 'number') return at; const p = String(at || '').split(':').map(Number); return p.length >= 2 && p.every((x) => Number.isFinite(x)) ? p.reduce((a, x) => a * 60 + x, 0) : null }
export const openMeeting = (id, { at } = {}) => {
  const s = at == null ? null : secondsOf(at)
  if (s != null) pendingAt.set(id, s); else pendingAt.delete(id)
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id, at: s } }))
}
// (Asked for by the event itself too, as anything may send it.)
if (typeof window !== 'undefined') window.addEventListener('bridge-open-meeting', (e) => { const d = e.detail || {}; if (d.id && d.at != null) { const v = secondsOf(d.at); if (v != null) pendingAt.set(d.id, v) } })
export const takeAt = (id) => { const s = pendingAt.get(id); pendingAt.delete(id); return s ?? null }
export const openMeetings = () => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
// A thought added to a meeting's notes while it records, at the meeting's time ("- [12:04] ...").
export const quickNote = (id, text) => api(`/meetings/${encodeURIComponent(id)}/note`, { method: 'POST', body: { text } })
// The next part of a meeting that's recording (a lap): a heading in its transcript, notes and summary.
export const newSection = (id, title) => api(`/meetings/${encodeURIComponent(id)}/section`, { method: 'POST', body: { title } })
// The floating card (desktop app) and this window talk over this channel: the recording's state
// out, Pause, Resume, Stop, New section and Capture in. Taking notes for a call comes as a 'bridge-meeting-start'
// event, watching a screen from the card as 'bridge-watch-screen', and Pause, Stop and the rest from
// the menu bar as 'bridge-meeting-op' (the desktop app sends all three).
export const MEETINGS_CHANNEL = 'bridge-meetings'
// Calls are noticed on the computer the server runs on: only a window there offers to record one.
const here = onThisComputer
const when = () => new Date().toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' })
// The calendar event to name a call's notes after (app: the call's, Teams or Zoom), as the computer
// works it out (server callevent.js): the one the call's window names, the one you clicked Join on,
// else the one starting nearest to when the call did; with no call, the one under way. null when
// there's none, or no calendar.
// Not waited on for long: a calendar slow to read shouldn't hold up taking notes, which then
// start without its name.
export async function eventNow(app) {
  const d = await Promise.race([callEvent(app).catch(() => null), new Promise((r) => setTimeout(() => r(null), 4000))])
  return d?.event || null
}
// The mic, or why not within ms: one that never answers (macOS asking somewhere out of sight, a
// device that's stuck) says so rather than leaving Take notes hanging. If it answers after all,
// it's let go.
function micWithin(open, ms = 20_000) {
  return new Promise((resolve, reject) => {
    let late = false
    const timer = setTimeout(() => { late = true; reject(new Error(t("The microphone didn't start. If macOS is asking about it, answer there; otherwise check System Settings › Privacy & Security › Microphone, then try again."))) }, ms)
    open().then((s) => { clearTimeout(timer); if (late) s.getTracks().forEach((x) => x.stop()); else resolve(s) }, (e) => { clearTimeout(timer); if (!late) reject(e) })
  })
}

// Why a screen can't be watched, as the meeting says it (ScreenWhy). fix: what it offers to do,
// 'screen' (Screen Recording: Open it, then Restart Bridge AI), 'restart' (on, and applied once
// Bridge AI restarts), 'reset' (on, and still no screen: Reset and ask again) or 'click' (the picker
// opens only from a click in the window itself).
const screenErr = (text, fix = null) => Object.assign(new Error(text), { fix })
// Why Capture couldn't take the call's window (desktop/callshot.js and main.js say which), with what
// to do, in one line.
function callShotErr(r, app) {
  const why = String(r?.why || r?.error || '').slice(0, 160)
  switch (r?.error) {
    case 'not-allowed': return screenErr(t('Screen Recording is off for Bridge AI, so it can\'t take {app}\'s window. Turn it on under System Settings › Privacy & Security › Screen & System Audio Recording, then click Capture again.', { app }), 'screen')
    case 'no-window': return screenErr(t('{app} has no window open on the screen to take. Open its meeting window (not minimized), then click Capture again, or Watch a screen and pick it.', { app }))
    case 'gone': return screenErr(t("{app}'s window closed or was minimized as it was taken. Open its meeting window, then click Capture again.", { app }))
    case 'unsigned': return screenErr(t("Bridge AI's screen tool isn't the one built with this Bridge AI, so it wasn't run. Install Bridge AI again."))
    case 'not-recording': return screenErr(t("Bridge AI hasn't confirmed this meeting is recording with {app} on it yet. Click Capture again in a moment, or Watch a screen and pick its window.", { app }))
    case 'no-call': return screenErr(t("{app} isn't on a call now, so Capture doesn't take its windows. Watch a screen and pick the window to keep.", { app }))
    case 'no-call-window': return screenErr(t("Bridge AI hasn't found which {app} window has the call yet: it looks every few seconds. Click Capture again in a moment.", { app }))
    case 'busy': return screenErr(t('Already taking a picture.'))
    default: return screenErr(t("Bridge AI couldn't take {app}'s window ({why}). Click Capture again, or Watch a screen and pick it.", { app, why: why || t('no answer') }))
  }
}
// A picture from the desktop app (PNG bytes) as the screen's pictures are kept: JPEG, its largest
// side at most 1920 (screen.js still).
async function asStill(png) {
  const bm = await createImageBitmap(new Blob([png], { type: 'image/png' }))
  try {
    const k = Math.min(1, 1920 / Math.max(bm.width, bm.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bm.width * k))
    c.height = Math.max(1, Math.round(bm.height * k))
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height)
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the picture couldn\'t be made'))), 'image/jpeg', 0.86))
  } finally { bm.close?.() }
}
// How long a picker is waited on before it's said, and a screen picked for its first look. On macOS
// 15 and later the desktop app's picker is macOS's own, which Electron 45 opens itself without
// asking the app (lib/browser/api/session.ts) and which says nothing when it's closed with nothing
// picked, or when a pick isn't passed on: the page hears only Chromium's timeout (below), and asks
// again. So a wait with nothing at the end of it is said, and Watch a screen offered again, rather
// than Picking for ever (a pick that comes after is still watched); and a screen that sends nothing
// once picked is said too. (window.__bridgePickWait and __bridgeLookWait: the tests' shorter waits.)
const pickWait = () => Number(window.__bridgePickWait) || 60_000
const lookWait = () => Number(window.__bridgeLookWait) || 20_000
// macOS's own picker, as Electron 45 opens it, comes up as the screen's capture starts (its patch
// to Chromium: ScreenCaptureKitDeviceMac::OnStart presents it, and the capture says it has started
// only once something's picked), and Chromium gives a capture 10 seconds to start
// (VideoCaptureImpl::kCaptureStartTimeout). So a pick that takes longer is turned down first, as an
// AbortError "Timeout starting video source", and the pick after it goes nowhere. That's not
// nothing picked: the screen is asked for again at once (Chromium needs no click for it), a moment
// after, so the capture that timed out has gone, and the picker is up again for the pick, until
// pickWait. (window.__bridgeReaskMs: the tests'.)
const timedOut = (e) => e?.name === 'AbortError' && /timeout starting video source/i.test(e?.message || '')
const reaskMs = () => Number(window.__bridgeReaskMs) || 1000
// macOS's picker that failed as it was opened: "Could not start video source" (NotReadableError)
// within this long of the click, sooner than anyone closes one. Asked for once more by itself.
// (Electron's patch gives that same error for a picker macOS couldn't open and for one that was
// closed, where macOS says it was: whyFrom says both, and a later one isn't asked again.)
const QUICK_MS = 1200
const notStarted = (e) => e?.name === 'NotReadableError'
// What a picked screen is, for the log: its kind and its size (not its name: a window's title can
// be anything, and the log goes with a crash report).
const pickedOf = (stream) => {
  const s = stream?.getVideoTracks?.()[0]?.getSettings?.() || {}
  return { surface: s.displaySurface || null, w: s.width || null, h: s.height || null }
}

// The screen locked, or the computer asleep, when Watch a screen was clicked (the desktop app says:
// bridgeApp.screenHow, desktop/main.js screenAway): no app can take the screen then.
const lockedNow = () => screenErr(t("The screen is locked, and no app can take it until it's unlocked. Unlock it, then click Watch a screen."))
// It locked, or the computer slept (away), while a screen was being asked for, and none came: said as
// that, not as nothing picked. picker: it was macOS's own picker that was open.
const awayErr = (away, picker) => (picker
  ? screenErr(away === 'asleep' ? t("The computer went to sleep while macOS's picker was open, so nothing was picked. Click Watch a screen to open it again.") : t("The screen locked while macOS's picker was open, so nothing was picked. Click Watch a screen to open it again."))
  : screenErr(away === 'asleep' ? t('The computer went to sleep before Bridge AI could take the screen. Click Watch a screen to try again.') : t('The screen locked before Bridge AI could take it. Click Watch a screen to try again.')))
// Whether a screen asked for now goes to a picker someone picks in: the browser's, the system's
// dialog on Linux, or macOS's own (how: the desktop app's bridgeApp.screenHow); not the desktop app's
// own answer (the whole main screen: a Mac before macOS 15 or once Remote Screen has taken the
// screen, and Windows), where nothing is picked.
const pickedIn = (how) => { const app = window.bridgeApp; return !app || app.platform === 'linux' || !!how?.picker }

// getDisplayMedia said no (e): why, as far as can be told. In the desktop app, its own reason first
// (desktop/screenpick.js): Electron passes on only "Invalid capture constraints", whatever it was.
// Nothing picked (the picker closed, or Cancel there) is said too, as none, but only where there was
// a picker to pick in; and the screen locking (or the computer sleeping) while it was asked for is
// said as that (a: the try, with away when it did). The app's reason goes with it (app), for the log.
async function whyNot(e, a = null, shot = null) {
  const app = window.bridgeApp
  const said = app?.screenWhy ? await Promise.resolve(app.screenWhy(a?.asked || a?.at || 0)).catch(() => null) : null
  const how = a ? await a.how : null
  const err = a?.away && (!said?.why || said.why === 'locked') ? awayErr(a.away, app?.platform === 'darwin' && !!how?.picker) : whyFrom(e, said, how, shot)
  return Object.assign(err, { app: said?.why || null })
}
// macOS 14 in the desktop app (bridgeApp.screenByHelper): no picker of macOS's own, so the main screen,
// as Bridge AI Screen takes it (remote/helperStream.js), which needs Screen Recording for Bridge AI
// Screen. A video (Record the screen too) smoother than the stills' few a second.
async function helperMain(film, k) {
  const r = await window.bridgeApp.remote.sources()
  const all = (r?.sources || []).filter((x) => x.kind === 'screen')
  const s = all.find((x) => x.primary) || all[0]
  if (!s) {
    const off = r?.permission && r.permission !== 'ok'
    throw new DOMException(off ? "macOS isn't letting Bridge AI see the screen (system)" : r?.problem || 'No screen to watch', off ? 'NotAllowedError' : 'NotFoundError')
  }
  const a = pickAsked(k)
  return helperStream(s.id, { w: film ? a.width.max : 1920, h: film ? a.height.max : 1200, fps: film ? a.frameRate.max : 2 })
}
// shot: the call app whose window Capture takes with no picker, when there's one (said as the way round it).
function whyFrom(e, said, how = null, shot = null) {
  const app = window.bridgeApp
  const mac = app?.platform === 'darwin'
  switch (said?.why) {
    case 'off': return screenErr(t('Screen Recording is off for Bridge AI. Turn it on under System Settings › Privacy & Security › Screen & System Audio Recording, then watch a screen again.'), 'screen')
    case 'restricted': return screenErr(t("A profile on this Mac turns off Screen Recording for Bridge AI, so it can't watch a screen here."))
    case 'reopen': return screenErr(t('Screen Recording is on for Bridge AI, and macOS applies it once Bridge AI restarts.'), 'restart')
    case 'none':
      if (mac) return screenErr(t("macOS lists no screen for Bridge AI to watch, though Screen Recording is on for it. macOS can keep an answer that shows as on and doesn't take."), 'reset')
      // Linux asks which screen in a dialog of its own (Wayland): closed, there's none.
      return screenErr(app.platform === 'linux' ? t("No screen to watch: none was picked in the system's dialog, or none was found. Click Watch a screen to try again.") : t('Bridge AI found no screen to watch on this computer.'))
    case 'error': return screenErr(t("Couldn't list this computer's screens: {why}", { why: said.problem || e.message }))
    case 'page': return screenErr(t('This window shows another of your computers. Watch a screen from a Bridge AI window on this computer.'))
    case 'frame': return screenErr(t("Watch a screen from Bridge AI's own window: this page is inside another one."))
    case 'gone': return screenErr(t('The page changed while the screen was asked for. Click Watch a screen to try again.'))
    case 'locked': return lockedNow()
    case 'slow': return screenErr(mac ? t("macOS didn't list this computer's screens in time, so there was none to watch. Click Watch a screen to try again.") : t("The system didn't list this computer's screens in time, so there was none to watch. Click Watch a screen to try again."))
    default: break
  }
  // The system isn't letting the browser (or the app) see the screen (macOS's picker says so too).
  if (e?.name === 'NotAllowedError' && /system/i.test(e.message)) {
    if (mac) return screenErr(t('Screen Recording is off for Bridge AI. Turn it on under System Settings › Privacy & Security › Screen & System Audio Recording, then watch a screen again.'), 'screen')
    return screenErr(app ? t("This computer isn't letting Bridge AI see the screen.") : t("macOS isn't letting this browser see the screen. Turn on your browser under System Settings › Privacy & Security › Screen & System Audio Recording, in Screen Recording, then try again."))
  }
  // The capture didn't start in time: with macOS's picker in the desktop app, nothing picked in it
  // while it was asked (timedOut, above), else a screen that didn't start. Not "nothing picked".
  if (timedOut(e)) return screenErr(mac && how?.picker ? t("macOS's picker hasn't given a screen. If it closed or you can't see it, click Watch a screen to open it again.") : t("The screen didn't start in time. Click Watch a screen to try again."))
  // Asked without a click (Safari says InvalidAccessError, Chromium InvalidStateError).
  if (e?.name === 'InvalidStateError' || e?.name === 'InvalidAccessError' || /activation|gesture/i.test(e?.message || '')) return screenErr(t('Click Watch a screen here: the picker opens only from a click in this window.'), 'click')
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') {
    // The desktop app's own answer has no picker: never "nothing was picked" there.
    if (!pickedIn(how)) return screenErr(t("Bridge AI couldn't take the screen. Click Watch a screen to try again."))
    const text = !app ? t("Nothing was picked in the browser's picker. Click Watch a screen to pick the window or tab being shared.")
      : mac ? t("Nothing was picked in macOS's picker. Click Watch a screen to pick the window being shared.")
        : t('No screen was picked. Click Watch a screen to try again.')
    return Object.assign(screenErr(text), { none: true })
  }
  // (The browser's own words, "Could not start video source", are the log's: they say nothing to do.)
  if (notStarted(e) || e?.name === 'NotFoundError') {
    if (mac && how?.picker) return screenErr(shot ? t("No screen came from macOS's picker: it was closed, or macOS couldn't open it. Click Watch a screen to pick one, or Capture to keep a picture of {app}'s window without it.", { app: shot }) : t("No screen came from macOS's picker: it was closed, or macOS couldn't open it. Click Watch a screen to pick one."))
    return screenErr(t("That screen or window couldn't be started. Click Watch a screen to pick it again, or another one."))
  }
  return screenErr(e?.message || t("Couldn't watch that screen"))
}

export function MeetingsProvider({ children }) {
  const [rec, setRec] = useState(null) // { id, title, startedAt, paused, call, trouble, pausedFor, section }
  // The meeting this window is stopping: its mic let go, until the server has it stopped (its page
  // says so meanwhile, not that it records in another window).
  const [stopping, setStopping] = useState(null)
  // Switching machines would stop it: the device menu opens another window instead (Machines.jsx).
  useEffect(() => { document.documentElement.dataset.recording = rec ? '1' : '' }, [rec])
  const [screen, setScreen] = useState(null) // { label, kept, video } while a screen is watched (screen.js)
  const [shots, setShots] = useState(0) // pictures of the call's window Capture kept, with none watched
  const share = useRef(null)
  // Record the screen too (videorec.js), remembered on this device, offered only with a size picked
  // in Settings: the screen picked as recording starts, or watched, is kept as a video too. (Its tick
  // from before 3.27.0 isn't read: one left ticked then records nothing by itself.) film: the video
  // being made; shown: the stream it's made of (the one screen.js watches); screenNote: why the
  // screen isn't being recorded, when it was meant to be.
  const [video, setVideo] = useState(() => store.get(RECORD_SCREEN, false) === true)
  const recordScreen = (on) => { setVideo(!!on); store.set(RECORD_SCREEN, !!on) }
  // How big the video is made, as Settings › Meetings & Voice has it (meetings.screenVideo: Off
  // unless a size is picked), looked at again when the settings change. canFilm: the screen can be
  // recorded here, and is to be by itself (a size picked). With Off, only Record screen (on the
  // card or the recording bar) records it, for that meeting, at Small (filmSizeOf).
  const [size, setSize] = useState('off')
  const sizeNow = useRef(size)
  sizeNow.current = size
  // The rules made with Always for on a call's card (shared/capture.js), as Settings has them: a
  // meeting started anywhere records as the one that fits it says.
  const rules = useRef([])
  useEffect(() => {
    // (Off: this device's Record the screen too is let go too, so a size picked again later starts
    // with it unticked.)
    const look = () => api('/settings').then((x) => { rules.current = cleanRules(x?.effective?.meetings?.captureRules); const k = sizeOf(x?.effective?.meetings?.screenVideo); setSize(k); if (k === 'off' && store.get(RECORD_SCREEN, false) === true) recordScreen(false) }, () => {})
    look()
    window.addEventListener('bridge-settings', look)
    return () => window.removeEventListener('bridge-settings', look)
  }, [])
  const canFilm = () => sizeNow.current !== 'off' && canRecordScreen()
  const film = useRef(null)
  const shown = useRef(null)
  const [screenNote, setNote] = useState(null) // { text, fix }
  const setScreenNote = (x) => setNote(x == null ? null : typeof x === 'string' ? { text: x, fix: null } : { text: x.message, fix: x.fix || null })
  // A screen being picked (in macOS's or the browser's picker; 'app': being taken by the desktop
  // app itself), shown once it takes a moment; pickNo: the pick under way, so Cancel lets it go.
  const [picking, setPicking] = useState(false)
  const pickNo = useRef(0)
  const handle = useRef(null)
  // Calls on this computer and the recording as the server sees it (server calls.js).
  const { data: calls, refresh: refreshCalls } = usePoll(here() ? '/calls' : null, 2500)
  const callsAt = useRef(0)
  useEffect(() => { callsAt.current = Date.now() }, [calls])
  // (As they are now, for what's started from the shared state, which isn't made again with each
  // look at the calls: Resume recording asking whether another one records, the mic set for a call.)
  const callsNow = useRef(calls)
  callsNow.current = calls
  // A meeting in the room or on a call (one on this computer): how the mic is set (microphone()).
  // Not known here (a phone, or the computer not answering yet): the room.
  const inRoom = () => !(callsNow.current?.calls?.length)
  const room = useRef(true)

  // event: the calendar event it's for. Asks for the mic first: no meeting is made until you can
  // record. The call's sound is a bonus: without it, the mic still hears the room.
  const openMic = async () => {
    // The demo has no computer behind it: say so before asking for the mic.
    if (import.meta.env.MODE === 'demo') throw new Error(t('Recording a meeting needs Bridge AI on your computer.'))
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(window.bridgeNative || window.bridgeAndroid || matchMedia('(pointer: coarse)').matches
      ? t('Recording from your phone needs a secure connection: open your computer through your relay ({place} on the computer), not its plain Tailscale address.', { place: placeIn('phone') })
      : t('Recording needs the desktop app, or this page over HTTPS.'))
    room.current = inRoom()
    // Counted by its cause (the mic not allowed, or none there, in use or not starting), and said in words.
    try { return await micWithin(() => microphone(undefined, { room: room.current })) } catch (e) {
      const failure = e.name === 'NotAllowedError' ? 'fail.meeting.mic' : 'fail.meeting.noMic'
      countFailed(failure)
      if (!e.name) throw Object.assign(e, { failure }) // it never answered
      // In the desktop app on a Mac: the way to allow it (or reset it) there (Meetings.jsx shows it).
      const fix = await micRefused(e)
      if (fix) throw Object.assign(new Error(t('macOS is blocking the microphone for Bridge AI.')), { code: 'mic', stale: fix.stale, failure })
      throw Object.assign(new Error(e.name === 'NotAllowedError' ? micBlocked() : plainError(e)), { failure })
    }
  }
  // m: the meeting as the server made it (or took up again). from: how far in it is already, in
  // seconds, so the time carries on. at: when this window took it up, whatever its time says.
  // run: the start it's for (once). True once it's recording here; false when it was stopped while
  // its recorder started (taking), and so never taken up.
  const recordIt = async (m, mic, from = 0, run = null) => {
    refetch('/meetings') // its name on its tab and in the sidebar now, not at the next look
    const tk = { id: m.id, run, stop: null, gone: false }
    tk.over = new Promise((r) => { tk.end = r })
    taking.current = tk
    let h = null
    try {
      h = await record(m.id, { you: mic }, {
        onLevel: heardLevel,
        onTrouble: (t) => setRec((r) => (r ? { ...r, trouble: t } : r)),
        reopen: { you: () => microphone(undefined, { room: room.current }) },
        onGap: (ms) => setRec((r) => (r ? { ...r, missed: (r.missed || 0) + ms, missedAt: Date.now() } : r)),
        onStream: (src, s) => { if (src === 'you') film.current?.mic(s) },
        // Stopped on the server (the menu bar, the floating card, a phone, or by itself after the
        // call ended): stopped here too, at once, a phone as well (it doesn't look at /calls).
        onEnded: () => { if (taking.current === tk) tk.gone = true; else if (handle.current && handle.current === h) fns.current.stop() },
      })
      // Stopped somewhere else while it started (a phone, a browser tab, the floating card or the
      // menu bar through the server): the server says so now, and it isn't taken up. Paused there:
      // taken up paused.
      if (!tk.stop && !tk.gone) {
        const c = await api('/calls').catch(() => null)
        if (c && c.recording?.id !== m.id) tk.gone = true
        else tk.paused = c?.recording?.status === 'paused'
      }
    } catch (e) { if (taking.current === tk) taking.current = null; tk.end(); mic.getTracks().forEach((x) => x.stop()); throw e }
    if (taking.current === tk) taking.current = null
    if (tk.stop || tk.gone) {
      // The mic let go before anything is taken up here; the meeting opens, stopped.
      if (run && !tk.stop) run.gone = true
      await Promise.all([h.stop(), tk.stop])
      tk.end()
      setLevelsNow({})
      refetch('/meetings')
      refreshCalls()
      openMeeting(m.id)
      return false
    }
    tk.end()
    handle.current = h
    held.current = m.id
    const at = Date.now()
    if (tk.paused) h.pause()
    setRec({ id: m.id, title: m.title, startedAt: at - from * 1000, at, paused: !!tk.paused, ...(tk.paused ? { pausedAt: at } : {}), pausedMs: 0, call: m.call === 'on' ? 'on' : m.callWhy || null })
    openMeeting(m.id)
    return true
  }
  // The meeting this window is taking up, from when the server has made it (or opened it again)
  // until its recorder here is up (recordIt: the mic's sound set up, which takes a moment): { id,
  // run, stop, gone, paused, over }. stop: a Stop asked for it meanwhile (here, from the menu bar or
  // the floating card), which wins (stopTaking). gone: stopped somewhere else meanwhile, as the
  // server said; paused: paused there. over: settles once it's recording here or let go.
  const taking = useRef(null)
  // The meeting this window records (with handle): its id, for what has no rec of its own yet.
  const held = useRef(null)
  // Stop while this window's recorder is still starting: it wins. The meeting stops on the server
  // now (stopped everywhere, so nothing more is recorded), and the recorder is let go as soon as it's
  // up, without taking the meeting up. A Start after it is a meeting of its own (once). Settles once
  // it's let go.
  const stopTaking = () => {
    const tk = taking.current
    if (!tk) return undefined
    if (!tk.stop) {
      tk.stop = api(`/meetings/${encodeURIComponent(tk.id)}/stop`, { method: 'POST' }).catch(() => {})
      if (tk.run) tk.run.stopped = true
    }
    return tk.over
  }
  // A meeting that stopped when Bridge AI closed, which a recording starting now would carry on
  // (server meetings.js carryOn: its calendar event still on, or it stopped a moment ago): asked
  // first, Resume recording the default, at the top of the window (CallPrompt). Resolves with
  // 'resume', 'new', or null when the question was put away.
  const [carry, setCarry] = useState(null) // { m, done }
  const askCarry = (c) => new Promise((done) => {
    setCarry({ m: c, done: (how) => { setCarry(null); done(how) } })
    // The desktop app's window, when it's hidden (a call's notes taken from the menu bar).
    if (document.hidden) window.bridgeApp?.focusMain?.()
  })
  // One start at a time: a second click while one is asking for the mic or making the meeting (a
  // double click, Start recording and the floating card at once) is that same start, not a second
  // meeting recording beside it, whose mic nothing here could stop. go runs at once, so a picker it
  // opens still has the click's moment. Not once that start has been stopped (Stop, then Start again
  // at once): this one waits for it to be let go, then starts a meeting of its own; and one that
  // came before a Stop somewhere else (gone: the server said so as it started) starts its own too.
  // go(run): run is the start it's for, { p, stopped, gone }.
  const starting = useRef(null)
  const once = (go) => {
    const was = starting.current
    if (was && !was.stopped) return was.p.then((id) => (was.gone ? once(go) : id))
    const run = { stopped: false, gone: false }
    const now = () => { try { return Promise.resolve(go(run)) } catch (e) { return Promise.reject(e) } }
    run.p = (was ? was.p.then(now, now) : now()).finally(() => { if (starting.current === run) starting.current = null })
    starting.current = run
    return run.p
  }
  // picking: the screen to record (Record the screen too), asked for already (startNow), or here
  // before anything is waited on: a browser shows its picker only straight after a click. fresh:
  // a new meeting, picked over carrying on one that stopped when Bridge AI closed.
  const start = (o) => once((run) => startOne({ ...o, run }))
  // capture: what it records (shared/capture.js), 'notes' or 'screen' (the screen picked as it
  // starts, and watched); none given, as the rule that fits it says (a Not this one rule leaves a
  // Take notes you pressed as notes and sound), else notes and sound. rule: the rule it's from.
  const startOne = async ({ title, event, kind, picking, fresh = false, run = null, capture, rule = null } = {}) => {
    if (capture !== 'notes' && capture !== 'screen') {
      rule = ruled({ event })
      capture = rule?.choice || 'notes'
    }
    if (handle.current) {
      // Stopped somewhere else a moment ago, before this window noticed (the server says so): that
      // one is let go here, and this is a meeting of its own. Otherwise it's the one recording.
      const id = held.current
      const c = await api('/calls').catch(() => null)
      if (handle.current && held.current === id && (!c || c.recording?.id === id)) { letGo(picking); openMeeting(id); return id }
      if (handle.current && held.current === id) await stop()
    }
    if (picking === undefined) picking = pickFor(capture)
    if (!fresh && import.meta.env.MODE !== 'demo') {
      const c = await api('/meetings/carry-on', { method: 'POST', body: { event: event || null } }).then((r) => r.meeting, () => null)
      const how = c ? await askCarry(c) : 'new'
      if (how === 'resume') return recordOneAgain(c.id, { picking, run })
      if (how !== 'new') { letGo(picking); return null }
    }
    let mic, m
    try {
      mic = await openMic()
      // The call's sound is recorded by the server (on a Mac); this page records your mic.
      m = await api('/meetings', { method: 'POST', body: { title: title || `Meeting, ${when()}`, event, kind } })
    } catch (e) { mic?.getTracks().forEach((x) => x.stop()); letGo(picking); throw e }
    if (await recordIt(m, mic, 0, run)) { setRec((r) => (r?.id === m.id ? { ...r, capture, rule } : r)); screenFrom(m, picking) }
    else letGo(picking)
    return m.id
  }
  // Resume recording: a meeting that ended (stopped by mistake, or by itself) records again, the
  // same meeting from where it had got to. Not while another one records.
  const recordAgain = (id, o) => once((run) => recordOneAgain(id, { ...o, run }))
  const recordOneAgain = async (id, { picking, run = null } = {}) => {
    if (handle.current && rec.id === id) { letGo(picking); return id }
    const c = callsNow.current
    const other = handle.current ? rec : c?.recording && c.recording.id !== id ? c.recording : null
    if (other) { letGo(picking); throw new Error(t('"{title}" is recording. Stop it first.', { title: other.title })) }
    if (picking === undefined) picking = pickFirst()
    let mic
    try { mic = await openMic() } catch (e) { letGo(picking); throw e }
    let m
    try { m = await api(`/meetings/${encodeURIComponent(id)}/reopen`, { method: 'POST' }) } catch (e) { mic.getTracks().forEach((x) => x.stop()); letGo(picking); throw e }
    refreshCalls()
    if (await recordIt(m, mic, m.seconds || 0, run)) screenFrom(m, picking)
    else letGo(picking)
    return m.id
  }
  const changedAt = useRef(0) // when Pause or Resume was last pressed here
  const pauseHere = () => { handle.current.pause(); film.current?.pause(); setRec((r) => ({ ...r, paused: true, pausedAt: Date.now() })) }
  const resumeHere = () => { handle.current.resume(); film.current?.resume(); setRec((r) => ({ ...r, paused: false, pausedMs: r.pausedMs + (Date.now() - r.pausedAt) })) }
  const pause = async () => {
    if (!handle.current) return
    changedAt.current = Date.now()
    pauseHere()
    await api(`/meetings/${rec.id}/pause`, { method: 'POST' }).catch(() => {})
  }
  const resume = async () => {
    if (!handle.current) return
    changedAt.current = Date.now()
    await api(`/meetings/${rec.id}/resume`, { method: 'POST' }).catch(() => {})
    resumeHere()
  }
  // Someone on the call talking (the server hears the call): a look at the watched screen as each of
  // them starts, and every 15 s while one goes on, for whose name it shows. The server keeps the
  // text, not the picture; stop: it wants no more (it can't read pictures, or naming is off).
  const talk = useRef({ at: null, fresh: false, last: 0, off: false })
  useEffect(() => {
    const at = calls?.recording?.talking ?? null
    if (at != null && at !== talk.current.at) talk.current.fresh = true
    talk.current.at = at
  }, [calls])
  const glance = () => {
    const k = talk.current
    const now = Date.now()
    if (k.off || k.at == null || now - k.last < 4000 || !(k.fresh || now - k.last > 15000)) return false
    k.last = now
    k.fresh = false
    return true
  }
  // The screen or window to watch, in the browser's or macOS's own picker: { stream }, { error }
  // saying why it can't be (whyNot; error.none: nothing was picked), {} when Cancel let it go, or
  // { taken } when a later Watch a screen took its ask over (that one says how it goes).
  // For a video (Record the screen too): smooth, at most 1920 wide (the stills are no bigger), and
  // with its own sound where that can be the call's (a browser offers a tab's, the desktop app on
  // Windows what the computer plays) unless Bridge AI records the call's sound itself (call: a Mac).
  // Each Watch a screen: a line in the server's log once it's known how it went (server meetings.js
  // screenLine), so one that did nothing can be traced. from: where it was clicked ('bar', 'menu',
  // 'card', 'start' for Record the screen too as recording starts); how the screen was asked for
  // (the desktop app says: macOS's own picker, or its own answer); then picked, with its first look
  // and first picture or nothing from it, refused and why, cancelled, or no answer. A pick that
  // comes after its line (after no answer, or Cancel) writes another.
  const tries = useRef(0)
  const tryNow = useRef(null) // the try whose picker is up
  // The screen locked, or the computer asleep (the desktop app says: bridgeApp.onScreenAway): away
  // now ('locked', 'asleep' or null), n: how many times so far, last: the last way it went.
  const away = useRef({ away: null, n: 0, last: null })
  const attempt = (from) => {
    const app = window.bridgeApp
    // Asked as the click is answered, not waited on: the picker needs the click's moment.
    const how = app?.screenHow ? Promise.resolve(app.screenHow()).catch(() => null) : Promise.resolve(null)
    const a = { n: ++tries.current, from, at: Date.now(), mid: null, how, via: null, lines: 0, again: 0, awayN: away.current.n, away: null }
    how.then((h) => { a.via = h })
    return a
  }
  const tell = (a, x) => {
    if (!a) return
    const more = ++a.lines > 1
    a.how.then((how) => api('/meetings/screen-log', { method: 'POST', body: { n: a.n, from: a.from, via: !window.bridgeApp ? 'browser' : how?.picker ? 'macos-picker' : 'app', off: how?.off || null, meeting: a.mid || null, more, ...(a.took ? { took: a.took } : {}), ...(a.failed ? { failed: 1 } : {}), ...(a.away ? { away: a.away } : {}), ...x } })).catch(() => {})
  }
  // The screen went away (locked, or the computer slept) since try a began: how ('locked' or
  // 'asleep'), kept on it for what's said, or null.
  const awaySince = (a) => {
    const w = away.current
    if (!a.away && (w.away || w.n !== a.awayN)) a.away = w.away || w.last || 'locked'
    return a.away
  }
  // This page's ask for a screen still open (getDisplayMedia, not answered yet): { p, video, sound,
  // n (the try it's for now), by (the try that asked), at, done }. Chromium takes a page's asks for a
  // screen one at a time (user_media_client.cc, RequestQueue), so another asked for now would wait
  // behind it, opening nothing until it ends (macOS's picker: Chromium's 10 s; the desktop app's own
  // answer: desktop/screenpick.js). A Watch a screen while one is open (after Cancel, the minute's
  // note, the screen locking) takes it over instead, when it asks for as much: what's picked in it
  // is this try's.
  const asking = useRef(null)
  const pick = async ({ video: filmIt = false, call = false, from = 'other' } = {}) => {
    const app = window.bridgeApp
    const a = attempt(from)
    const no = (error) => { tell(a, { end: 'refused', said: error.message, ms: 0 }); return { error } }
    // A window of the desktop app showing another computer: the screen would be this one's, for a
    // meeting on that one (the app says no there too: desktop/senders.js permits).
    if (app && machineId) return no(screenErr(t('This window shows another of your computers. Watch a screen from a Bridge AI window on this computer.')))
    if (window.top !== window) return no(screenErr(t("Watch a screen from Bridge AI's own window: this page is inside another one.")))
    if (!navigator.mediaDevices?.getDisplayMedia) return no(screenErr(t('Watching a screen needs the desktop app, or a browser that can share one')))
    // The screen locked, or the computer asleep, as far as this page has heard: asked again (the
    // app looks again), and while it is, no picker is opened into it.
    if (away.current.away) {
      const h = await a.how
      if (h?.away || (!h && away.current.away)) return no(lockedNow())
      away.current = { ...away.current, away: null }
    }
    const sound = filmIt && !call && (!app || app.platform === 'win32')
    const n = ++pickNo.current
    tryNow.current = a
    // ('app': the desktop app's own answer, where nothing is picked.)
    const slow = setTimeout(() => { if (pickNo.current === n) setPicking(app && !pickedIn(a.via) ? 'app' : true) }, 400)
    // Nothing from the picker in a while: said on the meeting and the card, and Watch a screen
    // there again. (Still answered later, it's watched: the wait is only what's shown.) Where
    // nothing is picked (the desktop app's own answer), not said as a picker's.
    const late = setTimeout(() => {
      if (pickNo.current !== n) return
      setPicking(false)
      const e = awaySince(a) ? awayErr(a.away, app?.platform === 'darwin' && !!a.via?.picker)
        : !pickedIn(a.via) ? screenErr(t("The screen hasn't come yet. Click Watch a screen to try again."))
          // (On a call, Capture takes the call's own window with no picker: said as the way round it.)
          : app?.platform === 'darwin' && app?.callShot && callNow()?.app ? screenErr(t("macOS's picker hasn't given a screen. Click Capture to keep a picture of {app}'s window without it, or Watch a screen to open the picker again.", { app: callNow().app }))
            : screenErr(app?.platform === 'darwin' ? t("macOS's picker hasn't given a screen. If it closed or you can't see it, click Watch a screen to open it again.") : t("No screen has been picked yet. If the picker closed or you can't see it, click Watch a screen to open it again."))
      a.late = e.message
      setScreenNote(e)
      chan.current?.postMessage({ type: 'error', text: e.message })
      tell(a, { end: 'unanswered', ms: Date.now() - a.at, again: a.again })
    }, pickWait())
    const ask = () => {
      const was = asking.current
      if (was && !was.done && !was.ending && was.sound === sound && (was.video || !filmIt)) {
        if (was.n !== n) { a.took ||= was.by; was.n = n }
        a.asked ||= was.at
        return was
      }
      const x = { video: filmIt, sound, n, by: a.n, at: Date.now(), done: false }
      x.p = app?.screenByHelper ? helperMain(filmIt, sizeNow.current) : navigator.mediaDevices.getDisplayMedia({ video: filmIt ? pickAsked(sizeNow.current) : { frameRate: { ideal: 2, max: 5 } }, audio: sound, ...(sound ? { systemAudio: 'include' } : {}), selfBrowserSurface: 'exclude', surfaceSwitching: 'include' })
      x.p.then(() => { x.done = true }, () => { x.done = true })
      asking.current = x
      a.asked = x.at
      return x
    }
    try {
      let stream = null
      let x = null
      while (!stream) {
        x = ask()
        try { stream = await x.p } catch (e) {
          // Taken over by a later Watch a screen meanwhile: it's that one's to say.
          if (x.n !== n) return { taken: true }
          // A pick slower than Chromium lets a capture start: asked again (above), not said as none.
          // Not once the screen has locked or the computer slept since this try began: macOS's
          // picker can't be used then, and none is opened into it.
          // One that failed as it opened is asked for once more (QUICK_MS).
          const quick = notStarted(e) && !a.failed && Date.now() - x.at < QUICK_MS
          if (app?.platform !== 'darwin' || !(quick || timedOut(e)) || !(a.via || await a.how)?.picker || pickNo.current !== n || Date.now() - a.at >= pickWait() || awaySince(a)) throw e
          if (quick) a.failed = 1
          else a.again++
          await new Promise((r) => setTimeout(r, reaskMs()))
          if (pickNo.current !== n) return {}
        }
      }
      // Taken over by a later Watch a screen meanwhile: it watches what was picked.
      if (x.n !== n) return { taken: true }
      const ms = Date.now() - a.at
      // Cancelled, or asked again meanwhile: this one let go.
      if (pickNo.current !== n) { stream.getTracks().forEach((s) => s.stop()); tell(a, { end: 'released', ms, again: a.again, ...pickedOf(stream) }); return {} }
      Object.assign(a, { ms }, pickedOf(stream))
      return { stream, attempt: a }
    } catch (e) {
      if (pickNo.current !== n) return {}
      awaySince(a)
      const error = await whyNot(e, a, app?.callShot ? callNow()?.app || null : null)
      tell(a, { end: 'refused', why: `${e?.name || 'Error'}: ${e?.message || ''}`, app: error.app, said: error.message, ms: Date.now() - a.at, again: a.again })
      return { error }
    } finally {
      clearTimeout(slow)
      clearTimeout(late)
      if (pickNo.current === n) { setPicking(false); tryNow.current = null }
    }
  }
  // Cancel: the screen being picked let go, at once. An ask the desktop app is still answering
  // itself is ended there too (bridgeApp.screenCancel), so the next one isn't held behind it (and
  // isn't taken over meanwhile: ending); one still open in a picker (macOS's, a browser's) is taken
  // over by the next Watch a screen (asking, above).
  const cancelPick = () => {
    const a = tryNow.current
    pickNo.current++
    tryNow.current = null
    setPicking(false)
    if (!a) return
    const x = asking.current
    const end = window.bridgeApp?.screenCancel
    if (end && x && !x.done) {
      x.ending = true
      Promise.resolve(end()).then((ended) => { if (!ended) x.ending = false }, () => { x.ending = false })
    }
    tell(a, { end: 'cancelled', ms: Date.now() - a.at })
  }
  // The screen locking, or the computer going to sleep, and back (the desktop app says each,
  // desktop/main.js screenAway): kept for what's said. A screen being picked as it goes isn't asked
  // for again while it's away, and if none comes, that's what's said (awayErr), not nothing picked;
  // one the desktop app was answering itself ends at once (desktop/screenpick.js says locked).
  useEffect(() => {
    const app = window.bridgeApp
    if (!app?.onScreenAway) return
    let heard = false
    Promise.resolve(app.screenHow?.()).then((h) => { if (!heard && h) away.current = { away: h.away || null, n: Number(h.n) || 0, last: h.away || null } }, () => {})
    const off = app.onScreenAway((v) => {
      heard = true
      const now = v?.away || null
      away.current = { away: now, n: Number(v?.n) || away.current.n, last: now || away.current.last }
      if (now && tryNow.current) awaySince(tryNow.current)
    })
    return () => { try { off?.() } catch { /* gone */ } }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pickFirst = () => (video && canFilm() ? pick({ video: true, from: 'start' }) : null)
  // The screen picked as a meeting starts: chosen with Notes, sound and screen (watched, and a video
  // too as Record the screen too says, as Watch screen on the card does), else as Record the screen
  // too says. (film: whether a video of it is made, for screenFrom.)
  const pickFor = (capture) => {
    if (capture !== 'screen') return pickFirst()
    const f = video && canFilm()
    const p = pick({ video: f, from: 'start' })
    p.film = f
    return p
  }
  // The rule that fits a meeting starting now (app: its call's), unless it's Not this one.
  const ruled = ({ app = null, event = null } = {}) => { const r = ruleFor(rules.current, { app, event }); return r && r.choice !== 'skip' ? r : null }
  const letGo = (picking) => { picking?.then((r) => { if (!r.stream) return; r.stream.getTracks().forEach((x) => x.stop()); tell(r.attempt, { end: 'dropped', why: 'not needed: no recording to watch it for', ms: r.attempt?.ms }) }) }
  // The screen picked as recording started: watched and recorded, or why not, said on the meeting.
  const screenFrom = async (m, picking) => {
    if (!picking) return
    const r = await picking
    if (r.attempt) r.attempt.mid = m.id
    if (r.taken) return
    if (!r.stream) {
      const e = !r.error || r.error.none ? screenErr(t("The screen isn't being recorded: none was picked. Watch a screen to pick one.")) : r.error
      setScreenNote(e)
      toCard(e.message)
      return
    }
    if (!handle.current) { letGo(picking); return }
    await watchScreen({ id: m.id, stream: r.stream, video: picking.film ?? true, call: m.call === 'on', attempt: r.attempt }).catch(setScreenNote)
  }
  // Watch a screen (the window someone shares slides in): a picture each time it changes, and
  // Capture for one now. Asks which screen or window, in the browser's or macOS's own picker. With
  // Record the screen too, a video of it as well (and watched already, a video of it from now).
  // id, stream, call: the meeting just started, the screen picked as it did, and its call's sound.
  // from: where it was clicked; attempt: the try that picked stream (its line in the log).
  const watchScreen = async ({ id: mid = rec?.id, stream, video: filmIt = video && canFilm(), call = rec?.call === 'on', from = 'other', attempt: a = null } = {}) => {
    if (!handle.current) throw new Error(t('Start recording first'))
    if (share.current) { if (filmIt && !film.current && shown.current) await filmScreen(mid, shown.current, call); return }
    if (!stream) {
      const r = await pick({ video: filmIt, call, from })
      if (r.error) throw r.error
      if (!r.stream) return // Cancel, while it was being picked
      stream = r.stream
      a = r.attempt
      // Stopped meanwhile, or watching one already (picked as it started): this one isn't needed.
      if (!handle.current || share.current) { stream.getTracks().forEach((x) => x.stop()); tell(a, { end: 'dropped', why: handle.current ? 'watching another screen already' : 'the recording stopped', ms: a?.ms }); return }
    }
    if (a) a.mid = mid
    talk.current.off = false
    // Its first look and first picture (ms after it was picked), for its line: written with the
    // first picture, when it stops, or after lookWait; nothing at all from it by then is said.
    const t0 = Date.now()
    const got = { look: null, blank: null, picture: null }
    let waitLook = null
    let told = false
    const told1 = (end) => {
      if (told) return
      told = true
      clearTimeout(waitLook)
      if (a) tell(a, { end, ms: a.ms, again: a.again, surface: a.surface, w: a.w, h: a.h, ...got, waited: Date.now() - t0 })
    }
    const w = watchShare(stream, {
      // Counted when kept: the server leaves out a change whose words are the last picture's.
      // Then cropped to what's shared in it, here (cropping.jsx).
      onPicture: async (blob, kind) => {
        if (got.picture == null) { got.picture = Date.now() - t0; told1('picked') }
        const r = await sendPicture(mid, blob, { kind, source: w.label })
        if (r?.kept !== false) { setScreen((x) => (x ? { ...x, kept: x.kept + 1 } : x)); cropKept(mid, r, blob) }
        return r
      },
      onLook: (x) => { got.look = Date.now() - t0; got.blank = !!x.blank },
      glance,
      onGlance: (blob) => sendGlance(mid, blob).then((r) => { if (r.stop) talk.current.off = true }, () => {}),
      onEnd: () => { told1('stopped'); share.current = null; shown.current = null; film.current?.stop(); setScreen(null); window.bridgeApp?.watching?.(false) },
    })
    share.current = w
    shown.current = stream
    setScreen({ label: w.label, kept: 0, video: null })
    setScreenNote(null)
    if (a?.late) chan.current?.postMessage({ type: 'unsaid', text: a.late })
    window.bridgeApp?.watching?.(true)
    waitLook = setTimeout(() => {
      if (share.current !== w) return
      if (got.look == null) {
        const e = screenErr(t('Nothing has come from {name} since it was picked. Click Stop watching the screen, then Watch a screen to pick it again.', { name: w.label }))
        setScreenNote(e)
        chan.current?.postMessage({ type: 'error', text: e.message })
      }
      told1('picked')
    }, lookWait())
    if (filmIt) await filmScreen(mid, stream, call)
  }
  // Why the screen isn't being recorded, on the floating card too (once, as it happens), with the
  // meeting's sound going on: the card is where it was started from, often with the window hidden.
  const toCard = (text) => chan.current?.postMessage({ type: 'error', text: `${text} ${t('Your sound is recorded as usual.')}` })
  // The video of the screen being watched, at the size Settings has (videorec.js SIZES; Small with
  // Off, where only Record screen gets here): its size as it grows, and why, if it stops before the
  // screen does (the disk nearly full).
  const filmScreen = async (mid, stream, call) => {
    if (film.current) return
    try {
      const f = await recordVideo(mid, stream, {
        mic: handle.current?.stream?.('you'),
        call,
        size: filmSizeOf(sizeNow.current),
        label: stream.getVideoTracks()[0]?.label || '',
        onSize: (s) => setScreen((x) => (x?.video ? { ...x, video: { ...x.video, ...s } } : x)),
        onEnd: (why) => {
          if (film.current === f) film.current = null
          setScreen((x) => (x ? { ...x, video: null } : x))
          if (why) { const text = t('The screen stopped being recorded: {why}', { why }); setScreenNote(text); toCard(text) }
        },
      })
      if (!handle.current || shown.current !== stream) { f.stop(); return }
      film.current = f
      if (handle.current.paused) f.pause()
      setScreen((x) => (x ? { ...x, video: { bytes: 0, free: null, seconds: 0, sound: f.sound, size: f.size } } : x))
    } catch (e) { const text = t("The screen isn't being recorded: {why}", { why: e.message }); setScreenNote(text); toCard(text) }
  }
  // Capture: what's on the screen being watched, now. With none watched, on a call on a Mac, one
  // picture of the call's own window, which the desktop app finds by the call app the server found on
  // the meeting (desktop/callshot.js: Teams' meeting window, not its sharing bar or small call window),
  // with no picker to click in, cropped to what's shared in it as the screen's pictures are. Each
  // click is a line in the server's log (meetings.js captureLine): where it was clicked, what it took
  // (the screen watched, its kind and size, or the call app's window and its size; never a window's
  // title) and how it went. The card hears how it went (captured, or the error), to say so.
  // from: 'bar', 'menu', 'card' or 'other'.
  const caps = useRef(0)
  const keptIds = useRef({ call: new Set(), watched: new Set() }) // what Capture kept, for Undo on the card
  useEffect(() => { setShots(0); keptIds.current = { call: new Set(), watched: new Set() } }, [rec?.id])
  // The call app whose window Capture takes: one the server found on this meeting and hears on a call
  // now (a meeting goes on recording after its call ends, and the app's other windows are chats), with
  // a browser's call window as the server picked it (browser: none yet, said why on a click).
  const callNow = () => {
    const c = callsNow.current
    const r = c?.recording
    const apps = r && rec && r.id === rec.id ? r.callApps || [] : []
    const on = Array.isArray(c?.calls) ? c.calls : []
    for (const app of apps) {
      const live = on.find((x) => x?.app === app)
      if (!live) continue
      return { app, browser: !!live.browser, window: r.callWindow?.app === app && Number.isInteger(r.callWindow.id) ? r.callWindow.id : null }
    }
    return null
  }
  const capture = async ({ from = 'other' } = {}) => {
    const n = ++caps.current
    const at = Date.now()
    const mid = rec?.id || held.current || null
    const line = (x) => api('/meetings/capture-log', { method: 'POST', body: { n, from, meeting: mid, ms: Date.now() - at, ...x } }).catch(() => {})
    // (Said at once, so the card waits for how it went rather than taking it as no answer.)
    chan.current?.postMessage({ type: 'capturing', n })
    const keptNow = (c, kind) => { if (c?.id) keptIds.current[kind].add(c.id); chan.current?.postMessage({ type: 'captured', n, meeting: mid, cid: c?.id || null }) }
    const w = share.current
    if (w) {
      let got
      try { got = await w.now() } catch (e) {
        const err = e?.code === 'stopped' ? screenErr(t('The screen stopped being watched, so there was nothing to keep. Click Watch a screen to pick it again.'))
          : e?.code === 'nothing' ? screenErr(t("Nothing has come from {name} yet, so there was nothing to keep. If it's minimized or closed, open it, or click Stop watching the screen and pick it again.", { name: w.label }))
            : screenErr(t("The picture wasn't kept: {why}", { why: e?.message || String(e) }))
        // (What was said names the window watched by its title when nothing came from it: not logged then.)
        line({ via: 'watched', end: 'failed', why: e?.code || 'error', said: e?.code === 'nothing' ? null : err.message, ...pickedOf(shown.current) })
        throw err
      }
      line({ via: 'watched', end: got?.kept === false ? 'not-kept' : 'kept', last: !!got?.last, ...pickedOf(shown.current), w: got?.w ?? null, h: got?.h ?? null })
      keptNow(got?.c, 'watched')
      return
    }
    const call = callNow()
    const app = window.bridgeApp
    if (!call || !app?.callShot) {
      const err = screenErr(call ? t('Watch a screen first: click Watch a screen and pick the window being shared.') : t('Watch a screen first: click Watch a screen and pick the window or screen being shared.'))
      line({ via: 'none', end: 'refused', why: !call ? 'no call app on a call on this meeting' : 'no call window to take here (not the desktop app on a Mac)', said: err.message })
      throw err
    }
    // A call in a browser: its window is known only once the server has picked it, which it does only
    // with the call's window watched by itself (Settings › Meetings & Voice › Screen).
    if (call.browser && call.window == null) {
      const s = await api('/settings').catch(() => null)
      const err = s?.effective?.meetings?.screenWatch === true
        ? screenErr(t("Bridge AI hasn't found which {app} window has the call yet: it looks every few seconds. Click Capture again in a moment.", { app: call.app }))
        : screenErr(t("Capture for a call in a browser needs Settings › Meetings & Voice › Screen › Watch the call's window by itself on, so Bridge AI knows which window has the call."), 'settings')
      line({ via: 'call-window', app: call.app, end: 'refused', error: 'no-call-window', why: s?.effective?.meetings?.screenWatch === true ? 'its call window not found yet' : "Watch the call's window by itself is off", said: err.message })
      throw err
    }
    const r = await Promise.resolve(app.callShot(call)).catch((e) => ({ error: 'failed', why: e?.message || String(e) }))
    if (!r?.png) {
      const err = callShotErr(r, call.app)
      line({ via: 'call-window', app: call.app, end: 'refused', error: r?.error || 'none', why: r?.why || null, w: r?.w ?? null, h: r?.h ?? null, said: err.message })
      throw err
    }
    try {
      const blob = await asStill(r.png)
      const c = await sendPicture(mid, blob, { kind: 'screen', source: call.app })
      setShots((k) => k + 1)
      cropKept(mid, c, blob)
      line({ via: 'call-window', app: call.app, end: 'kept', w: r.w ?? null, h: r.h ?? null })
      keptNow(c, 'call')
    } catch (e) {
      const err = screenErr(t("The picture wasn't kept: {why}", { why: e?.message || String(e) }))
      line({ via: 'call-window', app: call.app, end: 'failed', why: 'sending it', w: r.w ?? null, h: r.h ?? null, said: err.message })
      throw err
    }
  }
  // Undo on the card took a picture Capture kept back out of the meeting: counted one less.
  const uncaptured = (cid) => {
    const k = keptIds.current
    if (k.call.delete(cid)) setShots((x) => Math.max(0, x - 1))
    else if (k.watched.delete(cid)) setScreen((x) => (x ? { ...x, kept: Math.max(0, x.kept - 1) } : x))
  }
  const unwatch = () => share.current?.stop()
  // (Its meeting from held, not rec: a Stop asked before this window has drawn the recording, or from
  // a button drawn before it started.)
  const stop = async () => {
    if (!handle.current) return stopTaking()
    // A screen still being picked is let go: its wait, ending later, would say on the next
    // recording that nothing was picked.
    if (tryNow.current) cancelPick()
    // The video's last pieces go before the meeting is stopped.
    const f = film.current
    share.current?.stop()
    const id = held.current
    const h = handle.current
    handle.current = null
    held.current = null
    setStopping(id)
    setRec(null)
    setLevelsNow({})
    setScreenNote(null)
    try {
      await Promise.all([h.stop(), f?.stop()])
      await api(`/meetings/${id}/stop`, { method: 'POST' }).catch(() => {})
    } finally { setStopping(null) }
    refetch('/meetings') // the lists show it stopped now (its menu offers Archive and Delete again)
    refreshCalls()
  }
  // Notes for a call that just started: named after the calendar event on now, if there is one
  // (picked: the one chosen in its prompt, with more than one on).
  // capture: chosen on its card ('notes' or 'screen'); none, as the rule that fits it says. rule:
  // the rule it was chosen by (a call a rule started).
  const startForCall = (app, picked, { fresh = false, capture = null, rule = null } = {}) => once(async (run) => {
    let picking = capture ? pickFor(capture) : pickFirst()
    const event = picked?.title ? picked : await eventNow(app)
    if (!capture) {
      rule = ruled({ app, event })
      capture = rule?.choice || 'notes'
      if (capture === 'screen' && !picking?.film) { letGo(picking); picking = pickFor('screen') }
    }
    return startOne({ title: event?.title || `${app} call, ${when()}`, event, picking, fresh, run, capture, rule })
  })
  // Recording now, from the sidebar: for the calendar event on now (its name and people), if there
  // is one.
  const startNow = () => once(async (run) => {
    let picking = pickFirst()
    const event = await eventNow()
    const rule = ruled({ event })
    if (rule?.choice === 'screen') { letGo(picking); picking = pickFor('screen') }
    return startOne(event ? { title: event.title, event, picking, run, capture: rule?.choice || 'notes', rule } : { picking, run, capture: rule?.choice || 'notes', rule })
  })
  // A call's choice made by a rule, or on a phone (the server's go, /api/calls): this window starts
  // it, once it has it (POST /api/calls/go: only one window does, the desktop app's when it's
  // open). Why it couldn't is said back, and the card asks instead.
  const goSeen = useRef(0)
  useEffect(() => {
    const p = calls?.prompt
    const g = p?.go
    if (!g || g.taken || g.failed || g.late || goSeen.current === g.n || machineId || handle.current || taking.current) return
    goSeen.current = g.n
    api('/calls/go', { method: 'POST', body: { n: g.n, app: !!window.bridgeApp } }).then((r) => {
      if (!r?.ok) return
      return startForCall(p.app, g.event?.title ? g.event : null, { capture: g.choice, rule: g.rule || null })
        .catch((e) => api('/calls/go', { method: 'POST', body: { n: g.n, failed: e.message } }).catch(() => {}))
    }).catch(() => {}).finally(() => refreshCalls())
  }, [calls]) // eslint-disable-line react-hooks/exhaustive-deps
  // A new section from here (a lap).
  const section = async (title) => {
    if (!rec) throw new Error(t('Start recording first'))
    const r = await newSection(rec.id, title)
    if (r.section) setRec((x) => (x ? { ...x, section: r.section.title } : x))
    return r
  }
  // Stopped somewhere else (by itself after the call ended, or the desktop app's floating card when
  // this is a browser tab): stop the mic here. Paused or resumed there: follow.
  useEffect(() => {
    if (!handle.current || !rec || !calls || callsAt.current - rec.at < 4000) return
    if (calls.recording?.id !== rec.id) { stop(); return }
    const paused = calls.recording.status === 'paused'
    if (paused !== rec.paused && callsAt.current - changedAt.current > 4000) (paused ? pauseHere : resumeHere)()
  }, [calls]) // eslint-disable-line react-hooks/exhaustive-deps
  // A call started on this computer while it records in a room, or ended: the mic set for that.
  useEffect(() => {
    if (!handle.current || !rec || !calls || inRoom() === room.current) return
    room.current = inRoom()
    handle.current.swap('you')
  }, [calls]) // eslint-disable-line react-hooks/exhaustive-deps
  // Renamed (here, on the floating card, on its page, on another device) or named after another
  // calendar event: its name here follows. Away from the computer, from the list of meetings.
  const retitledAt = useRef(0)
  const retitle = (title) => { retitledAt.current = Date.now(); setRec((r) => (r && title ? { ...r, title } : r)) }
  const { data: listed } = usePoll(rec && !here() ? '/meetings' : null, 8000)
  useEffect(() => {
    if (!rec || Date.now() - retitledAt.current < 4000) return
    const title = calls?.recording?.id === rec.id ? calls.recording.title : listed?.meetings?.find((x) => x.id === rec.id)?.title
    if (title && title !== rec.title) setRec((r) => (r ? { ...r, title } : r))
  }, [calls, listed]) // eslint-disable-line react-hooks/exhaustive-deps
  // The floating card: what's recording, and Pause, Resume and Stop from it.
  const fns = useRef(null)
  fns.current = { pause, resume, stop, start, recordAgain, startForCall, section, watchScreen, capture: () => capture({ from: 'card' }), unwatch, cancelPick, stopVideo: () => film.current?.stop(), recordScreen: () => watchScreen({ from: 'card', video: true }), uncaptured, noteScreen: setScreenNote, mine: (id) => !!handle.current && held.current === id, starting: (id) => !handle.current && taking.current?.id === id }
  const chan = useRef(null)
  useEffect(() => {
    const ch = new BroadcastChannel(MEETINGS_CHANNEL)
    chan.current = ch
    ch.onmessage = (e) => {
      const d = e.data || {}
      // (Watch a screen and its Cancel come from the floating card.)
      // (Record screen and its stop too: the screen being watched recorded from now, or no longer.)
      // (Stop with its meeting's id: the card's, for one this window may still be starting, done
      // here only when it's this window's.)
      if (d.type === 'op' && d.op === 'stop' && d.id && fns.current.starting(d.id)) Promise.resolve().then(() => fns.current.stop()).catch((err) => ch.postMessage({ type: 'error', text: err.message }))
      if (d.type === 'op' && handle.current && (!d.id || fns.current.mine(d.id)) && fns.current[d.op] && ['pause', 'resume', 'stop', 'section', 'capture', 'watchScreen', 'recordScreen', 'stopVideo', 'unwatch', 'cancelPick'].includes(d.op)) Promise.resolve().then(() => (d.op === 'watchScreen' ? fns.current.watchScreen({ from: 'card' }) : fns.current[d.op]())).catch((err) => { if (d.op === 'watchScreen' || d.op === 'recordScreen') fns.current.noteScreen(err); ch.postMessage({ type: 'error', text: err.message }) })
      if (d.type === 'hello') ch.postMessage({ type: 'hello-back' })
      if (d.type === 'uncaptured' && typeof d.cid === 'string') fns.current.uncaptured(d.cid)
    }
    // resume: carry on the meeting that stopped when Bridge AI closed (the floating card asked);
    // fresh: a new meeting instead. done: told how it went once it's tried, null or why not (the
    // menu bar's Take notes and Start recording, which say why where no card is showing).
    const onStart = (e) => {
      const d = e.detail || {}
      const said = typeof d.done === 'function' ? d.done : () => {}
      // (capture: chosen on the card or in the menu bar, 'notes' or 'screen'.)
      const capture = ['notes', 'screen'].includes(d.capture) ? d.capture : null
      const go = typeof d.resume === 'string' ? fns.current.recordAgain(d.resume) : d.app ? fns.current.startForCall(d.app, d.event, { fresh: !!d.fresh, capture }) : fns.current.start({ ...d, capture })
      go.then(() => said(null), (err) => { said(String(err?.message || err)); ch.postMessage({ type: 'error', text: err.message }) })
    }
    // Watch a screen from the floating card (the desktop app sends it here, as a click), or Record
    // screen (video: watched and recorded): why not, on the meeting and on the card. The picker
    // wanting a click in this window itself: this window brought to the front (done tells the app,
    // desktop/main.js) to say click it here. Not the window recording (the meeting records in
    // another one): that one watches.
    const onWatch = (e) => {
      const done = typeof e?.detail?.done === 'function' ? e.detail.done : null
      const filmIt = e?.detail?.video === true
      if (!handle.current) { ch.postMessage({ type: 'op', op: filmIt ? 'recordScreen' : 'watchScreen' }); done?.(null); return }
      fns.current.watchScreen({ from: 'card', ...(filmIt ? { video: true } : {}) }).then(() => done?.(null), (err) => {
        const click = err.fix === 'click'
        fns.current.noteScreen(err)
        ch.postMessage({ type: 'error', text: click ? t('Click Watch a screen in the Bridge AI window: the picker opens only from a click there.') : filmIt ? `${err.message} ${t('Your sound is recorded as usual.')}` : err.message })
        if (click && !done) window.bridgeApp?.focusMain?.()
        done?.(click ? { focus: true } : null)
      })
    }
    // From the menu bar: done here when this window is recording that meeting (Stop: or still
    // starting it, which it then never takes up), otherwise on the server (a browser tab recording
    // it stops its mic when it sees so).
    const onOp = (e) => {
      const { op, id } = e.detail || {}
      const go = op === 'dismiss' ? () => api('/calls/dismiss', { method: 'POST' })
        : !id || !['pause', 'resume', 'stop', 'keep'].includes(op) ? null
        : op === 'stop' && fns.current.starting(id) ? fns.current.stop
        : op !== 'keep' && fns.current.mine(id) ? fns.current[op]
        : () => api(`/meetings/${encodeURIComponent(id)}/${op}`, { method: 'POST' })
      if (go) Promise.resolve().then(go).catch((err) => ch.postMessage({ type: 'error', text: err.message }))
    }
    window.addEventListener('bridge-meeting-start', onStart)
    window.addEventListener('bridge-watch-screen', onWatch)
    window.addEventListener('bridge-meeting-op', onOp)
    return () => { ch.close(); window.removeEventListener('bridge-meeting-start', onStart); window.removeEventListener('bridge-watch-screen', onWatch); window.removeEventListener('bridge-meeting-op', onOp) }
  }, [])
  // In the desktop app, closing the window mid-meeting hides it instead, so the recording goes on.
  // On a phone the screen stays on while it records: locked, the phone stops the mic.
  useEffect(() => {
    window.bridgeNative?.post?.({ type: 'recording', on: !!rec })
    window.bridgeAndroid?.recording?.(!!rec)
    if (!rec) return
    let lock = null
    // Hidden, the browser lets the lock go; back in front, it's asked for again.
    const hold = () => {
      if (document.hidden) { lock = null; return }
      if (!lock) navigator.wakeLock?.request('screen').then((l) => { lock = l; l.addEventListener('release', () => { if (lock === l) lock = null }) }, () => {})
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => { document.removeEventListener('visibilitychange', hold); lock?.release().catch(() => {}) }
  }, [!!rec]) // eslint-disable-line react-hooks/exhaustive-deps
  // What this window records, until the meeting is stopped on the computer and its last sound is
  // there: for what would cut it short to say so first (first.jsx, and the desktop app's own menu,
  // quit and restart: desktop/meethold.js).
  const holds = rec?.id || stopping
  const holdsTitle = useRef('')
  if (rec) holdsTitle.current = rec.title
  useEffect(() => {
    window.bridgeApp?.recording?.(!!holds, { id: holds, title: holdsTitle.current })
    setRecordingHere(holds ? { id: holds, title: holdsTitle.current, stop: () => fns.current.stop() } : null)
  }, [holds, rec?.title])
  useEffect(() => () => setRecordingHere(null), [])
  // The page closed or loaded again with the browser's own buttons mid-meeting: the browser asks
  // first, in its own words (it takes none of a page's). Not in the desktop app, where a page saying
  // no is never shown: the app asks itself.
  useEffect(() => {
    if (window.bridgeApp) return
    const ask = (e) => { if (handle.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [])
  // Closing the window mid-meeting: what's been sent is kept, and the meeting is stopped there.
  useEffect(() => {
    const bye = () => { if (handle.current && rec) navigator.sendBeacon?.(`${BASE}/api/meetings/${rec.id}/stop`) }
    window.addEventListener('pagehide', bye)
    return () => window.removeEventListener('pagehide', bye)
  }, [rec])

  // The floating card hears the recording's state as it changes and its time each second, and your
  // mic's level as a meter's bars change ('level'), not ten times a second with everything else.
  useEffect(() => {
    // (canFilm: Record screen on the card, wherever the screen can be recorded: with Settings at Off
    // too, for that meeting.)
    // (callShot: the call app whose window Capture takes with no screen watched, and shots: how many
    // it has kept in this meeting.)
    // (capture and rule: what it was started to record, and the rule that said so, for the card's words.)
    const say = () => chan.current?.postMessage({ type: 'state', rec: rec && { id: rec.id, title: rec.title, paused: rec.paused, section: rec.section || null, capture: rec.capture || 'notes', rule: rec.rule || null }, elapsed: elapsedOf(rec), you: levelsNow.you || 0, screen, picking, canWatch: !!navigator.mediaDevices?.getDisplayMedia, canFilm: canRecordScreen(), size, callShot: window.bridgeApp?.callShot ? callNow()?.app || null : null, shots })
    say()
    if (!rec || rec.paused) return
    const t = setInterval(say, 1000)
    return () => clearInterval(t)
  }, [rec, screen, picking, size, shots, calls?.recording?.callApps?.[0]]) // eslint-disable-line react-hooks/exhaustive-deps
  // The mic's level, from the recorder ten times a second: the meters follow it, and the card's
  // when its bars change.
  const barsSent = useRef(-1)
  function heardLevel(v) {
    setLevelsNow(v)
    const b = barsOf(v.you)
    if (b !== barsSent.current) { barsSent.current = b; chan.current?.postMessage({ type: 'level', you: v.you || 0 }) }
  }
  // The computer under strain while the screen's video is made: fewer frames, smaller, until it
  // eases (said on the meeting and the card: strainWords). The sound and the rest record as before.
  // (What it was asked for before is put back after: a screen watched first, at a few frames a
  // second, keeps that.)
  const hot = !!calls?.recording?.strain?.hot && calls.recording.id === rec?.id
  const filming = !!screen?.video
  const lowered = useRef(null) // { track, was }
  useEffect(() => {
    // (The video's own copy of the screen, videorec.js: the pictures kept as it changes stay as they are.)
    const track = film.current?.track
    const l = lowered.current
    const light = (v) => setScreen((x) => (x?.video ? { ...x, video: { ...x.video, light: v } } : x))
    if (hot && filming && track?.applyConstraints && l?.track !== track) {
      // (A browser that doesn't say what it was asked for: as its size has it.)
      const said = track.getConstraints?.() || {}
      const was = Object.keys(said).length ? said : sizeAsked(film.current.size)
      lowered.current = { track, was }
      track.applyConstraints({ ...was, ...LIGHT_VIDEO }).then(() => { if (lowered.current?.track === track) light(true) }, () => { if (lowered.current?.track === track) lowered.current = null })
    } else if ((!hot || !filming) && l) {
      lowered.current = null
      if (l.track.readyState === 'live') l.track.applyConstraints(l.was).catch(() => {})
      light(false)
    }
  }, [hot, filming])
  // (callShot: the call app whose window Capture takes with no screen watched, on a Mac; shots: how
  // many pictures of it are kept.)
  const callShot = window.bridgeApp?.callShot ? callNow()?.app || null : null
  const value = useMemo(() => ({ rec, stopping, start, recordAgain, startNow, pause, resume, stop, section, refreshCalls, startForCall, retitle, screen, watchScreen, capture, unwatch, picking, cancelPick, video, recordScreen, size, screenNote, noteScreen: setScreenNote, clearScreenNote: () => setScreenNote(null), stopVideo: () => film.current?.stop(), carry, callShot, shots }), [rec, stopping, screen, picking, video, size, screenNote, carry, callShot, shots]) // eslint-disable-line react-hooks/exhaustive-deps
  const callsValue = useMemo(() => ({ calls, refreshCalls }), [calls, refreshCalls])
  return <Ctx.Provider value={value}><CallsCtx.Provider value={callsValue}>{children}</CallsCtx.Provider></Ctx.Provider>
}

// A computer under strain while a meeting records (server/strain.js; meetings.js strained says what
// it lowered), in words for the meeting and the floating card: why, what Bridge AI is doing less of
// (video: the screen's video was made lighter here), that the sound is recorded as before, and, when
// Bridge AI is using little of the computer, that the heat is mostly from something else. null when
// the computer isn't strained.
const andList = (parts) => { try { return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(parts) } catch { return parts.join(', ') } }
export function strainWords(s, { video = false } = {}) {
  if (!s?.hot) return null
  const lowered = s.lowered || []
  const what = [
    lowered.includes('words') && t('live words wait until each line is in'),
    lowered.includes('voices') && t('who spoke is worked out once it ends'),
    lowered.includes('assist') && t('AI Assist suggests every {n} minutes', { n: s.every }),
    lowered.includes('board') && t('the live board updates less often'),
    video && t('the screen video is 5 frames a second'),
  ].filter(Boolean)
  return [
    s.why === 'slowed' ? t('This computer is slowing itself down to stay cool.') : t('This computer is running hot.'),
    what.length ? t('To ease it, Bridge AI is doing less while it records: {list}.', { list: andList(what) }) : t("Bridge AI's recording is already light, so there's nothing to turn down."),
    t('Your sound is recorded as usual.'),
    s.ours != null && s.ours < 30 && (s.app ? t('Bridge AI is using {n}% of one core, so most of the heat is from {app} or other apps.', { n: s.ours, app: s.app }) : t('Bridge AI is using {n}% of one core, so most of the heat is from other apps.', { n: s.ours })),
  ].filter(Boolean).join(' ')
}

export const clock = (s) => { const t = Math.max(0, Math.round(s)); const h = Math.floor(t / 3600); const m = Math.floor((t % 3600) / 60); const ss = String(t % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
// How long a meeting was, in words ("16 min", "1 h 5 min"), so it doesn't read as a time of day.
export const length = (s) => {
  const n = Math.max(0, Math.round(s || 0))
  if (n < 60) return t('{n} s', { n })
  const m = Math.round(n / 60)
  return m < 60 ? t('{n} min', { n: m }) : m % 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{n} h', { n: m / 60 })
}

// A line to add a thought to the meeting's notes without going to it. Enter adds it.
export function QuickNote({ id, className = '', autoFocus = false, onAdded }) {
  const [text, setText] = useState('')
  const [said, setSaid] = useState(null)
  const add = async (e) => {
    e.preventDefault()
    const note = text.trim()
    if (!note) return
    try { await quickNote(id, note); setText(''); setSaid(t('Added to your notes')); onAdded?.() } catch (err) { setSaid(err.message) }
    setTimeout(() => setSaid(null), 1800)
  }
  return (
    <form className={`quick-note ${className}`} onSubmit={add}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Add a note, Enter to keep it')} aria-label={t('Add a note to this meeting')} autoFocus={autoFocus} />
      {said && <small className="muted" role="status">{said}</small>}
    </form>
  )
}

// In the top bar while recording: how long and what. Click opens the meeting; hover (or focus)
// shows Pause, Stop, New section, a quick note and the way to every meeting, with its name to
// change there (the pencil by it). Once clicked, the menu stays shut
// until the mouse has left: the meeting page has the same buttons, and the menu would sit over them.
export function RecordingPill() {
  const m = useMeetings()
  const elapsed = useElapsed(m?.rec)
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState(null)
  const timer = useRef(null)
  const shut = useRef(false)
  const wrap = useRef(null)
  if (!m?.rec) return null
  const show = () => { if (shut.current) return; clearTimeout(timer.current); setOpen(true) }
  // Open while its name is being typed, wherever the pointer goes.
  const hide = (ms = 300) => { clearTimeout(timer.current); timer.current = setTimeout(() => { if (!wrap.current?.querySelector('.mt-rename')) setOpen(false) }, ms) }
  return (
    <div className="rec-wrap" ref={wrap} onMouseEnter={show} onMouseLeave={() => { shut.current = false; hide() }} onFocus={show} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(':hover')) hide(0) }}>
      <button type="button" className={`rec-pill${m.rec.paused ? ' paused' : ''}`} onClick={() => { shut.current = true; clearTimeout(timer.current); setOpen(false); openMeeting(m.rec.id) }} aria-haspopup="true" aria-expanded={open} title={m.rec.paused ? t('{title}: paused. Click to open it.', { title: m.rec.title }) : t('{title}: recording. Click to open it.', { title: m.rec.title })}>
        <span className="rec-dot" aria-hidden="true" />
        <span className="rec-time"><Tick text={clock(elapsed)} /></span>
        <span className="rec-name">{m.rec.paused ? t('Paused') : shortTitle(m.rec.title)}</span>
      </button>
      {open && (
        <div className="rec-menu" role="dialog" aria-label={t('Recording')}>
          <div className="rec-menu-head"><span className="rec-menu-name"><MeetingName id={m.rec.id} title={m.rec.title} className="rec-menu-title" onRenamed={(v) => { setErr(null); m.retitle(v) }} onError={setErr} /></span>{err && <span className="error-text small" role="alert">{err}</span>}<span className="muted small">{m.rec.paused ? t('Paused') : t('Recording')} · {clock(elapsed)}{m.rec.section ? ` · ${m.rec.section}` : ''}</span></div>
          <div className="rec-menu-acts">
            {m.rec.paused
              ? <button type="button" className="btn small" onClick={m.resume}><Icon name="record" size={12} /> {t('Resume')}</button>
              : <button type="button" className="btn small" onClick={m.pause}><Icon name="pause" size={12} /> {t('Pause')}</button>}
            <SectionButton m={m} />
            <button type="button" className="btn small danger-soft" onClick={() => { setOpen(false); m.stop() }}><Icon name="stop" size={12} /> {t('Stop')}</button>
            <span className="rec-screen"><ScreenButton m={m} toNote /></span>
          </div>
          <QuickNote id={m.rec.id} />
          <div className="rec-menu-links">
            <button type="button" className="link-btn" onClick={() => { setOpen(false); openMeeting(m.rec.id) }}>{t('Open the meeting')}</button>
            <button type="button" className="link-btn" onClick={() => { setOpen(false); openMeetings() }}>{t('All meetings')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

// New section: the next part of the meeting starts here, like a lap on a stopwatch. It says which
// one started for a moment.
export function SectionButton({ m, small = true }) {
  const [said, setSaid] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!m?.rec) return null
  const go = async () => {
    try { const r = await m.section(); setSaid(r.section ? t('{name} started', { name: r.section.title }) : null) } catch (e) { setSaid(e.message) }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaid(null), 2200)
  }
  return (
    <>
      <button type="button" className={`btn${small ? ' small' : ''}`} onClick={go} title={t('Start the next part of the meeting here, like a lap. The transcript, your notes and the summary get a heading for each part.')}><Icon name="flag" size={12} /> {t('New section')}</button>
      {said && <span className="muted small rec-said" role="status">{said}</span>}
    </>
  )
}

// Watch a screen, or while one is watched, Capture (what's showing, now). The count is how many
// pictures of it are kept. While the picker is up: where to pick, and Cancel. Hidden where no screen
// can be shared at all (a phone), as Record the screen too is. toNote: why not is said on the meeting
// too (the top bar's menu, which closes as the pointer leaves it).
export function ScreenButton({ m, small = true, toNote = false }) {
  const [err, setErr] = useState(null)
  const [flash, setFlash] = useState(false)
  if (!m?.rec) return null
  const run = async (fn) => { setErr(null); m.clearScreenNote?.(); try { await fn() } catch (e) { setErr(e); if (toNote) m.noteScreen?.(e) } }
  const cls = `btn${small ? ' small' : ''}`
  if (!m.screen) {
    if (!navigator.mediaDevices?.getDisplayMedia) return null
    if (m.picking) {
      const app = window.bridgeApp
      // (The desktop app's own answer has no picker: it takes the main screen itself.)
      const where = m.picking === 'app' ? t('Bridge AI is taking the main screen.') : app?.platform === 'darwin' ? t("Pick the window or screen to watch in macOS's picker.") : app ? t("Pick the screen to watch in the system's picker.") : t("Pick the window or screen to watch in the browser's picker.")
      return <><button type="button" className={`${cls} mt-picking-btn`} aria-disabled="true" aria-busy="true"><Icon name="screen" size={12} /> {m.picking === 'app' ? t('Taking the screen…') : t('Picking a screen…')}</button><span className="muted small mt-picking" role="status">{where} <button type="button" className="link-btn" onClick={m.cancelPick}>{t('Cancel')}</button></span></>
    }
    // On a call on a Mac, Capture too: one picture of the call's own window, with no picker.
    return <><button type="button" className={cls} onClick={() => run(() => m.watchScreen({ from: toNote ? 'menu' : 'bar' }))} title={t('Pick the window or screen being shared. A picture is kept each time it changes, for your notes.')}><Icon name="screen" size={12} /> {t('Watch a screen')}</button>{m.callShot && <button type="button" className={`${cls} mt-call-shot${flash ? ' flash' : ''}`} onClick={() => run(async () => { await m.capture({ from: toNote ? 'menu' : 'bar' }); setFlash(true); setTimeout(() => setFlash(false), 600) })} title={t("Keep a picture of {app}'s window now, cropped to what's shared in it", { app: m.callShot })}><Icon name="camera" size={12} /> {t('Capture')}{m.shots ? ` · ${m.shots}` : ''}</button>}<ScreenWhy e={err} recording /></>
  }
  return (
    <>
      <button type="button" className={`${cls}${flash ? ' flash' : ''}`} onClick={() => run(async () => { await m.capture({ from: toNote ? 'menu' : 'bar' }); setFlash(true); setTimeout(() => setFlash(false), 600) })} title={t("Keep what's on {name} now", { name: m.screen.label })}><Icon name="camera" size={12} /> {t('Capture')}{m.screen.kept ? ` · ${m.screen.kept}` : ''}</button>
      <button type="button" className={cls} onClick={m.unwatch} title={t('Watching {name}. Click to stop.', { name: m.screen.label })}><Icon name="eye-off" size={12} /> {t('Stop watching the screen')}</button>
      <ScreenWhy e={err} recording />
    </>
  )
}

// Why a screen isn't watched (an Error from watchScreen, or the meeting's screen note: { text,
// fix }), with what to do about it there: Screen Recording's steps, Restart Bridge AI, or Reset and
// ask again (allowcall.jsx). recording: a restart stops the meeting, which it says first.
export function ScreenWhy({ e, recording = false, className = 'error-text small mt-screen-why', role = 'alert' }) {
  if (!e) return null
  const text = e.text ?? e.message
  const fix = ['screen', 'restart', 'reset'].includes(e.fix) && onThisComputer() ? e.fix : null
  // (settings: a switch in Settings › Meetings & Voice, opened there.)
  const open = e.fix === 'settings' ? <> <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'voice' } }))}>{t('Open')}</button></> : null
  return <span className={className || undefined} role={role || undefined}>{text}{fix && <ScreenFix fix={fix} recording={recording} />}{open}</span>
}
function ScreenFix({ fix, recording }) {
  const { data, refresh } = useScreenAccess()
  const a = useAllowCall('screen', { recording, started: data?.started, onAsked: refresh })
  if (fix === 'screen') { const s = allowSteps('screen', a, { link: true }); return <>{s.say} {s.acts}</> }
  // On, and applied once Bridge AI restarts: Restart Bridge AI. On, and still no screen: Reset and
  // ask again where it can, else what to do in System Settings.
  const stage = a.sure || a.said ? a.stage : fix === 'reset' ? (a.canReset ? 'restarted' : 'off') : 'opened'
  const s = allowSteps('screen', { ...a, stage }, { link: true })
  const say = a.sure || a.said || a.err ? s.say : fix === 'reset' && !a.canReset ? <span className="ac-say"> {t('In System Settings, remove Bridge AI from {list} with −, then turn it on again.', { list: t('Screen Recording') })}</span> : null
  return <>{say} {s.acts}</>
}

// Why a recording seems to be over: its call ended, its time on the calendar is up and it's gone
// quiet, or nobody's said anything for a long while.
export const endedWords = (r) => (r.endWhy === 'over' ? t("Its time on your calendar is up, and it's gone quiet.") : r.endWhy === 'quiet' ? t('Nobody has said anything for a while.') : r.callEndedApp ? t('The {app} call ended.', { app: r.callEndedApp }) : t('The call ended.'))

// When it stopped, as a time of day (with the day, when that wasn't today).
const stoppedAt = (iso) => { const d = new Date(iso); return d.toLocaleString(locale(), { ...(d.toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' }) }
// A recording starting while one that stopped when Bridge AI closed could carry on (useMeetings'
// carry): Resume recording, the default, or a new meeting.
function CarryOn({ c }) {
  return (
    <div className="call-prompt mt-carry" role="alertdialog" aria-label={t('Carry on recording?')}>
      <Icon name="meeting" size={15} />
      <span className="call-prompt-main"><b>{t('Recording of {title} stopped when Bridge AI closed at {time}', { title: c.m.title, time: stoppedAt(c.m.at) })}</b><small>{t('Carry on in that meeting, or start a new one?')}</small></span>
      <button type="button" className="btn small primary" autoFocus onClick={() => c.done('resume')}><Icon name="record" size={12} /> {t('Resume recording')}</button>
      <button type="button" className="btn small" onClick={() => c.done('new')}>{t('New meeting')}</button>
      <button type="button" className="ghost-btn" onClick={() => c.done(null)} aria-label={t('Cancel')} title={t('Cancel')}><Icon name="x" size={13} /></button>
    </div>
  )
}
// A recording Bridge AI (or the computer) stopped in the middle of (server meetings.js recover): said
// at the top of the window for a day after, as a meeting cut short, with Recover (what was recorded
// after its last line transcribed from the sound kept, then its notes written: meetings.js
// recoverCut), Resume recording and Open; any of them, or OK, and it isn't said again on any device.
// Not while something records.
const NOTICE_MS = 24 * 3600e3
function Stopped({ m }) {
  const { data } = usePoll('/meetings', 30_000)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [gone, setGone] = useState(null)
  const x = (data?.meetings || []).filter((y) => y.interrupted && !y.interrupted.seen && y.status === 'done' && y.id !== gone && Date.now() - Date.parse(y.interrupted.at) < NOTICE_MS)
    .sort((a, b) => String(b.interrupted.at).localeCompare(String(a.interrupted.at)))[0]
  if (!x || m?.rec) return null
  const seen = () => { setGone(x.id); api(`/meetings/${encodeURIComponent(x.id)}/interrupted`, { method: 'POST' }).catch(() => {}).finally(() => refetch('/meetings')) }
  const resume = async () => { setBusy('resume'); setErr(null); try { await m.recordAgain(x.id); seen() } catch (e) { setErr(e.message) } finally { setBusy(null) } }
  const recover = async () => {
    setBusy('recover'); setErr(null)
    try { await api(`/meetings/${encodeURIComponent(x.id)}/recover`, { method: 'POST' }); setGone(x.id); refetch('/meetings'); openMeeting(x.id) } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  return (
    <div className="call-prompt mt-stopped" role="alertdialog" aria-label={t('A meeting was cut short')}>
      <Icon name="alert" size={15} />
      <span className="call-prompt-main"><b>{t('A meeting was cut short: {title}', { title: x.title })}</b><small>{t('Recording stopped when Bridge AI closed at {time}. What was recorded is kept: Recover transcribes the rest and writes its notes, or Resume recording carries on in it.', { time: stoppedAt(x.interrupted.at) })}</small></span>
      <button type="button" className="btn small primary" disabled={!!busy} onClick={recover}><Icon name="refresh" size={12} /> {busy === 'recover' ? t('Recovering…') : t('Recover')}</button>
      {m?.recordAgain && <button type="button" className="btn small" disabled={!!busy} onClick={resume}><Icon name="record" size={12} /> {busy === 'resume' ? t('Starting…') : t('Resume recording')}</button>}
      <button type="button" className="btn small" onClick={() => { seen(); openMeeting(x.id) }}>{t('Open')}</button>
      <button type="button" className="ghost-btn" onClick={seen} aria-label={t('Got it')} title={t('Got it')}><Icon name="x" size={13} /></button>
      {err && <span className="error-text small" role="alert">{err}</span>}
    </div>
  )
}

// When a call starts with nothing recording ("Zoom call started.") and when the call a meeting was on
// ends ("Stop recording?"), at the top of the window. The floating card asks too. When a call
// starts: one choice (choice.jsx), Notes and sound, Notes, sound and screen, or Not this one, with
// Just this call or Always for its calendar, its app or people outside your company. Not this one
// always closes it, at once, even while notes are still starting (and then what was starting stops
// again). A call's notes that would carry on a meeting Bridge AI closed in the middle of offer
// Resume recording first (carryOn), and New meeting. A rule's choice says it's starting (the window
// starts it, above); one that couldn't asks as usual and says why. A call a rule said Not this one
// for: said quietly, with Take notes. On a phone (away from the computer): the computer's call, and
// the choice made there starts it on the computer. With nothing else to ask: a recording that
// stopped when Bridge AI closed (Stopped).
function useFarCalls(on) {
  const [data, setData] = useState(null)
  const look = useRef(() => {})
  look.current = () => api('/calls').then(setData, () => {})
  useEffect(() => {
    if (!on) return undefined
    look.current()
    const heard = () => look.current()
    // (Back in front, or the feed back after it dropped: asked again, as what changed meanwhile wasn't heard.)
    const shown = () => { if (!document.hidden) look.current() }
    window.addEventListener('bridge-calls', heard)
    document.addEventListener('visibilitychange', shown)
    return () => { window.removeEventListener('bridge-calls', heard); document.removeEventListener('visibilitychange', shown) }
  }, [on])
  return { data: on ? data : null, refresh: () => look.current() }
}
export function CallPrompt() {
  const m = useMeetings()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [gone, setGone] = useState(null) // the call (its start) Not this one was pressed for
  const goneRef = useRef(null) // the same, for notes still starting
  const { calls: mine, refreshCalls: refreshMine } = useCalls()
  // Away from the computer (a phone): its calls, asked as this opens and again only when the live
  // feed says its call's prompt changed (bridge-calls, server tellCalls), never on a timer: a slow
  // link has a request budget. (Not in the demo, which has no computer behind it.)
  const far = useFarCalls(!here() && import.meta.env.MODE !== 'demo')
  const c = here() ? mine : far.data
  const refreshCalls = here() ? refreshMine : far.refresh
  const evs = useCallEvents(c?.prompt && !m?.rec ? c.prompt.at : null, c?.prompt?.app)
  const ev = evs.ev
  if (m?.carry) return <CarryOn c={m.carry} />
  if (!c) return <Stopped m={m} />
  const r = c.recording
  const act = async (fn, what = true) => { setBusy(what); setErr(null); try { await fn() } catch (e) { setErr(e.message) } finally { setBusy(false); refreshCalls() } }
  const notNow = () => {
    const at = c.prompt?.at
    goneRef.current = at
    setGone(at); setErr(null)
    api('/calls/dismiss', { method: 'POST' }).catch(() => {}).finally(() => refreshCalls())
  }
  // The choice made here. On the computer the notes start in this window (the screen's picker
  // opened at once, from the click); Always is kept as it starts. Away from it, the computer starts it.
  const pick = (choice, always) => {
    if (choice === 'skip') { if (always) choose('skip', { always, event: ev }).catch((e) => setErr(e.message)); notNow(); return }
    // (The event only when one of several was picked here: else the computer works it out, whole.)
    if (!here()) { act(async () => { if (always) await choose(choice, { always, event: ev }); await choose(choice, { event: evs.n > 1 ? ev : null, start: true }) }, choice); return }
    const at = c.prompt.at
    act(async () => {
      const going = m.startForCall(c.prompt.app, evs.n > 1 ? ev : null, { capture: choice })
      const kept = always ? choose(choice, { always, event: ev }) : null
      const id = await going
      await kept
      if (goneRef.current === at) { await m.stop(); return }
      if (id) openMeeting(id)
    }, choice)
  }
  const carryOn = () => act(async () => {
    const at = c.prompt.at
    const id = await m.recordAgain(c.carryOn.id)
    if (goneRef.current === at) { await m.stop(); return }
    if (id) openMeeting(id)
  })
  if (r?.callEnded && m.rec?.id === r.id) {
    const left = r.stopsAt ? Math.max(0, Math.round((new Date(r.stopsAt).getTime() - Date.now()) / 1000)) : null
    return (
      <div className="call-prompt" role="alertdialog" aria-label={r.endWhy === 'over' || r.endWhy === 'quiet' ? t('It went quiet') : t('The call ended')}>
        <span className="rec-dot" aria-hidden="true" />
        <span className="call-prompt-main"><b>{endedWords(r)}</b><small>{left != null ? t('Stop recording? It stops by itself in {time}.', { time: clock(left) }) : t('Stop recording?')}</small></span>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => act(() => m.stop())}><Icon name="stop" size={12} /> {t('Stop')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => act(() => api(`/meetings/${r.id}/keep`, { method: 'POST' }))}>{t('Keep recording')}</button>
        {err && <span className="error-text small">{err}</span>}
      </div>
    )
  }
  // (A phone recording a meeting of its own has nothing to choose for the computer's call.)
  if (c.skipped && !m.rec && !r && gone !== `skip:${c.skipped.at}`) {
    const sk = c.skipped
    const close = () => { setGone(`skip:${sk.at}`); api('/calls/dismiss', { method: 'POST' }).catch(() => {}).finally(() => refreshCalls()) }
    const take = here() ? () => act(async () => { const id = await m.startForCall(sk.app, null, { capture: 'notes' }); if (id) openMeeting(id) }) : null
    return <Skipped s={sk} busy={!!busy} onTake={take} onClose={close} />
  }
  if (c.prompt && !m.rec && !r && gone !== c.prompt.at && c.carryOn && here()) {
    const what = c.prompt.browser ? t('A call in {app} started.', { app: c.prompt.app }) : t('{app} call started.', { app: c.prompt.app })
    return (
      <div className="call-prompt" role="alertdialog" aria-label={t('A call started')}>
        <Icon name="meeting" size={15} />
        <span className="call-prompt-main"><b>{what}</b><small>{t('Recording of {title} stopped when Bridge AI closed at {time}. Carry on in that meeting, or start a new one?', { title: c.carryOn.title, time: stoppedAt(c.carryOn.at) })}</small></span>
        <button type="button" className="btn small primary" disabled={!!busy} onClick={carryOn}><Icon name="record" size={12} /> {busy ? t('Starting…') : t('Resume recording')}</button>
        <button type="button" className="btn small" disabled={!!busy} onClick={() => act(async () => { const id = await m.startForCall(c.prompt.app, evs.n > 1 ? ev : null, { fresh: true }); if (id) openMeeting(id) })}>{t('New meeting')}</button>
        <button type="button" className="ghost-btn" onClick={notNow}>{t('Not this one')}</button>
        {err && <span className="error-text small">{err}</span>}
      </div>
    )
  }
  if (c.prompt && !m.rec && !r && gone !== c.prompt.at) {
    const p = c.prompt
    const what = p.browser ? t('A call in {app} started.', { app: p.app }) : t('{app} call started.', { app: p.app })
    const g = p.go
    // A rule's (or a phone's) choice, starting: said, with nothing to press meanwhile.
    if (g && !g.failed && !g.late) {
      return (
        <div className="call-prompt cc-going" role="status">
          <Icon name="meeting" size={15} />
          <span className="call-prompt-main"><b>{what}</b><small>{startWords(g)}</small></span>
        </div>
      )
    }
    const away = here() ? '' : ` ${t('On {computer}.', { computer: c.computer || t('your computer') })}`
    const said = g?.failed ? t("It didn't start by itself: {why}", { why: g.failed }) : g?.late ? t("Bridge AI's window on the computer didn't start it. Choose here, or open Bridge AI there.") : null
    return (
      <div className="call-prompt cc-prompt" role="alertdialog" aria-label={t('A call started')}>
        <Icon name="meeting" size={15} />
        <span className="call-prompt-main"><b>{what}</b><small>{ev ? t('Notes for "{title}"?', { title: ev.title }) : t('Take notes for this call?')}{away}</small></span>
        {/* More than one meeting on: which one the notes are for. */}
        <Among n={evs.n} i={evs.i} onStep={evs.step} disabled={!!busy} what={ev ? t('These notes are for {event}', { event: ev.title }) : null} />
        <CallChoice app={p.app} event={ev} busy={busy} screen={here() ? !!navigator.mediaDevices?.getDisplayMedia : !!c.appOpen} onChoose={pick} />
        {said && <span className="error-text small" role="alert">{said}</span>}
        {err && <span className="error-text small" role="alert">{err}</span>}
      </div>
    )
  }
  return <Stopped m={m} />
}
