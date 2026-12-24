import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import ModelSelect from './picker/ModelSelect.jsx'
import { api, settingsChanged } from '../api.js'
import { learnNames, modelLabel } from '../models.js'
import { EFFORT_LABEL, effortsFor, fitEffort, suggestEffort } from '../recommended.js'
import { t, midSentence } from '../i18n/index.js'
import './recommended.css'

// Recommended Settings (src/recommended.js has the table and the reasons): what
// Claude Code starts with, picked for your plan, said once it's signed in (the first run,
// Settings › Agents) with Use these or Keep; what it starts with now, changed in Settings › Agents;
// and the effort a task starts with, suggested from what's asked. Bridge AI passes them
// when it starts the agent (--model, --effort); the agent's own settings files are never written.

export const effortName = (e) => t(EFFORT_LABEL[e] || e)

// What's recommended for each agent that takes an effort: { data, error, reload, answer, save }.
// data is null while it looks.
export function useRecommended() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = (fresh) => api(`/recommended${fresh ? '?fresh=1' : ''}`).then((d) => { for (const x of d.agents) learnNames(x); setData(d); setError(null) }).catch((e) => setError(e.message))
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const answer = async (kind, choice) => {
    const r = await api(`/recommended/${kind}`, { method: 'POST', body: { choice } })
    setData((d) => d && { ...d, agents: d.agents.map((x) => (x.kind === kind ? r : x)) })
    settingsChanged()
    return r
  }
  const save = async (kind, patch) => {
    const s = await api('/settings')
    const agents = s.user?.agents || {}
    const next = { ...(agents[kind] || {}), ...patch }
    for (const k of Object.keys(patch)) if (patch[k] == null) delete next[k]
    await api('/settings', { method: 'PATCH', body: { agents: { ...agents, [kind]: next } } })
    settingsChanged()
    await load()
  }
  return { data, error, reload: load, answer, save }
}

// "Opus, high effort"
const pair = (model, effort) => t('{model}, {effort} effort', { model: modelLabel(model), effort: midSentence(effortName(effort)) })

// The recommendation for one agent, once it's signed in and until it's answered for this plan:
// Use these, or Keep (Claude Code's defaults, or what you set yourself). Says why there's none.
export function RecommendCard({ r, onAnswer }) {
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  if (!r || r.signedIn !== true || r.answered) return null
  if (!r.rec || r.rec.none) {
    return (
      <p className="rec-none muted small" data-rec={r.kind}>
        <Icon name="info" size={12} />
        {r.rec?.none
          ? t('{agent} reaches Claude through {to}, where the models differ, so nothing is recommended: it starts with its own defaults.', { agent: r.label, to: t(r.rec.to) })
          : t('No settings recommended for this {agent} sign-in yet: it starts with its own defaults.', { agent: r.label })}
      </p>
    )
  }
  const mine = !!(r.model || r.effort)
  const go = async (choice) => {
    setBusy(choice); setErr(null)
    try { await onAnswer(r.kind, choice) } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  return (
    <div className="rec-card" data-rec={r.kind} role="group" aria-label={t('Recommended for {to}', { to: t(r.rec.to) })}>
      <Icon name="gauge" size={15} className="rec-icon" />
      <div className="rec-text">
        <b>{t('Recommended for {to}: {pair}', { to: t(r.rec.to), pair: pair(r.rec.model, r.rec.effort) })}</b>
        <span className="muted small">{t(r.rec.why)}</span>
        {err && <span className="rec-err small" role="alert">{err}</span>}
      </div>
      <div className="rec-acts">
        <button type="button" className="btn small" disabled={!!busy} onClick={() => go('use')}>{busy === 'use' ? t('Saving…') : t('Use these')}</button>
        <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => go('keep')}>{mine ? t('Keep my settings') : t("Keep {agent}'s defaults", { agent: r.label })}</button>
      </div>
    </div>
  )
}

// The same as one line, for setup's first page (Onboarding.jsx): Use these, or leave it (its own
// defaults, and the whole of it in Settings › Agents & Models › Agents). Once used, it says so.
export function RecommendLine({ r, onAnswer }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [used, setUsed] = useState(false)
  if (!r?.rec || r.rec.none || r.signedIn !== true || (r.answered && !used)) return null
  const what = pair(r.rec.model, r.rec.effort)
  const use = async () => { setBusy(true); setErr(null); try { await onAnswer(r.kind, 'use'); setUsed(true) } catch (e) { setErr(e.message) } setBusy(false) }
  return (
    <p className="rec-line" data-rec={r.kind}>
      {used ? <span role="status">{t('Starts with {pair}.', { pair: what })}</span>
        : <><span title={t(r.rec.why)}>{t('Recommended for {to}: {pair}', { to: t(r.rec.to), pair: what })}</span> <button type="button" className="link-btn" disabled={busy} onClick={use}>{t('Use these')}</button></>}
      {err && <span className="rec-err small" role="alert"> {err}</span>}
    </p>
  )
}

// What it starts with now, and where that came from, changed right here (Settings › Agents).
// herdr starts Claude Code with the model from its own settings, so only the effort applies there.
export function StartsWith({ r, runtime, onSave }) {
  const [err, setErr] = useState(null)
  const [saved, setSaved] = useState(false)
  if (!r) return null
  const fromRec = r.rec && !r.rec.none && r.answered === 'use' && r.model === r.rec.model && r.effort === r.rec.effort
  const where = fromRec ? t('recommended for {to}', { to: t(r.rec.to) }) : r.model || r.effort ? t('as you set it') : t('whatever its own settings say')
  const now = r.model || r.effort
    ? [r.model ? modelLabel(r.model, r.labels) : t("{agent}'s model", { agent: r.label }), r.effort ? t('{effort} effort', { effort: effortName(r.effort) }) : t('its own effort')].join(' · ')
    : t("{agent}'s defaults", { agent: r.label })
  const save = async (patch) => {
    setErr(null); setSaved(false)
    try { await onSave(r.kind, patch); setSaved(true) } catch (e) { setErr(e.message) }
  }
  return (
    <div className="rec-starts" data-starts={r.kind}>
      <p className="rec-now small"><span className="muted">{t('Starts with')}</span> <b>{now}</b> <span className="muted">({where})</span>{saved && <span className="rec-saved"><Icon name="check" size={11} /> {t('Saved')}</span>}</p>
      <div className="rec-pick">
        <span className="rec-field">
          <span className="muted small">{t('Model')}</span>
          <ModelSelect className="st-input" label={t('{agent} model', { agent: r.label })} kind={r.kind} info={r} value={r.model || ''} onChange={(id) => save({ model: id || null })} typed
            tops={[{ id: '', name: r.stands?.default ? modelLabel(r.stands.default, r.labels) : r.label, sub: t("{agent}'s default", { agent: r.label }) }]} />
        </span>
        <label className="rec-field">
          <span className="muted small">{t('Effort')}</span>
          <select className="st-input" value={r.effort || ''} onChange={(e) => save({ effort: e.target.value || null })} aria-label={t('{agent} effort', { agent: r.label })}>
            <option value="">{t("{agent}'s default", { agent: r.label })}</option>
            {effortsFor(r.kind, r.model).map((e) => <option key={e} value={e}>{effortName(e)}</option>)}
          </select>
        </label>
      </div>
      {runtime === 'herdr' && r.model && <p className="muted small">{t('With herdr, {agent} takes its model from its own settings; the effort applies.', { agent: r.label })}</p>}
      {err && <p className="rec-err small" role="alert">{err}</p>}
    </div>
  )
}

// What a task starts with (picker/LaunchPicker.jsx): the level picked for it, 'usual' for its usual
// one, or none picked, the level suggested from what it says (src/recommended.js suggestEffort); one
// this agent has (kind; model, when it's picked), as its model menu offers them while it runs
// (effortsFor, the same list for both).
export function launchEffort(text, value, kind = null, model = null) {
  if (value === 'usual') return 'default'
  const e = value || suggestEffort(text)?.effort || undefined
  return e && kind ? fitEffort(kind, e, model) || undefined : e
}
