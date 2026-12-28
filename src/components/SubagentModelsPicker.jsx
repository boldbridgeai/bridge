import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import ModelSelect from './picker/ModelSelect.jsx'
import { modelLabel } from '../models.js'
import { api } from '../api.js'
import { t } from '../i18n/index.js'
import './subagents.css'

// Subagents on your other agents (server/multisubagent.js): which of the agent CLIs here the main
// agent may hand parts of its job to. Only the ones that can be held to it are offered (the server
// says which, and why not); one that isn't signed in is shown, off, with how to sign in.

// The CLIs here, fetched once and shared (Home, New Agent and an agent's own menu all ask).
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

const listed = (names) => (names.length < 2 ? names.join('') : t('{list} and {last}', { list: names.slice(0, -1).join(', '), last: names.at(-1) }))

// The list to pick from, with a model for each one picked. locked: adding needs a person (this
// isn't the app's window or a paired phone): only taking one off works, and that's said.
export function SubagentModelsMenu({ providers, value = [], onChange, primaryKind = null, compact = false, footer = null, locked = false, titled = true }) {
  const can = (providers || []).filter((p) => p.modes?.length)
  const cant = (providers || []).filter((p) => !p.modes?.length)
  const selectedByKind = new Map((value || []).map((w) => [w.kind, w]))

  const toggle = (p) => {
    if (selectedByKind.has(p.kind)) onChange((value || []).filter((w) => w.kind !== p.kind))
    else onChange([...(value || []), { kind: p.kind }])
  }
  const setModel = (kind, model) => {
    onChange((value || []).map((w) => (w.kind === kind ? (model ? { ...w, model } : { kind: w.kind }) : w)))
  }

  return (
    <div className={`sm-menu${compact ? ' compact' : ''}`}>
      <div className="sm-head">
        {titled && <b>{t('Subagents')}</b>}
        <span className="muted small">{t('Your main agent can hand parts of the job to these. Each works in its own copy of your folder, and nothing reaches yours until it\'s applied.')}</span>
      </div>
      {!providers ? (
        <p className="muted small sm-empty">{t('Looking for your agents…')}</p>
      ) : !can.length ? (
        <p className="muted small sm-empty">{cant.length
          ? t('{list} can\'t be subagents yet: Bridge AI can\'t hold them to read-only, or to their own copy of your folder. Install Claude Code or Codex to hand parts of the job to.', { list: listed(cant.map((p) => p.label)) })
          : t('Install Claude Code or Codex to hand parts of the job to them.')}</p>
      ) : (
        <ul className="sm-list">
          {can.map((p) => {
            const sel = selectedByKind.get(p.kind)
            const on = !!sel
            const out = p.signedIn === false
            const off = (out || locked) && !on
            return (
              <li key={p.kind} className={`sm-row${on ? ' on' : ''}${off ? ' off' : ''}`}>
                <label className="sm-check">
                  <input type="checkbox" checked={on} disabled={off} onChange={() => toggle(p)} />
                  <AgentMark kind={p.kind} label={p.label} size={16} />
                  <span className="sm-name">
                    <b>{p.label}</b>
                    {primaryKind === p.kind && <small className="muted">{t('same as main')}</small>}
                  </span>
                </label>
                {out ? <p className="sm-why">{t('Not signed in here.')} {p.signIn ? t(p.signIn) : null}</p>
                  : p.modes.length === 1 && p.modes[0] === 'worktree' ? <p className="sm-why muted">{t('Changes files only, in its own copy of your folder.')}</p> : null}
                {on && !out && p.models?.length > 0 && (
                  <ModelSelect className="sm-model" label={t('{agent} model for subagents', { agent: p.label })} kind={p.kind} info={p}
                    value={sel.model || ''} onChange={(id) => setModel(p.kind, id)}
                    tops={[{ id: '', name: t('Your usual model'), now: p.defaultModel || p.stands?.default ? modelLabel(p.defaultModel || p.stands.default, p.labels) : null }]} />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {can.length > 0 && cant.length > 0 && (
        <p className="muted small sm-cant">{cant.length === 1
          ? t('{name} can\'t be a subagent yet: Bridge AI can\'t hold it to read-only, or to its own copy of your folder.', { name: cant[0].label })
          : t('{list} can\'t be subagents yet: Bridge AI can\'t hold them to read-only, or to their own copy of your folder.', { list: listed(cant.map((p) => p.label)) })}</p>
      )}
      {value?.length > 0 && <p className="muted small sm-cant">{t('Each one runs on your own plan for that agent. Starting one takes about 4,000 tokens on Claude Code and 12,000 on Codex, before its part of the job.')}</p>}
      {locked && <p className="muted small sm-cant">{t('Subagents are picked in Bridge AI\'s own window on this computer, or on a phone paired with it.')}</p>}
      {value?.length > 0 ? (
        <div className="sm-foot">
          <button type="button" className="link-btn sm-clear" onClick={() => onChange([])}>{t('Clear selection')}</button>
          {footer}
        </div>
      ) : footer && <div className="sm-foot">{footer}</div>}
    </div>
  )
}

// A session's subagents: its workers, whether its tools are attached, and changing them (turning
// them off detaches its tools; adding them needs a person; with tools not attached yet, Connect
// tools now starts it again with them, in place).
function useSubagentSession(agent, onNote, open, { onRestarted } = {}) {
  const [info, setInfo] = useState(null) // { workers, canHaveMcp, attached, canOk }
  const [saving, setSaving] = useState(false)
  const providers = useSubagentProviders(open || (agent.subagentModels?.length > 0))
  const pid = encodeURIComponent(agent.paneId)
  useEffect(() => { setInfo(null) }, [agent.paneId])
  useEffect(() => {
    if (!open) return
    let alive = true
    api(`/agents/${pid}/subagent-models`).then((r) => { if (alive) setInfo(r) }).catch(() => {})
    return () => { alive = false }
  }, [open, pid])
  const workers = info ? info.workers : (agent.subagentModels || [])
  const attached = info ? info.attached : !!agent.hasSubagentTools
  const canHaveMcp = info ? info.canHaveMcp : true
  const canOk = info ? info.canOk !== false : true
  const needsRestart = workers.length > 0 && canHaveMcp && !attached
  const update = async (next, { restart = false } = {}) => {
    const prev = info
    setInfo((cur) => ({ ...(cur || { canHaveMcp, attached, canOk }), workers: next }))
    setSaving(true)
    try {
      const r = await api(`/agents/${pid}/subagent-models`, { method: 'PUT', body: { workers: next, restart } })
      setInfo((cur) => ({ ...(cur || {}), workers: r.workers, canHaveMcp: r.canHaveMcp, attached: r.attached }))
      if (r.restarted && r.paneId) {
        onRestarted?.()
        onNote?.(t('Started again with its subagent tools.'))
        window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId, replace: agent.paneId } }))
      } else if (!next.length) {
        onNote?.(t('Subagents turned off for this session.'))
      } else if (r.attached) {
        onNote?.(t('Updated this session\'s subagents.'))
      }
    } catch (e) {
      setInfo(prev)
      onNote?.(e.message)
    } finally {
      setSaving(false)
    }
  }
  const footer = needsRestart ? (canOk ? (
    <button type="button" className="btn small primary sm-connect" disabled={saving} onClick={() => update(workers, { restart: true })}>
      <Icon name="refresh" size={11} /> {saving ? t('Connecting…') : t('Connect tools now')}
    </button>
  ) : <span className="muted small">{t('Its tools connect when it starts again.')}</span>)
    : attached && workers.length > 0 ? <span className="sm-status ok"><Icon name="check" size={11} /> {t('Tools connected')}</span> : null
  return { providers, workers, attached, canOk, update, footer, summary: summarizeWorkers(workers, providers || []) }
}

// Whether an agent can have them here at all: its tools can attach (agent.canSubagentModels, from
// the server: Claude Code, Antigravity CLI and Codex in Bridge AI's own terminals, never a bot's
// run), and it isn't the Chief of Staff or a cloud agent.
export const canPickSubagents = (agent) => !!agent && !agent.chief && !!agent.canSubagentModels && !agent.cloud

// In-session chip beside the model on a computer, once some are picked (until then, and on a phone,
// they're in the model menu alone: below).
export function SubagentModelsChip({ agent, onNote, phone = false }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const s = useSubagentSession(agent, onNote, open, { onRestarted: () => setOpen(false) })
  useEffect(() => { setOpen(false) }, [agent.paneId])
  useEffect(() => {
    if (!open) return
    const down = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])

  if (phone || !canPickSubagents(agent) || (!open && !s.workers.length)) return null
  return (
    <span className="sm-chip-wrap" ref={wrap}>
      <button
        type="button"
        className={`sm-chip${open ? ' on' : ''}${s.workers.length ? ' active' : ''}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={s.workers.length ? t('Subagents: {list}', { list: s.summary }) : t('Hand parts of the job to your other agents')}
      >
        <Icon name="layers" size={12} />
        <span className="sm-chip-name">{s.workers.length ? t('Subagents · {list}', { list: s.summary }) : t('Subagents')}</span>
        <Icon name="down" size={10} />
      </button>
      {open && (
        <div className="sm-pop" role="menu">
          <SubagentModelsMenu providers={s.providers} value={s.workers} onChange={(next) => s.update(next)} primaryKind={agent.kind} compact locked={!s.canOk} footer={s.footer} />
        </div>
      )}
    </span>
  )
}

// The way to them for any agent that can have them: a row in the model menu, and this panel in its
// place, as Hand off has.
const WORKER_LABELS = { claude: 'Claude Code', codex: 'Codex' }
export function subagentsRow(agent) {
  if (!canPickSubagents(agent)) return null
  const list = (agent.subagentModels || []).map((w) => ({ kind: w.kind, label: WORKER_LABELS[w.kind] || w.kind }))
  return { label: list.length ? summarizeWorkers(agent.subagentModels, list) : t('None picked'), on: list.length > 0 }
}
export function SubagentSessionPanel({ agent, anchor, onNote, onBack, onClose }) {
  const ref = useRef(null)
  const s = useSubagentSession(agent, onNote, true, { onRestarted: onClose })
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.closest('.pane')
    if (!el || !box) return
    const room = el.getBoundingClientRect().bottom - Math.max(0, box.getBoundingClientRect().top) - 8
    el.style.maxHeight = `${Math.max(240, Math.min(620, room))}px`
  }, [])
  useEffect(() => {
    ref.current?.querySelector('.ho-back')?.focus()
    const down = (e) => { if (!ref.current?.contains(e.target) && !anchor?.current?.contains(e.target)) onClose() }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="acct-pop model-pop sm-panel" ref={ref} role="dialog" aria-labelledby="sm-panel-title"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack() } }}>
      <div className="ho-head">
        <button type="button" className="win-btn ho-back" onClick={onBack} aria-label={t('Back to the menu')} title={t('Back')}><Icon name="chevron" size={14} className="flip" /></button>
        <Icon name="layers" size={16} />
        <h4 id="sm-panel-title">{t('Subagents')}</h4>
      </div>
      <SubagentModelsMenu providers={s.providers} value={s.workers} onChange={(next) => s.update(next)} primaryKind={agent.kind} compact locked={!s.canOk} footer={s.footer} titled={false} />
    </div>
  )
}
