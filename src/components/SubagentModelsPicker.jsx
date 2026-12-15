import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { modelLabel, modelOption } from './ModelChip.jsx'
import { api } from '../api.js'
import { t } from '../i18n/index.js'

// Shared provider list cache so opening Home, New Agent, or Chat doesn't refetch repeatedly.
let cachedProviders = null
let pendingProviders = null
export function useSubagentProviders(enabled = true) {
  const [providers, setProviders] = useState(cachedProviders)
  useEffect(() => {
    if (!enabled) return
    if (cachedProviders) { setProviders(cachedProviders); return }
    if (!pendingProviders) {
      pendingProviders = api('/subagents/providers')
        .then((r) => { cachedProviders = Array.isArray(r) ? r : []; return cachedProviders })
        .catch(() => [])
        .finally(() => { pendingProviders = null })
    }
    let alive = true
    pendingProviders.then((list) => { if (alive) setProviders(list) })
    return () => { alive = false }
  }, [enabled])
  return providers
}

export function summarizeWorkers(workers, providers = []) {
  if (!workers?.length) return null
  const labelOf = (k) => providers?.find((p) => p.kind === k)?.label || k
  if (workers.length === 1) {
    const w = workers[0]
    const p = providers?.find((x) => x.kind === w.kind)
    return w.model ? `${labelOf(w.kind)} · ${modelLabel(w.model, p?.labels)}` : labelOf(w.kind)
  }
  return t('{n} models', { n: workers.length })
}

// Reusable list of installed subscription CLIs where the user can check 1+ worker providers
// and optionally pick a specific model per provider.
export function SubagentModelsMenu({ providers, value = [], onChange, primaryKind = null, compact = false, footer = null }) {
  const list = (providers || []).filter((p) => p.signedIn !== false)
  const selectedByKind = new Map((value || []).map((w) => [w.kind, w]))

  const toggle = (p) => {
    if (selectedByKind.has(p.kind)) {
      onChange((value || []).filter((w) => w.kind !== p.kind))
    } else {
      onChange([...(value || []), { kind: p.kind }])
    }
  }
  const setModel = (kind, model) => {
    onChange((value || []).map((w) => (w.kind === kind ? (model ? { ...w, model } : { kind: w.kind }) : w)))
  }

  return (
    <div className={`sm-menu${compact ? ' compact' : ''}`}>
      <div className="sm-head">
        <b>{t('Subagent models')}</b>
        <span className="muted small">{t('Your main model orchestrates; subtasks run on these subscriptions in isolated branches and are verified before merging.')}</span>
      </div>
      {!providers ? (
        <p className="muted small sm-empty">{t('Looking for installed subscriptions…')}</p>
      ) : !list.length ? (
        <p className="muted small sm-empty">{t('Install another agent CLI (Claude Code, Codex, Gemini, Antigravity) to delegate subtasks across subscriptions.')}</p>
      ) : (
        <ul className="sm-list">
          {list.map((p) => {
            const sel = selectedByKind.get(p.kind)
            const on = !!sel
            const isPrimary = primaryKind === p.kind
            return (
              <li key={p.kind} className={`sm-row${on ? ' on' : ''}`}>
                <label className="sm-check">
                  <input type="checkbox" checked={on} onChange={() => toggle(p)} />
                  <AgentMark kind={p.kind} label={p.label} size={16} />
                  <span className="sm-name">
                    <b>{p.label}</b>
                    {isPrimary && <small className="muted">{t('same as main')}</small>}
                  </span>
                </label>
                {on && (p.models?.length > 0) && (
                  <select
                    className="sm-model"
                    value={sel.model || ''}
                    onChange={(e) => setModel(p.kind, e.target.value)}
                    aria-label={t('{agent} model for subagents', { agent: p.label })}
                  >
                    <option value="">{p.defaultModel ? t('Default ({model})', { model: modelLabel(p.defaultModel, p.labels) }) : t('Default model')}</option>
                    {p.models.map((m) => (
                      <option key={m} value={m}>{modelOption(m, p.labels)}</option>
                    ))}
                  </select>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {value?.length > 0 && (
        <div className="sm-foot">
          <button type="button" className="link-btn" onClick={() => onChange([])}>{t('Clear selection')}</button>
          {footer}
        </div>
      )}
      {!value?.length && footer && <div className="sm-foot">{footer}</div>}
    </div>
  )
}

// In-session chip rendered beside ModelChip in the Chat composer footer: only for an agent its
// tools can be attached to (agent.canSubagentModels, from the server: Claude Code, Antigravity and
// Codex in Bridge AI's own terminals, never a bot's run), not Chief of Staff, and not in a phone's
// row (+, the mic, the model and send), which has no room for it.
export function SubagentModelsChip({ agent, onNote, phone = false }) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState(null) // { workers, canHaveMcp, attached }
  const [saving, setSaving] = useState(false)
  const wrap = useRef(null)
  const providers = useSubagentProviders(open || (agent.subagentModels?.length > 0))
  const pid = encodeURIComponent(agent.paneId)

  useEffect(() => { setOpen(false); setInfo(null) }, [agent.paneId])
  useEffect(() => {
    if (!open) return
    let alive = true
    api(`/agents/${pid}/subagent-models`).then((r) => { if (alive) setInfo(r) }).catch(() => {})
    const down = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { alive = false; document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open, pid])

  if (!agent || phone || agent.chief || !agent.canSubagentModels || agent.cloud) return null
  const workers = info ? info.workers : (agent.subagentModels || [])
  const attached = info ? info.attached : !!agent.hasSubagentTools
  const canHaveMcp = info ? info.canHaveMcp : true
  const needsRestart = workers.length > 0 && canHaveMcp && !attached
  const summary = summarizeWorkers(workers, providers || [])

  const update = async (next, { restart = false } = {}) => {
    const prev = info
    setInfo((cur) => ({ ...(cur || { canHaveMcp, attached }), workers: next }))
    setSaving(true)
    try {
      const r = await api(`/agents/${pid}/subagent-models`, { method: 'PUT', body: { workers: next, restart } })
      setInfo({ workers: r.workers, canHaveMcp: r.canHaveMcp, attached: r.attached })
      if (r.restarted && r.paneId) {
        setOpen(false)
        onNote?.(t('Subagent tools enabled in place.'))
        window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId, replace: agent.paneId } }))
      } else if (!next.length) {
        onNote?.(t('Cross-provider subagents turned off for this session.'))
      } else if (r.attached) {
        onNote?.(t('Updated subagent models for this session.'))
      }
    } catch (e) {
      setInfo(prev)
      onNote?.(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <span className="sm-chip-wrap" ref={wrap}>
      <button
        type="button"
        className={`sm-chip${open ? ' on' : ''}${workers.length ? ' active' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={workers.length
          ? t('Subagents enabled: {list}', { list: summary })
          : t('Delegate subtasks to your other model subscriptions')}
      >
        <Icon name="layers" size={12} />
        <span className="sm-chip-name">{workers.length ? t('Subagents · {list}', { list: summary }) : t('Subagents')}</span>
        <Icon name="down" size={10} />
      </button>
      {open && (
        <div className="sm-pop" role="menu">
          <SubagentModelsMenu
            providers={providers}
            value={workers}
            onChange={(next) => update(next)}
            primaryKind={agent.kind}
            compact
            footer={needsRestart ? (
              <button type="button" className="btn small primary" disabled={saving} onClick={() => update(workers, { restart: true })}>
                <Icon name="refresh" size={11} /> {saving ? t('Connecting…') : t('Connect tools now')}
              </button>
            ) : attached && workers.length > 0 ? (
              <span className="sm-status ok"><Icon name="check" size={11} /> {t('Tools connected')}</span>
            ) : null}
          />
        </div>
      )}
    </span>
  )
}
