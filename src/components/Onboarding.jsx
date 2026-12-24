import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { api, settingsChanged, refetch } from '../api.js'
import { openSettings } from './SignIn.jsx'
import { AgentSetupList } from './AgentSetup.jsx'
import { useAgents, useAgentGroups, isReady, bestOf } from '../agentSetup.js'
import { RecommendLine, useRecommended } from './Recommended.jsx'
import { Failure } from './ReportThis.jsx'
import { t, locale } from '../i18n/index.js'

// First run, on one page with one button. How things stand is its title ("Claude Code is ready"); then
// the agents here and the most used ones, each a row whose Set up carries it from nothing to Ready
// (AgentSetup.jsx, the same rows as Settings › Agents & Models › Agents); the other agents, an API key
// or a model on this computer folded away; and your projects, the folders your agents already worked
// in, as one line with Review. Nothing has to be done to press the button: name, weather and the
// Chief of Staff's agent keep their guessed defaults, and what the first run used to ask is asked where
// it's needed instead: what you use Bridge AI for in Settings › You (Agents and meetings to start
// with), each permission by the feature that needs it, keeping awake as a phone is connected
// (settings/Relay.jsx), Obsidian beside the first meeting's notes (meetings/obsidianoffer.jsx), and
// the speech models, the calendar and the rest in Settings' Set up (SetupAll.jsx).
// It ends on New, ready for a first message, when there's something to send it to; else on Home.

// An API key instead of a plan: the providers people most often have one for.
const KEYS = [['anthropic', 'Anthropic (Claude)', 'ANTHROPIC_API_KEY'], ['openai', 'OpenAI', 'OPENAI_API_KEY'], ['gemini', 'Google Gemini', 'GEMINI_API_KEY'], ['openrouter', 'OpenRouter', 'OPENROUTER_API_KEY'], ['xai', 'xAI (Grok)', 'XAI_API_KEY'], ['mistral', 'Mistral', 'MISTRAL_API_KEY']]
// Open Models, where this build has it; else where models on this computer were set up before it.
const models = Object.values(import.meta.glob('./models/open.js', { eager: true }))[0]
const openModels = () => (models ? models.openModels('fit') : openSettings('providers'))
// How long Start waits for the look at your projects, which is nearly always back by then.
const SCAN_MS = 5000

// A key pasted here, saved as in Settings › Model Providers, and checked with the provider.
// onConnected(name): it works.
function KeyQuick({ onConnected }) {
  const [id, setId] = useState(KEYS[0][0])
  const [key, setKey] = useState('')
  const [st, setSt] = useState(null) // { busy } | { ok, text } | { error }
  const save = async (e) => {
    e.preventDefault()
    const [, label, env] = KEYS.find((k) => k[0] === id)
    if (!key.trim()) return
    setSt({ busy: true })
    try {
      await api(`/providers/${id}`, { method: 'PUT', body: { values: { [env]: key.trim() } } })
      const res = await api(`/providers/${id}/test`, { method: 'POST' }).catch((x) => ({ ok: false, message: x.message }))
      setKey('')
      if (res.ok === false) return setSt({ error: t('Saved, but {name} turned it down: {reason}.', { name: label, reason: res.message || t('check the key') }) })
      setSt({ ok: true, text: t('{name} is connected. Its models are in New, under Any model.', { name: label }) })
      onConnected?.(label)
    } catch (x) { setSt({ error: x }) }
  }
  return (
    <div className="wiz-part wiz-key">
      <b>{t('An API key')}</b>
      <p className="as-hint">{t('Billed by use, by the provider. Kept on this computer.')}</p>
      <form className="wiz-key-row" onSubmit={save}>
        <select className="st-input" value={id} onChange={(e) => setId(e.target.value)} aria-label={t('Provider')}>
          {KEYS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input className="st-input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={t('Paste the API key')} aria-label={t('API key')} />
        <button type="submit" className="btn" disabled={!key.trim() || st?.busy}>{st?.busy ? t('Checking…') : t('Add')}</button>
      </form>
      {st?.ok && <p className="as-hint wiz-ok" role="status"><Icon name="check" size={13} /> {st.text}</p>}
      {st?.error && <p className="as-problem" role="alert"><Icon name="alert" size={13} /><span><Failure error={st.error} /></span></p>}
    </div>
  )
}

// A model on this computer: which one suits it (/llm, which says why when none can run), and those of
// Ollama or LM Studio when one's running. Nothing downloads from here: its button starts Bridge AI at
// Open Models, where Download is.
function LocalModel({ running, onStart, busy }) {
  const [llm, setLlm] = useState(null)
  useEffect(() => { api('/llm').then(setLlm).catch(() => setLlm({})) }, [])
  const best = llm?.recommended?.label
  return (
    <div className="wiz-part">
      <b>{t('A model on this computer')}</b>
      <p className="as-hint">{running.length > 0 ? t('{names} is running here: its models work in New, under Any model.', { names: running.join(', ') })
        : !llm ? t('Looking…')
          : llm.offered === false ? `${llm.why || t('None can run on this computer')}.`.replace(/\.\.$/, '.')
            : best ? t('Free, private and works offline. {model} suits this computer.', { model: best }) : t('Free, private and works offline.')}</p>
      {llm?.offered && <button type="button" className="btn" disabled={busy} onClick={onStart}>{t('Start and choose a model')}</button>}
    </div>
  )
}

// Your projects: one line that says what was found, and the list behind Review, where any can be
// left out. picked: a Set of paths.
const ago = (at) => {
  const s = (Date.now() - at) / 1000
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`
}
const AGENT = { claude: 'Claude Code', codex: 'Codex' }
const listOf = (names) => new Intl.ListFormat(locale(), { type: 'conjunction' }).format(names)
function Projects({ found, picked, setPicked }) {
  const [open, setOpen] = useState(false)
  const on = found?.filter((x) => picked.has(x.path)) || []
  const of = on.length ? on : found || []
  const from = [...new Set(of.flatMap((x) => Object.keys(x.kinds || {})))].map((k) => AGENT[k]).filter(Boolean)
  const names = of.slice(0, 5).map((x) => x.name).join(', ')
  if (!found) return <p className="as-wait"><span className="aa-spin" aria-hidden="true" />{t('Looking for projects from Claude Code and Codex…')}</p>
  if (!found.length) return <p className="as-hint">{t('None yet. You\'ll pick a folder the first time you start work.')}</p>
  const title = on.length === 1 ? (from.length ? t('1 project from {agents}', { agents: listOf(from) }) : t('1 project'))
    : on.length ? (from.length ? t('{n} projects from {agents}', { n: on.length, agents: listOf(from) }) : t('{n} projects', { n: on.length }))
      : t('{n} folders found, none picked', { n: found.length })
  return (
    <>
      <div className="wiz-line">
        <span className="as-name"><b>{title}</b><small className="wiz-names" title={of.map((x) => x.name).join(', ')}>{of.length > 5 ? t('{names} and {n} more', { names, n: of.length - 5 }) : names}</small></span>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('Done') : t('Review')}</button>
      </div>
      {open && <>
        <div className="wiz-listhead">
          <span className="as-hint">{t('{n} of {total} selected', { n: picked.size, total: found.length })}</span>
          <span className="wiz-grow" />
          <button type="button" className="as-link" onClick={() => setPicked(new Set(found.map((x) => x.path)))}>{t('Select all')}</button>
          <button type="button" className="as-link" onClick={() => setPicked(new Set())}>{t('Select none')}</button>
        </div>
        <ul className="wiz-projects">
          {found.map((x) => {
            const has = picked.has(x.path)
            return (
              <li key={x.path}>
                <label>
                  <input type="checkbox" checked={has} onChange={() => setPicked((p) => { const q = new Set(p); if (has) q.delete(x.path); else q.add(x.path); return q })} />
                  <b title={x.name}>{x.name}</b>
                  <code title={x.path}>{x.short}</code>
                  <span className="wiz-marks">{Object.keys(x.kinds).map((k) => <AgentMark key={k} kind={k} label={k} size={13} />)}</span>
                  <span className="wiz-count" title={x.count === 1 ? t('{n} conversation', { n: x.count }) : t('{n} conversations', { n: x.count })}>{x.count}</span>
                  <span className="wiz-age">{ago(x.last)}</span>
                </label>
              </li>
            )
          })}
        </ul>
        <p className="as-hint">{t('With their Claude Code and Codex conversations, ready to pick up again. Nothing is copied or moved.')}</p>
      </>}
    </>
  )
}

export default function Onboarding({ onDone }) {
  const [d, setD] = useState(null) // what it guessed: your name, the weather's place, the agent to start with
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState(null) // the folders your agents worked in
  const [picked, setPicked] = useState(() => new Set()) // the paths to import
  const [late, setLate] = useState(false) // the look at them is taking long: Start doesn't wait for it
  const [prov, setProv] = useState({ keys: [], running: [] }) // providers connected with a key; Ollama or LM Studio, running
  const [more, setMore] = useState(false)
  const fold = useRef(null)
  const { agents, error, load } = useAgents()
  const groups = useAgentGroups()
  const rec = useRecommended() // Recommended Settings, once Claude Code is signed in: what suits its plan

  useEffect(() => {
    // (The five steps it was until 3.31 kept the one you were on: whichever it was, this page now.)
    try { localStorage.removeItem('cc-onb-step') } catch { /* none */ }
    api('/setup').then(setD).catch(setErr)
    api('/projects?scan=fresh').then((r) => {
      setFound(r.found || [])
      setPicked(new Set((r.found || []).filter((x) => x.suggested).map((x) => x.path)))
    }).catch(() => setFound([]))
    api('/providers').then((r) => {
      const on = (r.providers || []).filter((p) => p.status === 'connected')
      setProv({ keys: KEYS.filter(([id]) => on.some((p) => p.id === id)).map(([, label]) => label), running: on.filter((p) => p.local).map((p) => p.name) })
    }).catch(() => {})
    const timer = setTimeout(() => setLate(true), SCAN_MS)
    return () => clearTimeout(timer)
  }, [])
  const ready = useMemo(() => (agents || []).filter(isReady), [agents])
  useEffect(() => { if (ready.length) rec.reload(true) }, [ready.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const connected = useCallback((name) => setProv((p) => ({ ...p, keys: [...new Set([...p.keys, name])] })), [])

  // Start: settings saved with what was guessed, the projects ticked kept, the Chief of Staff started
  // in the background. close (the X) imports nothing. to: what opens after, instead of New or Home.
  const finish = async ({ importing = false, to = null } = {}) => {
    setBusy(true); setErr(null)
    try {
      // (Closed before its first look at this computer was back: that look first, so its guesses are kept.)
      const s = (d || await api('/setup').catch(() => null))?.suggested || {}
      const best = bestOf(ready)
      const chiefKind = bestOf(ready.filter((a) => a.chat)) || s.chiefKind || null
      await api('/setup', { method: 'POST', body: { name: s.name, location: s.location, defaultAgent: best || s.defaultAgent, chiefKind, use: 'both' } })
      settingsChanged()
      // Always saved, an empty list too, so a later start doesn't fill it in for you.
      await api('/projects', { method: 'POST', body: { paths: importing ? [...picked] : [] } }).then(() => refetch('/projects')).catch(() => {})
      if (chiefKind) api('/chief/launch', { method: 'POST' }).catch(() => {})
      onDone(undefined, { agent: ready.length > 0 || prov.keys.length > 0 || prov.running.length > 0, to })
    } catch (e) { setErr(e); setBusy(false) }
  }

  // With an API key, from an agent's other ways to sign in: the key's box, under More agents.
  const toKey = () => { setMore(true); setTimeout(() => fold.current?.querySelector('.wiz-key input')?.focus(), 60) }
  const n = picked.size
  const names = ready.map((a) => a.label)
  const title = names.length === 1 ? t('{name} is ready', { name: names[0] }) : names.length === 2 ? t('{a} and {b} are ready', { a: names[0], b: names[1] }) : names.length ? t('{n} agents are ready', { n: names.length })
    : prov.keys.length ? t('{name} is connected', { name: prov.keys[0] }) : prov.running.length ? t('{name} is ready', { name: prov.running[0] }) : agents ? t('Set up your first agent') : t('Welcome to Bridge AI')
  const sub = names.length || prov.keys.length || prov.running.length ? t('Start now, or add another agent first.')
    : !agents ? (error ? null : t('Looking at what\'s on this computer…')) : t('Any one is enough, with the plan you already pay for. Or start without, and add one later.')
  const below = (a) => (isReady(a) && rec.data?.agents.some((x) => x.kind === a.kind) ? <div className="as-more"><RecommendLine r={rec.data.agents.find((x) => x.kind === a.kind)} onAnswer={rec.answer} /></div> : null)
  return (
    <div className="onb wiz-back">
      <div className="wiz" role="dialog" aria-modal="true" aria-label={t('Set up Bridge AI')}>
        <header className="wiz-head">
          <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width="22" height="22" />
          <b>Bridge AI</b>
          <button type="button" className="win-btn wiz-x" onClick={() => finish()} disabled={busy} aria-label={t('Close setup')} title={t('Close: you can do all of this later')}><Icon name="x" size={14} /></button>
        </header>
        <div className="wiz-body">
          <h2 aria-live="polite">{title}</h2>
          {sub && <p className="wiz-sub">{sub}</p>}
          {error && !agents ? <p className="as-problem" role="alert"><Icon name="alert" size={13} /><span><Failure error={error} /> <button type="button" className="link-btn" onClick={() => load({ fresh: true })}>{t('Try again')}</button></span></p>
            : <AgentSetupList kinds={groups.first || ['claude', 'codex', 'gemini']} below={below} onKey={toKey} />}
          <details className="as-fold" ref={fold} open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
            <summary><Icon name="chevron" size={13} /><span>{t('More agents, an API key, or a model on this computer')}</span></summary>
            <KeyQuick onConnected={connected} />
            <LocalModel running={prov.running} busy={busy} onStart={() => finish({ importing: true, to: openModels })} />
            {groups.more.length > 0 && <div className="wiz-part wiz-more"><b>{t('More agents')}</b><AgentSetupList kinds={groups.more} all={false} onKey={toKey} /></div>}
          </details>
          <section className="wiz-sec">
            <h3>{t('Your projects')}</h3>
            <Projects found={found} picked={picked} setPicked={setPicked} />
          </section>
        </div>
        {err && <p className="as-problem wiz-err" role="alert"><Icon name="alert" size={13} /><span><Failure error={err} /></span></p>}
        <footer className="wiz-foot">
          <span className="wiz-grow" />
          <button type="button" className="btn primary" onClick={() => finish({ importing: true })} disabled={busy || (!found && !late)}>{busy ? t('Starting…') : n === 1 ? t('Import 1 project and start') : n ? t('Import {n} projects and start', { n }) : t('Start')}</button>
        </footer>
      </div>
    </div>
  )
}
