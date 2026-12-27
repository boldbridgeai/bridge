import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import CopyButton from '../CopyButton.jsx'
import { api } from '../../api.js'
import { AgentSetupList } from '../AgentSetup.jsx'
import { useAgentGroups, useAgents, loadAgents, isReady } from '../../agentSetup.js'
import { useRecheck } from '../PermissionFix.jsx'
import { More, reveal } from './Advanced.jsx'
import { useSettings, useSwitch, SaveNote, DefaultAgent, ChiefOfStaff, AgentsAdvanced } from './General.jsx'
import { RecommendCard, StartsWith, useRecommended } from '../Recommended.jsx'
import OwnAgents from './OwnAgents.jsx'
import { t } from '../../i18n/index.js'
import SetupAll from '../SetupAll.jsx'

// Settings › Agents & Models › Agents: first Your Agents, every agent CLI Bridge AI knows, each with one
// Set up button that carries it from nothing to Ready, the same rows as setup's first page
// (AgentSetup.jsx); those less used under More agents. The ones with no sign-in of their own to start
// sign in the first time they open. Under each that's ready, where it applies: what's recommended for
// your plan (Recommended Settings), and what a new one starts with. Then the default agent and its
// model, picking up unfinished work, the Chief of Staff (its agent, its helpers, and the models it can
// consult), and Scheduled Routines (what your agents do by themselves: routines.on, on unless you turn
// it off, and a routine runs by itself only once you give it a time). Then Your Own Agents: any other
// agent CLI, added by its name and command (OwnAgents.jsx), and Set up: what Bridge AI uses besides
// your agents (SetupAll.jsx). Under Advanced: plan usage, Command History, the terminal, where agents
// run (General.jsx).

export default function Agents({ onOpenAgent }) {
  const { s, save: saveSettings, note, reload } = useSettings()
  const [list, setList] = useState(null)
  const [consult, setConsult] = useState(null)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [own, setOwn] = useState({ problems: [] })
  const rec = useRecommended()
  // (What an agent starts with, changed in its row: the rest of the page follows.)
  const save = async (patch) => { const r = await saveSettings(patch); if (patch.agents) rec.reload(); return r }
  const saveStart = async (...x) => { const r = await rec.save(...x); reload(); return r }
  const answer = async (...x) => { const r = await rec.answer(...x); reload(); return r }
  const groups = useAgentGroups()
  const { byKind } = useAgents()
  const [routinesOn, setRoutines] = useSwitch(s?.effective?.routines?.on !== false, (on) => save({ routines: { on } }))
  const loadOwn = () => api('/agents/own').then(setOwn).catch(() => setOwn({ problems: [] }))
  const load = () => {
    api('/agents/catalog').then(setList).catch((e) => setMsg({ error: e.message }))
    loadOwn()
    api('/consult').then(setConsult).catch(() => setConsult([]))
  }
  useEffect(load, [])
  // One just set up (bridge-accounts-changed), or you came back to the window: the default agent's
  // list and its plan's recommendation catch up.
  const recheck = () => { api('/agents/catalog').then(setList).catch(() => {}); rec.reload(true) }
  useRecheck(recheck)
  useEffect(() => { window.addEventListener('bridge-accounts-changed', recheck); return () => window.removeEventListener('bridge-accounts-changed', recheck) }) // (each time: recheck is made anew)

  const start = async (a) => {
    setBusy(a.kind); setMsg(null)
    try { const r = await api('/chats', { method: 'POST', body: { kind: a.kind, title: `${a.label} chat` } }); onOpenAgent?.(r.paneId) } catch (e) { setMsg({ error: e.message }) }
    setBusy(null)
  }

  if (!list || !s) return <div className="skeleton-rows"><div /><div /><div /></div>
  // (Your own are in a list of their own, below.)
  const mine = list.filter((a) => a.own)
  const extra = (a) => {
    const c = list.find((x) => x.kind === a.kind)
    if (a.installed) return !a.job && a.signedIn !== false && <button type="button" className="btn small" disabled={busy === a.kind} onClick={() => start(a)}>{t('New chat')}</button>
    return !a.job && c?.install ? <CopyButton text={c.install} label={null} title={t('Copy the install command: {command}', { command: c.install })} /> : null
  }
  // What it starts with is in its row: where that's so for the default agent, search's Default model goes there.
  const startsOf = (a) => isReady(a) && rec.data?.agents.find((x) => x.kind === a.kind)
  const def = s.effective.defaultAgent || 'claude'
  const inRow = (kind) => !!groups.first?.includes(kind) && !!startsOf(byKind(kind))
  const below = (a) => {
    const r = startsOf(a)
    const opens = a.installed && a.signedIn === false && !a.canSignIn
    return <>
      {opens && <div className="as-more"><p className="as-hint">{a.hint || t('It signs in as it starts.')} <button type="button" className="link-btn" disabled={busy === a.kind} onClick={() => start(a)}>{t('Open to sign in')}</button></p></div>}
      {r && <div className="rec-below">
        <RecommendCard r={r} onAnswer={answer} />
        <StartsWith r={r} runtime={rec.data.runtime} onSave={saveStart} anchor={a.kind === def && inRow(def) ? 'default-model' : undefined} />
      </div>}
    </>
  }
  return (
    <div className="st-sections st-agents-tab">
      <SaveNote note={note} />
      <section className="st-sec st-agents-sec">
      <div className="st-row between">
        <h4>{t('Your Agents')}</h4>
        <button type="button" className="ghost-btn" onClick={() => { load(); loadAgents({ fresh: true }).catch(() => {}); rec.reload(true) }}><Icon name="refresh" size={12} /> {t('Refresh')}</button>
      </div>
      <p className="muted small">{t("Bridge AI uses the agents' own sign-ins and subscriptions; it never sees your passwords or tokens.")}</p>
      {msg?.error && <p className="st-note bad"><Icon name="alert" size={13} /> {msg.error}</p>}
      {rec.error && <p className="st-note bad"><Icon name="alert" size={13} /> {t("Couldn't look up the settings recommended for your plan: {error}", { error: rec.error })}</p>}
      <div data-setting="agent-list">
        {groups.first && <AgentSetupList kinds={groups.first} anchor extra={extra} below={below} />}
        {groups.more.length > 0 && (
          <details className="as-fold">
            <summary><Icon name="chevron" size={13} /><span>{t('More agents')}</span></summary>
            <AgentSetupList kinds={groups.more} all={false} anchor extra={extra} below={below} />
          </details>
        )}
      </div>
      </section>
      <DefaultAgent s={s} save={save} agents={list} onMore={() => reveal('agent-list')} modelAbove={inRow} />
      <ChiefOfStaff s={s} save={save} agents={list}>
        {consult && consult.length > 0 && (
          <div className="st-consult" data-setting="consult">
            <span className="st-line-label">{t('Your Chief of Staff can consult')}</span>
            <span className="muted small">{t('Other models, for second opinions, live news or long documents.')} <More>{t("One-off questions to other models for second opinions, live news or long documents (bridge ask). Most use the subscriptions you're already signed in with; others need a key under Model Providers.")}</More></span>
            <div className="st-consult-list">
              {consult.map((c) => (
                <span key={c.id} className={`st-consult-chip ${c.available ? 'on' : ''}`} title={`${c.good}\n${c.available ? `Via ${c.route}` : `To set up: ${c.route}`}`}>
                  <Icon name={c.available ? 'check' : 'dot'} size={11} />{c.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </ChiefOfStaff>
      <section className="st-sec" data-setting="scheduled-routines">
        <label className="st-check"><input type="checkbox" checked={routinesOn} onChange={(e) => setRoutines(e.target.checked)} />
          <span><b>{t('Scheduled Routines')}</b> <span className="muted small">{t('Routines that run by themselves at the time you set, and History › Commands.')} <More>{t('Routines that run by themselves at the time you set ("every weekday at 9"), on this computer, each run\'s result kept; Make a routine from any message you sent; and History › Commands, what you asked your agents and Chief of Staff, kept on this computer, with a routine suggested when you ask the same thing on a schedule.')} {t('A routine runs by itself only once you give it a time. Off: routines only remind you when they\'re due.')}</More></span></span></label>
      </section>
      <OwnAgents list={mine} names={[...list.map((a) => a.label), 'Shell', 'Any model']} problems={own.problems} herdr={own.herdr === true} win={own.win === true} busy={busy}
        onChanged={() => { api('/agents/catalog').then(setList).catch((e) => setMsg({ error: e.message })); loadOwn() }} onStart={start} />
      {/* Set up: what Bridge AI uses besides your agents (Your Features' until 3.26). */}
      <div data-setting="setup"><SetupAll onOpen={onOpenAgent} /></div>
      <AgentsAdvanced s={s} save={save} />
    </div>
  )
}
