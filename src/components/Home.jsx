import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon.jsx'
import { usePersisted } from './layout.jsx'
import { api, usePoll } from '../api.js'
import { notHere } from './NewAgent.jsx'
import { ask, known } from '../known.js'
import SignInButton, { openSettings } from './SignIn.jsx'
import { AskMemory, LocalNote, useMemoryAsk } from './models/LocalAgent.jsx'
import LaunchPicker, { useLaunch } from './picker/LaunchPicker.jsx'
import { t, tn, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { useEnter, EnterAt } from './EnterHint.jsx'
import { ConductorScripts } from './Conductor.jsx'
import { Dialog } from './meetings/tools.jsx'
import { useStartBox, boxProps, StartFiles, StartWords, StartNotes, StartActs } from './StartBox.jsx'
import { noBranchWhy, useLookAgain } from '../ownbranch.js'
import { projectSpace, spaceName } from '../../shared/projectspace.js'
import { SubagentModelsMenu, useSubagentProviders, summarizeWorkers } from './SubagentModelsPicker.jsx'
import './home.css'

// Home: "What should we build in <project>?" and one message box, like starting a thread in T3
// Code. The project's name is the picker; the agent, its model, effort and account are one button
// with one picker behind it (picker/LaunchPicker.jsx; the effort suggested from what you type), and
// how much it may do without asking, and where it works, are small chips on the box; Enter starts
// it in that project and opens it. With no project, it's a chat. The full New agent dialog (cloud
// agents, comparing two agents, the space it goes in) is under More options.

// How much it may do without asking (server: agents.js access()).
const ACCESS = [
  { id: 'ask', label: tx('Ask first'), icon: 'eye', note: tx('Asks before it changes a file or runs a command.') },
  { id: 'edits', label: tx('Edit freely'), icon: 'edit', note: tx('Changes files without asking; asks before commands.') },
  { id: 'full', label: tx('Full access'), icon: 'unlock', note: tx('Changes files and runs commands without asking.') },
]
// Where an agent does more without asking than that (server: agents.js access(), agyAccess):
// Antigravity CLI and Codex run commands in their sandbox. -local: on a model on this computer, which
// goes by your own settings only where they're stricter (localagents.js accessArgs).
const CODEX_EDITS = tx('Edits this project and runs commands in its sandbox without asking. Asks before anything else.')
const NOTES = {
  codex: { ask: tx('Goes by your Codex settings. With none, it edits this project and runs commands in its sandbox without asking.'), edits: CODEX_EDITS },
  'codex-local': { ask: tx('Edits this project and runs commands in its sandbox without asking, unless your Codex settings are stricter.'), edits: CODEX_EDITS },
  agy: { edits: tx('Changes files, and runs commands in its sandbox without asking: this project, temporary files, build caches and the sites you allow. Asks before anything else.') },
}
const noteOf = (a, kind, local) => (local && NOTES[`${kind}-local`]?.[a.id]) || NOTES[kind]?.[a.id] || a.note
const ANY = { kind: 'chat', label: tx('Any model'), access: true }

// A small menu under a chip: Escape or a click outside closes it.
// portal: inside Home's Start an Agent tile (.ht has overflow: hidden and .ht-b scrolls), render in
// a fixed portal anchored to the chip wrapper so long lists are never clipped.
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
  const start = useStartBox() // what you write, say or attach (StartBox.jsx)
  const text = start.text
  const [open, setOpen] = useState(null) // which one's open: project | pick | access | where
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [repo, setRepo] = useState(undefined) // undefined: not known yet; null: not one
  const [own, setOwn] = useState(false)
  const [cdTick, setCdTick] = useState(0) // its Conductor scripts OK'd: asked again (its own branch left as picked)
  const ownOf = useRef(null) // the project whose remembered choice own was set from
  const [cdOpen, setCdOpen] = useState(false)
  const [effort, setEffort] = useState(null) // the effort picked for this message (null: as suggested)
  const [accounts, setAccounts] = useState({}) // kind -> the account picked for this message (none: its space's, else your default)
  const [subWorkers, setSubWorkers] = useState([]) // the subagents picked for this message (none: off)
  const box = start.ta
  const pickFolder = window.bridgeApp?.pickFolder

  useEffect(() => {
    ask('/agent-kinds').then(setKinds).catch(() => setKinds([]))
    // (One installed or signed in to since, from the picker say.)
    const again = (e) => {
      // (One added from the picker here: the next one starts on it.)
      const d = e?.detail
      if (d?.ready && d.picker && d.id && !document.querySelector('.new-agent')) added.current?.(d)
      ask('/agent-kinds').then(setKinds).catch(() => {})
      recheck()
    }
    window.addEventListener('bridge-accounts-changed', again)
    return () => window.removeEventListener('bridge-accounts-changed', again)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Which agents are signed out (/subscriptions): picked, one says to sign in first, with the sign-in
  // right there, as setup's card does, rather than a chat that starts at the agent's own sign-in.
  const [subs, setSubs] = useState(() => known('/subscriptions'))
  const recheck = (fresh = true) => (fresh ? api('/subscriptions?refresh=1') : ask('/subscriptions')).then(setSubs).catch(() => {})
  useEffect(() => { recheck(false) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const signedOut = (k) => !!subs?.some((x) => x.kind === k && x.signedIn === false)
  const project = noProject ? null : projects.find((p) => p.path === pref.project) || projects[0] || null
  const choices = [...(kinds || []), ANY]
  const kind = choices.find((k) => k.kind === pref.kind)?.kind || kinds?.find((k) => k.kind === 'claude')?.kind || kinds?.[0]?.kind || 'chat'
  // Subagents: only for a main agent that can take their tools (Claude Code, Antigravity CLI, Codex).
  const subProviders = useSubagentProviders(!!project && kind !== 'chat')
  const agentLeads = !!project && kind !== 'chat' && !!subProviders?.find((p) => p.kind === kind)?.leads
  const agent = choices.find((k) => k.kind === kind) || ANY
  // The space it goes in: the one already working in this project, else a new one named for it.
  const space = useMemo(() => {
    return project ? projectSpace(fleet, { paths: project.path, name: spaceName(project.name) }) : null
  }, [fleet, project])
  // Any model: in a project it needs a model that can use tools (not a sign-in's one-shot mode).
  const pick = useLaunch({
    text, files: !!project, open: open === 'pick', spaces: space ? fleet?.workspaces?.find((w) => w.id === space)?.accounts : null,
    value: { kind, model: kind === 'chat' ? pref.model : pref.agentModels?.[kind] || '', account: accounts[kind] || null, effort, models: { ...(pref.agentModels || {}), chat: pref.model } },
  })
  // (Not on a model that runs on this computer: it has no tools of Bridge AI's.)
  const canSubagents = agentLeads && !pick.localPick
  const added = useRef(null) // an account added from the picker, once it's signed in
  added.current = (d) => setPick({ kind: d.kind, model: pref.agentModels?.[d.kind] || '', account: d.id })
  const setPick = (x) => {
    if ('model' in x) setPref((p) => ({ ...p, kind: x.kind, ...(x.kind === 'chat' ? { model: x.model } : { agentModels: { ...(p.agentModels || {}), [x.kind]: x.model } }) }))
    if ('account' in x) setAccounts((m) => ({ ...m, [x.kind]: x.account }))
    if ('effort' in x) setEffort(x.effort)
    setErr(null)
  }
  const access = agent.access && project ? (ACCESS.find((a) => a.id === pref.access) || ACCESS[0]) : ACCESS[0]
  useEffect(() => {
    if (!project) { setRepo(null); return undefined }
    setRepo(undefined)
    const at = project.path
    let on = true // (an answer about the project picked before is let go)
    api(`/repo?dir=${encodeURIComponent(at)}`).then((r) => { if (!on) return; setRepo(r.repo ? r : null); if (ownOf.current !== at) setOwn(!!r.own); ownOf.current = at }).catch(() => on && setRepo(null))
    return () => { on = false }
  }, [project?.path, cdTick]) // eslint-disable-line react-hooks/exhaustive-deps
  // Why an agent can't have its own branch in it (a new repository, with no commits yet).
  const noOwn = project ? noBranchWhy(repo) : null
  const now = useRef(null)
  now.current = project?.path
  useLookAgain(!!noOwn, () => api(`/repo?dir=${encodeURIComponent(project.path)}`).then((r) => { if (r.repo && now.current === project.path) setRepo(r) }).catch(() => {}))
  // (Not from a dialog over it, or another box being typed in: its projects can come in late.)
  useEffect(() => { const at = document.activeElement; if (autoFocus && !document.querySelector('.modal-backdrop') && !(at !== box.current && at?.matches?.('input, textarea, [contenteditable]'))) box.current?.focus() }, [autoFocus, project?.path])

  const addProject = async (dir) => {
    try { await api('/projects', { method: 'POST', body: { path: dir } }); reloadProjects(); setPref((p) => ({ ...p, project: dir })); setNoProject(false) } catch (e) { setErr(e.message) }
  }
  const memory = useMemoryAsk(kind, pick.localPick?.id)
  // on: started all the same with little memory free (a model: on that one instead).
  const go = async (e, on) => {
    e?.preventDefault?.()
    const prompt = start.message
    if (!prompt || busy || !start.ready) return
    // Sent before your projects or the agents here are known (just opened): it goes once they are,
    // where it would have, rather than as a chat with no project.
    if (!ready) { setSoon(true); return }
    // The agent you use here isn't installed any more: what's picked now is another, which only you
    // can say yes to, however long it has been shown. Said once; sent again, it starts that one.
    if (pref.kind && pref.kind !== 'chat' && kinds?.length && !kinds.some((k) => k.kind === pref.kind)) { setErr(notHere(pref.kind)); setPref((p) => ({ ...p, kind })); return }
    if (kind === 'chat' && !pick.send.model) {
      // With no agent either, the plan you already pay for comes first: an agent installs in one click.
      setErr(kinds && !kinds.length
        ? tn('Nothing to talk to yet. {install} to use the plan you already pay for (Claude Code with Claude, Codex with ChatGPT), or {add}.', { install: <button type="button" className="link-btn" onClick={() => openSettings('agents')}>{t('Install an agent')}</button>, add: addKey })
        : t('Add an API key or start a local model first ({place}).', { place: where('providers') }))
      return
    }
    setBusy(true); setErr(null)
    try {
      if (on === undefined && !await memory.enough()) return
      const send = { ...pick.send, ...(on && { model: on }) }
      const out = project
        ? await api('/agents/launch', { method: 'POST', body: {
          kind, cwd: project.path, prompt, typed: 'new', access: access.id, ...send,
          workspaceId: space, newSpace: space ? null : spaceName(project.name), label: start.words.replace(/\s+/g, ' ').slice(0, 40),
          ...(repo && !noOwn ? { remember: true, ownBranch: own } : {}),
          ...(canSubagents && subWorkers.length ? { subagentModels: subWorkers } : {}),
        } })
        : await api('/chats', { method: 'POST', body: { kind, prompt, title: start.words, typed: 'new', ...send } })
      start.clear()
      setEffort(null)
      setSubWorkers([]) // (for the one just started: the next has none until you say)
      setAccounts({})
      onLaunched?.(out)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  const ready = !!(kinds && (pj || pjError)) && !(project && repo === undefined) && (kind !== 'chat' || pick.ready)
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

        <StartNotes box={start} />
        {start.said && <p className="muted small home-said" role="status">{start.said}</p>}
        <form ref={start.root} className={`home-box${start.look}`} {...start.takes} onSubmit={(e) => { if (e.target === e.currentTarget) go(e) }}>
          <StartFiles box={start} />
          <StartWords box={start}>
            <EnterAt show={enter.mid}>
              <textarea {...boxProps(start)} rows={tile ? 1 : 3} onChange={(e) => { start.setText(e.target.value); setErr(null); enter.box.onSelect(e) }} placeholder={project ? t('Ask for a change, a fix, a plan, anything') : t('Ask anything')}
                onKeyDown={enter.onKeyDown} {...enter.box} onFocus={(e) => { boxProps(start).onFocus(e); enter.box.onFocus(e) }} aria-label={t('Your message')} />
            </EnterAt>
          </StartWords>
          <div className="home-chips">
            <StartActs box={start}>
            <LaunchPicker pick={pick} onPick={setPick} open={open === 'pick'} setOpen={(on) => setOpen(on ? 'pick' : null)} className="home-chip home-chip-model" />
            {project && (
              <span className="home-chip-wrap">
                <button type="button" className="home-chip" onClick={() => agent.access && setOpen(open === 'access' ? null : 'access')} aria-haspopup="menu" aria-expanded={open === 'access'} disabled={!agent.access} title={agent.access ? t(noteOf(access, agent.kind, !!pick.localPick)) : t('{agent} asks before it acts', { agent: agent.label })}>
                  <Icon name={access.icon} size={13} /><span>{t(access.label)}</span>{agent.access && <Icon name="down" size={11} />}
                </button>
                <Pop open={open === 'access'} onClose={() => setOpen(null)} className="home-pop-wide" portal={tile}>
                  {ACCESS.map((a) => (
                    <button type="button" key={a.id} role="menuitemradio" aria-checked={access.id === a.id} className={access.id === a.id ? 'on' : ''} onClick={() => { setPref((x) => ({ ...x, access: a.id })); setOpen(null) }}>
                      <Icon name={a.icon} size={13} /><span className="home-pop-main"><b>{t(a.label)}</b><small>{t(noteOf(a, agent.kind, !!pick.localPick))}</small></span>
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
            {canSubagents && (
              <span className="home-chip-wrap home-chip-subagents">
                <button type="button" className={`home-chip${subWorkers.length ? ' on' : ''}`} onClick={() => setOpen(open === 'subagents' ? null : 'subagents')} aria-haspopup="dialog" aria-expanded={open === 'subagents'}
                  title={subWorkers.length ? t('Subagents: {list}', { list: summarizeWorkers(subWorkers, subProviders || []) }) : t('Hand parts of the job to your other agents')}>
                  <Icon name="layers" size={13} /><span>{subWorkers.length ? t('Subagents · {list}', { list: summarizeWorkers(subWorkers, subProviders || []) }) : t('Subagents')}</span><Icon name="down" size={11} />
                </button>
                <Pop open={open === 'subagents'} onClose={() => setOpen(null)} className="home-pop-subagents" portal>
                  <SubagentModelsMenu providers={subProviders} value={subWorkers} onChange={setSubWorkers} primaryKind={kind} compact />
                </Pop>
              </span>
            )}
            <span className="home-grow" />
            <button type="submit" className="home-send" disabled={!start.message || !start.ready || busy || soon} aria-label={t('Start')}><Icon name={busy || soon ? 'refresh' : 'send'} size={15} className={busy || soon ? 'spin' : ''} /></button>
            </StartActs>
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
                <button type="button" role="menuitemradio" aria-checked={own} className={own ? 'on' : ''} onClick={() => { setOwn(true); setOpen(null) }} disabled={!!noOwn}><Icon name="branch" size={13} /><span className="home-pop-main"><b>{t('Its own branch')}</b><small>{noOwn || t("A copy on a new branch, so it can't clash with other agents.")}</small></span></button>
              </Pop>
            </span>
          )}
          <span className="home-grow" />
          <button type="button" className="link-btn home-more" onClick={() => onMore?.(project ? { mode: 'project', cwd: project.short, kind: kind === 'chat' ? undefined : kind } : { mode: 'chat' })}>{t('More options')}</button>
        </div>
        {/* (In Home's tile, one line: the sign-in, saying it.) */}
        {memory.short ? <AskMemory memory={memory} busy={busy} start={(on) => go(null, on)} />
          : pick.localPick && <p className="small muted home-cd"><LocalNote kind={kind} model={pick.localPick.id} className="" /></p>}
        {kind !== 'chat' && !pick.localPick && signedOut(kind) && (
          <div className="small muted home-signin" role="note">
            {!tile && <span>{t('Sign in first: {agent} isn\'t signed in on this computer yet.', { agent: agent.label })}</span>}
            <SignInButton kind={kind} onCheck={recheck} className={tile ? 'link-btn small' : 'btn small'} label={tile ? t('Sign in to {agent} first', { agent: agent.label }) : undefined} />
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
