import { useEffect, useMemo, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { agentRows, chatRows, learnNames } from '../../models.js'
import SignInButton, { InstallAgentButton, openSettings } from '../SignIn.jsx'
import { asList, level, nameOf, windowsOf, limitWords, statusText } from '../AccountMenu.jsx'
import { addAccount } from '../AddAccount.jsx'
import { openModels } from './openModels.js'
import { t } from '../../i18n/index.js'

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

// What the picker needs to know: the agents here, who's signed in, the accounts, and each agent's
// models (asked for once, when they're wanted). open: whether it shows, for what's only wanted then.
export function usePickerData({ open, kind = null, chat = false, enabled = true }) {
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  const [subs, setSubs] = useState(() => known('/subscriptions'))
  const [chatInfo, setChat] = useState(() => known('/chat/models'))
  const [infos, setInfos] = useState({}) // kind -> /agent-models
  const quota = usePoll('/quota', 5 * 60 * 1000, { enabled })
  const config = usePoll('/config', 10 * 60 * 1000).data
  const loadKinds = () => ask('/agent-kinds').then(setKinds).catch(() => setKinds((k) => k || []))
  const loadSubs = (fresh) => (fresh ? api('/subscriptions?refresh=1') : ask('/subscriptions')).then(setSubs).catch(() => {})
  const loadChat = (fresh) => (fresh ? api('/chat/models?refresh=1') : ask('/chat/models')).then(setChat).catch(() => setChat((c) => c || { models: [] }))
  const loadModels = (k) => {
    const had = known(`/agent-models/${encodeURIComponent(k)}`)
    if (had) { learnNames(had); setInfos((m) => (m[k] ? m : { ...m, [k]: had })) }
    return askModels(k)
  }
  const askModels = (k) => ask(`/agent-models/${encodeURIComponent(k)}`).then((r) => {
    learnNames(r)
    setInfos((m) => ({ ...m, [k]: r }))
  }).catch(() => setInfos((m) => (m[k] ? m : { ...m, [k]: { models: kinds?.find((x) => x.kind === k)?.models || [], labels: {}, failed: true } })))
  useEffect(() => { if (enabled) { loadKinds(); loadSubs() } }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  // The one picked: its models at once, as the button names the one it stands for.
  const flag = !!kinds?.find((k) => k.kind === kind)?.modelFlag
  useEffect(() => { if (enabled && kind && kind !== 'chat' && flag && !infos[kind]) loadModels(kind) }, [enabled, kind, flag]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled && (open || chat)) loadChat() }, [enabled, open, chat]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) { loadKinds(); loadSubs() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // Installed, signed in or out, or an account added, from anywhere: looked at again.
  useEffect(() => {
    if (!enabled) return undefined
    const again = () => { loadKinds(); loadSubs(true); quota.refresh() }
    window.addEventListener('bridge-accounts-changed', again)
    return () => window.removeEventListener('bridge-accounts-changed', again)
  }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const chatList = useMemo(() => chatRows(chatInfo?.models), [chatInfo])
  return {
    kinds, subs, groups: quota.data?.accounts || [], quotaOff: !!quota.data?.off, config,
    chat: chatInfo, chatRows: chatInfo ? chatList : null, infos, loadModels, loadChat,
    reload: () => { loadKinds(); loadSubs(true); quota.refresh() },
    signedOut: (k) => !!subs?.some((x) => x.kind === k && x.signedIn === false),
  }
}

// An agent that has to be installed or signed in to first, done right there (part 1's AgentSetup;
// an account of it signs in in Add an Account's own steps).
const Setup = Object.values(import.meta.glob('../AgentSetup.jsx', { eager: true }))[0]?.default
export function SetupHere({ kind, label, account = null, installed = true, onReady }) {
  if (account) {
    return (
      <div className="mp-setup-row">
        <p>{t('{name} isn\'t signed in yet.', { name: nameOf(account) })}</p>
        <button type="button" className="btn small primary" onClick={() => addAccount(kind, account)}>{t('Sign In')}</button>
      </div>
    )
  }
  if (Setup) return <Setup kind={kind} onReady={onReady} />
  return (
    <div className="mp-setup-row">
      <p>{installed ? t('{agent} is signed out on this computer.', { agent: label }) : t('{agent} isn\'t installed on this computer yet.', { agent: label })}</p>
      {installed ? <SignInButton kind={kind} onCheck={onReady} terminalLink={false} className="btn small primary" /> : <InstallAgentButton kind={kind} label={t('Install {app}', { app: label })} onCheck={onReady} />}
    </div>
  )
}

// How much is left of an account's limit, on one quiet line, with Auto beside it where it can be on.
export function LimitLine({ a, off, auto = null, onAuto = null, note = null }) {
  const ws = windowsOf(a)
  const tight = ws.reduce((m, w) => (!m || w.pct < m.pct ? w : m), null)
  const says = tight ? t(tight.of, { pct: String(tight.pct) }) : a ? statusText(a, off) : ''
  if (!says && auto === null && !note) return null
  return (
    <>
      <span className="mp-left" title={ws.map(limitWords).join(' · ') || undefined}>
        {tight && <span className="u-bar" aria-hidden="true"><span className={`u-fill f-${level(tight.pct)}`} style={{ width: `${Math.max(3, tight.pct)}%` }} /></span>}
        <span>{[says, note].filter(Boolean).join(' · ')}</span>
      </span>
      {auto !== null && (
        <label className="mp-auto" title={t('Start on the account with the most left')}>
          <span>{t('Auto')}</span>
          <input type="checkbox" role="switch" className="tg" checked={auto} onChange={(e) => onAuto(e.target.checked)} aria-label={t('Auto: the account with the most left')} />
        </label>
      )}
    </>
  )
}

// What can be added, under +.
function AddHere({ data, onDone }) {
  const go = (fn) => () => { onDone(); fn() }
  const here = ACCOUNT_KINDS.filter((k) => data.kinds?.some((x) => x.kind === k))
  return (
    <div className="mp-adds">
      {here.map((k) => <button type="button" key={k} className="mp-add" onClick={go(() => addAccount(k))}><Icon name="users" size={15} /><span>{t('Another {agent} account', { agent: data.kinds.find((x) => x.kind === k).label })}</span></button>)}
      <button type="button" className="mp-add" onClick={go(() => openSettings('agents'))}><Icon name="bot" size={15} /><span>{t('Another agent')}</span></button>
      <button type="button" className="mp-add" onClick={go(() => openSettings('providers'))}><Icon name="key" size={15} /><span>{t('An API key or a cloud')}</span></button>
      <button type="button" className="mp-add" onClick={go(() => openModels())}><Icon name="laptop" size={15} /><span>{t('An open model, on this computer')}</span></button>
    </div>
  )
}
export const addSource = (data, onDone) => ({ key: 'add', icon: 'plus', label: t('Add'), gap: true, rows: [], none: <AddHere data={data} onDone={onDone} /> })

// The agents here and each account of theirs, then the ones everyone is offered that aren't here yet.
// make(k, account, group): what's particular to where it's picked (rows, what's in use, pick, …).
export function agentSources(data, { only = null, make }) {
  const out = []
  const kinds = (data.kinds || []).filter((k) => !only || only(k))
  for (const k of kinds) {
    const g = data.groups.find((x) => x.kind === k.kind) || null
    const base = { kind: k.kind, kindLabel: k.label, label: k.label, fav: k.kind, load: () => data.loadModels(k.kind) }
    const list = g && asList(g) && g.accounts.length > 1 ? g.accounts : null
    if (!list) {
      const out1 = data.signedOut(k.kind)
      out.push({ ...base, key: k.kind, dim: out1 ? t('signed out') : null, setup: out1 ? <SetupHere kind={k.kind} label={k.label} onReady={data.reload} /> : null, plan: g?.accounts[0]?.plan || null, ...make(k, g?.accounts[0] || null, g, false) })
      continue
    }
    const letters = lettersOf(list.map(nameOf))
    list.forEach((a, i) => out.push({
      ...base, key: `${k.kind}:${a.id}`, letter: letters[i], sub: nameOf(a), plan: a.plan || null, dim: a.signedIn === false ? t('signed out') : null,
      setup: a.signedIn === false ? <SetupHere kind={k.kind} label={k.label} account={a.isDefault ? null : a} onReady={data.reload} /> : null, ...make(k, a, g, true),
    }))
  }
  if (data.kinds) {
    for (const [kind, label] of MAIN) {
      if (data.kinds.some((k) => k.kind === kind) || (only && !only({ kind }))) continue
      out.push({ key: kind, kind, kindLabel: label, label, dim: t('not installed'), rows: [], none: <SetupHere kind={kind} label={label} installed={false} onReady={data.reload} /> })
    }
  }
  return out
}

// A list to look an agent's models up in, once they're known.
export const rowsFor = (data, kind, on = []) => (data.infos[kind] ? agentRows(kind, data.infos[kind], on.filter(Boolean)) : null)

// Your other models (keys, clouds, sign-ins) and the ones on this computer. files: for a project,
// where a model must be able to work on files, so a sign-in's (its agent does that) isn't offered.
export function modelSources(data, { files = false, on = null, pick, auto = null, onAuto = false, more = {} }) {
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
      foot: other?.length ? <span className="mp-left"><span>{t('What you ask goes to the model\'s provider, on your key or plan.')}</span></span> : null, ...more,
    },
    {
      key: 'local', icon: 'laptop', label: t('On this computer'), fav: 'chat', on: on && here?.some((r) => r.ids.includes(on)) ? on : null, load: () => data.loadChat(), rows: here, pick,
      note: here && !here.length ? t('No open model here yet. One you download runs on this computer, and what you ask it stays here.') : null,
      more: <button type="button" className="mp-add" onClick={() => openModels()}><Icon name="laptop" size={15} /><span>{t('More open models')}</span></button>,
      foot: here?.length ? <span className="mp-left"><span>{t('Runs on this computer. What you ask stays here.')}</span></span> : null, ...more,
    },
  ]
}
