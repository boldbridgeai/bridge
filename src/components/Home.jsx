import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { usePersisted } from './layout.jsx'
import { api, usePoll } from '../api.js'
import { notHere } from './NewAgent.jsx'
import { ask, known } from '../known.js'
import SignInButton, { openSettings } from './SignIn.jsx'
import { EffortChip, launchEffort, useUsualModel } from './Recommended.jsx'
import { modelLabel, modelOption } from './ModelChip.jsx'
import ModelFlyout, { groupChatModels, groupCliModels, AutoItem } from './ModelFlyout.jsx'
import { t, tn, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { useEnter, EnterAt } from './EnterHint.jsx'
import { ConductorScripts } from './Conductor.jsx'
import { Dialog } from './meetings/tools.jsx'
import './home.css'

// Home: "What should we build in <project>?" and one message box, like starting a thread in T3
// Code. The project's name is the picker; the agent (or any model), how much it may do without
// asking, and where it works are small chips on the box; Enter starts it in that project and opens
// it. With no project, it's a chat. The full New agent dialog (cloud agents, comparing two agents,
// an account, the space it goes in) is under More options. An effort chip too, suggested from what
// you type (Recommended Settings, Recommended.jsx).

// How much it may do without asking (server: agents.js access()).
const ACCESS = [
  { id: 'ask', label: tx('Ask first'), icon: 'eye', note: tx('Asks before it changes a file or runs a command.') },
  { id: 'edits', label: tx('Edit freely'), icon: 'edit', note: tx('Changes files without asking; asks before commands.') },
  { id: 'full', label: tx('Full access'), icon: 'unlock', note: tx('Changes files and runs commands without asking.') },
]
// Where an agent's Edit freely allows more than that (server: agents.js agyAccess): Antigravity
// CLI runs commands in its sandbox without asking.
const NOTES = { agy: { edits: tx('Changes files, and runs commands in its sandbox without asking: this project, temporary files, build caches and the sites you allow. Asks before anything else.') } }
const noteOf = (a, kind) => NOTES[kind]?.[a.id] || a.note
const ANY = { kind: 'chat', label: tx('Any model'), access: true }

// A small menu under a chip: Escape or a click outside closes it.
// portal: inside Home's Start an Agent tile (.ht has overflow: hidden and .ht-b scrolls), render in
// a fixed portal anchored to the chip wrapper so ModelFlyout and long lists are never clipped.
function Pop({ open, onClose, children, className = '', portal = false }) {
  const ref = useRef(null)
  const anchor = useRef(null)
  const [pos, setPos] = useState(null)

  const place = () => {
    const el = ref.current
    const wrap = anchor.current?.parentElement
    if (!portal || !open || !el || !wrap) return
    const ar = wrap.getBoundingClientRect()
    const w = Math.max(240, el.offsetWidth || 260)
    const h = Math.min(420, el.offsetHeight || 240)
    const gap = 6
    const preferUp = /\bhome-pop-up\b/.test(className)
    const fitsBelow = ar.bottom + gap + h <= window.innerHeight - 8
    const fitsAbove = ar.top - gap - h >= 8
    const up = preferUp ? (fitsAbove || !fitsBelow) : (!fitsBelow && fitsAbove)
    const left = Math.max(8, Math.min(ar.left, window.innerWidth - w - 8))
    const top = up ? Math.max(8, ar.top - gap - h) : Math.min(ar.bottom + gap, Math.max(8, window.innerHeight - h - 8))
    setPos({ left, top })
  }

  useLayoutEffect(() => {
    if (!portal || !open) { setPos(null); return }
    place()
    const onScroll = (e) => { if (!ref.current?.contains(e.target)) place() }
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    if (ro && ref.current) ro.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [portal, open, className]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return
    const down = (e) => {
      if (e.target.closest?.('.mf-flyout')) return
      if (ref.current?.contains(e.target)) return
      const wrap = portal ? anchor.current?.parentElement : ref.current?.parentElement
      if (wrap?.contains(e.target)) return
      onClose()
    }
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true) }
  }, [open, onClose, portal])

  if (!open) return portal ? <span ref={anchor} className="home-pop-anchor" aria-hidden="true" /> : null
  const pop = (
    <div
      ref={ref}
      className={`home-pop ${portal ? 'home-pop-portal' : ''} ${className}`}
      role="menu"
      style={portal ? (pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }) : undefined}
    >
      {children}
    </div>
  )
  if (!portal) return pop
  return (
    <>
      <span ref={anchor} className="home-pop-anchor" aria-hidden="true" />
      {createPortal(pop, document.querySelector('.app') || document.body)}
    </>
  )
}

// tile: Home's Start an Agent tile (tiles/), the same box in a tile: its question small, one line to type in.
export default function Home({ fleet, onLaunched, onMore, autoFocus = true, tile = false }) {
  const { data: pj, error: pjError, refresh: reloadProjects } = usePoll('/projects', 60_000)
  const projects = pj?.projects || []
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  const [pref, setPref] = usePersisted('cc-home', { project: null, kind: null, model: '', access: 'ask' })
  const [noProject, setNoProject] = useState(false)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(null) // which chip's menu: project | agent | access | where
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [models, setModels] = useState(null)
  const [autoInfo, setAutoInfo] = useState(null) // what Auto starts with and falls back on: { chat, project }
  const [agentModels, setAgentModels] = useState({}) // kind -> { models, labels, defaultModel }
  const [repo, setRepo] = useState(undefined) // undefined: not known yet; null: not one
  const [own, setOwn] = useState(false)
  const [cdTick, setCdTick] = useState(0) // its Conductor scripts OK'd: asked again (its own branch left as picked)
  const ownOf = useRef(null) // the project whose remembered choice own was set from
  const [cdOpen, setCdOpen] = useState(false)
  const [effort, setEffort] = useState(null) // the effort chip's pick for this message (null: as suggested)
  const box = useRef(null)
  const pickFolder = window.bridgeApp?.pickFolder

  useEffect(() => { ask('/agent-kinds').then(setKinds).catch(() => setKinds([])) }, [])
  // Which agents are signed out (/subscriptions): picked, one says to sign in first, with the sign-in
  // right there, as setup's card does, rather than a chat that starts at the agent's own sign-in.
  const [subs, setSubs] = useState(() => known('/subscriptions'))
  const recheck = (fresh = true) => (fresh ? api('/subscriptions?refresh=1') : ask('/subscriptions')).then(setSubs).catch(() => {})
  useEffect(() => { recheck(false) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const signedOut = (k) => !!subs?.some((x) => x.kind === k && x.signedIn === false)
  const project = noProject ? null : projects.find((p) => p.path === pref.project) || projects[0] || null
  const choices = [...(kinds || []), ANY]
  const kind = choices.find((k) => k.kind === pref.kind)?.kind || kinds?.find((k) => k.kind === 'claude')?.kind || kinds?.[0]?.kind || 'chat'
  const agent = choices.find((k) => k.kind === kind) || ANY
  const effortOn = !!agent.effort
  const hasModels = kind !== 'chat' && !!agent.modelFlag && (agent.models?.length > 0 || (agentModels[kind]?.models?.length > 0))
  useEffect(() => {
    if (kind === 'chat' || !agent.modelFlag || agentModels[kind]) return
    if (open !== 'model' && !pref.agentModels?.[kind]) return
    let gone = false
    api(`/agent-models/${encodeURIComponent(kind)}`).then((r) => { if (!gone) setAgentModels((m) => ({ ...m, [kind]: r })) }).catch(() => {})
    return () => { gone = true }
  }, [kind, agent.modelFlag, open, pref.agentModels]) // eslint-disable-line react-hooks/exhaustive-deps
  const cliInfo = agentModels[kind] || { models: agent.models || [], labels: {}, defaultModel: null }
  const cliModel = kind !== 'chat' ? (pref.agentModels?.[kind] || '') : ''
  // With none picked here: the one it starts with (Use these, Settings › Agents), by name.
  const usualModel = useUsualModel(kind)
  // Any model: in a project it needs a model that can use tools (not a sign-in's one-shot mode).
  useEffect(() => {
    if ((kind === 'chat' || open === 'agent') && !models) {
      api('/chat/models').then((r) => { setModels(r.models || []); setAutoInfo(r.auto || null) }).catch(() => setModels([]))
    }
  }, [kind, open, models])
  const usable = (models || []).filter((m) => noProject || !project || m.via !== 'sign-in')
  // Auto (your smartest model first, the next at a limit or offline) once there's a model for it.
  const model = pref.model === 'auto' && usable.length ? 'auto' : usable.find((m) => m.id === pref.model)?.id || usable[0]?.id || ''
  const chatGroups = useMemo(() => groupChatModels(usable, kind === 'chat' ? model : ''), [usable, kind, model])
  const cliGroups = useMemo(() => (hasModels ? groupCliModels(kind, cliInfo.models, cliInfo.labels, cliModel, modelLabel) : null), [hasModels, kind, cliInfo.models, cliInfo.labels, cliModel])
  const access = agent.access && project ? (ACCESS.find((a) => a.id === pref.access) || ACCESS[0]) : ACCESS[0]
  useEffect(() => {
    if (!project) { setRepo(null); return }
    setRepo(undefined)
    const at = project.path
    api(`/repo?dir=${encodeURIComponent(at)}`).then((r) => { setRepo(r.repo ? r : null); if (ownOf.current !== at) setOwn(!!r.own); ownOf.current = at }).catch(() => setRepo(null))
  }, [project?.path, cdTick]) // eslint-disable-line react-hooks/exhaustive-deps
  // (Not from a dialog over it, or another box being typed in: its projects can come in late.)
  useEffect(() => { const at = document.activeElement; if (autoFocus && !document.querySelector('.modal-backdrop') && !(at !== box.current && at?.matches?.('input, textarea, [contenteditable]'))) box.current?.focus() }, [autoFocus, project?.path])

  // The space it goes in: the one already working in this project, else a new one named for it.
  const space = useMemo(() => {
    if (!project) return null
    const a = (fleet?.agents || []).find((x) => !x.chief && !x.cloud && (x.cwd === project.path || x.worktree?.repo === project.path))
    return a?.workspaceId || null
  }, [fleet, project])

  const addProject = async (dir) => {
    try { await api('/projects', { method: 'POST', body: { path: dir } }); reloadProjects(); setPref((p) => ({ ...p, project: dir })); setNoProject(false) } catch (e) { setErr(e.message) }
  }
  const go = async (e) => {
    e?.preventDefault()
    const prompt = text.trim()
    if (!prompt || busy) return
    // Sent before your projects or the agents here are known (just opened): it goes once they are,
    // where it would have, rather than as a chat with no project.
    if (!ready) { setSoon(true); return }
    // The agent you use here isn't installed any more: what's picked now is another, which only you
    // can say yes to, however long it has been shown. Said once; sent again, it starts that one.
    if (pref.kind && pref.kind !== 'chat' && kinds?.length && !kinds.some((k) => k.kind === pref.kind)) { setErr(notHere(pref.kind)); setPref((p) => ({ ...p, kind })); return }
    if (kind === 'chat' && !model) {
      // With no agent either, the plan you already pay for comes first: an agent installs in one click.
      setErr(kinds && !kinds.length
        ? tn('Nothing to talk to yet. {install} to use the plan you already pay for (Claude Code with Claude, Codex with ChatGPT), or {add}.', { install: <button type="button" className="link-btn" onClick={() => openSettings('agents')}>{t('Install an agent')}</button>, add: addKey })
        : t('Add an API key or start a local model first ({place}).', { place: where('providers') }))
      return
    }
    setBusy(true); setErr(null)
    try {
      const out = project
        ? await api('/agents/launch', { method: 'POST', body: {
          kind, cwd: project.path, prompt, typed: 'new', access: access.id, ...(kind === 'chat' ? { model } : cliModel ? { model: cliModel } : {}), ...(effortOn ? { effort: launchEffort(prompt, effort, kind, cliModel || null) } : {}),
          workspaceId: space, newSpace: space ? null : project.name.split('/').pop(), label: prompt.replace(/\s+/g, ' ').slice(0, 40),
          ...(repo ? { remember: true, ownBranch: own } : {}),
        } })
        : await api('/chats', { method: 'POST', body: kind === 'chat' ? { kind, prompt, model, typed: 'new' } : { kind, prompt, ...(cliModel ? { model: cliModel } : {}), typed: 'new', ...(effortOn ? { effort: launchEffort(prompt, effort, kind, cliModel || null) } : {}) } })
      setText('')
      setEffort(null)
      onLaunched?.(out)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  const ready = !!(kinds && (pj || pjError)) && !(project && repo === undefined)
  const [soon, setSoon] = useState(false)
  useEffect(() => {
    if (!soon || !ready) return
    setSoon(false)
    go()
  }, [soon, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  // Enter as Settings › You › Enter Key has it (src/enter.js); a phone's keyboard on the screen sends, as before.
  const enter = useEnter(text, go)
  const name = project?.name?.split('/').pop()
  const addKey = <button type="button" className="link-btn" onClick={() => openSettings('providers')}>{t('add an API key')}</button>
  return (
    <section className={tile ? 'home in-tile' : 'pane home'} data-area={tile ? undefined : 'home'} aria-label={t('Start something new')}>
      <div className="home-center">
        <h1 className={`home-title${tile ? ' small' : ''}`}>
          {project ? tn('What should we build in {project}?', { project: (
            <span className="home-proj">
              <button type="button" className="home-proj-btn" onClick={() => setOpen(open === 'project' ? null : 'project')} aria-haspopup="menu" aria-expanded={open === 'project'} title={project.short}>{name}</button>
              <Pop open={open === 'project'} onClose={() => setOpen(null)} className="home-pop-proj" portal={tile}>
                {projects.map((p) => (
                  <button type="button" key={p.path} role="menuitemradio" aria-checked={p.path === project.path} className={p.path === project.path ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, project: p.path })); setOpen(null) }}>
                    <Icon name="folder" size={13} /><span className="home-pop-main"><b>{p.name}</b><small>{p.short}</small></span>
                  </button>
                ))}
                {pickFolder && <button type="button" onClick={async () => { setOpen(null); const d = await pickFolder().catch(() => null); if (d) addProject(d) }}><Icon name="plus" size={13} /><span className="home-pop-main"><b>{t('Add a project…')}</b></span></button>}
              </Pop>
            </span>
          ) })
            : !pj && !noProject ? '\u00a0' : t('What should we work on?')}
        </h1>
        {project
          ? <button type="button" className="link-btn home-sub" onClick={() => setNoProject(true)}>{t('or start without a project')}</button>
          : noProject && projects.length > 0
            ? <button type="button" className="link-btn home-sub" onClick={() => setNoProject(false)}>{t('or work in a project')}</button>
            : !pj ? <span className="link-btn home-sub" aria-hidden="true">{'\u00a0'}</span> : !projects.length && <p className="muted small home-sub">{pickFolder ? tn('Type anything below to start right away, or {choose}.', { choose: <button type="button" className="link-btn" onClick={async () => { const d = await pickFolder().catch(() => null); if (d) addProject(d) }}>{t('choose a folder')}</button> }) : t('Type anything below to start right away, or pick a folder in More options.')}</p>}

        <form className="home-box" onSubmit={go}>
          <EnterAt show={enter.mid}>
            <textarea ref={box} rows={tile ? 1 : 3} value={text} onChange={(e) => { setText(e.target.value); setErr(null); enter.box.onSelect(e) }} placeholder={project ? t('Ask for a change, a fix, a plan, anything') : t('Ask anything')}
              onKeyDown={enter.onKeyDown} {...enter.box} aria-label={t('Your message')} />
          </EnterAt>
          <div className="home-chips">
            <span className="home-chip-wrap">
              <button type="button" className="home-chip" onClick={() => setOpen(open === 'agent' ? null : 'agent')} aria-haspopup="menu" aria-expanded={open === 'agent'}>
                <AgentMark kind={kind} label={agent.label} size={15} /><span>{kind === 'chat' ? (model === 'auto' ? t('Auto') : usable.find((m) => m.id === model)?.label || t('Any model')) : agent.label}</span><Icon name="down" size={11} />
              </button>
              <Pop open={open === 'agent'} onClose={() => setOpen(null)} portal={tile}>
                {(kinds || []).map((k) => (
                  <button type="button" key={k.kind} role="menuitemradio" aria-checked={kind === k.kind} className={kind === k.kind ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, kind: k.kind })); setOpen(null) }}>
                    <AgentMark kind={k.kind} label={k.label} size={16} /><span className="home-pop-main"><b>{k.label}</b>{signedOut(k.kind) && <small>{t('Sign in first')}</small>}</span>
                  </button>
                ))}
                {kinds && !kinds.length && <p className="muted small home-pop-note">{t('No agents installed yet.')} {tn('{install}, or use any model below.', { install: <button type="button" className="link-btn" onClick={() => openSettings('agents')}>{t('Install one')}</button> })}</p>}
                <div className="home-pop-sep">{t('Any model')}</div>
                {models === null && <p className="muted small home-pop-note">{t('Loading models…')}</p>}
                {chatGroups.length > 0 && (
                  <ModelFlyout
                    groups={chatGroups}
                    selectedId={kind === 'chat' ? model : ''}
                    compact
                    onSelect={(id) => { setPref((x) => ({ ...x, kind: 'chat', model: id })); setOpen(null) }}
                    onSearch={(q) => api(`/chat/models?q=${encodeURIComponent(q)}${project && !noProject ? '&tools=1' : ''}`).then((r) => r.models || [])}
                    ariaLabel={t('Any model')}
                    header={<AutoItem auto={autoInfo?.[project ? 'project' : 'chat']} on={kind === 'chat' && model === 'auto'} onPick={() => { setPref((x) => ({ ...x, kind: 'chat', model: 'auto' })); setOpen(null) }} />}
                  />
                )}
                {models && !usable.length && <p className="muted small home-pop-note">{project ? tn('No model that can work on files yet: {add} or start Ollama or LM Studio.', { add: addKey }) : tn('No model yet: {add} or start Ollama or LM Studio.', { add: addKey })}</p>}
              </Pop>
            </span>
            {hasModels && (
              <span className="home-chip-wrap home-chip-model">
                <button type="button" className="home-chip" onClick={() => setOpen(open === 'model' ? null : 'model')} aria-haspopup="menu" aria-expanded={open === 'model'}
                  title={cliModel ? t('Model: {model}', { model: modelLabel(cliModel, cliInfo.labels) }) : t('Pick a model for {agent}', { agent: agent.label })}>
                  <Icon name="sparkle" size={13} /><span>{cliModel || usualModel ? modelLabel(cliModel || usualModel, cliInfo.labels) : t('Default model')}</span><Icon name="down" size={11} />
                </button>
                <Pop open={open === 'model'} onClose={() => setOpen(null)} portal={tile}>
                  {cliGroups ? (
                    <ModelFlyout
                      groups={cliGroups}
                      selectedId={cliModel}
                      compact
                      onSelect={(m) => { setPref((x) => ({ ...x, agentModels: { ...(x.agentModels || {}), [kind]: m } })); setOpen(null) }}
                      ariaLabel={t('{agent} model', { agent: agent.label })}
                      header={(
                        <button type="button" role="menuitemradio" aria-checked={!cliModel} className={`mf-item ${!cliModel ? 'on' : ''}`} onClick={() => { setPref((x) => ({ ...x, agentModels: { ...(x.agentModels || {}), [kind]: '' } })); setOpen(null) }}>
                          <span className="mf-check">{!cliModel && <Icon name="check" size={13} />}</span>
                          <span className="mf-item-main">
                            <span className="mf-item-name">{t('Default')}</span>
                            <span className="mf-item-sub">{cliInfo.defaultModel ? modelLabel(cliInfo.defaultModel, cliInfo.labels) : t("{agent}'s own default", { agent: agent.label })}</span>
                          </span>
                        </button>
                      )}
                    />
                  ) : (
                    <>
                      <button type="button" role="menuitemradio" aria-checked={!cliModel} className={!cliModel ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, agentModels: { ...(x.agentModels || {}), [kind]: '' } })); setOpen(null) }}>
                        <span className="home-pop-main">
                          <b>{t('Default')}</b>
                          <small>{cliInfo.defaultModel ? modelLabel(cliInfo.defaultModel, cliInfo.labels) : t("{agent}'s own default", { agent: agent.label })}</small>
                        </span>
                      </button>
                      {(cliInfo.models || []).map((m) => (
                        <button type="button" key={m} role="menuitemradio" aria-checked={cliModel === m} className={cliModel === m ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, agentModels: { ...(x.agentModels || {}), [kind]: m } })); setOpen(null) }}>
                          <span className="home-pop-main"><b>{modelOption(m, cliInfo.labels)}</b></span>
                        </button>
                      ))}
                    </>
                  )}
                </Pop>
              </span>
            )}
            {project && (
              <span className="home-chip-wrap">
                <button type="button" className="home-chip" onClick={() => agent.access && setOpen(open === 'access' ? null : 'access')} aria-haspopup="menu" aria-expanded={open === 'access'} disabled={!agent.access} title={agent.access ? t(noteOf(access, agent.kind)) : t('{agent} asks before it acts', { agent: agent.label })}>
                  <Icon name={access.icon} size={13} /><span>{t(access.label)}</span>{agent.access && <Icon name="down" size={11} />}
                </button>
                <Pop open={open === 'access'} onClose={() => setOpen(null)} portal={tile}>
                  {ACCESS.map((a) => (
                    <button type="button" key={a.id} role="menuitemradio" aria-checked={access.id === a.id} className={access.id === a.id ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, access: a.id })); setOpen(null) }}>
                      <Icon name={a.icon} size={13} /><span className="home-pop-main"><b>{t(a.label)}</b><small>{t(noteOf(a, agent.kind))}</small></span>
                    </button>
                  ))}
                </Pop>
              </span>
            )}
            {!project && !tile && (
              <button type="button" className="home-chip home-chip-folder" onClick={async () => {
                if (pickFolder) { const d = await pickFolder().catch(() => null); if (d) addProject(d) }
                else onMore?.({ mode: 'project', kind: kind === 'chat' ? undefined : kind })
              }} title={t('Work in a project folder (optional)')}>
                <Icon name="folder" size={13} /><span>{t('Add folder')}</span>
              </button>
            )}
            {effortOn && <EffortChip kind={kind} model={cliModel || null} label={agent.label} text={text} value={effort} onPick={setEffort} className="home-chip" />}
            <span className="home-grow" />
            <button type="submit" className="home-send" disabled={!text.trim() || busy || soon} aria-label={t('Start')}><Icon name={busy || soon ? 'refresh' : 'send'} size={15} className={busy || soon ? 'spin' : ''} /></button>
          </div>
        </form>
        <div className="home-under">
          {project && repo && (
            <span className="home-chip-wrap">
              <button type="button" className="home-where" onClick={() => setOpen(open === 'where' ? null : 'where')} aria-haspopup="menu" aria-expanded={open === 'where'}>
                <Icon name={own ? 'branch' : 'folder'} size={12} />{own ? t('Its own branch') : t('This folder')}{repo.current && !own ? <span className="muted"> · {repo.current}</span> : null}<Icon name="down" size={10} />
              </button>
              <Pop open={open === 'where'} onClose={() => setOpen(null)} className="home-pop-up" portal={tile}>
                <button type="button" role="menuitemradio" aria-checked={!own} className={!own ? 'on' : ''} onClick={() => { setOwn(false); setOpen(null) }}><Icon name="folder" size={13} /><span className="home-pop-main"><b>{t('This folder')}</b><small>{t('Works on {branch} as it is.', { branch: repo.current || t('the checkout') })}</small></span></button>
                <button type="button" role="menuitemradio" aria-checked={own} className={own ? 'on' : ''} onClick={() => { setOwn(true); setOpen(null) }}><Icon name="branch" size={13} /><span className="home-pop-main"><b>{t('Its own branch')}</b><small>{t("A copy on a new branch, so it can't clash with other agents.")}</small></span></button>
              </Pop>
            </span>
          )}
          <span className="home-grow" />
          <button type="button" className="link-btn home-more" onClick={() => onMore?.(project ? { mode: 'project', cwd: project.short, kind: kind === 'chat' ? undefined : kind } : { mode: 'chat' })}>{t('More options')}</button>
        </div>
        {/* (In Home's tile, one line: the sign-in, saying it.) */}
        {kind !== 'chat' && signedOut(kind) && (
          <div className="small muted home-signin" role="note">
            {!tile && <span>{t('Sign in first: {agent} isn\'t signed in on this computer yet.', { agent: agent.label })}</span>}
            <SignInButton kind={kind} onCheck={recheck} terminalLink={false} className={tile ? 'link-btn small' : 'btn small'} label={tile ? t('Sign in to {agent} first', { agent: agent.label }) : undefined} />
          </div>
        )}
        {/* Its own branch in a repository with Conductor scripts nobody has OK'd: nothing of them runs until they are. */}
        {project && repo?.conductor?.scripts && own && !repo.conductor.ok && (
          <p className="small muted home-cd">{tn("{project} has Conductor scripts, which run in a new worktree once you've OK'd them. {review}", { project: name, review: <button type="button" className="link-btn" onClick={() => setCdOpen(true)}>{t('Review…')}</button> })}</p>
        )}
        {cdOpen && repo?.conductor && (
          <Dialog title={t("Conductor's setup")} onClose={() => setCdOpen(false)}>
            <ConductorScripts key={project.path} info={repo.conductor} at={{ dir: project.path }} open titled={false} onOk={() => { setCdOpen(false); setCdTick((n) => n + 1) }} />
          </Dialog>
        )}
        {/* (What it said goes once the words change, typed or dictated.) */}
        {err && <p className="error-text small home-err" role="alert">{err}</p>}
      </div>
    </section>
  )
}
