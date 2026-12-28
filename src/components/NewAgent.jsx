import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { usePersisted } from './layout.jsx'
import { tildePath } from './Rail.jsx'
import { api, cloudOnly } from '../api.js'
import { ask, known } from '../known.js'
import { spaceAccounts } from './SpaceAccounts.jsx'
import PermissionFix, { protectedFolder } from './PermissionFix.jsx'
import { InstallAgentButton, openSettings } from './SignIn.jsx'
import AgentMark from './settings/agentMark.jsx'
import NewCloudAgent from './NewCloudAgent.jsx'
import { AskMemory, LocalNote, useMemoryAsk } from './models/LocalAgent.jsx'
import LaunchPicker, { autoSays, useLaunch } from './picker/LaunchPicker.jsx'
import { ConductorScripts } from './Conductor.jsx'
import { SubagentModelsMenu, useSubagentProviders, summarizeWorkers } from './SubagentModelsPicker.jsx'
import { t, tn } from '../i18n/index.js'
import { where } from './settings/search.js'
import { AGENT_LABEL } from './settings/providerCatalog.js'
import StartBox, { useStartBox } from './StartBox.jsx'
import { Failure } from './ReportThis.jsx'
import { noBranchWhy, useLookAgain } from '../ownbranch.js'

// Start pressed before the agents here were known, for one that isn't: said, and it waits for you.
export const notHere = (kind) => t('{name} isn\'t installed on this computer, so nothing was started. Check the agent picked now, then start.', { name: named(kind) })
// (An agent's name before the ones here are known, or when it isn't one of them.)
const named = (kind) => AGENT_LABEL[kind] || kind

// Start any installed agent in a project folder (in an existing space or a new one), or as a
// plain chat with no project, like talking to Claude or Codex directly. Optionally with a first message.
// Or in the cloud: on Cursor, Copilot, Jules or Claude's computers, with your key (NewCloudAgent).
// It opens at the first message, ready to type in: what it needs to know (the agents here, your
// accounts) is what was known last, or comes in under it, and Start waits for what it must have.
// The agent, its account, its model and its effort (suggested from what the first message says) are
// one button, with one picker behind it (picker/LaunchPicker.jsx).
export default function NewAgent({ fleet, initial = {}, onClose, onLaunched, onCloudSettings }) {
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  // The first message: typed, said or attached, kept when this closes (StartBox.jsx).
  const first = useStartBox()
  // Asked for with one written (Insights' findings): in the box, yours to change, unless you have one there.
  useEffect(() => { if (initial.prompt && !first.text.trim()) first.setText(initial.prompt) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const coarse = useRef(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches).current // (a phone: its keyboard would cover the rest)
  const [recent, setRecent] = usePersisted('cc-recent-dirs', [])
  // The agent you last started, and when it isn't here any more, that one's kind until you've been
  // told (another is picked in its place). With none started yet there's no choice of yours to change.
  const chosen = useRef(null)
  if (chosen.current === null) { try { chosen.current = localStorage.getItem('cc-new-kind') !== null } catch { chosen.current = false } }
  const swapped = useRef(null)
  const [kind, setKind] = usePersisted('cc-new-kind', 'claude')
  const swapKind = (to) => { if (chosen.current && kind !== 'chat') swapped.current = kind; setKind(to) }
  const [savedMode, saveMode] = usePersisted('cc-new-mode', 'project')
  // The phone's Cloud agents start cloud agents only.
  const [mode, setModeNow] = useState(cloudOnly ? 'cloud' : initial.mode || savedMode)
  const setMode = (m) => { setModeNow(m); saveMode(m) }
  // A folder is shown short ("~/code/app") and asked for as it was given: a folder of another home
  // on this computer is shortened the same way, and "~" would be read as yours.
  const given = useRef(new Map())
  const short = (p) => { const s = tildePath(p); if (s && s !== p) given.current.set(s, p); return s }
  const whole = (s) => given.current.get(s) || s
  const [cwd, setCwd] = useState(() => short(initial.cwd) || recent[0] || '~/')
  const [space, setSpace] = useState(initial.workspaceId || '__new')
  const [spaceName, setSpaceName] = useState('')
  const [name, setName] = useState('')
  const prompt = first.message
  const [effort, setEffort] = useState(null) // the effort picked (null: as suggested from the first message)
  const [picking, setPicking] = useState(false) // the picker shows
  // Compare: the same first message to a second agent, side by side.
  const [also, setAlso] = useState('')
  // Cross-provider subagents: optional worker models the orchestrator can delegate subtasks to.
  const [subWorkers, setSubWorkers] = useState([])
  const [subOpen, setSubOpen] = useState(false)
  // (Only for a main agent that can take their tools: Claude Code, Antigravity CLI, Codex.)
  const subProviders = useSubagentProviders(mode === 'project' && kind !== 'chat')
  const agentLeads = mode === 'project' && kind !== 'chat' && !!subProviders?.find((p) => p.kind === kind)?.leads
  const [dirs, setDirs] = useState({ dirs: [], exists: true })
  const [dirsVer, setDirsVer] = useState(0) // look at the folder again (after Allow access)
  const [showDirs, setShowDirs] = useState(false)
  const [placeOpen, setPlaceOpen] = useState(false) // where it goes in the sidebar: shown as one line until you change it
  const pickFolder = window.bridgeApp?.pickFolder
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [errorCode, setErrorCode] = useState(null)
  const dirRef = useRef(null)
  // Agents with more than one sign-in (Settings › Providers › Accounts): which one to use. Starts
  // at your choice for that agent (an account, or Auto), for this agent only.
  const [account, setAccount] = useState(initial.kind && initial.account ? { [initial.kind]: initial.account } : {}) // kind -> 'auto' or an account id
  useEffect(() => { if (initial.kind) setKind(initial.kind) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // An account added meanwhile (Add an Account, over this dialog): once it's signed in, start on it.
  // One installed meanwhile, from the picker: it's one of the agents here now.
  const changed = useRef(null)
  changed.current = (e) => {
    const d = e?.detail
    if (d?.ready && d.kind && d.id) { setKind(d.kind); setAccount((m) => ({ ...m, [d.kind]: d.id })) }
    reloadKinds()
  }
  useEffect(() => {
    const on = (e) => changed.current(e)
    window.addEventListener('bridge-accounts-changed', on)
    return () => window.removeEventListener('bridge-accounts-changed', on)
  }, [])
  // Any model (Bridge AI's own chat, kind 'chat'): nothing to install. In a project folder it reads
  // and changes files and runs commands, asking first, through models that can use tools (an API
  // key or a model on this computer; a sign-in's models work through their own agent instead).
  const none = mode !== 'chat' && !!kinds && !kinds.length && kind !== 'chat' // no agent installed here yet
  const [chatModel, setChatModel] = usePersisted('cc-chat-model', '')
  // To a project folder with nothing installed: installing an agent comes first, and Any model is
  // the link under it (it stays picked when you pick it there).
  const anyHere = useRef(false)
  const pickKind = (k) => { swapped.current = null; if (mode === 'project') anyHere.current = k === 'chat'; setKind(k) }
  useEffect(() => { if (mode === 'project' && kinds && !kinds.length && kind === 'chat' && !anyHere.current) setKind('claude') }, [mode, kinds]) // eslint-disable-line react-hooks/exhaustive-deps
  // Nothing installed: a chat can still be with any model.
  useEffect(() => { if (mode === 'chat' && kinds && !kinds.length && kind !== 'chat') setKind('chat') }, [mode, kinds]) // eslint-disable-line react-hooks/exhaustive-deps
  // The space's own account (spaceaccounts.js) is where it starts unless another is picked here;
  // only a pick is sent, so what a space is on is always as the computer has it now.
  const spaces = (mode === 'project' && space !== '__new' && fleet?.workspaces?.find((w) => w.id === space)?.accounts) || null
  const spaceAcct = spaces?.[kind] || null
  const [cliModel, setCliModel] = useState(initial.kind && initial.model ? { [initial.kind]: initial.model } : {}) // kind -> '' (what it starts with anyway) | model id
  const pick = useLaunch({
    text: first.text, files: mode !== 'chat', enabled: !cloudOnly && mode !== 'cloud', open: picking, spaces,
    value: { kind, model: kind === 'chat' ? chatModel : cliModel[kind] || '', account: account[kind] || null, effort, models: { ...cliModel, chat: chatModel } },
  })
  const setPick = (x) => {
    if ('model' in x) { pickKind(x.kind); if (x.kind === 'chat') setChatModel(x.model); else setCliModel((m) => ({ ...m, [x.kind]: x.model })) }
    if ('account' in x) setAccount((m) => ({ ...m, [x.kind]: x.account }))
    if ('effort' in x) setEffort(x.effort)
  }
  // (Not on a model that runs on this computer: it has no tools of Bridge AI's.)
  const canSubagents = agentLeads && !pick.localPick
  const anyBlocked = kind === 'chat' && (!pick.data.chatRows || !pick.usable.length)
  const reloadKinds = () => ask('/agent-kinds').then((ks) => { setKinds(ks); if (ks.length && kind !== 'chat' && !ks.some((k) => k.kind === kind)) swapKind(ks[0].kind) }).catch(() => {})
  // Own branch, for a folder in a git repo: off unless you turned it on there last time.
  const [repo, setRepo] = useState(null)
  const [notRepo, setNotRepo] = useState(null) // what's known of a folder that isn't one
  const [own, setOwn] = useState(false)
  const [branch, setBranch] = useState('')
  const [base, setBase] = useState('')
  const [setup, setSetup] = useState('')
  const repoSeen = useRef(null)

  // Installed agents; if the last one you used isn't installed here, start from your default.
  useEffect(() => {
    Promise.all([ask('/agent-kinds'), ask('/config').catch(() => ({}))]).then(([ks, c]) => {
      setKinds(ks)
      if (kind !== 'chat' && !ks.some((k) => k.kind === kind)) swapKind(ks.find((k) => k.kind === c.defaultAgent)?.kind || ks[0]?.kind || 'claude')
    }).catch(() => setKinds([{ kind: 'claude', label: 'Claude Code' }]))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true // (an answer about what was in the field before is let go)
    const t = setTimeout(() => api(`/dirs?q=${encodeURIComponent(whole(cwd))}`).then((r) => { if (live) setDirs(r) }).catch(() => {}), 120)
    return () => { live = false; clearTimeout(t) }
  }, [cwd, dirsVer])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !document.querySelector('.lightbox')) onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  const folderName = cwd.replace(/\/$/, '').split('/').pop() || 'agent'
  // The repo the folder is in, and the branch name a launch would use (a number added if taken).
  // (Asked again once its Conductor scripts are OK'd: repoTick.)
  const [repoTick, setRepoTick] = useState(0)
  const [looking, setLooking] = useState(mode === 'project') // whether it's a repo isn't known yet
  useEffect(() => {
    if (mode !== 'project') return undefined
    let on = true // (an answer about the folder before is let go)
    setLooking(true)
    const t = setTimeout(() => api(`/repo?dir=${encodeURIComponent(whole(cwd))}&label=${encodeURIComponent(name || folderName)}&branch=${encodeURIComponent(branch)}`).then((r) => {
      if (!on) return
      setRepo(r.repo ? r : null)
      setNotRepo(r.repo ? null : r)
      if (r.repo && r.repo !== repoSeen.current) { setOwn(r.own || (!!initial.own && !r.noBranch)); setSetup(r.setup); setBase('') }
      repoSeen.current = r.repo
    }).catch(() => on && setRepo(null)).finally(() => on && setLooking(false)), 250)
    return () => { on = false; clearTimeout(t) }
  }, [cwd, name, branch, mode, folderName, repoTick])
  // Why it can't have one there: said in a repository, and in any folder when an own branch is what this was opened for.
  const noOwn = mode === 'project' && (repo || initial.own || notRepo?.noBranch === 'other') ? noBranchWhy(repo || notRepo) : null
  useLookAgain(!!noOwn, () => setRepoTick((n) => n + 1))
  const ownOn = mode === 'project' && !!repo && !noOwn && own
  // Folders agents already work in (the repo, for one on its own branch), then ones you've launched into before.
  // Not the chief of staff's or the chats' folders: those are Bridge AI's own.
  const suggestions = [...new Set([...recent, ...(fleet?.agents || []).filter((a) => !a.cloud && !a.chief && !a.plainChat).map((a) => short(a.worktree?.repo || a.cwd))])].slice(0, 8)

  // Start pressed before it's known which agents are here, or whether the folder's repo is to have
  // its own branch, as you left it: it waits for that, and starts.
  const notReady = !kinds || (mode === 'project' && looking)
  const [soon, setSoon] = useState(null) // the agent it was pressed for
  useEffect(() => {
    if (!soon || notReady) return
    setSoon(null)
    // (Not here after all: what's shown now is another, which only you can say yes to.)
    if (kinds.length && soon !== 'chat' && !kinds.some((k) => k.kind === soon)) { swapped.current = null; setError(notHere(soon)) }
    else if (!cant) launch(null, true)
  }, [soon, notReady]) // eslint-disable-line react-hooks/exhaustive-deps
  const cant = none || anyBlocked || (mode === 'project' && !dirs.exists) || (ownOn && !repo.branch)
  const memory = useMemoryAsk(kind, pick.localPick?.id)
  // on: started all the same with little memory free (a model: on that one instead).
  const launch = async (e, waited = false, on) => {
    e?.preventDefault()
    if (busy || (soon && !waited)) return
    if (none || !first.ready) return
    if (notReady) { setError(null); setSoon(kind); return }
    if (cant) return
    // (Another picked in place of the one you use, however long ago: said once, as above.)
    if (swapped.current) { setError(notHere(swapped.current)); swapped.current = null; return }
    setBusy(true)
    setError(null)
    try {
      if (on === undefined && !await memory.enough()) return
      const send = { ...pick.send, ...(on && { model: on }) }
      if (mode === 'chat') {
        onLaunched(await api('/chats', { method: 'POST', body: { kind, prompt, title: first.words, typed: 'new', ...send } }))
        first.clear()
        return
      }
      const out = await api('/agents/launch', { method: 'POST', body: {
        kind, cwd: whole(cwd), label: name || folderName, prompt, typed: 'new', ...send,
        workspaceId: space === '__new' ? null : space,
        newSpace: space === '__new' ? (spaceName || name || folderName) : null,
        alsoKind: also && prompt ? also : undefined,
        ...(repo && !noOwn ? { remember: true, ownBranch: own, ...(own ? { branch: branch.trim() || undefined, base: base || undefined, setup } : {}) } : {}),
        ...(canSubagents && subWorkers.length ? { subagentModels: subWorkers } : {}),
      } })
      first.clear()
      const clean = tildePath(dirs.path || cwd).replace(/\/$/, '')
      setRecent([clean, ...recent.filter((r) => r !== clean)].slice(0, 8))
      if (out.setupError) window.alert(t('The agent started, but the setup command failed:\n\n{error}', { error: out.setupError }))
      onLaunched(out)
    } catch (x) { setError(x); setErrorCode(x.code || null) } finally { setBusy(false) }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className={`modal new-agent ${mode === 'project' ? 'na-project' : ''}`} onSubmit={(e) => { if (e.target !== e.currentTarget) return; if (mode === 'cloud') e.preventDefault(); else launch(e) }} role="dialog" aria-label={mode === 'chat' ? t('New chat') : mode === 'cloud' ? t('New cloud agent') : t('New agent')}>
        <header className="modal-head">
          <Icon name={mode === 'chat' ? 'chat' : mode === 'cloud' ? 'cloud' : 'bot'} size={16} />
          <h3>{mode === 'chat' ? t('New chat') : mode === 'cloud' ? t('New cloud agent') : t('New agent')}</h3>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button>
        </header>

        {!cloudOnly && <div className="seg na-mode" role="radiogroup" aria-label={t('Kind of agent')}>
          <button type="button" role="radio" aria-checked={mode === 'project'} className={mode === 'project' ? 'on' : ''} onClick={() => setMode('project')}><Icon name="folder" size={13} /> {t('In a project folder')}</button>
          <button type="button" role="radio" aria-checked={mode === 'chat'} className={mode === 'chat' ? 'on' : ''} onClick={() => setMode('chat')}><Icon name="chat" size={13} /> {t('Plain chat')}</button>
          <button type="button" role="radio" aria-checked={mode === 'cloud'} className={mode === 'cloud' ? 'on' : ''} onClick={() => setMode('cloud')}><Icon name="cloud" size={13} /> {t('In the cloud')}</button>
        </div>}
        {mode === 'chat' && <p className="muted small na-hint">{kind === 'chat' ? t('Talk to any model you have: a plan you\'re signed in to, an API key, or a model on this computer. Saved in a "Chats" space.') : t('Just talk to the agent, like its own app: no project folder, saved in a "Chats" space.')}</p>}

        {mode === 'cloud' ? <NewCloudAgent onLaunched={onLaunched} onClose={onClose} onSettings={onCloudSettings} /> : <>

        <div className="na-field">
          <span className="na-label">{t('First message')} <i>{t('optional')}</i></span>
          <StartBox box={first} label={t('First message')} autoFocus={!coarse} placeholder={mode === 'chat' ? t('What do you want to talk about?') : t('e.g. /review, or describe the task')}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) launch(e) }} />
        </div>

        <div className="na-field">
          <span className="na-label">{t('Agent')}</span>
          {none ? (
            <div className="na-none">
              <p className="muted small">{t("No AI agents on this computer yet. Install the one you pay for; it shows up here when it's done.")}</p>
              {[['claude', 'Claude', 'Claude Code'], ['codex', 'ChatGPT', 'Codex']].map(([k, plan, app]) => (
                <div key={k} className="na-none-row"><AgentMark kind={k} label={app} size={20} /><span className="na-none-name"><b>{plan}</b> <span className="muted small">{t('with {app}', { app })}</span></span><InstallAgentButton kind={k} label={t('Install {app}', { app })} onCheck={reloadKinds} /></div>
              ))}
              <button type="button" className="link-btn" onClick={() => openSettings('agents')}>{t('Gemini, Copilot and more in {place}', { place: where('agents') })}</button>
              <button type="button" className="link-btn" onClick={() => pickKind('chat')}>{t('Or work with any model through an API key')}</button>
            </div>
          ) : (
            <LaunchPicker pick={pick} onPick={setPick} open={picking} setOpen={setPicking} className="na-pick-btn" long />
          )}
          {!none && pick.localPick && <LocalNote kind={kind} model={pick.localPick.id} />}
          {!none && !pick.localPick && (spaceAcct?.problem && !account[kind] ? <span className="na-warn">{spaceAcct.problem} <button type="button" className="link-btn" onClick={() => spaceAccounts(space, kind)}>{t('Choose…')}</button></span>
            : spaceAcct && <span className="muted small na-sub">{account[kind] && account[kind] !== spaceAcct.id ? t('For this agent only. The space stays on {name}.', { name: spaceAcct.label }) : t('On {name}, the account this space uses.', { name: spaceAcct.label })}</span>)}
          {kind === 'chat' && pick.picked === 'auto' && <span className="muted small na-sub">{autoSays(pick.data.chat?.auto?.[mode === 'chat' ? 'chat' : 'project'])}</span>}
          {kind === 'chat' && mode !== 'chat' && pick.usable.length > 0 && <span className="muted small na-sub">{t('It reads and changes files in this folder and runs commands. It asks you before it changes a file or runs anything.')}</span>}
          {kind === 'chat' && pick.data.chatRows && !pick.usable.length && (
            <div className="na-none">
              <p className="muted small">{mode === 'chat' ? t('No model to talk to yet. Add an API key (OpenAI, Anthropic, Google, OpenRouter and more), start Ollama or LM Studio, or sign in to an agent.') : t('To work on files it needs a model that can use tools: add an API key (OpenAI, Anthropic, Google, OpenRouter and more), or start Ollama or LM Studio. Your Claude and ChatGPT plans work through Claude Code and Codex.')}</p>
              <div className="na-none-row">
                <button type="button" className="btn small primary" onClick={() => openSettings('providers')}><Icon name="layers" size={12} /> {t('Add an API key')}</button>
                <button type="button" className="ghost-btn" onClick={() => pick.data.loadChat(true)}><Icon name="refresh" size={12} /> {t('Check again')}</button>
              </div>
            </div>
          )}
        </div>

        {mode === 'project' && <>
        <div className="na-field">
          <span className="na-label">{t('Folder')}</span>
          <div className={`na-dir ${dirs.exists ? '' : 'bad'}`}>
            <Icon name="folder" size={13} />
            <input ref={dirRef} className="mono" value={cwd} onChange={(e) => { setCwd(e.target.value); setShowDirs(true) }}
              onFocus={() => setShowDirs(true)} onBlur={() => setTimeout(() => setShowDirs(false), 150)}
              onKeyDown={(e) => { if (e.key === 'Tab' && dirs.dirs[0] && showDirs) { e.preventDefault(); setCwd(dirs.dirs[0]) } }}
              spellCheck="false" autoCapitalize="off" autoCorrect="off" placeholder="~/code/…" />
            {pickFolder && <button type="button" className="btn small na-pick" onClick={async () => { const p = await pickFolder(dirs.path || undefined).catch(() => null); if (p) { setCwd(short(p)); setShowDirs(false) } }}>{t('Choose…')}</button>}
            {showDirs && dirs.dirs.length > 0 && (
              <ul className="na-dirs" role="listbox">
                {dirs.dirs.map((d) => <li key={d}><button type="button" onMouseDown={(e) => { e.preventDefault(); setCwd(d); dirRef.current?.focus() }}>{d}</button></li>)}
              </ul>
            )}
          </div>
          {!dirs.exists && (dirs.denied && protectedFolder(cwd)
            ? <PermissionFix pane="files" folder={protectedFolder(cwd)} onCheck={() => setDirsVer((v) => v + 1)}><p>{t("This folder is in your {folder} folder, and macOS hasn't let Bridge AI in yet.", { folder: protectedFolder(cwd) })}</p></PermissionFix>
            : <span className="na-warn">{t("That folder doesn't exist yet")}</span>)}
          {suggestions.length > 0 && (
            <div className="na-recent">
              {suggestions.map((d) => <button type="button" key={d} className="fchip" onClick={() => setCwd(d)} title={d}>{d.split('/').pop()}</button>)}
            </div>
          )}
        </div>

        {!placeOpen ? (
          <div className="na-field">
            <span className="na-label">{t('In the sidebar')}</span>
            <div className="na-where">
              <span>{space === '__new' ? tn('A new space called {name}', { name: <b>{spaceName || name || folderName}</b> }) : tn('In {space}, as {name}', { space: <b>{fleet?.workspaces?.find((w) => w.id === space)?.label || t('that space')}</b>, name: <b>{name || folderName}</b> })}</span>
              <button type="button" className="link-btn" onClick={() => setPlaceOpen(true)}>{t('Change')}</button>
            </div>
          </div>
        ) : <>
        <div className="na-row">
          <label className="na-field">
            <span className="na-label">{t('Space')}</span>
            <select value={space} onChange={(e) => setSpace(e.target.value)}>
              <option value="__new">{t('New space…')}</option>
              {(fleet?.workspaces || []).map((w, i) => <option key={w.id} value={w.id}>{i + 1} · {w.label}</option>)}
            </select>
          </label>
          {space === '__new'
            ? <label className="na-field"><span className="na-label">{t('Space name')}</span><input value={spaceName} onChange={(e) => setSpaceName(e.target.value)} placeholder={name || folderName} /></label>
            : <label className="na-field"><span className="na-label">{t('Tab name')}</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={folderName} /></label>}
        </div>
        {space === '__new' && (
          <label className="na-field"><span className="na-label">{t('Tab name')}</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={folderName} /></label>
        )}
        </>}

        </>}

        {mode === 'project' && (kinds || []).length > 1 && (
          <label className="na-field na-also">
            <span className="na-label">{t('Compare with')} <i>{t('optional')}</i></span>
            <select value={also} onChange={(e) => setAlso(e.target.value)} aria-label={t('Also run with')}>
              <option value="">{t('No, just this agent')}</option>
              {(kinds || []).filter((k) => k.kind !== kind).map((k) => <option key={k.kind} value={k.kind}>{t('{agent}, same first message, side by side', { agent: k.label })}</option>)}
            </select>
            {also && !prompt && <span className="muted small">{t('Write a first message to compare their answers.')}</span>}
          </label>
        )}

        {noOwn && (
          <div className="na-own">
            <label className="na-check off">
              <input type="checkbox" checked={false} disabled readOnly />
              <span><b>{t('Own branch')}</b> <span className="muted">{noOwn}</span></span>
            </label>
          </div>
        )}
        {mode === 'project' && repo && !noOwn && (
          <div className={`na-own ${own ? 'on' : ''}`}>
            <label className="na-check">
              <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} />
              <span><b>{t('Own branch')}</b> <span className="muted">{t("A new branch in its own copy of {repo}, so it can't clash with other agents", { repo: repo.name })}</span></span>
            </label>
            {own && <>
              <div className="na-row">
                <label className="na-field">
                  <span className="na-label">{t('Branch')}</span>
                  <input className="mono" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder={repo.branch || 'bridge/…'} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
                </label>
                <label className="na-field">
                  <span className="na-label">{t('From')}</span>
                  <select value={base || repo.current || ''} onChange={(e) => setBase(e.target.value)}>
                    {!repo.current && <option value="">{t('This commit')}</option>}
                    {[...new Set([repo.current, ...repo.branches].filter(Boolean))].map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
              </div>
              {!repo.branch && <span className="na-warn">{t("That can't be a branch name")}</span>}
              {repo.branch && branch.trim() && repo.branch !== branch.trim() && <span className="na-warn">{t("{branch} exists, so it'll be {next}", { branch: branch.trim(), next: repo.branch })}</span>}
              <label className="na-field">
                <span className="na-label">{t('Setup command')} <i>{t('optional, runs first, saved for this repo')}</i></span>
                <input className="mono" value={setup} onChange={(e) => setSetup(e.target.value)} placeholder={t('e.g. npm install')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
              </label>
              <span className="muted small">{repo.include ? t('Ignored files listed in .worktreeinclude (like .env) are copied in.') : t('To copy ignored files like .env, list them in .worktreeinclude.')} {t('When you close the agent, its folder goes if nothing would be lost; the branch stays.')}</span>
              {/* The repository's Conductor scripts: what a new worktree runs, and the OK they need first. */}
              {repo.conductor && <ConductorScripts key={repo.repo} info={repo.conductor} at={{ dir: whole(cwd) }} onOk={() => setRepoTick((n) => n + 1)} />}
            </>}
          </div>
        )}
        {canSubagents && (
          <div className="na-field na-subagents">
            <button type="button" className="na-subagents-toggle" aria-expanded={subOpen} onClick={() => setSubOpen(!subOpen)}>
              <Icon name="layers" size={13} />
              <span className="na-label">{t('Subagents')} <i>{t('optional')}</i></span>
              {subWorkers.length > 0 && <span className="na-subagents-badge">{summarizeWorkers(subWorkers, subProviders || [])}</span>}
              <Icon name="chevron" size={12} className={subOpen ? 'rot90' : ''} />
            </button>
            {subOpen && (
              <div className="na-subagents-body">
                <SubagentModelsMenu providers={subProviders} value={subWorkers} onChange={setSubWorkers} primaryKind={kind} titled={false} />
              </div>
            )}
          </div>
        )}

        {error && errorCode === 'EPERM' && protectedFolder(cwd)
          ? <PermissionFix pane="files" folder={protectedFolder(cwd)} onCheck={() => { setError(null); setErrorCode(null) }}><p>{t("This folder is in your {folder} folder, and macOS hasn't let Bridge AI in yet.", { folder: protectedFolder(cwd) })}</p></PermissionFix>
          : error && <p className="error-text"><Failure error={error} /></p>}
        {error && errorCode?.startsWith('install:') && <InstallAgentButton kind={errorCode.slice(8)} onCheck={() => api('/agent-kinds').then((ks) => { setKinds(ks); if (ks.some((k) => k.kind === errorCode.slice(8))) { setError(null); setErrorCode(null) } }).catch(() => {})} />}
        <footer className="modal-foot">
          {memory.short ? <AskMemory memory={memory} busy={busy} start={(on) => launch(null, false, on)} /> : <>
          <span className="muted small hide-touch">{t('⌘⏎ to start')}</span>
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn primary" disabled={busy || soon || none || !first.ready || (!notReady && cant)}>{busy || soon ? t('Starting…') : mode === 'chat' ? t('Start chat') : t('Start agent')}</button>
          </>}
        </footer>
        </>}
      </form>
    </div>
  )
}
