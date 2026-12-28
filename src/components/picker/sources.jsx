import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api } from '../../api.js'
import { chatRows } from '../../models.js'
import AgentSetup, { SignInSteps } from '../AgentSetup.jsx'
import { openSettings } from '../SignIn.jsx'
import { asList, level, nameOf, windowsOf, limitWords, statusText } from '../AccountMenu.jsx'
import { addAccount } from '../../addaccount.js'
import { maker } from '../../agentSetup.js'
import { openModels } from '../models/open.js'
import { t, tx } from '../../i18n/index.js'

// What the picker's column is made of, for Home and New Agent (LaunchPicker.jsx) and for a chat
// (ModelChip.jsx): the agents here with each one's accounts, your other models, the ones on this
// computer, and what can be added.

// The agents everyone is offered, installed or not (the rest: + and Settings › Agents).
const MAIN = [['claude', 'Claude Code'], ['codex', 'Codex']]
export const ACCOUNT_KINDS = ['claude', 'codex']

// A letter for each account of an agent, each its own: the first of its name that no other has.
export function lettersOf(names) {
  const used = new Set()
  return names.map((n, i) => {
    const free = [...String(n).toUpperCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).find((c) => !used.has(c)) || String(i + 1)
    used.add(free)
    return free
  })
}

// An agent that has to be installed or signed in to first, done right there: the agent itself
// (AgentSetup.jsx), or the steps of an account of it.
export function SetupHere({ kind, label, account = null, onReady }) {
  return account ? <SignInSteps key={account.id} kind={kind} label={label} account={{ id: account.id, kind, label: nameOf(account) }} onDone={onReady} /> : <AgentSetup kind={kind} onReady={onReady} />
}

// How much is left of an account's limit, on one quiet line, with Auto beside it where it can be on.
export function LimitLine({ a, off, auto = null, onAuto = null, note = null }) {
  const ws = windowsOf(a)
  const tight = ws.reduce((m, w) => (!m || w.pct < m.pct ? w : m), null)
  // (Signed in or not shows already: what's under the models is only how much is left, or why it can't be said.)
  const status = tight || !a || a.signedIn === false ? '' : statusText(a, off)
  const says = tight ? t(tight.of, { pct: String(tight.pct) }) : status === t('signed in') ? '' : status
  if (!says && auto === null && !note) return null
  return (
    <>
      <span className="mpk-left" title={ws.map(limitWords).join(' · ') || undefined}>
        {tight && <span className="u-bar" aria-hidden="true"><span className={`u-fill f-${level(tight.pct)}`} style={{ width: `${Math.max(3, tight.pct)}%` }} /></span>}
        <span>{[says, note].filter(Boolean).join(' · ')}</span>
      </span>
      {auto !== null && (
        <label className="mpk-auto" title={t('Start on the account with the most left')}>
          <span>{t('Auto')}</span>
          <input type="checkbox" role="switch" className="tg" checked={auto} onChange={(e) => onAuto(e.target.checked)} aria-label={t('Auto: the account with the most left')} />
        </label>
      )}
    </>
  )
}

// The models on this computer a kind of agent can run on, as the last group of its list: no account
// needed, so they're there when it's signed out too. Picking one starts that agent on it.
export const hereRows = (data, kind) => (data.chatRows || []).filter((r) => r.local && r.agents?.includes(kind)).map((r) => ({ ...r, group: { id: 'here', label: tx('On this computer') } }))

// What can be added, under +: the agents and accounts to sign in to or install first (waiting), each done
// right there; then another account, agent, key or open model.
function AddHere({ data, onDone, waiting }) {
  const [at, setAt] = useState(null)
  const go = (fn) => () => { onDone(); fn() }
  const here = ACCOUNT_KINDS.filter((k) => data.kinds?.some((x) => x.kind === k))
  const one = waiting.find((s) => s.key === at)
  if (one) {
    return (
      <div className="mpk-setup-one">
        <button type="button" className="mpk-add" onClick={() => setAt(null)} aria-label={t('Back')}><Icon name="back" size={15} /><b>{[one.label, one.sub].filter(Boolean).join(', ')}</b></button>
        {one.setup || one.none}
      </div>
    )
  }
  return (
    <div className="mpk-adds">
      {waiting.map((s) => <button type="button" key={s.key} className="mpk-add" data-waiting={s.key} onClick={() => setAt(s.key)}><Icon name="power" size={15} /><span>{!s.setup ? t('Set up {agent}', { agent: s.label }) : t('Sign in to {agent}', { agent: [s.label, s.sub].filter(Boolean).join(', ') })}</span></button>)}
      {here.map((k) => <button type="button" key={k} className="mpk-add" onClick={go(() => addAccount(k, null, { picker: true }))}><Icon name="users" size={15} /><span>{t('Another {agent} account', { agent: data.kinds.find((x) => x.kind === k).label })}</span></button>)}
      <button type="button" className="mpk-add" onClick={go(() => openSettings('agents'))}><Icon name="bot" size={15} /><span>{t('Another agent')}</span></button>
      <button type="button" className="mpk-add" onClick={go(() => openSettings('providers'))}><Icon name="key" size={15} /><span>{t('An API key or a cloud')}</span></button>
      <button type="button" className="mpk-add" onClick={go(() => openModels())}><Icon name="laptop" size={15} /><span>{t('An open model, on this computer')}</span></button>
    </div>
  )
}
export const addSource = (data, onDone, waiting = []) => ({ key: 'add', icon: 'plus', label: t('Add'), gap: true, rows: [], none: <AddHere data={data} onDone={onDone} waiting={waiting} /> })

// Down the side, only what can be used now and what's in use; what has to be signed in to or installed
// first waits under +. With nothing ready yet, all of it shows, to set up. (more: a model of a key's or on
// this computer is there to use.) Signed out, an agent lists only the models here it can run on
// (runsHere: it has some; its rows may not be loaded yet).
export function readyFirst(list, more = false) {
  const all = list.map((s) => (s.setup && s.rows ? { ...s, rows: s.rows.filter((r) => r.local || (s.on && r.ids?.includes(s.on))) } : s))
  const ready = (s) => !s.missing && (!s.setup || !!s.runsHere)
  if (!more && !all.some(ready)) return { shown: all, waiting: [] }
  return { shown: all.filter((s) => ready(s) || s.on != null), waiting: all.filter((s) => !ready(s) && s.on == null) }
}

// The agents here and each account of theirs, then the ones everyone is offered that aren't here yet.
// make(k, account, group): what's particular to where it's picked (rows, what's in use, pick, …).
export function agentSources(data, { only = null, make, onReady = data.reload }) {
  const out = []
  const kinds = (data.kinds || []).filter((k) => !only || only(k))
  for (const k of kinds) {
    const g = data.groups.find((x) => x.kind === k.kind) || null
    const base = { kind: k.kind, kindLabel: k.label, label: k.label, fav: k.kind, ...(k.madeBy?.not ? { sub: maker(k.madeBy) } : {}), load: () => data.loadModels(k.kind) }
    const list = g && asList(g) && g.accounts.length > 1 ? g.accounts : null
    if (!list) {
      const out1 = data.signedOut(k.kind)
      out.push({ ...base, key: k.kind, dim: out1 ? t('signed out') : null, setup: out1 ? <SetupHere kind={k.kind} label={k.label} onReady={onReady} /> : null, plan: g?.accounts[0]?.plan || null, ...make(k, g?.accounts[0] || null, g, false) })
      continue
    }
    const letters = lettersOf(list.map(nameOf))
    list.forEach((a, i) => out.push({
      ...base, key: `${k.kind}:${a.id}`, letter: letters[i], sub: nameOf(a), acct: a, plan: a.plan || null, dim: a.signedIn === false ? t('signed out') : null,
      setup: a.signedIn === false ? <SetupHere kind={k.kind} label={k.label} account={a.isDefault ? null : a} onReady={onReady} /> : null, ...make(k, a, g, true),
    }))
  }
  if (data.kinds) {
    for (const [kind, label] of MAIN) {
      if (data.kinds.some((k) => k.kind === kind) || (only && !only({ kind }))) continue
      out.push({ key: kind, kind, kindLabel: label, label, missing: true, dim: t('not installed'), rows: [], none: <SetupHere kind={kind} label={label} onReady={onReady} /> })
    }
  }
  return out
}

// Your other models (keys, clouds, sign-ins) and the ones on this computer. files: for a project,
// where a model must be able to work on files, so a sign-in's (its agent does that) isn't offered.
// runs(row): what a model on this computer can run in, for the one in use. agent: the agent it's
// picked in, by name, when it isn't Bridge AI's own chat.
export function modelSources(data, { files = false, on = null, agent = null, pick, auto = null, onAuto = false, runs = null, close = () => {}, more = {} }) {
  const all = data.chatRows && data.chatRows.filter((r) => !files || r.via !== 'sign-in')
  const other = all && all.filter((r) => !r.local)
  const here = all && all.filter((r) => r.local)
  const addKey = <button type="button" className="btn small" onClick={() => openSettings('providers')}>{t('Add an API Key')}</button>
  const find = (q) => api(`/chat/models?q=${encodeURIComponent(q)}${files ? '&tools=1' : ''}`).then((r) => chatRows(r.models).filter((x) => !x.local && (!files || x.via !== 'sign-in')))
  return [
    {
      key: 'chat', icon: 'layers', label: t('Any model'), gap: true, fav: 'chat', on: on && (onAuto || !here?.some((r) => r.ids.includes(on))) ? on : null, load: () => data.loadChat(),
      rows: other, top: all?.length && auto ? { id: 'auto', name: t('Auto'), sub: auto, ids: ['auto'] } : null, find, pick,
      none: other && !other.length && !(all.length && auto) ? <><p>{files ? t('A model that can work on files needs an API key, a cloud, or a model on this computer. Your Claude and ChatGPT plans work through Claude Code and Codex.') : t('OpenAI, Anthropic, Google, OpenRouter and more, with a key of yours. What you ask goes to them, and they bill your key.')}</p>{addKey}</> : null,
      foot: other?.length ? <span className="mpk-left"><span>{t('What you ask goes to the model\'s provider, on your key or plan.')}</span></span> : null, ...more,
    },
    {
      key: 'local', icon: 'laptop', label: t('On this computer'), fav: 'chat', on: on && here?.some((r) => r.ids.includes(on)) ? on : null, runs: runs && runs(here?.find((r) => r.ids.includes(on))), load: () => data.loadChat(), rows: here, pick,
      note: here && !here.length ? t('No open model here yet. One you download runs on this computer, and what you ask it stays here.') : null,
      more: <button type="button" className="mpk-add" onClick={() => { close(); openModels() }}><Icon name="laptop" size={15} /><span>{t('More open models')}</span></button>,
      foot: here?.length ? <span className="mpk-left"><span>{agent ? t('Runs on this computer. Commands {agent} runs can use the internet.', { agent }) : t('Runs on this computer. What you ask stays here.')}</span></span> : null, ...more,
    },
  ]
}
