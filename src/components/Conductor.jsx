// Conductor's setup, as it is (server/conductor.js): a repository's Conductor scripts (setup, Run
// actions, archive), what would run shown before anything does, with the OK a person gives once per
// repository (again when they change); the Run actions and their output in an agent's Preview tab,
// with its worktree's ports; and Conductor's own worktrees offered as spaces.
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { Dialog } from './meetings/tools.jsx'
import { api, usePoll, onThisComputer } from '../api.js'
import { t, tn } from '../i18n/index.js'
import './conductor.css'

const enc = encodeURIComponent
const portsText = (p) => (p ? `${p.first}–${p.last}` : '')
// Where an OK is given, when this page can't give it (a browser tab): the app's window or a phone's.
const WHERE_OK = () => (onThisComputer() ? t('They can be OK\'d in the Bridge AI app on this computer, or on a phone paired with it: not from a browser tab.') : t('They can be OK\'d in the Bridge AI app on that computer, or on a phone paired with it.'))

function Cmd({ text }) {
  return <pre className="cd-cmd mono">{text}</pre>
}

// What the repository's Conductor settings would run, and the OK. info: the server's summary (files,
// problems, setup, actions, archive, digest, ok, changed). at: { dir } or { pane }, whose repository it is.
// titled: its own heading (not in a dialog that has one).
export function ConductorScripts({ info, at, onOk, open: startOpen = false, titled = true }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [open, setOpen] = useState(startOpen || !info?.ok)
  useEffect(() => { if (!info?.ok) setOpen(true) }, [info?.ok])
  if (!info) return null
  const ok = async () => {
    setBusy(true); setErr(null)
    try { await api('/conductor/ok', { method: 'POST', body: { ...at, digest: info.digest } }); onOk?.() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const files = info.files.join(', ')
  return (
    <div className={`cd-scripts ${info.ok ? 'is-ok' : ''}`} data-area="conductor-scripts">
      <div className="cd-scripts-head">
        <span className="cd-title">{titled ? <><b>{t("Conductor's setup")}</b> <span className="mono small muted">{files}</span></> : <span className="small muted">{tn('From {files}', { files: <span className="mono">{files}</span> })}</span>}</span>
        {info.scripts && info.ok && <span className="cd-okd"><Icon name="check" size={12} /> {t("OK'd")}</span>}
        {info.scripts && info.ok && <button type="button" className="link-btn small" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? t('Hide') : t('What runs')}</button>}
      </div>
      {info.problems?.length > 0 && (
        <ul className="cd-problems">
          {info.problems.map((p, i) => <li key={i}><Icon name="alert" size={11} /> <span className="mono">{p.file}</span> {p.error}</li>)}
        </ul>
      )}
      {!info.scripts && <p className="small muted">{t('It sets no setup, run or archive scripts, so nothing of it runs here.')}</p>}
      {info.scripts && open && (
        <dl className="cd-list">
          {info.setup && <><dt>{t('Setup')} <i>{t('in each new worktree, before its agent starts')}</i></dt><dd><Cmd text={info.setup} /></dd></>}
          {info.actions?.length > 0 && <><dt>{t('Run')} <i>{t("from the agent's Preview tab")}</i></dt><dd>{info.actions.map((a) => <div key={a.id} className="cd-action"><span className="cd-action-name">{a.name}{a.default && info.actions.length > 1 ? <i> · {t('default')}</i> : null}{a.cwd ? <i> · {a.cwd}</i> : null}</span><Cmd text={a.command} /></div>)}</dd></>}
          {info.archive && <><dt>{t('Archive')} <i>{t('when its worktree is removed')}</i></dt><dd><Cmd text={info.archive} /></dd></>}
        </dl>
      )}
      {info.scripts && !info.ok && (
        <div className="cd-ask">
          <p className="small">
            {info.changed ? <b>{t("They've changed since you OK'd them. ")}</b> : null}
            {t("These come from the repository, so they're code: nothing of it runs until you OK it. They run as your own commands in the worktree, with none of Bridge AI's keys, and each worktree gets ten ports of its own (CONDUCTOR_PORT and the nine after it) and the CONDUCTOR_* variables.")}
          </p>
          {info.canRun === false
            ? <p className="small cd-where">{info.why}</p>
            : info.canOk === false
            ? <p className="small cd-where">{WHERE_OK()}</p>
            : <div className="cd-ask-acts"><button type="button" className="btn small primary" onClick={ok} disabled={busy}><Icon name="check" size={12} /> {busy ? t('OK…') : t('OK, run them')}</button></div>}
          {err && <p className="error-text" role="alert">{err}</p>}
        </div>
      )}
    </div>
  )
}

const STATUS = () => ({ running: t('running'), done: t('done'), failed: t('failed'), stopped: t('stopped') })
// The Preview tab's Conductor bar: Run (the default action, or another), Stop, its worktree's ports,
// how its setup went, and the output of each. c: the server's status; pane: the agent's.
export function ConductorBar({ c, pane, onChanged }) {
  const [pick, setPick] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [show, setShow] = useState(null) // whose output is open: 'setup' or a run's id
  const [review, setReview] = useState(false)
  if (!c || c.error) return c?.error ? <div className="preview-msg bad cd-bar" role="status"><Icon name="alert" size={12} /> {c.error}</div> : null
  const actions = c.actions || []
  const action = actions.find((a) => a.id === pick) || actions.find((a) => a.default) || actions[0] || null
  const runOf = (a) => (c.runs || []).find((r) => r.id === `run:${a.id}`)
  const running = action && runOf(action)?.status === 'running'
  const call = async (what, body) => {
    setBusy(what); setErr(null)
    try { await api(`/agents/${enc(pane)}/conductor/${what}`, { method: 'POST', body }); onChanged?.() } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  const setupRun = c.setupRun
  const outputs = [...(setupRun ? [{ key: 'setup', name: t('Setup'), r: setupRun }] : []), ...(c.runs || []).map((r) => ({ key: r.id, name: r.name, r }))]
  const shown = outputs.find((o) => o.key === show)
  return (
    <div className="cd-bar-wrap" data-area="conductor">
      <div className="cd-bar" role="group" aria-label={t("Conductor's scripts")}>
        <span className="cd-bar-label" title={c.files.join(', ')}>{t('Conductor')}</span>
        {c.needsOk && c.scripts ? (
          <>
            <span className="small">{c.changed ? t("Its scripts changed since you OK'd them.") : t("This repository has Conductor scripts. Nothing of it has run.")}</span>
            <button type="button" className="btn small primary" onClick={() => setReview(true)}>{t('Review…')}</button>
          </>
        ) : !c.canRun ? (
          <span className="small cd-why">{c.why}</span>
        ) : (
          <>
            {action && (running
              ? <button type="button" className="btn small" onClick={() => call('stop', { id: `run:${action.id}` })} disabled={!!busy}><Icon name="stop" size={12} /> {t('Stop {name}', { name: action.name })}</button>
              : <button type="button" className="btn small primary" onClick={() => { call('run', { id: action.id }); setShow(`run:${action.id}`) }} disabled={!!busy} title={action.command}><Icon name="play" size={12} /> {actions.length > 1 || action.name !== 'Run' ? t('Run {name}', { name: action.name }) : t('Run')}</button>)}
            {actions.length > 1 && (
              <select className="cd-pick" value={action?.id || ''} onChange={(e) => setPick(e.target.value)} aria-label={t('Which action')}>
                {actions.map((a) => <option key={a.id} value={a.id}>{a.name}{runOf(a)?.status === 'running' ? ` · ${t('running')}` : ''}</option>)}
              </select>
            )}
            {c.ports && <span className="cd-chip mono" title={t('CONDUCTOR_PORT is {port}: this worktree has ports {range}', { port: c.ports.first, range: portsText(c.ports) })}>{t('Ports {range}', { range: portsText(c.ports) })}</span>}
            {setupRun && <button type="button" className={`cd-chip cd-st-${setupRun.status}`} onClick={() => setShow(show === 'setup' ? null : 'setup')}>{setupRun.status === 'running' ? <Icon name="refresh" size={11} className="spin" /> : setupRun.status === 'done' ? <Icon name="check" size={11} /> : <Icon name="alert" size={11} />} {t('Setup {status}', { status: STATUS()[setupRun.status] || setupRun.status })}</button>}
            {c.setup && c.worktree && (!setupRun || setupRun.status !== 'running') && <button type="button" className="ghost-btn" onClick={() => { call('setup'); setShow('setup') }} disabled={!!busy}>{setupRun ? t('Run setup again') : t('Run setup')}</button>}
            {outputs.length > 0 && <button type="button" className="ghost-btn cd-out-btn" onClick={() => setShow(shown ? null : outputs[outputs.length - 1].key)} aria-expanded={!!shown}><Icon name="terminal" size={12} /> {shown ? t('Hide output') : t('Output')}</button>}
          </>
        )}
      </div>
      {c.setupWaiting && !c.needsOk && !setupRun && <div className="preview-msg" role="status">{t("Its setup script hasn't run in this worktree yet: the agent started before it was OK'd.")} <button type="button" className="link-btn" onClick={() => { call('setup'); setShow('setup') }}>{t('Run setup')}</button></div>}
      {err && <div className="preview-msg bad" role="alert"><Icon name="alert" size={12} /> {err}</div>}
      {c.problems?.length > 0 && !c.needsOk && <div className="preview-msg bad cd-problems-line">{c.problems.map((p) => `${p.file}: ${p.error}`).join(' · ')}</div>}
      {shown && (
        <div className="cd-output">
          <div className="cd-output-head">
            {outputs.map((o) => <button key={o.key} type="button" className={`cd-tab ${o.key === shown.key ? 'on' : ''}`} onClick={() => setShow(o.key)}>{o.name} <span className={`cd-st cd-st-${o.r.status}`}>{STATUS()[o.r.status] || o.r.status}{o.r.status === 'failed' && o.r.code != null ? ` (${o.r.code})` : ''}</span></button>)}
            {shown.r.status === 'running' && shown.key !== 'setup' && <button type="button" className="ghost-btn" onClick={() => call('stop', { id: shown.key })}><Icon name="stop" size={11} /> {t('Stop')}</button>}
          </div>
          <pre className="cd-log mono" aria-label={t('Output of {name}', { name: shown.name })}>{shown.r.error ? `${shown.r.error}\n` : ''}{shown.r.log || (shown.r.status === 'running' ? t('Nothing printed yet…') : t('It printed nothing.'))}</pre>
        </div>
      )}
      {review && (
        <Dialog title={t("Conductor's setup")} onClose={() => setReview(false)}>
          <ConductorScripts info={c} at={{ pane }} onOk={() => { setReview(false); onChanged?.() }} open titled={false} />
        </Dialog>
      )}
    </div>
  )
}

// Start options in the Preview tab's empty state: the repository's Run actions first.
export function ConductorStarts({ c, pane, onStarted }) {
  const [err, setErr] = useState(null)
  if (!c || c.needsOk || !c.canRun || !c.actions?.length) return null
  const go = async (a) => {
    setErr(null)
    try { await api(`/agents/${enc(pane)}/conductor/run`, { method: 'POST', body: { id: a.id } }); onStarted?.(a) } catch (e) { setErr(e.message) }
  }
  return (
    <>
      {c.actions.map((a) => (
        <button key={a.id} type="button" className="pv-start cd-start" onClick={() => go(a)} title={a.command} disabled={(c.runs || []).some((r) => r.id === `run:${a.id}` && r.status === 'running')}>
          <Icon name="play" size={12} /><span>{a.name === 'Run' ? t("Conductor's run script") : t("{name} (Conductor's)", { name: a.name })}</span><span className="muted small mono">{a.command.split('\n')[0]}</span>
        </button>
      ))}
      {err && <p className="error-text" role="alert">{err}</p>}
    </>
  )
}

// The agent's header: its worktree's setup running, failed, or waiting for an OK, opening Preview.
export function ConductorChip({ agent, onOpen }) {
  const c = agent.conductor
  if (!c) return null
  const st = c.setup === 'running' ? { icon: 'refresh', spin: true, text: t('Setup running…'), cls: 'run' }
    : c.setup === 'failed' || c.setup === 'stopped' ? { icon: 'alert', text: c.setup === 'failed' ? t('Setup failed') : t('Setup stopped'), cls: 'bad' }
      : c.needsOk || c.waiting ? { icon: 'alert', text: t('Setup not run'), cls: 'wait' } : null
  if (!st) return null
  return (
    <button type="button" className={`cd-head-chip ${st.cls}`} onClick={onOpen} title={t("Conductor's setup script for this worktree. Open Preview to see it.")}>
      <Icon name={st.icon} size={10} className={st.spin ? 'spin' : ''} /> {st.text}
    </button>
  )
}

// Conductor's worktrees of the repositories Bridge AI knows, offered as spaces (Add as space…), each
// left where it is, as it is. In the sidebar's Spaces, and on a phone above the agents.
export function ConductorSpaces({ phone = false, onOpen }) {
  const { data, refresh } = usePoll('/conductor/worktrees', 120000)
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(null)
  const list = data?.worktrees || []
  if (!list.length) return null
  return (
    <div className={`cd-spaces ${phone ? 'phone' : ''}`} data-area="conductor-spaces">
      <button type="button" className="cd-spaces-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name="chevron" size={10} className="caret" />
        <span>{t("Conductor's worktrees")}</span><span className="ws-count">{list.length}</span>
      </button>
      {open && (
        <ul className="cd-spaces-list">
          {list.map((w) => (
            <li key={w.folder}>
              <span className="cd-space-main" title={w.short}><b>{w.name}</b><small>{w.repoName}{w.branch ? ` · ${w.branch}` : ''}</small></span>
              <button type="button" className="btn small" onClick={() => setAdding(w)}>{t('Add as space…')}</button>
            </li>
          ))}
        </ul>
      )}
      {adding && <AddSpace w={adding} onClose={() => setAdding(null)} onAdded={(out) => { setAdding(null); refresh(); if (out?.paneId) onOpen?.(out.paneId) }} />}
    </div>
  )
}

function AddSpace({ w, onClose, onAdded }) {
  const [kinds, setKinds] = useState(null)
  const [kind, setKind] = useState('')
  const [name, setName] = useState(w.name)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => { api('/agent-kinds').then((k) => { setKinds(k || []); setKind((k || [])[0]?.kind || 'shell') }).catch(() => { setKinds([]); setKind('shell') }) }, [])
  const add = async (e) => {
    e?.preventDefault()
    setBusy(true); setErr(null)
    try { onAdded(await api('/conductor/worktrees/add', { method: 'POST', body: { folder: w.folder, kind, name } })) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <Dialog title={t('Add {name} as a space', { name: w.name })} onClose={onClose}>
      <form className="mt-fix cd-add" onSubmit={add}>
        <p className="small">{tn("Conductor's worktree of {repo}, on {branch}. Its folder stays where it is, as it is: {folder}", { repo: <b>{w.repoName}</b>, branch: <span className="mono">{w.branch || t('a detached commit')}</span>, folder: <span className="mono">{w.short}</span> })}</p>
        <label className="na-field">
          <span className="na-label">{t('Space')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} spellCheck="false" />
        </label>
        <label className="na-field">
          <span className="na-label">{t('Start in it')}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={!kinds}>
            {(kinds || []).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            <option value="shell">{t('A terminal')}</option>
          </select>
        </label>
        <p className="small muted">{t("It gets its own ten ports and the CONDUCTOR_* variables, and the repository's Run actions in Preview once they're OK'd. Its setup script doesn't run again.")}</p>
        {err && <p className="error-text" role="alert">{err}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn small primary" disabled={busy || !kind || !name.trim()}>{busy ? t('Adding…') : t('Add as space')}</button>
        </div>
      </form>
    </Dialog>
  )
}
