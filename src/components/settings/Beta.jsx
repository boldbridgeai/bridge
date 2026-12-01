import { useEffect, useState } from 'react'
import { api, settingsChanged, usePoll } from '../../api.js'
import { TRIALS } from '../../trials.js'
import { More } from './Advanced.jsx'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'

// A beta feature's switch, at the top of its own place in Settings (src/trials.js setting), marked
// Beta: its name, what it is in a line, the rest under More. What it turns on shows under it while
// it's on (children). Settings › About & Updates › Beta Features lists them all, each with the way
// here. disabled: why it can't be changed from here (a string), said under it.
export function useBeta(id) {
  const { data: conf } = usePoll('/config', 10 * 60 * 1000)
  const [mine, setMine] = useState(null) // as you set it, at once; saved behind it
  const [err, setErr] = useState(null)
  const on = mine ?? conf?.trials?.[id] === true
  const set = async (v) => {
    setMine(v); setErr(null)
    try { await api('/settings', { method: 'PATCH', body: { trials: { [id]: v } } }); settingsChanged() } catch (e) { setErr(e.message); setMine(null) }
  }
  return { on, set, err, known: !!conf }
}

export function BetaSwitch({ id, disabled = null, children = null }) {
  const x = TRIALS.find((b) => b.id === id)
  const { on, set, err, known } = useBeta(id)
  if (!x) return null
  return <SwitchCard setting={x.setting} beta={id} label={t(x.label)} short={t(x.short)} hint={t(x.hint)} on={on} set={set} known={known} disabled={disabled} err={err}>{children}</SwitchCard>
}

// The switch card itself, for a beta feature (beta: its id, marked Beta: .st-beta) and for one out of
// beta that kept its switch at the top of its own place, unmarked (.st-feature: Remote Screen and
// Preview, Share Links): its name, what it is in a line (short), the rest under More (hint).
export function SwitchCard({ setting, label, short, hint, on, set, known, disabled = null, err = null, beta = null, children = null }) {
  return (
    <div className={`${beta ? 'st-beta' : 'st-feature'}${on ? ' on' : ''}`} data-setting={setting} {...(beta ? { 'data-beta': beta } : {})}>
      <label className="st-beta-main">
        <span className="st-beta-text">
          <span className="st-beta-name"><span>{label}</span>{beta && <span className="st-chip beta">{t('Beta')}</span>}</span>
          <span className="muted small">{short} <More>{hint}</More></span>
        </span>
        <input type="checkbox" role="switch" className="tg" checked={on} disabled={!known || !!disabled} onChange={(e) => set(e.target.checked)} aria-label={label} />
      </label>
      {disabled && <p className="muted small st-beta-note"><Icon name="info" size={11} /> {disabled}</p>}
      {err && <p className="error-text small" role="alert">{err}</p>}
      {on && children && <div className="st-beta-body">{children}</div>}
    </div>
  )
}

// A feature out of beta's own switch (src/trials.js useFeature): on as the server says (/config
// features, its default where unset), as you set it at once, saved behind it as its setting
// (patch(on): what's saved) and put back if that fails.
export function useFeatureSwitch(id, patch) {
  const { data: conf } = usePoll('/config', 10 * 60 * 1000)
  const saved = conf?.features?.[id] === true
  const [mine, setMine] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { setMine(null) }, [saved])
  const set = async (v) => {
    setMine(v); setErr(null)
    try { await api('/settings', { method: 'PATCH', body: patch(v) }); settingsChanged() } catch (e) { setErr(e.message); setMine(null) }
  }
  return { on: mine ?? saved, set, err, known: !!conf }
}
