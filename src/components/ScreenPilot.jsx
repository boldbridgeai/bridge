// Screen Pilot (server/screenpilot.js): a model of yours works this computer's screen, or another of
// yours from Remote Screen, for a task you give it. Dry-run plans the first batch and pins it on the
// screen; Safe waits for Approve or Skip on a high-risk step; Drive goes on until it's done. While it
// works: what each line did (✓ ran, ✗ failed or skipped), a countdown before a step you can cancel,
// Steer (typed, or said: Bridge AI's own dictation, on this computer, never typed into the screen),
// Stop (Esc twice, or the Stop key, from any app), and Resume afterwards. Spoken replies are off
// unless you turn them on (your system's own voice).
//   ScreenPilot      the box: a window of its own here (⌘K, its key), or beside Remote Screen's view
//   PilotOverlays    its pins and drawings over Remote Screen's picture
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { KillSwitch } from '../../shared/screenpilot.js'
import { press, release, finish, cancel as cancelDictation, targetFromFocus, useDictation } from '../dictation/controller.js'
import { fixScreen } from './ScreenUse.jsx'
import { where } from './settings/search.js'
import { useEnter, EnterHint } from './EnterHint.jsx'

const MODES = {
  'dry-run': { label: tx('Dry-run'), desc: tx('Plans the first steps and pins them on the screen. Nothing is clicked or typed.') },
  safe: { label: tx('Safe'), desc: tx('Shows you each batch of steps that clicks or types, and waits for your Approve.') },
  drive: { label: tx('Drive'), desc: tx('Works on its own until it\'s done. Your mouse or keyboard pauses it; Esc twice stops it.') },
}
const STATES = { starting: tx('Connecting…'), thinking: tx('Working'), acting: tx('Working'), paused: tx('Paused'), confirm: tx('Waiting for you'), done: tx('Done'), stopped: tx('Stopped'), error: tx('Couldn\'t finish') }
const ACTIVE = new Set(['starting', 'thinking', 'acting', 'paused', 'confirm'])
const STEP_ICON = { executed: 'check', planned: 'dot', failed: 'x', blocked: 'ban', rejected: 'x', skipped: 'minus', paused: 'pause', confirm: 'alert', acting: 'working', done: 'check' }
const SPEAK_KEY = 'cc-pilot-speak'
const secondsLeft = (iso) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000))

// hand: a Remote Screen session's proof (another computer's screen, seen here): every ask about a
// session carries it in its body, as that computer takes nothing else from a device that didn't start it.
async function call(base, endpoint, { method = 'GET', body = null, hand = null } = {}) {
  const m = hand && method === 'GET' ? 'POST' : method
  const b = hand ? { ...(body || {}), hand } : body
  const res = await fetch(`${base}/api/screen-pilot${endpoint}`, { method: m, headers: b ? { 'content-type': 'application/json' } : undefined, body: b ? JSON.stringify(b) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { code: data?.code })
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

export default function ScreenPilot({ base = '', name = '', screenId = null, hand = null, phone = false, standalone = false, onOverlaysChange = null, onClose }) {
  const [mode, setMode] = useState('dry-run')
  const [models, setModels] = useState(null)
  const [need, setNeed] = useState(null)
  const [model, setModel] = useState('demo')
  const [prompt, setPrompt] = useState('')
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

  // The models that can see pictures (and the demo), and what this computer needs first.
  const load = () => call(base, '/models').then((d) => {
    const list = Array.isArray(d?.models) ? d.models : []
    setModels(list)
    setNeed(d?.here || null)
    // (A model of yours over the demo, once there is one.)
    setModel((m) => (m === 'demo' && list.some((x) => x.id !== 'demo') ? list.find((x) => x.id !== 'demo').id : m))
  }).catch(() => setModels([{ id: 'demo', label: 'Demo', via: 'demo' }]))
  useEffect(() => { load() }, [base]) // eslint-disable-line react-hooks/exhaustive-deps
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

  const act = async (fn) => { setErr(null); try { const s = await fn(); if (s?.id) setSession(s) } catch (e) { setErr(e.message) } }
  const start = (e) => {
    e?.preventDefault?.()
    const goal = prompt.trim()
    if (!goal || busy) return
    kill.current.reset()
    setBusy(true)
    act(() => call(base, '/start', { method: 'POST', body: { prompt: goal, mode, model, ...(screenId ? { screen: screenId } : {}), ...(hand ? { hand } : {}) } })).finally(() => setBusy(false))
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

  const st = session?.state || 'idle'
  const cd = session?.countdown && secondsLeft(session.countdown.until) > 0 ? session.countdown : null
  const mine = (models || []).filter((m) => m.id !== 'demo')
  const panel = (
    <aside className={`sp-panel${phone ? ' phone' : ''}${standalone ? ' standalone' : ''}`} role="region" aria-label={t('Screen Pilot')}>
      <div className="sp-head">
        <div className="sp-title-wrap">
          <Icon name="wand" size={15} />
          <b>{t('Screen Pilot')}</b>
          {name && <span className="sp-host">{name}</span>}
        </div>
        {session && <span className={`sp-state s-${st}`}>{t(STATES[st] || STATES.thinking)}</span>}
        <button type="button" className={`win-btn sp-speak${speak ? ' on' : ''}`} onClick={toggleSpeak} aria-pressed={speak} aria-label={t('Speak Replies')} title={speak ? t('Speak Replies: on') : t('Speak Replies: off')}><Icon name={speak ? 'volume' : 'volume-off'} size={14} /></button>
        {onClose && <button type="button" className="win-btn sp-close" onClick={onClose} aria-label={t('Close Screen Pilot')}><Icon name="x" size={14} /></button>}
      </div>

      {!active && (
        <div className="sp-controls">
          <div className="seg sp-modes" role="group" aria-label={t('Mode')}>
            {Object.keys(MODES).map((m) => <button key={m} type="button" className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{t(MODES[m].label)}</button>)}
          </div>
          <p className="sp-mode-desc">{t(MODES[mode].desc)}</p>
          <label className="sp-field">
            <span className="sp-label">{t('Model')}</span>
            <select className="sp-select" value={model} onChange={(e) => setModel(e.target.value)} aria-label={t('Screen Pilot model')}>
              {(models || [{ id: 'demo' }]).map((m) => <option key={m.id} value={m.id}>{m.id === 'demo' ? t('Demo (nothing is pressed)') : `${m.label}${m.provider ? ` · ${m.provider}` : ''}`}</option>)}
            </select>
          </label>
          {models && !mine.length && <p className="sp-mode-desc muted">{t('Add a model that can see pictures ({place}) to use Screen Pilot on your screen.', { place: where('providers') })}</p>}
          {need && model !== 'demo' && (
            <p className="sp-need" role="note"><Icon name="info" size={13} /> <span>{need.why}</span>{need.fix && !phone && <button type="button" className="btn small" onClick={fix}>{need.fix === 'turn-on' ? t('Turn On') : t('Allow')}</button>}</p>
          )}
        </div>
      )}

      {!active ? (
        <form className="sp-form" onSubmit={start}>
          <div className="sp-goal">
            <textarea ref={goalRef} className="sp-input" rows={2} value={prompt} onChange={(e) => { setPrompt(e.target.value); enter.box.onSelect(e) }} placeholder={t('What should it do on the screen?')} aria-label={t('Screen Pilot task')}
              {...enter.box} onKeyDown={(e) => enter.onKeyDown(e)} />
            <Mic field={goalRef} label={t('Say the task')} />
          </div>
          <div className="sp-actions">
            {session?.canResume && <button type="button" className="btn small" onClick={resume}><Icon name="play" size={12} /> {t('Resume')}</button>}
            <span className="grow" />
            <EnterHint show={enter.mid} />
            <button type="submit" className="btn small primary sp-run" disabled={!prompt.trim() || busy || (need?.never && model !== 'demo')}>
              <Icon name="play" size={12} /> <span>{mode === 'dry-run' ? t('Plan It') : t('Start')}</span>
            </button>
          </div>
        </form>
      ) : (
        <form className="sp-form sp-live-form" onSubmit={steer}>
          <div className="sp-steer-row">
            <input ref={steerRef} className="sp-steer-input" value={steerText} onChange={(e) => setSteerText(e.target.value)} placeholder={t('Tell it more…')} aria-label={t('Steer Screen Pilot')} />
            <Mic field={steerRef} label={t('Say it')} onListening={listening} onWords={() => { const v = steerRef.current?.value?.trim(); if (v) steer(null, v) }} />
            <button type="submit" className="btn small" disabled={!steerText.trim()}>{t('Steer')}</button>
          </div>
          <div className="sp-kill-row">
            <span className="sp-kill-hint">{phone || base ? t('Stop it here, or with Esc twice at the computer.') : session?.stopKey === true ? t('Esc twice, or ⌃⌥⌘. from any app, stops it.') : t('Esc twice, from any app, stops it.')}</span>
            <button type="button" className="btn small danger sp-stop-btn" onClick={() => stop('stopped')}><Icon name="stop" size={12} /> <span>{t('Stop')}</span></button>
          </div>
        </form>
      )}

      {err && <div className="sp-err" role="alert"><Icon name="alert" size={13} /><span>{err}</span></div>}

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
                <span>{x.description}{x.risk === 'high' && <span className="sp-risk r-high">{t('High risk')}</span>}{x.holding && <span className="sp-risk">{t('With something held down')}</span>}</span>
                {x.full != null && <span className="sp-full">“{x.full}”</span>}
                {x.line && <code className="sp-line">{x.line}</code>}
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
        {session?.said?.length > 0 && active && <p className="sp-said"><Icon name="chat" size={12} /> {session.said[session.said.length - 1]}</p>}
        {session?.summary && <div className={`sp-summary s-${st}`}><Icon name={st === 'error' ? 'alert' : st === 'stopped' ? 'stop' : 'check'} size={13} /><span>{session.summary}</span></div>}
        {session?.error && <div className="sp-err" role="alert"><Icon name="alert" size={13} /><span>{session.error}</span></div>}
        {session?.steps?.length > 0 ? (
          <ol className="sp-steps">
            {session.steps.map((s, i) => (
              <li key={s.id || i} className={`sp-step st-${s.status}`}>
                <span className="sp-step-idx"><Icon name={STEP_ICON[s.status] || 'dot'} size={11} /></span>
                <div className="sp-step-body">
                  <span className="sp-step-desc">{s.description}</span>
                  {(s.note && !['executed', 'done'].includes(s.status)) && <span className="sp-step-note">{s.note}</span>}
                  {(s.risk === 'high' || s.risk === 'blocked') && <span className={`sp-risk r-${s.risk}`}>{s.risk === 'blocked' ? t('Blocked') : t('High risk')}</span>}
                </div>
              </li>
            ))}
          </ol>
        ) : !session && (
          <p className="sp-empty">{t('Say what you want done. It looks at the screen, works step by step, and shows each one here and on the screen. Try Dry-run first to see its plan.')}</p>
        )}
      </div>
    </aside>
  )

  // (Not closed by a click beside it while it works: only its own ×, and opening it again comes back to it.)
  if (standalone) return <div className="sp-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget && !active) onClose?.() }}>{panel}</div>
  return panel
}
