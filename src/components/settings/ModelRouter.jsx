// Default Model Flow & Autonomous Agent Handoff controls, rendered in Which Model Does What
// (Providers.jsx). Configures:
//   1. Default Model Flow (cfg.modelRouter): ordered fallback sequence of models, automatic
//      offline failover to a local model, and smart local/fast routing for short & lightweight work.
//   2. Autonomous Agent Handoff (cfg.handoffFlow): ordered multi-account / cross-agent / local
//      model sequence used when an active agent hits a usage, spend, or rate limit or goes offline.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, settingsChanged } from '../../api.js'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import { ago } from '../Machines.jsx'
import RetiredNote, { retiredText, retiredOption } from '../RetiredNote.jsx'
import { MAX_CHAIN, MAX_STEPS, isLocalModel, stepKey } from '../../../shared/router.js'

const COOLDOWNS = [5, 10, 15, 30, 60]

export default function ModelRouter({ stamp = '' }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [pickModel, setPickModel] = useState('')
  const [stepKind, setStepKind] = useState('')
  const [stepAccount, setStepAccount] = useState('')
  const [stepModel, setStepModel] = useState('')

  const load = useCallback(() => (
    api('/router').then((d) => {
      setData(d)
      return d
    }, (e) => {
      setErr(e.message)
      return null
    })
  ), [])

  useEffect(() => { load() }, [load, stamp])

  const models = useMemo(() => data?.models || [], [data])
  const agents = useMemo(() => data?.agents || [], [data])
  const router = data?.modelRouter || { chain: [], offlineLocal: true, localForShort: true, fastModel: null }
  const flow = data?.handoffFlow || { enabled: false, offlineToLocal: true, cooldownMin: 15, steps: [] }

  // Keep picker defaults in sync with available models and agents.
  const addableModels = useMemo(() => models.filter((m) => !router.chain.includes(m.id)), [models, router.chain])
  useEffect(() => {
    if (!addableModels.length) { setPickModel(''); return }
    if (!addableModels.some((m) => m.id === pickModel)) setPickModel(addableModels[0].id)
  }, [addableModels, pickModel])

  useEffect(() => {
    if (!agents.length) return
    if (!agents.some((a) => a.kind === stepKind)) setStepKind(agents[0].kind)
  }, [agents, stepKind])

  const selectedAgent = useMemo(() => agents.find((a) => a.kind === stepKind) || null, [agents, stepKind])
  useEffect(() => {
    setStepAccount('')
    if (stepKind === 'chat') {
      const preferred = data?.local?.readyId || models[0]?.id || ''
      setStepModel(preferred)
    } else {
      setStepModel('')
    }
  }, [stepKind, data?.local?.readyId, models])

  const modelById = useMemo(() => new Map(models.map((m) => [m.id, m])), [models])
  // A model in the flow that its provider has retired: its successor answers (server/chatmodels.js),
  // said beside it.
  const retired = data?.retired || {}
  const agentByKind = useMemo(() => new Map(agents.map((a) => [a.kind, a])), [agents])

  const modelLabel = (id) => {
    const m = modelById.get(id)
    if (m) return m.label
    const tail = String(id || '').split(':').slice(1).join(':')
    return tail || id
  }
  const modelProvider = (id) => modelById.get(id)?.provider || retired[id]?.provider || String(id || '').split(':')[0] || ''

  const stepLabel = (s) => {
    if (s.kind === 'chat') {
      return s.model ? modelLabel(s.model) : t('Any model')
    }
    const ag = agentByKind.get(s.kind)
    const base = ag?.label || s.kind
    const acct = s.account ? (ag?.accounts?.find((x) => x.id === s.account)?.label || s.account) : null
    return [base, acct, s.model].filter(Boolean).join(' · ')
  }

  const patchSetting = async (body) => {
    setBusy(true); setErr(null)
    try {
      await api('/settings', { method: 'PATCH', body })
      settingsChanged()
      await load()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }

  const saveRouter = (patch) => patchSetting({ modelRouter: { ...router, ...patch } })
  const saveFlow = (patch) => patchSetting({ handoffFlow: { ...flow, ...patch } })

  const addToChain = () => {
    if (!pickModel || router.chain.includes(pickModel) || router.chain.length >= MAX_CHAIN) return
    saveRouter({ chain: [...router.chain, pickModel] })
  }

  const moveChain = (i, delta) => {
    const j = i + delta
    if (j < 0 || j >= router.chain.length) return
    const next = [...router.chain]
    ;[next[i], next[j]] = [next[j], next[i]]
    saveRouter({ chain: next })
  }

  const removeChain = (i) => {
    saveRouter({ chain: router.chain.filter((_, idx) => idx !== i) })
  }

  const addStep = () => {
    if (!stepKind || flow.steps.length >= MAX_STEPS) return
    const nextStep = {
      kind: stepKind,
      account: stepKind !== 'chat' && stepAccount ? stepAccount : null,
      model: stepModel || null,
    }
    const key = stepKey(nextStep)
    if (flow.steps.some((s) => stepKey(s) === key)) return
    saveFlow({ steps: [...flow.steps, nextStep] })
  }

  const moveStep = (i, delta) => {
    const j = i + delta
    if (j < 0 || j >= flow.steps.length) return
    const next = [...flow.steps]
    ;[next[i], next[j]] = [next[j], next[i]]
    saveFlow({ steps: next })
  }

  const removeStep = (i) => {
    saveFlow({ steps: flow.steps.filter((_, idx) => idx !== i) })
  }

  const applySuggested = () => {
    const suggested = data?.suggestedSteps || []
    if (!suggested.length) return
    saveFlow({ enabled: true, steps: suggested })
  }

  const go = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))

  if (!data) {
    return (
      <>
        <section className="st-sec" data-setting="model-router" data-model-router>
          <h4>{t('Default Model Flow')}</h4>
          <div className="skeleton-rows"><div /><div /></div>
        </section>
        <section className="st-sec" data-setting="handoff-flow" data-handoff-flow>
          <h4>{t('Autonomous Agent Handoff')}</h4>
          <div className="skeleton-rows"><div /><div /></div>
        </section>
      </>
    )
  }

  const localMissing = data.local?.offered && !data.local?.anyHere
  const localLabel = data.local?.model?.label || 'Gemma 4'
  const candidateKey = stepKind ? stepKey({ kind: stepKind, account: stepKind !== 'chat' ? stepAccount || null : null, model: stepModel || null }) : ''
  const stepExists = !!candidateKey && flow.steps.some((s) => stepKey(s) === candidateKey)

  return (
    <>
      <section className="st-sec" data-setting="model-router" data-model-router>
        <h4>{t('Default Model Flow')}</h4>
        <p className="muted small">{t('Set the fallback order used by Bridge AI jobs when no per-task model is pinned. Short jobs can run locally to save flagship models, and offline runs fail over to a local model automatically.')}</p>

        {router.chain.length > 0 ? (
          <ol className="pv-job-own mr-list" data-router-chain>
            {router.chain.map((id, i) => {
              const local = isLocalModel(id)
              const label = modelLabel(id)
              return (
                <li key={id} data-router-model={id}>
                  <span className="pv-job-n">{i + 1}</span>
                  <span className="pv-job-entry">
                    <b>{label}</b>
                    <span className="muted small">{modelProvider(id)}</span>
                    <span className={`pv-chip ${local ? 'pv-chip-good' : 'pv-chip-off'}`}>
                      {local ? t('Local') : t('Cloud')}
                    </span>
                    {retired[id] && <span className="small pv-local-warn pv-job-full" data-retired-note={id}>{retiredText(retired[id])}</span>}
                  </span>
                  <span className="pv-job-entry-acts">
                    <button type="button" className="ghost-btn" onClick={() => moveChain(i, -1)} disabled={busy || i === 0} aria-label={t('Move {name} up', { name: label })} title={t('Move up')}><Icon name="up" size={12} /></button>
                    <button type="button" className="ghost-btn" onClick={() => moveChain(i, 1)} disabled={busy || i === router.chain.length - 1} aria-label={t('Move {name} down', { name: label })} title={t('Move down')}><Icon name="down" size={12} /></button>
                    <button type="button" className="ghost-btn" onClick={() => removeChain(i)} disabled={busy} aria-label={t('Remove {name}', { name: label })} title={t('Remove')}><Icon name="trash" size={12} /></button>
                  </span>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="muted small mr-empty">{t('No default chain yet — jobs use Automatic until you add models below.')}</p>
        )}

        {addableModels.length > 0 && router.chain.length < MAX_CHAIN && (
          <div className="mr-add">
            <select className="st-input" value={pickModel} onChange={(e) => setPickModel(e.target.value)} disabled={busy} aria-label={t('Add model to default flow')} data-router-add-select>
              {addableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.provider}{m.local ? ` · ${t('Local')}` : ''})
                </option>
              ))}
            </select>
            <button type="button" className="btn small" onClick={addToChain} disabled={busy || !pickModel} data-router-add-btn>
              <Icon name="plus" size={12} /> {t('Add')}
            </button>
          </div>
        )}

        <div className="mr-opts">
          <label className="st-check">
            <input type="checkbox" checked={!!router.offlineLocal} disabled={busy} onChange={(e) => saveRouter({ offlineLocal: e.target.checked })} data-router-opt="offlineLocal" />
            <span>
              <b>{t('Fall back to local model when offline')}</b>{' '}
              <span className="muted small">{t('If a cloud provider cannot be reached, automatically answer with a local model on this computer. In an Auto chat, also when your other models can\'t answer, at a limit say.')}</span>
            </span>
          </label>
          <label className="st-check">
            <input type="checkbox" checked={!!router.localForShort} disabled={busy} onChange={(e) => saveRouter({ localForShort: e.target.checked })} data-router-opt="localForShort" />
            <span>
              <b>{t('Use a local or fast model for short, light work')}</b>{' '}
              <span className="muted small">{t('Short tools, disk/folder inventory, tidy-ups, quick assists and short questions in an Auto chat run on a local or fast model instead of a flagship model.')}</span>
            </span>
          </label>
          <div className="mr-row">
            <label htmlFor="mr-fast-model" className="small">{t('Fast model for short work')}</label>
            <select
              id="mr-fast-model"
              className="st-input"
              value={router.fastModel || ''}
              disabled={busy}
              onChange={(e) => saveRouter({ fastModel: e.target.value || null })}
              data-router-opt="fastModel"
            >
              <option value="">{t('None (use local model when available)')}</option>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.provider}{m.local ? ` · ${t('Local')}` : ''})
                </option>
              ))}
              {retired[router.fastModel] && !modelById.has(router.fastModel) && <option value={router.fastModel}>{retiredOption(retired[router.fastModel])}</option>}
            </select>
          </div>
          <RetiredNote r={retired[router.fastModel]} />
        </div>

        {localMissing && (
          <div className="mr-local-hint" data-router-local-hint>
            <span className="small muted">{t('Download {name} on this computer for automatic offline failover and fast local work.', { name: localLabel })}</span>
            <button type="button" className="btn small" onClick={() => go('providers-local')}>
              <Icon name="download" size={12} /> {t('Download {name}', { name: localLabel })}
            </button>
          </div>
        )}
      </section>

      <section className="st-sec" data-setting="handoff-flow" data-handoff-flow>
        <h4>{t('Autonomous Agent Handoff')}</h4>
        <p className="muted small">{t('When an active agent hits a usage, spend, or rate limit — or goes offline — Bridge AI can automatically switch accounts or hand off with context to the next step in your sequence.')}</p>

        <label className="st-check">
          <input type="checkbox" checked={!!flow.enabled} disabled={busy} onChange={(e) => saveFlow({ enabled: e.target.checked })} data-handoff-opt="enabled" />
          <span>
            <b>{t('Enable automatic agent handoff')}</b>{' '}
            <span className="muted small">{t('Keeps autonomous workflows moving without getting stuck when limits hit.')}</span>
          </span>
        </label>

        <div className="mr-bar">
          {data.suggestedSteps?.length > 0 && (
            <button type="button" className="btn small" onClick={applySuggested} disabled={busy} data-handoff-preset>
              <Icon name="wand" size={12} /> {t('Build default sequence')}
            </button>
          )}
          {flow.steps.length > 0 && (
            <button type="button" className="ghost-btn small" onClick={() => saveFlow({ steps: [] })} disabled={busy} data-handoff-clear>
              {t('Clear')}
            </button>
          )}
        </div>

        {flow.steps.length > 0 ? (
          <ol className="pv-job-own mr-list" data-handoff-steps>
            {flow.steps.map((s, i) => {
              const label = stepLabel(s)
              const local = s.kind === 'chat' && isLocalModel(s.model)
              return (
                <li key={stepKey(s)} data-handoff-step={stepKey(s)}>
                  <span className="pv-job-n">{i + 1}</span>
                  <span className="pv-job-entry">
                    <b>{label}</b>
                    <span className={`pv-chip ${local ? 'pv-chip-good' : 'pv-chip-off'}`}>
                      {local ? t('Local') : s.kind === 'chat' ? t('Model') : t('Agent')}
                    </span>
                    {s.kind === 'chat' && retired[s.model] && <span className="small pv-local-warn pv-job-full" data-retired-note={s.model}>{retiredText(retired[s.model])}</span>}
                  </span>
                  <span className="pv-job-entry-acts">
                    <button type="button" className="ghost-btn" onClick={() => moveStep(i, -1)} disabled={busy || i === 0} aria-label={t('Move {name} up', { name: label })} title={t('Move up')}><Icon name="up" size={12} /></button>
                    <button type="button" className="ghost-btn" onClick={() => moveStep(i, 1)} disabled={busy || i === flow.steps.length - 1} aria-label={t('Move {name} down', { name: label })} title={t('Move down')}><Icon name="down" size={12} /></button>
                    <button type="button" className="ghost-btn" onClick={() => removeStep(i)} disabled={busy} aria-label={t('Remove {name}', { name: label })} title={t('Remove')}><Icon name="trash" size={12} /></button>
                  </span>
                </li>
              )
            })}
          </ol>
        ) : (
          <p className="muted small mr-empty">{t('No handoff steps yet. Click Build default sequence or add a step below.')}</p>
        )}

        {flow.steps.length < MAX_STEPS && agents.length > 0 && (
          <div className="mr-add-step">
            <select className="st-input" value={stepKind} onChange={(e) => setStepKind(e.target.value)} disabled={busy} aria-label={t('Agent')} data-handoff-add="kind">
              {agents.map((a) => (
                <option key={a.kind} value={a.kind}>{a.label}</option>
              ))}
            </select>

            {selectedAgent && selectedAgent.kind !== 'chat' && selectedAgent.accounts?.length > 0 && (
              <select className="st-input" value={stepAccount} onChange={(e) => setStepAccount(e.target.value)} disabled={busy} aria-label={t('Account')} data-handoff-add="account">
                <option value="">{t('Default account')}</option>
                {selectedAgent.accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}{a.isDefault ? ` (${t('default')})` : ''}</option>
                ))}
              </select>
            )}

            {selectedAgent && selectedAgent.kind === 'chat' && (
              <select className="st-input" value={stepModel} onChange={(e) => setStepModel(e.target.value)} disabled={busy} aria-label={t('Model')} data-handoff-add="model">
                <option value="">{t('Any ready local or cloud model')}</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({m.provider}{m.local ? ` · ${t('Local')}` : ''})
                  </option>
                ))}
              </select>
            )}

            {selectedAgent && selectedAgent.kind !== 'chat' && selectedAgent.models?.length > 0 && (
              <select className="st-input" value={stepModel} onChange={(e) => setStepModel(e.target.value)} disabled={busy} aria-label={t('Model')} data-handoff-add="model">
                <option value="">{t('Agent default model')}</option>
                {selectedAgent.models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}

            <button type="button" className="btn small" onClick={addStep} disabled={busy || !stepKind || stepExists} data-handoff-add-btn>
              <Icon name="plus" size={12} /> {t('Add step')}
            </button>
          </div>
        )}

        <div className="mr-opts">
          <label className="st-check">
            <input type="checkbox" checked={!!flow.offlineToLocal} disabled={busy} onChange={(e) => saveFlow({ offlineToLocal: e.target.checked })} data-handoff-opt="offlineToLocal" />
            <span>
              <b>{t('Jump straight to a local model when offline')}</b>{' '}
              <span className="muted small">{t('Skip cloud agents and continue on a local model if the network drops.')}</span>
            </span>
          </label>
          <div className="mr-row">
            <label htmlFor="mr-cooldown" className="small">{t('Cooldown after a limit')}</label>
            <select
              id="mr-cooldown"
              className="st-input"
              value={flow.cooldownMin || 15}
              disabled={busy}
              onChange={(e) => saveFlow({ cooldownMin: Number(e.target.value) })}
              data-handoff-opt="cooldownMin"
            >
              {COOLDOWNS.map((n) => (
                <option key={n} value={n}>{t('{n} minutes', { n })}</option>
              ))}
            </select>
          </div>
        </div>

        {data.autoHandoffs?.length > 0 && (
          <div className="mr-history-wrap" data-handoff-history>
            <span className="small muted">{t('Recent automatic handoffs')}</span>
            <ul className="mr-history">
              {data.autoHandoffs.slice(0, 5).map((ev) => (
                <li key={ev.id}>
                  <span className={`pv-chip mr-s-${ev.status}`}>
                    {ev.status === 'switched' ? t('Switched') : ev.status === 'exhausted' ? t('Exhausted') : t('Failed')}
                  </span>
                  <span className="mr-history-text">
                    <b>{ev.from?.label || ev.paneId}</b>
                    {ev.to?.label ? <> → <b>{ev.to.label}</b></> : null}
                    {ev.reason ? <span className="muted small"> · {ev.reason}</span> : null}
                  </span>
                  <span className="muted small mr-history-at">{ago(ev.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {err && <p className="pv-msg bad" role="status"><Icon name="alert" size={12} /> {err}</p>}
      </section>
    </>
  )
}
