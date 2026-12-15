// Screen Pilot UI: fast multi-model screen control with Dry-run / Safe / Drive modes,
// live mid-task steering, Esc×2 kill-switch, high-risk approval card, and visual target pins.
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { t } from '../i18n/index.js'
import { KillSwitch } from '../../shared/screenpilot.js'

const MODE_INFO = {
  'dry-run': {
    label: 'Dry-run',
    desc: 'Plans steps and pins targets on screen without clicking or typing.',
  },
  safe: {
    label: 'Safe',
    desc: 'Runs low- and medium-risk steps; pauses for approval on high-risk actions.',
  },
  drive: {
    label: 'Drive',
    desc: 'Runs autonomously until done, interrupted by your input, or halted with Esc×2.',
  },
}

const STATE_LABEL = {
  idle: 'Ready',
  thinking: 'Thinking',
  acting: 'Acting',
  confirm: 'Needs approval',
  done: 'Done',
  stopped: 'Stopped',
  error: 'Error',
}

const ACTIVE_STATES = new Set(['thinking', 'acting', 'confirm'])

async function pilotFetch(base, endpoint, { method = 'GET', body = null } = {}) {
  const url = `${base}/api/screen-pilot${endpoint}`
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`)
  return data
}

// Visual target pins rendered over the Remote Screen stage (norm1000 -> percentage).
export function PilotOverlays({ overlays = [] }) {
  if (!overlays.length) return null
  return (
    <div className="sp-overlays" aria-hidden="true">
      {overlays.map((ov, i) => {
        const left = `${Math.max(0, Math.min(100, (ov.norm?.x ?? 500) / 10))}%`
        const top = `${Math.max(0, Math.min(100, (ov.norm?.y ?? 500) / 10))}%`
        return (
          <div
            key={ov.id || i}
            className={`sp-pin r-${ov.risk || 'low'} s-${ov.status || 'planned'}`}
            style={{ left, top }}
            title={ov.label || ''}
          >
            <span className="sp-pin-dot">{i + 1}</span>
            {ov.label && <span className="sp-pin-tag">{ov.label}</span>}
          </div>
        )
      })}
    </div>
  )
}

export default function ScreenPilot({
  base = '',
  name = '',
  screenId = null,
  hand = null,
  phone = false,
  standalone = false,
  onOverlaysChange = null,
  onClose,
}) {
  const [mode, setMode] = useState('dry-run')
  const [models, setModels] = useState([{ id: 'demo', label: 'Demo (dry-run, no key)', provider: 'Bridge AI', via: 'demo' }])
  const [model, setModel] = useState('demo')
  const [prompt, setPrompt] = useState('')
  const [steerText, setSteerText] = useState('')
  const [session, setSession] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [listening, setListening] = useState(false)
  const killRef = useRef(null)
  const recRef = useRef(null)
  if (!killRef.current) killRef.current = new KillSwitch()

  const active = !!session && ACTIVE_STATES.has(session.state)

  // Load available vision-capable models (+ zero-key Demo).
  useEffect(() => {
    let live = true
    pilotFetch(base, '/models').then((d) => {
      if (!live || !Array.isArray(d?.models) || !d.models.length) return
      setModels(d.models)
    }).catch(() => {})
    return () => { live = false }
  }, [base])

  // Poll active session updates cleanly.
  useEffect(() => {
    if (!session?.id || !ACTIVE_STATES.has(session.state)) return
    let live = true
    const poll = () => {
      pilotFetch(base, `/sessions/${encodeURIComponent(session.id)}`).then((s) => {
        if (live) setSession(s)
      }).catch(() => {})
    }
    const id = setInterval(poll, 450)
    return () => { live = false; clearInterval(id) }
  }, [base, session?.id, session?.state])

  // Forward overlays to ScreenView stage.
  useEffect(() => {
    onOverlaysChange?.(session?.overlays || [])
  }, [session?.overlays, onOverlaysChange])

  // Clear overlays when panel unmounts.
  useEffect(() => () => onOverlaysChange?.([]), [onOverlaysChange])

  // Global Esc×2 emergency kill-switch while a session is active.
  useEffect(() => {
    if (!active || !session?.id) { killRef.current.reset(); return }
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (killRef.current.onEscape(Date.now())) {
        e.preventDefault()
        stopSession('esc-double')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, session?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const startSession = async (e) => {
    e?.preventDefault?.()
    const goal = prompt.trim()
    if (!goal || busy) return
    setErr(null)
    setBusy(true)
    killRef.current.reset()
    try {
      const s = await pilotFetch(base, '/start', {
        method: 'POST',
        body: { prompt: goal, mode, model, ...(screenId ? { screen: screenId } : {}), ...(hand ? { hand } : {}) },
      })
      setSession(s)
    } catch (ex) {
      setErr(ex.message)
    } finally {
      setBusy(false)
    }
  }

  const sendSteer = async (e) => {
    e?.preventDefault?.()
    const text = steerText.trim()
    if (!text || !session?.id) return
    setErr(null)
    try {
      const s = await pilotFetch(base, `/sessions/${encodeURIComponent(session.id)}/steer`, {
        method: 'POST',
        body: { text },
      })
      setSession(s)
      setSteerText('')
    } catch (ex) {
      setErr(ex.message)
    }
  }

  const decideConfirm = async (approve) => {
    if (!session?.id) return
    setErr(null)
    try {
      const s = await pilotFetch(base, `/sessions/${encodeURIComponent(session.id)}/confirm`, {
        method: 'POST',
        body: { approve },
      })
      setSession(s)
    } catch (ex) {
      setErr(ex.message)
    }
  }

  const stopSession = async (reason = 'stopped') => {
    if (!session?.id) return
    setErr(null)
    try {
      const s = await pilotFetch(base, `/sessions/${encodeURIComponent(session.id)}/stop`, {
        method: 'POST',
        body: { reason },
      })
      setSession(s)
    } catch (ex) {
      setErr(ex.message)
    }
  }

  // Optional browser speech-to-text for live voice prompting / steering.
  const canSpeech = typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition)
  const toggleVoice = () => {
    if (!canSpeech) return
    if (listening) { recRef.current?.stop?.(); setListening(false); return }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    const rec = new SR()
    rec.lang = 'en-US'
    rec.interimResults = false
    rec.maxAlternatives = 1
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript?.trim()
      if (!spoken) return
      if (active) setSteerText((v) => (v ? `${v} ${spoken}` : spoken))
      else setPrompt((v) => (v ? `${v} ${spoken}` : spoken))
    }
    rec.onend = () => setListening(false)
    rec.onerror = () => setListening(false)
    recRef.current = rec
    setListening(true)
    try { rec.start() } catch { setListening(false) }
  }
  useEffect(() => () => { try { recRef.current?.stop?.() } catch { /* ignore */ } }, [])

  const stateKey = session?.state || 'idle'
  const panel = (
    <aside className={`sp-panel${phone ? ' phone' : ''}${standalone ? ' standalone' : ''}`} role="region" aria-label={t('Screen Pilot')}>
      <div className="sp-head">
        <div className="sp-title-wrap">
          <Icon name="wand" size={15} />
          <b>{t('Screen Pilot')}</b>
          {name && <span className="sp-host">{name}</span>}
        </div>
        <span className={`sp-state s-${stateKey}`}>{t(STATE_LABEL[stateKey] || stateKey)}</span>
        {onClose && (
          <button type="button" className="win-btn sp-close" onClick={onClose} aria-label={t('Close Screen Pilot')}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>

      <div className="sp-controls">
        <div className="seg sp-modes" role="group" aria-label={t('Safety mode')}>
          {(['dry-run', 'safe', 'drive']).map((m) => (
            <button
              key={m}
              type="button"
              className={mode === m ? 'on' : ''}
              aria-pressed={mode === m}
              disabled={active}
              onClick={() => setMode(m)}
            >
              {t(MODE_INFO[m].label)}
            </button>
          ))}
        </div>
        <p className="sp-mode-desc">{t(MODE_INFO[mode].desc)}</p>

        <label className="sp-field">
          <span className="sp-label">{t('Model')}</span>
          <select
            className="sp-select"
            value={model}
            disabled={active}
            onChange={(e) => setModel(e.target.value)}
            aria-label={t('Screen Pilot model')}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}{m.provider && m.via !== 'demo' ? ` · ${m.provider}` : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!active ? (
        <form className="sp-form" onSubmit={startSession}>
          <textarea
            className="sp-input"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('Describe what to do on screen…')}
            aria-label={t('Screen Pilot goal')}
          />
          <div className="sp-actions">
            {canSpeech && (
              <button
                type="button"
                className={`btn small sp-mic${listening ? ' on' : ''}`}
                onClick={toggleVoice}
                aria-pressed={listening}
                title={listening ? t('Stop voice input') : t('Speak goal')}
              >
                <Icon name="volume" size={13} />
                <span>{listening ? t('Listening…') : t('Voice')}</span>
              </button>
            )}
            <span className="grow" />
            <button type="submit" className="btn small primary sp-run" disabled={!prompt.trim() || busy}>
              <Icon name="play" size={12} />
              <span>{mode === 'dry-run' ? t('Preview plan') : t('Start')}</span>
            </button>
          </div>
        </form>
      ) : (
        <form className="sp-form sp-live-form" onSubmit={sendSteer}>
          <div className="sp-steer-row">
            <input
              className="sp-steer-input"
              value={steerText}
              onChange={(e) => setSteerText(e.target.value)}
              placeholder={t('Steer mid-task (e.g. "pick the second tab")…')}
              aria-label={t('Steer Screen Pilot')}
            />
            {canSpeech && (
              <button
                type="button"
                className={`win-btn sp-mic-icon${listening ? ' on' : ''}`}
                onClick={toggleVoice}
                aria-label={t('Speak steering note')}
              >
                <Icon name="volume" size={14} />
              </button>
            )}
            <button type="submit" className="btn small" disabled={!steerText.trim()}>
              {t('Steer')}
            </button>
          </div>
          <div className="sp-kill-row">
            <span className="sp-kill-hint">{t('Press Esc twice to stop immediately')}</span>
            <button type="button" className="btn small danger sp-stop-btn" onClick={() => stopSession('stopped')}>
              <Icon name="stop" size={12} />
              <span>{t('Stop')}</span>
            </button>
          </div>
        </form>
      )}

      {err && (
        <div className="sp-err" role="alert">
          <Icon name="alert" size={13} />
          <span>{err}</span>
        </div>
      )}

      {session?.state === 'confirm' && session.pendingConfirm && (
        <div className="sp-confirm" role="alertdialog" aria-label={t('Approve high-risk action')}>
          <div className="sp-confirm-head">
            <Icon name="alert" size={14} />
            <b>{t('Approval needed')}</b>
          </div>
          <p className="sp-confirm-desc">{session.pendingConfirm.description}</p>
          <p className="sp-confirm-why">{session.pendingConfirm.reason}</p>
          <div className="sp-confirm-btns">
            <button type="button" className="btn small" onClick={() => decideConfirm(false)}>{t('Skip')}</button>
            <button type="button" className="btn small primary" onClick={() => decideConfirm(true)}>{t('Approve')}</button>
          </div>
        </div>
      )}

      <div className="sp-log">
        {session?.summary && (
          <div className={`sp-summary s-${session.state}`}>
            <Icon name={session.state === 'error' ? 'alert' : session.state === 'stopped' ? 'stop' : 'check'} size={13} />
            <span>{session.summary}</span>
          </div>
        )}
        {session?.error && (
          <div className="sp-err" role="alert">
            <Icon name="alert" size={13} />
            <span>{session.error}</span>
          </div>
        )}
        {session?.steps?.length > 0 ? (
          <ol className="sp-steps">
            {session.steps.map((st, idx) => (
              <li key={st.id || idx} className={`sp-step st-${st.status}`}>
                <span className="sp-step-idx">{idx + 1}</span>
                <div className="sp-step-body">
                  <span className="sp-step-desc">{st.description}</span>
                  <div className="sp-step-meta">
                    <span className={`sp-risk r-${st.risk}`}>{st.risk}</span>
                    <span className="sp-step-status">{st.status}</span>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="sp-empty">
            {t('Start in Dry-run to preview planned clicks and target pins safely before granting control.')}
          </p>
        )}
      </div>
    </aside>
  )

  if (standalone) {
    return (
      <div className="sp-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
        {panel}
      </div>
    )
  }
  return panel
}
