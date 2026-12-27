// Computer Use (server/screenpilot.js; its ids and files keep the name it had, Screen Pilot): a model
// of yours works this computer's screen, or another of yours from Remote Screen, for a task you give
// it. (An agent gets the same with @screen in its message: ScreenUse.jsx.) Dry-run plans the first batch and pins it on the
// screen; Safe waits for Approve or Skip on a high-risk step; Drive goes on until it's done. While it
// works: what each line did (✓ ran, ✗ failed or skipped), a countdown before a step you can cancel,
// Steer (typed, or said: Bridge AI's own dictation, on this computer, never typed into the screen),
// Stop (Esc twice, or the Stop key, from any app), and Resume afterwards. Spoken replies are off
// unless you turn them on (your system's own voice).
//   ScreenPilot      the box: a window of its own here (the sidebar, ⌘K, its key, the @screen row), or
//                    beside Remote Screen's view (a phone's More › Computer Use opens it there); the
//                    first time, with what's missing listed above the task (the one Permissions panel,
//                    PermissionsPanel.jsx, at Computer Use's rows, as Settings › Permissions has them),
//                    and straight on into the task once it's all ticked
// The Computer Use Key (desktop/macmode.js, ⌥⇧Space unless you pick another), as dictation's key: it
// goes down and the box listens (Bridge AI's own dictation, on this computer) without coming forward,
// the companion's tile by the pointer saying so (desktop/cukey.js), so the app you're in stays in
// front for the task; let go, the words are the task, which starts at once, in the mode you last
// picked (Safe until you've picked one: it does it, waiting for your Approve on each batch that
// clicks or types, the box coming forward for it). Tapped, this box to type in. Held while a task
// runs, what you say steers it. Something it needs missing: the box comes forward saying the first
// one in one line, with the one button that fixes it, and the words kept; once it's there, the task
// starts by itself, no list and no Settings on the way. A model of yours that can see pictures
// always: never the demo. Each press is told to the app for its log (computerUseKey.js tell): how
// long the words were, never them, what was missing, what started, or why nothing did.
// Its model: Automatic unless picked here or in Settings › You (Model for Computer Use): a model of
// yours that can see pictures, else your own agent signed in (Claude Code, Codex, ...: the task runs
// through it, server/cuagent.js), said once, the first time, in one line with where to change it. One
// that can't start (not signed in, its limit, too old) says why in one line, with Sign In where that's it.
//   PilotOverlays    its pins and drawings over Remote Screen's picture
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { KillSwitch } from '../../shared/screenpilot.js'
import { press, release, releaseEnd, finish, cancel as cancelDictation, targetFromFocus, useDictation, getState } from '../dictation/controller.js'
import { micBlocked } from '../audio/pcm.js'
import { fixScreen } from './ScreenUse.jsx'
import { where } from './settings/search.js'
import { useEnter, EnterHint } from './EnterHint.jsx'
import { useRecheck } from '../permissions.js'
import { setupItems, useHandover, restartForScreen, RestartNote } from './ComputerUseSetup.jsx'
import PermissionsPanel from './PermissionsPanel.jsx'
import { HandoverStates } from './ScreenHandover.jsx'
import { keyNow, keyTaken, onKey, tell } from '../computerUseKey.js'
import SignInButton from './SignIn.jsx'
import { Failure } from './ReportThis.jsx'
import { plainError } from '../../shared/failures.js'

const MODES = {
  'dry-run': { label: tx('Dry-run'), desc: tx('Plans the first steps and pins them on the screen. Nothing is clicked or typed.') },
  safe: { label: tx('Safe'), desc: tx('Shows you each batch of steps that clicks or types, and waits for your Approve.') },
  drive: { label: tx('Drive|Computer Use mode'), desc: tx('Works on its own until it\'s done. Your mouse or keyboard pauses it; Esc twice stops it.') },
  guide: { label: tx('Guide'), desc: tx('Shows you where to click and what to do, one step at a time. It never clicks or types: you do each step.') },
}
const STATES = { starting: tx('Connecting…'), thinking: tx('Working'), acting: tx('Working'), paused: tx('Paused'), confirm: tx('Waiting for you'), guiding: tx('Your turn'), done: tx('Done'), stopped: tx('Stopped'), error: tx('Couldn\'t finish') }
const ACTIVE = new Set(['starting', 'thinking', 'acting', 'paused', 'confirm', 'guiding'])
const STEP_ICON = { executed: 'check', planned: 'dot', failed: 'x', blocked: 'ban', rejected: 'x', skipped: 'minus', paused: 'pause', confirm: 'alert', acting: 'working', done: 'check', guided: 'pointer' }
const SPEAK_KEY = 'cc-pilot-speak'
// A task said with the key waits this long for what it needs, then it's dropped; in Drive, its words
// show by the pointer this long before it starts.
const KEPT_MS = 600_000
const PREVIEW_MS = 1500
// ...and in Drive, one longer than this (more than the tile shows whole) never starts by itself: the box
// comes forward with all of it, and Start starts it.
const PREVIEW_MAX = 150
// The mode last picked here (the key's task starts in it; Safe until one is picked: Dry-run only plans).
const MODE_KEY = 'cc-pilot-mode'
const keptMode = () => { try { const m = localStorage.getItem(MODE_KEY); return MODES[m] ? m : null } catch { return null } }
// A key as macOS writes it: ⌥⇧Space.
const MARKS = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' }
const ORDER = ['Control', 'Alt', 'Shift', 'Command']
export const keyMarks = (k) => { const parts = String(k || '').split('+'); const mods = parts.slice(0, -1).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)); return `${mods.map((p) => MARKS[p] || p).join('')}${parts[parts.length - 1] || ''}` }
const secondsLeft = (iso) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000))

// hand: a Remote Screen session's proof (another computer's screen, seen here): every ask about a
// session carries it in its body, as that computer takes nothing else from a device that didn't start it.
async function call(base, endpoint, { method = 'GET', body = null, hand = null } = {}) {
  const m = hand && method === 'GET' ? 'POST' : method
  const b = hand ? { ...(body || {}), hand } : body
  const res = await fetch(`${base}/api/screen-pilot${endpoint}`, { method: m, headers: b ? { 'content-type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(plainError(data?.error || '', { status: res.status })), { code: data?.code })
  return data
}

// Its pins (each step with a place, numbered) and drawings, over Remote Screen's picture: the grid is
// 0-1000 across and down it.
export function PilotOverlays({ overlays = [], drawings = [] }) {
  if (!overlays.length && !drawings.length) return null
  const pc = (v) => `${Math.max(0, Math.min(100, v / 10))}%`
  return (
    <div className="sp-overlays" aria-hidden="true">
      {drawings.filter((d) => d.pts?.length).map((d) => (
        d.shape === 'label' ? <span key={d.id} className="sp-ink-label" style={{ left: pc(d.pts[0][0]), top: pc(d.pts[0][1]) }}>{d.text}</span>
          : d.shape === 'rect' && d.pts[1] ? <span key={d.id} className="sp-ink-rect" style={{ left: pc(Math.min(d.pts[0][0], d.pts[1][0])), top: pc(Math.min(d.pts[0][1], d.pts[1][1])), width: pc(Math.abs(d.pts[1][0] - d.pts[0][0])), height: pc(Math.abs(d.pts[1][1] - d.pts[0][1])) }} />
            : d.shape === 'circle' ? <span key={d.id} className="sp-ink-circle" style={{ left: pc(d.pts[0][0]), top: pc(d.pts[0][1]) }} /> : null
      ))}
      {overlays.map((ov, i) => (
        <div key={ov.id || i} className={`sp-pin r-${ov.risk || 'low'} s-${ov.status || 'planned'}`} style={{ left: pc(ov.norm?.x ?? 500), top: pc(ov.norm?.y ?? 500) }} title={ov.label || ''}>
          <span className="sp-pin-dot">{i + 1}</span>
          {ov.label && <span className="sp-pin-tag">{ov.label}</span>}
        </div>
      ))}
    </div>
  )
}

// ---------- the first run: what's missing, above the task ----------
// The list (ComputerUseSetup.jsx) shows only in the box, the first times it's opened: nothing at
// install, nothing while it works. Once all are ticked, gone for good on this device (READY_KEY); what
// goes missing after that is said in the box's line instead (need), with its fix. (Settings ›
// Permissions shows the same list whenever you look.)
export const READY_KEY = 'cc-computer-use-ready'
export const setUpForGood = () => { try { return localStorage.getItem(READY_KEY) === '1' } catch { return false } }

// The mic beside a box: Bridge AI's dictation into it (a tap listens until you tap again or press
// Enter). onWords: once it's done.
function Mic({ field, label, onWords, onListening }) {
  const d = useDictation((s) => s)
  const mine = useRef(false)
  const on = mine.current && d.phase !== 'idle'
  useEffect(() => {
    if (!mine.current) return
    if (d.phase === 'idle') { mine.current = false; onListening?.(false); onWords?.() } else onListening?.(true)
  }, [d.phase]) // eslint-disable-line react-hooks/exhaustive-deps
  const click = async () => {
    if (on) { if (d.phase === 'listening') finish(); else cancelDictation(); return }
    const el = field.current
    if (!el) return
    el.focus()
    mine.current = true
    await press(targetFromFocus())
    release()
  }
  return (
    <button type="button" className={`win-btn sp-mic-icon${on ? ' on' : ''}`} onClick={click} aria-pressed={on} aria-label={on ? t('Done Speaking') : label} title={on ? t('Done Speaking') : label}>
      <Icon name={on ? 'check' : 'mic'} size={14} />
    </button>
  )
}

// aside: Settings is open over it (a model being added for a task it keeps): hidden meanwhile, not closed.
export default function ScreenPilot({ base = '', name = '', screenId = null, hand = null, phone = false, standalone = false, aside = false, onOverlaysChange = null, onClose }) {
  const [mode, setModeNow] = useState(() => keptMode() || 'dry-run')
  const setMode = (m) => { setModeNow(m); try { localStorage.setItem(MODE_KEY, m) } catch { /* this time */ } }
  const [models, setModels] = useState(null)
  const [choice, setChoice] = useState(null) // Automatic now, Settings' pick, your agents (server: choice)
  const [errFix, setErrFix] = useState(null) // what fixes the error said: 'signin' (your agent's sign-in)
  const [need, setNeed] = useState(null)
  const [setup, setSetup] = useState(null) // what Computer Use needs on that computer: Setup
  const [ready, setReady] = useState(setUpForGood) // all of it was done once, here: no list
  const [justReady, setJustReady] = useState(false)
  const listedOnce = useRef(false) // the list showed in this box: its last tick says Ready
  const keyTask = useRef(null) // a task said with the key, not started yet: { text, waited, until, previewed }
  const [keyDropped, setKeyDropped] = useState(null) // ...one dropped, said: 'edited' (changed in the box), 'expired' (waited ten minutes) or 'long' (Drive, too long to show whole first)
  const [keyWait, setKeyWait] = useState(null) // ...what it waits on first, said in one line: { id, why, fix, off }
  const fromKey = useRef(null) // the task the key started, while it works: an Approve it waits for brings the box forward
  const keyed = useRef(null) // the key's dictation, going now: 'task' or 'steer'
  const [keyHeard, setKeyHeard] = useState(null) // ...said in the box while it listens
  const opened = useRef(false) // Computer Use noted as opened here (server: agents get the screen tools)
  const [model, setModel] = useState('demo')
  // (Back from Restart Bridge AI with a task said with the key that was waiting: in the box, to start.)
  const [prompt, setPrompt] = useState(() => { const w = typeof window !== 'undefined' ? window.__bridgePilotTask : null; if (typeof w === 'string' && w) { window.__bridgePilotTask = null; return w } return '' })
  const [steerText, setSteerText] = useState('')
  const [session, setSession] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [speak, setSpeak] = useState(() => { try { return localStorage.getItem(SPEAK_KEY) === '1' } catch { return false } })
  const [, tick] = useState(0)
  const goalRef = useRef(null)
  // (Enter in the task box as in every message box: Settings › You › Enter Key, src/enter.js.)
  const enter = useEnter(prompt, (e) => start(e))
  const steerRef = useRef(null)
  const kill = useRef(null)
  const spoken = useRef(new Set())
  if (!kill.current) kill.current = new KillSwitch()
  const active = !!session && ACTIVE.has(session.state)

  // The models that can see pictures (and the demo), what this computer needs first, and its first-run
  // list (fresh: macOS asked again, while the list waits for something).
  const load = (fresh = false) => call(base, `/models${fresh ? '?fresh=1' : ''}`).then((d) => {
    const list = Array.isArray(d?.models) ? d.models : []
    setModels(list)
    setNeed(d?.here || null)
    setSetup(d?.setup || null)
    // (The first time it's opened in this computer's own window: from now, agents get the screen tools.)
    if (d?.setup?.where === 'here' && d.setup.opened === false && !opened.current) { opened.current = true; fetch(`${base}/api/screen-pilot/here`, { method: 'POST' }).catch(() => {}) }
    // (Automatic over the demo, once there's something to see with, or what Settings picked while it's
    // there; one gone since is Automatic again.)
    const c = d?.choice || null
    setChoice(c)
    const has = (id) => id === 'auto' ? !!c?.auto : list.some((x) => x.id === id)
    setModel((m) => (m !== 'demo' && has(m) ? m : c?.auto ? (c.pick !== 'auto' && has(c.pick) ? c.pick : 'auto') : list.some((x) => x.id !== 'demo') ? list.find((x) => x.id !== 'demo').id : 'demo'))
  }).catch(() => setModels([{ id: 'demo', label: 'Demo', via: 'demo' }]))
  // (Opened, by its key too: what this computer has, read now, never a look a moment old: Screen
  // Recording turned on just before the key was pressed is on.)
  useEffect(() => { load(true) }, [base]) // eslint-disable-line react-hooks/exhaustive-deps
  // (Opened here, its key tapped say: the cursor in the task box, to type.)
  useEffect(() => { if (standalone) setTimeout(() => { if (!keyNow() && !document.activeElement?.closest?.('.sp-panel')) goalRef.current?.focus() }, 0) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Opened again while one works: back to it.
  useEffect(() => {
    let live = true
    call(base, '/sessions', { hand }).then((d) => { const s = (d?.sessions || []).find((x) => ACTIVE.has(x.state)); if (live && s) setSession(s) }).catch(() => {})
    return () => { live = false }
  }, [base, hand])

  // While it works: looked at often (its steps, countdown, state).
  useEffect(() => {
    if (!session?.id || !ACTIVE.has(session.state)) return undefined
    let live = true
    const tm = setInterval(() => { call(base, `/sessions/${encodeURIComponent(session.id)}`, { hand }).then((s) => { if (live) setSession(s) }).catch(() => {}) }, 400)
    return () => { live = false; clearInterval(tm) }
  }, [base, session?.id, session?.state, hand])
  useEffect(() => { if (!session?.countdown && !session?.pendingConfirm) return undefined; const tm = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(tm) }, [session?.countdown, session?.pendingConfirm])
  useEffect(() => { onOverlaysChange?.({ overlays: session?.overlays || [], drawings: session?.drawings || [] }) }, [session?.overlays, session?.drawings, onOverlaysChange])
  useEffect(() => () => onOverlaysChange?.({ overlays: [], drawings: [] }), [onOverlaysChange])

  // Esc twice in this window stops it (the computer's own Esc twice and Stop key work from any app).
  useEffect(() => {
    if (!active) { kill.current.reset(); return undefined }
    const onKey = (e) => { if (e.key === 'Escape' && kill.current.onEscape(Date.now())) { e.preventDefault(); stop('esc-double') } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, session?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Its words, and how it ended, spoken when you've asked for that (your system's own voice).
  useEffect(() => {
    if (!speak || typeof speechSynthesis === 'undefined' || !session) return
    const say = [...(session.said || []), ...(session.summary && !ACTIVE.has(session.state) ? [session.summary] : [])]
    for (const line of say) {
      const k = `${session.id}:${line}`
      if (spoken.current.has(k)) continue
      spoken.current.add(k)
      try { speechSynthesis.speak(new SpeechSynthesisUtterance(line)) } catch { /* no voice here */ }
    }
  }, [speak, session?.said, session?.summary, session?.state]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSpeak = () => setSpeak((v) => { try { localStorage.setItem(SPEAK_KEY, v ? '0' : '1') } catch { /* this time */ } if (v) try { speechSynthesis.cancel() } catch { /* none */ } return !v })

  const act = async (fn) => { setErr(null); try { const s = await fn(); if (s?.id) setSession(s) } catch (e) { setErr(e) } }
  // (said: the key's words, in the mode last picked, Safe until one is: Dry-run only plans. key: said
  // with the Computer Use Key: a model of yours that can see pictures, never the demo, and what came of
  // it told to the app for its log; waited: what it waited on first, when it was kept.)
  const start = (e, said = null, { key = false, waited = null } = {}) => {
    e?.preventDefault?.()
    const goal = (said ?? prompt).trim()
    if (!goal || busy) return
    kill.current.reset()
    keyTask.current = null
    setKeyWait(null)
    setKeyDropped(null)
    setBusy(true)
    const m = said != null && mode === 'dry-run' && !keptMode() ? 'safe' : mode
    if (m !== mode) setModeNow(m)
    // (The key's task: never the demo, Automatic instead.)
    const use = key && model === 'demo' ? 'auto' : model
    if (use !== model) setModel(use)
    setErr(null)
    setErrFix(null)
    call(base, '/start', { method: 'POST', body: { prompt: goal, mode: m, model: use, ...(key ? { via: 'key' } : {}), ...(screenId ? { screen: screenId } : {}), ...(hand ? { hand } : {}) } })
      .then((s) => {
        if (s?.id) setSession(s)
        // (Its provider noted as allowed just now: Automatic's line says so no more after this one.)
        if (s?.via?.first) load()
        if (key) { fromKey.current = s?.id || null; tell({ phase: 'started', id: s?.id, mode: m, model: use, ...(waited ? { kept: true, what: waited } : {}) }) }
      }, (e2) => { setErr(e2.message); setErrFix(e2.code === 'signin' ? 'signin' : null); if (key) tell({ phase: 'error', code: e2.code || 'failed', error: e2.message }) })
      .finally(() => setBusy(false))
  }
  const steer = (e, said = null) => {
    e?.preventDefault?.()
    const text = (said ?? steerText).trim()
    if (!text || !session?.id) return
    act(async () => { const s = await call(base, `/sessions/${encodeURIComponent(session.id)}/steer`, { method: 'POST', body: { text }, hand }); setSteerText(''); return s })
  }
  const listening = (on) => { if (session?.id && active) call(base, `/sessions/${encodeURIComponent(session.id)}/listening`, { method: 'POST', body: { on }, hand }).catch(() => {}) }
  const decide = (approve) => act(() => call(base, `/sessions/${encodeURIComponent(session.id)}/confirm`, { method: 'POST', body: { approve }, hand }))
  const approveStep = () => act(() => call(base, `/sessions/${encodeURIComponent(session.id)}/approve-step`, { method: 'POST', body: {}, hand }))
  const cancelStep = () => act(() => call(base, `/sessions/${encodeURIComponent(session.id)}/cancel`, { method: 'POST', body: {} }))
  const stop = (reason = 'stopped') => session?.id && act(() => call(base, `/sessions/${encodeURIComponent(session.id)}/stop`, { method: 'POST', body: { reason } }))
  const resume = () => act(() => call(base, `/sessions/${encodeURIComponent(session.id)}/resume`, { method: 'POST', body: {}, hand }))
  const fix = async () => { const ok = await fixScreen({ need }, null, { note: setErr, restarted: () => {} }); if (ok) load() }
  // (Where the model picked sends the screen, when its address was set by hand: allowed here only.
  // Automatic: the one it takes now.)
  const chosen = (models || []).find((m) => m.id === (model === 'auto' ? choice?.auto?.id : model)) || null
  const endpoint = chosen?.endpoint || null
  const allowEndpoint = () => act(async () => { try { await call(base, '/endpoint', { method: 'POST', body: { model: chosen?.id || model, host: endpoint?.host || '' } }) } finally { await load() } return null })

  const st = session?.state || 'idle'
  const cd = session?.countdown && secondsLeft(session.countdown.until) > 0 ? session.countdown : null
  const mine = (models || []).filter((m) => m.id !== 'demo')
  // The first-run list: until all of it is done once (then never again here; all done already, it
  // never shows), and not while it works, nor where it can't be used at all (the box's line says why
  // instead).
  const here = setup?.where === 'here'
  const handover = useHandover(here)
  const items = setupItems(setup, mine, handover, choice)
  // Your own agent, the first time it would see your screen (its provider not noted as allowed yet), or
  // the task that just noted it: one line, with where to change it.
  const firstAgent = session?.via?.first ? { label: session.via.label, provider: session.via.provider }
    : !session && chosen?.via === 'agent' && choice?.agents?.find((a) => a.kind === chosen.kind)?.allowed === false ? { label: chosen.label, provider: chosen.provider } : null
  const toModelSetting = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'computer-use-model' } }))
  const usesLine = firstAgent ? (
    <p className="sp-uses muted small" role="note" data-uses="agent"><Icon name="info" size={12} /> <span>{t('Uses your {agent} ({provider}) to see your screen and act.', { agent: firstAgent.label, provider: firstAgent.provider })}</span> <button type="button" className="link-btn" onClick={toModelSetting}>{t('Change in Settings')}</button></p>
  ) : null
  // (An error whose fix is a sign-in, or another model: that, in one click.)
  const fixOf = session?.state === 'error' ? session.fix : errFix
  const fixKind = session?.via?.kind || chosen?.kind || choice?.signIn?.kind || 'claude'
  const fixLabel = session?.via?.label || chosen?.label || choice?.signIn?.label || 'Claude Code'
  const fixRow = fixOf === 'signin' && here ? <p className="sp-fix"><SignInButton kind={fixKind} label={t('Sign in to {name}', { name: fixLabel })} onCheck={() => load(true)} /></p>
    : fixOf === 'model' ? <p className="sp-fix"><button type="button" className="btn small" onClick={toModelSetting}>{t('Change in Settings')}</button></p> : null

  const missing = items.some((x) => !x.done)
  // (Set up once, then Screen Recording or Accessibility gone: the list again, with what's missing.)
  const again = ready && here && ['accessibility', 'screenPermission'].includes(need?.code)
  // (A task said with the key waiting on one of them: that one alone, in a line, instead: keyWait.)
  const showSetup = (!ready || again) && !active && !!models && items.length > 0 && !need?.never && (missing || listedOnce.current) && !keyWait && !keyHeard && !keyTask.current
  // (Ready once what this computer has is known and nothing is missing: on a computer that isn't a Mac,
  // with something to see the screen with, there's no row left at all, and that's ready too.)
  useEffect(() => {
    if (ready || !models || !setup || missing || !handover.known) return
    try { localStorage.setItem(READY_KEY, '1') } catch { /* asked again next time */ }
    setReady(true)
    setJustReady(listedOnce.current)
    // All of it ticked: straight on into the task (one said with the key starts by itself: keyTask).
    if (!keyTask.current) setTimeout(() => goalRef.current?.focus(), 0)
  }, [ready, models, !!setup, missing, handover.known]) // eslint-disable-line react-hooks/exhaustive-deps
  if (showSetup) listedOnce.current = true
  // (Looked at again every couple of seconds while the list waits on something, and whenever you come
  // back to the window, so what changed meanwhile is said: Remote Screen and Preview turned off, say.)
  useRecheck(() => load(true), showSetup && missing ? 2000 : 0, !active)
  // (While a task said with the key waits on something, looked at again every 2 s even with this window
  // behind System Settings: what's turned on there carries it on. Ten minutes on, it's dropped.)
  useEffect(() => {
    if (!keyWait) return undefined
    const tm = setInterval(() => { const k = keyTask.current; if (k && Date.now() > k.until) dropKept('expired'); else load(true) }, 2000)
    return () => clearInterval(tm)
  }, [keyWait?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- the Computer Use Key ----------
  // Down: Bridge AI's dictation into the task box (or, while one works, into Steer), from when it
  // went down, the box new for it; let go after a hold, the words are in, and it starts (or steers);
  // tapped, nothing heard, the box to type in.
  const d = useDictation((x) => x.phase)
  const takeKey = () => {
    const h = keyNow()
    if (!h) return
    if (!h.pressed) {
      const field = active ? steerRef.current : goalRef.current
      if (!field) return // (not drawn yet: taken once it is)
      h.pressed = true
      keyed.current = active ? 'steer' : 'task'
      setKeyHeard(keyed.current)
      // (A new task, said: from an empty box, not after the last one's words; one still kept is dropped.)
      if (!active) {
        if (keyTask.current?.waited) tell({ phase: 'dropped', code: 'cancelled', what: keyTask.current.waited })
        keyTask.current = null; setKeyWait(null); setKeyDropped(null); setErr(null); field.value = ''; setPrompt('')
      }
      field.focus()
      // (Nothing heard after all, the mic refused or voice not set up: said by dictation, and the key's
      // hold forgotten here.)
      // (This box itself, whatever has the focus: a window brought forward may not have it yet.)
      const at = field.value.length
      Promise.resolve(press({ kind: 'field', el: field, sel: [at, at], sentence: field.tagName === 'TEXTAREA' }, h.down)).finally(() => { if (getState().phase === 'idle' && keyed.current && !h.released) keyed.current = null })
    }
    if (h.up != null && !h.released) {
      h.released = true
      keyTaken()
      // Tapped: the box to type in, nothing listened to. The key stopped being heard while it was held
      // (gone): what was heard so far is dropped, never started, and said.
      if (h.tap || h.gone) {
        keyed.current = null
        setKeyHeard(null)
        cancelDictation()
        if (h.gone) tell({ phase: 'nothing', code: 'gone' })
        else setTimeout(() => (active ? steerRef : goalRef).current?.focus(), 0)
        return
      }
      // (Let go after a hold: the end of it, never hands-free listening on.)
      releaseEnd(h.up)
    }
  }
  useEffect(() => onKey(takeKey), [active]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { takeKey() }) // (each render: a press that came before the box was drawn)
  // (Only as it comes to an end: idle from listening or working, not the idle it started from.)
  const lastD = useRef(d)
  useEffect(() => {
    const before = lastD.current
    lastD.current = d
    if (d === 'idle' && before !== 'idle') setKeyHeard(null)
    if (d !== 'idle' || before === 'idle' || !keyed.current) return undefined
    const was = keyed.current
    keyed.current = null
    // (Nothing heard, or it couldn't listen: dictation says why, here; and the app, for its log.)
    const ds = getState()
    if (!ds.result?.text?.trim()) {
      const code = ds.setup ? (ds.setup.mic ? 'mic' : 'voice') : ds.note === t('Too short to hear. Try again.') ? 'too-short' : ds.note === t('No speech detected') ? 'no-speech' : ds.note === micBlocked() ? 'mic' : 'failed'
      tell({ phase: 'nothing', code, ...(ds.note && code === 'failed' ? { error: String(ds.note).slice(0, 200) } : {}) })
      return undefined
    }
    // Else its words, in the box a moment after it's done.
    const field = was === 'steer' ? steerRef : goalRef
    let n = 0
    let tm = null
    const go = () => {
      const v = field.current?.value?.trim()
      if (!v) { if (n++ < 30) tm = setTimeout(go, 50); else tell({ phase: 'nothing', code: 'empty' }); return }
      if (was === 'steer') { steer(null, v); tell({ phase: 'steered', n: v.length }); return }
      keyTask.current = { text: v, waited: null, until: Date.now() + KEPT_MS, previewed: 0 }
      tell({ phase: 'heard', n: v.length })
      tick((x) => x + 1)
    }
    go()
    return () => clearTimeout(tm)
  }, [d]) // eslint-disable-line react-hooks/exhaustive-deps
  // What a task said with the key waits on first, or null: 'loading' while the box is still asking
  // what this computer has (never the demo meanwhile).
  const waitOf = () => {
    if (!models) return 'loading'
    if (need?.never) return { id: need.code, why: need.why }
    const first = items.find((x) => !x.done)
    if (first) return { id: first.id, off: first.off || (first.restart ? 'restart' : null) }
    if (!mine.length) return { id: 'model' }
    if (need) return { id: need.code, why: need.why, fix: need.fix || null }
    if (here && !handover.known) return 'loading'
    return null
  }
  // A task said with the key, dropped: changed in the box (the words on screen are what's started, by
  // Start), waited too long, or another said over it. Said in the box, and to the app for its log.
  const dropKept = (why) => {
    const k = keyTask.current
    if (!k) return
    keyTask.current = null
    setKeyWait(null)
    setKeyDropped(why === 'cancelled' ? null : why)
    tell({ phase: 'dropped', code: why, ...(k.waited ? { what: k.waited } : {}) })
  }
  // (Said again, after one was dropped: the box listens, as its mic does, and Start starts it.)
  const sayAgain = async () => {
    setKeyDropped(null)
    const el = goalRef.current
    if (!el) return
    el.value = ''
    setPrompt('')
    el.focus()
    await press(targetFromFocus())
    release()
  }
  // Started as soon as nothing's missing; else the box says the first thing it waits on, once, and the
  // app brings it forward. Looked at on every render, so whatever's fixed meanwhile carries it on, for
  // ten minutes (KEPT_MS): after that it's dropped, never started later on whatever's in front then.
  // Not while Settings is in front (aside): it waits for the box to be back. In Drive, the words show
  // by the pointer a moment first (PREVIEW_MS), and the key pressed again cancels them.
  useEffect(() => {
    const k = keyTask.current
    if (!k || busy || active) return
    if (Date.now() > k.until) { dropKept('expired'); return }
    const w = waitOf()
    if (w === 'loading') return
    if (w) {
      if (keyWait?.id !== w.id || keyWait?.off !== w.off) {
        setKeyWait(w)
        if (!k.waited) tell({ phase: 'missing', what: w.id, ...(w.why ? { error: w.why } : {}) })
        k.waited = k.waited || w.id
      }
      return
    }
    if (aside) return
    const m = mode === 'dry-run' && !keptMode() ? 'safe' : mode
    if (m === 'drive') {
      if (k.text.length > PREVIEW_MAX) { dropKept('long'); return }
      if (!k.previewed) { k.previewed = Date.now(); tell({ phase: 'preview', mode: m, words: k.text }); setTimeout(() => tick((x) => x + 1), PREVIEW_MS + 30); return }
      if (Date.now() - k.previewed < PREVIEW_MS) return
    }
    start(null, k.text, { key: true, waited: k.waited })
  })
  // An Approve the key's task waits for: the box comes forward for it.
  useEffect(() => {
    if (!session?.id || session.id !== fromKey.current) return
    if (!ACTIVE.has(session.state)) { fromKey.current = null; return }
    if (session.state === 'confirm' || session.countdown?.needs === 'approve') tell({ phase: 'confirm' })
  }, [session?.id, session?.state, session?.countdown?.needs]) // eslint-disable-line react-hooks/exhaustive-deps
  // What's missing, in one line, with the one button that fixes it here: macOS asked for Bridge AI, then
  // System Settings at its pane, as the setup's own button does (ComputerUseSetup.jsx), Add One for a
  // model, or the fix the computer says.
  const allowPane = async (id) => {
    const app = window.bridgeApp
    const pane = id === 'access' ? 'accessibility' : 'screen'
    try {
      if (app?.permission) { const r = await app.permission.ask?.(pane).catch(() => null); if (r !== 'opened' && r !== 'ok') await app.permission.open?.(pane) }
    } catch (e) { setErr(e) } finally { load(true) }
  }
  // (Settings at Model Providers: the box steps aside while it's open, the task still kept in it, App.jsx aside.)
  const addModel = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))
  const WAIT_WORDS = {
    screen: () => t('Computer Use needs Screen Recording for Bridge AI, to see your screen.'),
    access: () => t('Computer Use needs Accessibility for Bridge AI, to click and type.'),
    model: () => t('Computer Use needs something to see your screen with: sign in to {agent}, or add a model.', { agent: choice?.signIn?.label || 'Claude Code' }),
  }
  const droppedLine = keyDropped && !keyWait && !active ? (
    <p className="sp-kept sp-dropped" role="status" data-dropped={keyDropped}>
      <Icon name="info" size={13} /> <span>{keyDropped === 'expired' ? t('Your task waited ten minutes, so it wasn\'t started.') : keyDropped === 'long' ? t('A long task in Drive doesn\'t start by itself: check all of it, then press Start.') : t('Changed, so it won\'t start by itself: press Start when it\'s ready.')}</span>
      {keyDropped === 'expired' && <button type="button" className="btn small" onClick={sayAgain}>{t('Say It Again')}</button>}
    </p>
  ) : null
  const waitLine = keyWait && !active ? (
    <div className="sp-key-wait" data-wait={keyWait.id}>
      <p className="sp-need" role="note">
        <Icon name="info" size={13} /> <span>{keyWait.off === 'restart' ? t('Turned on. Restart Bridge AI to finish.') : WAIT_WORDS[keyWait.id]?.() || keyWait.why || t('Computer Use can\'t start here yet.')}</span>
        {/* (Screen Recording on, the running app not recording with it yet: Restart Bridge AI to finish.) */}
        {keyWait.id === 'screen' && keyWait.off === 'restart' && here && window.bridgeApp?.restart && <button type="button" className="btn small primary" onClick={() => restartForScreen({ box: true, task: keyTask.current?.text || prompt })}>{t('Restart Bridge AI')}</button>}
        {keyWait.id === 'screen' && keyWait.off === 'restart' && here && window.bridgeApp?.restart && <RestartNote />}
        {(keyWait.id === 'screen' || keyWait.id === 'access') && keyWait.off !== 'down' && keyWait.off !== 'restart' && here && <button type="button" className="btn small primary" onClick={() => allowPane(keyWait.id)}>{t('Open System Settings')}</button>}
        {keyWait.id === 'model' && here && <SignInButton kind={choice?.signIn?.kind || 'claude'} label={t('Sign in to {name}', { name: choice?.signIn?.label || 'Claude Code' })} onCheck={() => load(true)} />}
        {keyWait.id === 'model' && here && <button type="button" className="btn small" onClick={addModel}>{t('Add a Model')}</button>}
        {keyWait.fix && !phone && <button type="button" className="btn small primary" onClick={fix}>{keyWait.fix === 'turn-on' ? t('Turn On') : t('Allow')}</button>}
      </p>
      {!keyWait.never && !need?.never && <p className="sp-kept" role="status"><Icon name="clock" size={13} /> <span>{t('Your task is kept: it starts as soon as that\'s done.')}</span></p>}
    </div>
  ) : null
  // (What the list says isn't said again in the line under it.)
  const listed = showSetup && ['trial', 'accessibility', 'screenPermission'].includes(need?.code)
  // Never startable from here (a browser tab, not the app; a device not a person's): not even the demo.
  const shut = !!need?.never && (model !== 'demo' || need.code === 'window' || need.code === 'person')
  const needLine = need && (model !== 'demo' || shut) && !listed && !keyWait ? (
    <p className="sp-need" role="note"><Icon name="info" size={13} /> <span>{need.why}</span>{need.fix && !phone && <button type="button" className="btn small" onClick={fix}>{need.fix === 'turn-on' ? t('Turn On') : t('Allow')}</button>}</p>
  ) : null
  const panel = (
    <aside className={`sp-panel${phone ? ' phone' : ''}${standalone ? ' standalone' : ''}${showSetup ? ' setting-up' : ''}`} role="region" aria-label={t('Computer Use')}>
      <div className="sp-head">
        <div className="sp-title-wrap">
          <Icon name="pointer" size={15} />
          <b>{t('Computer Use')}</b>
          {name && <span className="sp-host">{name}</span>}
        </div>
        {session && <span className={`sp-state s-${st}`}>{t(STATES[st] || STATES.thinking)}</span>}
        <button type="button" className={`win-btn sp-speak${speak ? ' on' : ''}`} onClick={toggleSpeak} aria-pressed={speak} aria-label={t('Speak Replies')} title={speak ? t('Speak Replies: on') : t('Speak Replies: off')}><Icon name={speak ? 'volume' : 'volume-off'} size={14} /></button>
        {onClose && <button type="button" className="win-btn sp-close" onClick={onClose} aria-label={t('Close Computer Use')}><Icon name="x" size={14} /></button>}
      </div>

      {showSetup && <PermissionsPanel focus="computer-use" at="box" title={t('Set Up Computer Use')} cu={{ items, here, name, mine, onChanged: () => load(true), onLeave: onClose, task: () => keyTask.current?.text || prompt }} />}
      {/* (What Settings › Permissions says of these, when the list isn't here to.) */}
      {!showSetup && !active && here && <div className="sp-handover"><HandoverStates h={handover.h} compact /></div>}
      {justReady && !active && !session && <p className="sp-ready" role="status"><Icon name="check" size={13} /> {t('Ready. Say what you want done.')}</p>}
      {waitLine}
      {droppedLine}

      {/* (While the list shows, or a task said with the key waits on something, the task box alone under it: the mode and model come after.) */}
      {!active && !keyWait && (!showSetup || needLine) && (
        <div className="sp-controls">
          {!showSetup && (
            <>
              <div className="seg sp-modes" role="group" aria-label={t('Mode')}>
                {Object.keys(MODES).map((m) => <button key={m} type="button" className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(MODES[m].label)}</button>)}
              </div>
              <p className="sp-mode-desc">{t(MODES[mode].desc)}</p>
              <label className="sp-field">
                <span className="sp-label">{t('Model')}</span>
                <select className="sp-select" value={model} onChange={(e) => setModel(e.target.value)} aria-label={t('Computer Use model')}>
                  {choice?.auto && <option value="auto">{t('Automatic ({model})', { model: choice.auto.via === 'agent' ? t('{agent}, your sign-in', { agent: choice.auto.label }) : `${choice.auto.label}${choice.auto.provider ? ` · ${choice.auto.provider}` : ''}` })}</option>}
                  {(models || [{ id: 'demo' }]).map((m) => <option key={m.id} value={m.id}>{m.id === 'demo' ? t('Demo (nothing is pressed)') : m.via === 'agent' ? t('{agent}, your sign-in', { agent: m.label }) : `${m.label}${m.provider ? ` · ${m.provider}` : ''}${m.endpoint ? ` · ${m.endpoint.host}` : ''}`}</option>)}
                </select>
              </label>
              {/* (A model whose address was set by hand: where the screen goes, and, until the person allows it here, nothing.) */}
              {endpoint && (
                <p className={`sp-endpoint${endpoint.allowed ? ' ok' : ''}`} role="note" data-allowed={endpoint.allowed ? '1' : '0'}>
                  <Icon name="info" size={13} />
                  <span>{endpoint.allowed
                    ? t('It sends your screen to {host}, an address set in Settings.', { host: endpoint.host })
                    : here ? t('It would send your screen to {host}, an address set in Settings rather than {provider}\'s own. Allow it only if you set that up.', { host: endpoint.host, provider: chosen.provider || t('its provider') })
                      : t('It would send your screen to {host}, an address set in Settings rather than {provider}\'s own. That\'s allowed at {computer}, in Bridge AI\'s own window.', { host: endpoint.host, provider: chosen.provider || t('its provider'), computer: name || t('the computer') })}</span>
                  {!endpoint.allowed && here && <button type="button" className="btn small" onClick={allowEndpoint}>{t('Allow {host}', { host: endpoint.host })}</button>}
                </p>
              )}
              {models && !mine.length && !showSetup && <p className="sp-mode-desc muted">{t('Sign in to {agent}, or add a model that can see pictures ({place}), to use Computer Use on your screen.', { agent: choice?.signIn?.label || 'Claude Code', place: where('providers') })}</p>}
            </>
          )}
          {needLine}
        </div>
      )}

      {keyHeard && d === 'listening' && <p className="sp-listening" role="status"><Icon name="mic" size={13} /> <span>{keyHeard === 'steer' ? t('Listening. Let go of {key} to tell it.', { key: setup?.key ? keyMarks(setup.key) : t('the key') }) : t('Listening. Let go of {key} to start.', { key: setup?.key ? keyMarks(setup.key) : t('the key') })}</span></p>}
      {!active ? (
        <form className="sp-form" onSubmit={start}>
          <div className="sp-goal">
            <textarea ref={goalRef} className="sp-input" rows={2} value={prompt} onChange={(e) => { setPrompt(e.target.value); enter.box.onSelect(e); dropKept('edited') }} placeholder={keyHeard === 'task' && d === 'listening' ? t('Listening…') : t('What should it do on the screen?')} aria-label={t('Computer Use task')}
              {...enter.box} onKeyDown={(e) => enter.onKeyDown(e)} />
            <Mic field={goalRef} label={t('Say the task')} />
          </div>
          <div className="sp-actions">
            {session?.canResume && <button type="button" className="btn small" onClick={resume}><Icon name="play" size={12} /> {t('Resume')}</button>}
            <span className="grow" />
            <EnterHint show={enter.mid} />
            <button type="submit" className="btn small primary sp-run" disabled={!prompt.trim() || busy || shut}>
              <Icon name="play" size={12} /> <span>{mode === 'dry-run' ? t('Plan It') : t('Start')}</span>
            </button>
          </div>
        </form>
      ) : (
        <form className="sp-form sp-live-form" onSubmit={steer}>
          <div className="sp-steer-row">
            <input ref={steerRef} className="sp-steer-input" value={steerText} onChange={(e) => setSteerText(e.target.value)} placeholder={t('Tell it more…')} aria-label={t('Steer Computer Use')} />
            <Mic field={steerRef} label={t('Say it')} onListening={listening} onWords={() => { const v = steerRef.current?.value?.trim(); if (v) steer(null, v) }} />
            <button type="submit" className="btn small" disabled={!steerText.trim()}>{t('Steer')}</button>
          </div>
          <div className="sp-kill-row">
            <span className="sp-kill-hint">{phone || base ? t('Stop it here, or with Esc twice at the computer.') : session?.stopKey === true ? t('Esc twice, or ⌃⌥⌘. from any app, stops it.') : t('Esc twice, from any app, stops it.')}</span>
            <button type="button" className="btn small sp-stop-btn" onClick={() => stop('stopped')}><Icon name="stop" size={12} /> <span>{t('Stop')}</span></button>
          </div>
        </form>
      )}

      {usesLine}
      {err && <div className="sp-err" role="alert"><Icon name="alert" size={13} /><span><Failure error={err} /></span></div>}
      {!session?.error && fixRow}

      {cd && (
        <div className="sp-confirm sp-count" role="alertdialog" aria-label={t('About to do a step')}>
          <div className="sp-confirm-head"><Icon name="clock" size={14} /> <b>{cd.needs === 'approve' ? t('Waiting for your Approve: {step}', { step: cd.text }) : t('About to: {step}', { step: cd.text })}</b></div>
          {cd.words && <p className="sp-confirm-desc sp-words">“{cd.words}”</p>}
          <p className="sp-confirm-why">{cd.needs === 'approve' ? t('Nobody has used this computer lately, so it waits for you ({n} s left).', { n: secondsLeft(cd.until) }) : t('It goes ahead in {n} s unless you cancel.', { n: secondsLeft(cd.until) })}</p>
          <div className="sp-confirm-btns">
            {cd.needs === 'approve' && <button type="button" className="btn small primary" onClick={approveStep}>{t('Approve')}</button>}
            <button type="button" className={`btn small${cd.needs === 'approve' ? '' : ' primary'}`} onClick={cancelStep}>{t('Cancel')}</button>
          </div>
        </div>
      )}
      {st === 'confirm' && session.pendingConfirm && (
        <div className="sp-confirm" role="alertdialog" aria-label={t('Approve this step')}>
          <div className="sp-confirm-head"><Icon name="alert" size={14} /> <b>{session.pendingConfirm.batch ? t('Approve these steps?') : t('Waiting for you')}</b></div>
          {session.pendingConfirm.batch ? (
            // (Each step in words, then the line itself and the whole of any text it types: nothing cut short.)
            <ol className="sp-batch">{session.pendingConfirm.batch.map((x, i) => (
              <li key={i} className={x.risk === 'high' ? 'r-high' : undefined}>
                <span className="sp-batch-n" aria-hidden="true">{i + 1}</span>
                <div className="sp-batch-body">
                  <span>{x.description}{x.risk === 'high' && <span className="sp-risk r-high"><Icon name="alert" size={10} /> {t('High risk')}</span>}{x.holding && <span className="sp-risk">{t('With something held down')}</span>}</span>
                  {x.full != null && !String(x.description || '').includes(`“${x.full}”`) && <span className="sp-full">“{x.full}”</span>}
                  {x.line && <code className="sp-line">{x.line}</code>}
                </div>
              </li>
            ))}</ol>
          ) : <p className="sp-confirm-desc">{session.pendingConfirm.description}</p>}
          <p className="sp-confirm-why">{session.pendingConfirm.until ? t('No answer in {n} s is Skip.', { n: secondsLeft(session.pendingConfirm.until) }) : session.pendingConfirm.reason}</p>
          <div className="sp-confirm-btns">
            <button type="button" className="btn small" onClick={() => decide(false)}>{t('Skip')}</button>
            <button type="button" className="btn small primary" onClick={() => decide(true)}>{t('Approve')}</button>
          </div>
        </div>
      )}

      <div className="sp-log">
        {st === 'guiding' && session.guided && <p className="sp-said sp-guided" role="status"><Icon name="pointer" size={12} /> {t('Your turn: {step}', { step: session.guided.description })}</p>}
        {session?.said?.length > 0 && active && st !== 'guiding' && <p className="sp-said"><Icon name="chat" size={12} /> {session.said[session.said.length - 1]}</p>}
        {session?.summary && <div className={`sp-summary s-${st}`}><Icon name={st === 'error' ? 'alert' : st === 'stopped' ? 'stop' : 'check'} size={13} /><span>{session.summary}</span></div>}
        {session?.error && <div className="sp-err" role="alert"><Icon name="alert" size={13} /><span><Failure error={session.error} cause={session.cause} /></span></div>}
        {session?.error && fixRow}
        {session?.steps?.length > 0 ? (
          <ol className="sp-steps">
            {session.steps.map((s, i) => (
              <li key={s.id || i} className={`sp-step st-${s.status}`}>
                <span className="sp-step-idx"><Icon name={STEP_ICON[s.status] || 'dot'} size={11} /></span>
                <div className="sp-step-body">
                  <span className="sp-step-desc">{s.description}{s.status === 'executed' && s.ms >= 50 && <span className="sp-step-ms">{t('{n} s', { n: (s.ms / 1000).toFixed(1) })}</span>}</span>
                  {(s.note && !['executed', 'done'].includes(s.status) && s.note !== 'skipped') && <span className="sp-step-note">{String(s.note).replace(/^(?:blocked|refused): /, '')}</span>}
                  {(s.risk === 'high' || s.risk === 'blocked') && <span className={`sp-risk r-${s.risk}`}><Icon name={s.risk === 'blocked' ? 'ban' : 'alert'} size={10} /> {s.risk === 'blocked' ? t('Blocked') : t('High risk')}</span>}
                </div>
              </li>
            ))}
          </ol>
        ) : !session && (
          <div className="sp-empty">
            {/* (Dry-run named only where its mode shows: not while the list or a task's wait is there instead.) */}
            <p>{!keyWait && !showSetup ? t('Say what you want done. It looks at the screen, works step by step, and shows each one here and on the screen. Try Dry-run first to see its plan.') : t('Say what you want done. It looks at the screen, works step by step, and shows each one here and on the screen.')}</p>
            {here && setup?.key && <p className="sp-agents" data-key={setup.key}>{t('From any app: hold {key} and say it, or tap it for this box.', { key: keyMarks(setup.key) })}</p>}
            <p className="sp-agents">{t('An agent gets Computer Use too: @screen in its message.')}</p>
          </div>
        )}
      </div>
    </aside>
  )

  // (Not closed by a click beside it while it works: only its own ×, and opening it again comes back to it.)
  if (standalone) return <div className="sp-modal-backdrop" style={aside ? { display: 'none' } : undefined} onClick={(e) => { if (e.target === e.currentTarget && !active) onClose?.() }}>{panel}</div>
  return panel
}
