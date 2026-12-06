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

// Characters that don't show, or that turn text around (bidi controls, zero-width ones, control
// characters, odd spaces, blank letters such as the Hangul fillers and the Braille blank, variation
// selectors), shown as what they are, ⟨U+202E⟩, so what's read is what runs. Line breaks and tabs are
// left as they are.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\u115F\u1160\u3164\uFFA0\u2800\u180B-\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu
const code = (ch) => `⟨U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`
const hiddenIn = (ch) => ch !== '\n' && ch !== '\t'
// As text (a title, an option of a select): each hidden character written out.
export const visibleText = (s) => String(s ?? '').replace(HIDDEN, (ch) => (hiddenIn(ch) ? code(ch) : ch))
export function Visible({ text }) {
  const out = []
  let last = 0
  const str = String(text ?? '')
  for (const m of str.matchAll(HIDDEN)) {
    if (!hiddenIn(m[0])) continue
    if (m.index > last) out.push(str.slice(last, m.index))
    out.push(<span key={m.index} className="cd-mark" title={t('A character that doesn\'t show by itself')}>{code(m[0])}</span>)
    last = m.index + m[0].length
  }
  if (last < str.length) out.push(str.slice(last))
  return <>{out}</>
}

// A script that's long is shown in part until it's opened, and must be opened before it can be OK'd.
const SHOWN_LINES = 8
const SHOWN_CHARS = 600
const isLong = (text) => String(text).split('\n').length > SHOWN_LINES || String(text).length > SHOWN_CHARS
function Cmd({ text, opened = true, onOpen }) {
  const str = String(text ?? '')
  if (!isLong(str) || opened) return <pre className="cd-cmd mono"><Visible text={str} /></pre>
  const lines = str.split('\n')
  let head = lines.slice(0, SHOWN_LINES).join('\n')
  if (head.length > SHOWN_CHARS) head = head.slice(0, SHOWN_CHARS)
  const moreLines = lines.length - head.split('\n').length
  return (
    <div className="cd-long">
      <pre className="cd-cmd mono"><Visible text={head} /></pre>
      <button type="button" className="btn small cd-more" onClick={onOpen}>
        <Icon name="down" size={11} /> {moreLines > 0 ? (moreLines === 1 ? t('Show 1 more line') : t('Show {n} more lines', { n: moreLines })) : t('Show the rest ({n} more characters)', { n: str.length - head.length })}
      </button>
    </div>
  )
}

// Line by line, what changed from a to b (null: none): [{ k: ' ' | '-' | '+', line }].
function lineDiff(a, b) {
  const A = a == null ? [] : String(a).split('\n')
  const B = b == null ? [] : String(b).split('\n')
  if (A.length * B.length > 250000) return [...A.map((line) => ({ k: '-', line })), ...B.map((line) => ({ k: '+', line }))]
  const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0))
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out = []
  let i = 0, j = 0
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { out.push({ k: ' ', line: A[i] }); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ k: '-', line: A[i++] })
    else out.push({ k: '+', line: B[j++] })
  }
  while (i < A.length) out.push({ k: '-', line: A[i++] })
  while (j < B.length) out.push({ k: '+', line: B[j++] })
  return out
}
// The parts of what's OK'd, each by what it is (a script, an action, the run mode, a file a script
// names, by that script and the folder it's found from), with a name to show and its text: to compare
// one version with another. (Keyed by kind as well as name, so a file called Setup, or the same ./x.sh
// named from two folders, is a part of its own.)
const partsOf = (x) => {
  const out = new Map()
  if (!x) return out
  if (x.setup) out.set('setup', { name: t('Setup'), text: x.setup })
  for (const a of x.actions || []) out.set(`run\0${a.id}`, { name: t('Run: {name}', { name: a.id }), text: a.cwd ? `${a.command}\n# ${t('in {folder}', { folder: a.cwd })}` : a.command })
  if (x.archive) out.set('archive', { name: t('Archive'), text: x.archive })
  out.set('mode', { name: t('Run mode'), text: x.runMode || 'concurrent' })
  for (const f of x.named || []) out.set(`file\0${f.script}\0${f.at ?? ''}\0${f.file}`, { name: f.at && f.at !== '.' ? t('{file} (in {folder}, from {script})', { file: f.file, folder: f.at, script: f.script }) : t('{file} (from {script})', { file: f.file, script: f.script }), text: f.text ?? `(${f.note})` })
  return out
}
// What changed since the version last OK'd: each part that did, line by line.
function Changes({ before, now }) {
  const was = partsOf(before)
  const is = partsOf(now)
  const keys = [...new Set([...was.keys(), ...is.keys()])].filter((k) => was.get(k)?.text !== is.get(k)?.text)
  if (!keys.length) return null
  return (
    <div className="cd-changes" data-area="conductor-changes">
      <b className="small">{t("What changed since you OK'd them")}</b>
      {keys.map((k) => (
        <div key={k} className="cd-change">
          <span className="cd-action-name mono">{visibleText((is.get(k) || was.get(k)).name)}{!was.has(k) ? <i> · {t('new')}</i> : !is.has(k) ? <i> · {t('gone')}</i> : null}</span>
          <pre className="cd-diff mono">{lineDiff(was.get(k)?.text ?? null, is.get(k)?.text ?? null).map((d, i) => <span key={i} className={`cd-d cd-d-${d.k === '+' ? 'add' : d.k === '-' ? 'del' : 'same'}`}>{d.k} <Visible text={d.line} />{'\n'}</span>)}</pre>
        </div>
      ))}
    </div>
  )
}
const NOTE = () => ({ missing: t("isn't there: not covered by the OK"), outside: t('is outside the checkout: not covered by the OK'), big: t('is over 64 KB: not shown, not covered by the OK'), binary: t("isn't a text file: not covered by the OK"), cd: t("runs after a cd Bridge AI can't follow: not covered by the OK") })
// The files a script names directly (./script/setup.sh), with their text: part of what's OK'd.
function Named({ list, opened, open }) {
  if (!list?.length) return null
  return list.map((f) => (
    <div key={`${f.script} ${f.at} ${f.file}`} className="cd-named">
      <span className="cd-action-name">{tn('It runs {file}', { file: <span className="mono"><Visible text={f.file} /></span> })}{f.at && f.at !== '.' ? <> {tn('in {folder}', { folder: <span className="mono"><Visible text={f.at} /></span> })}</> : null}{f.text == null ? ` ${NOTE()[f.note] || ''}` : t(', which says:')}</span>
      {f.text != null && <Cmd text={f.text} opened={opened.has(`f ${f.script} ${f.at} ${f.file}`)} onOpen={() => open(`f ${f.script} ${f.at} ${f.file}`)} />}
    </div>
  ))
}

// What the repository's Conductor settings would run, and the OK. info: the server's summary (files,
// problems, setup, actions, archive, named files, digest, ok, changed, before). at: { dir } or { pane },
// whose repository it is. titled: its own heading (not in a dialog that has one).
// What's shown is what's OK'd: the version shown when it opened, kept while it's open (a poll bringing
// another says so, and OK waits for a look at that one), every character visible, and each long script
// or file opened before OK can be pressed.
export function ConductorScripts({ info, at, onOk, open: startOpen = false, titled = true }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [open, setOpen] = useState(startOpen || !info?.ok)
  const [snap, setSnap] = useState(info)
  const [opened, setOpened] = useState(() => new Set())
  useEffect(() => { if (!info?.ok) setOpen(true) }, [info?.ok])
  useEffect(() => { if (info && !snap) setSnap(info) }, [info]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!info) return null
  const view = snap && snap.digest === info.digest ? info : snap || info
  const stale = !!snap && snap.digest !== info.digest
  const openOne = (k) => setOpened((o) => new Set([...o, k]))
  // Every long one, and whether each has been opened.
  const longs = view.scripts ? [
    ...(view.setup && isLong(view.setup) ? ['setup'] : []), ...(view.archive && isLong(view.archive) ? ['archive'] : []),
    ...(view.actions || []).filter((a) => isLong(a.command)).map((a) => `run ${a.id}`),
    ...(view.named || []).filter((f) => f.text != null && isLong(f.text)).map((f) => `f ${f.script} ${f.at} ${f.file}`),
  ] : []
  const unread = longs.filter((k) => !opened.has(k)).length
  const ok = async () => {
    setBusy(true); setErr(null)
    try { await api('/conductor/ok', { method: 'POST', body: { ...at, digest: view.digest } }); onOk?.() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const namedOf = (script) => (view.named || []).filter((f) => f.script === script)
  const files = view.files.join(', ')
  return (
    <div className={`cd-scripts ${view.ok ? 'is-ok' : ''}`} data-area="conductor-scripts">
      <div className="cd-scripts-head">
        <span className="cd-title">{titled ? <><b>{t("Conductor's setup")}</b> <span className="mono small muted">{files}</span></> : <span className="small muted">{tn('From {files}', { files: <span className="mono">{files}</span> })}</span>}</span>
        {view.scripts && view.ok && <span className="cd-okd"><Icon name="check" size={12} /> {t("OK'd")}</span>}
        {view.scripts && view.ok && <button type="button" className="link-btn small" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? t('Hide') : t('What runs')}</button>}
      </div>
      {stale && (
        <div className="cd-stale" role="alert">
          <Icon name="alert" size={12} /> <span>{t('They changed while you were looking: what was shown here is no longer what would run.')}</span>
          <button type="button" className="link-btn" onClick={() => { setSnap(info); setOpened(new Set()) }}>{t('Show what would run now')}</button>
        </div>
      )}
      {view.problems?.length > 0 && (
        <ul className="cd-problems">
          {view.problems.map((p, i) => <li key={i}><Icon name="alert" size={11} /> <span className="mono">{p.file}</span> {p.error}</li>)}
        </ul>
      )}
      {!view.scripts && <p className="small muted">{t('It sets no setup, run or archive scripts, so nothing of it runs here.')}</p>}
      {view.scripts && !view.ok && view.changed && view.before && <Changes before={view.before} now={view} />}
      {view.scripts && open && (
        <dl className="cd-list">
          {view.setup && <><dt>{t('Setup')} <i>{t('in each new worktree, before its agent starts')}</i></dt><dd><Cmd text={view.setup} opened={opened.has('setup')} onOpen={() => openOne('setup')} /><Named list={namedOf('setup')} opened={opened} open={openOne} /></dd></>}
          {view.actions?.length > 0 && <><dt>{t('Run')} <i>{t("from the agent's Preview tab")}</i></dt><dd>{view.actions.map((a) => <div key={a.id} className="cd-action"><span className="cd-action-name"><Visible text={a.name} />{a.default && view.actions.length > 1 ? <i> · {t('default')}</i> : null}{a.cwd ? <i> · <Visible text={a.cwd} /></i> : null}</span><Cmd text={a.command} opened={opened.has(`run ${a.id}`)} onOpen={() => openOne(`run ${a.id}`)} /><Named list={namedOf(`run:${a.id}`)} opened={opened} open={openOne} /></div>)}</dd></>}
          {view.archive && <><dt>{t('Archive')} <i>{t('when its worktree is removed, if its agent had Full Access')}</i></dt><dd><Cmd text={view.archive} opened={opened.has('archive')} onOpen={() => openOne('archive')} /><Named list={namedOf('archive')} opened={opened} open={openOne} /></dd></>}
          {view.runMode === 'nonconcurrent' && <><dt>{t('Run mode')}</dt><dd className="small">{t("Nonconcurrent: starting an action stops the repository's actions in other worktrees.")}</dd></>}
        </dl>
      )}
      {view.scripts && !view.ok && (
        <div className="cd-ask">
          <p className="small">
            {view.changed ? <b>{t("They've changed since you OK'd them. ")}</b> : null}
            {t("These come from the repository, so they're code. Your OK is for these command lines and the files they name directly, as shown: if any of them changes, you're asked again. What they run in turn (an npm script, a tool in node_modules) runs as it is in the worktree. They run as your own commands, with none of Bridge AI's keys, and each worktree gets ten ports of its own (CONDUCTOR_PORT and the nine after it) and the CONDUCTOR_* variables.")}
          </p>
          {view.canRun === false
            ? <p className="small cd-where">{view.why}</p>
            : view.canOk === false
            ? <p className="small cd-where">{WHERE_OK()}</p>
            : <div className="cd-ask-acts">
              <button type="button" className="btn small primary cd-ok-btn" onClick={ok} disabled={busy || stale || unread > 0 || !open}><Icon name="check" size={12} /> {busy ? t('OK…') : t('OK, run them')}</button>
              {unread > 0 && !stale && <span className="small muted">{unread === 1 ? t('Show the rest of the long one above first.') : t('Show the rest of the {n} long ones above first.', { n: unread })}</span>}
            </div>}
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
              ? <button type="button" className="btn small" onClick={() => call('stop', { id: `run:${action.id}` })} disabled={!!busy}><Icon name="stop" size={12} /> {t('Stop {name}', { name: visibleText(action.name) })}</button>
              : <button type="button" className="btn small primary" onClick={() => { call('run', { id: action.id }); setShow(`run:${action.id}`) }} disabled={!!busy} title={visibleText(action.command)}><Icon name="play" size={12} /> {actions.length > 1 || action.name !== 'Run' ? t('Run {name}', { name: visibleText(action.name) }) : t('Run')}</button>)}
            {actions.length > 1 && (
              <select className="cd-pick" value={action?.id || ''} onChange={(e) => setPick(e.target.value)} aria-label={t('Which action')}>
                {actions.map((a) => <option key={a.id} value={a.id}>{visibleText(a.name)}{runOf(a)?.status === 'running' ? ` · ${t('running')}` : ''}</option>)}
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
            {outputs.map((o) => <button key={o.key} type="button" className={`cd-tab ${o.key === shown.key ? 'on' : ''}`} onClick={() => setShow(o.key)}>{visibleText(o.name)} <span className={`cd-st cd-st-${o.r.status}`}>{STATUS()[o.r.status] || o.r.status}{o.r.status === 'failed' && o.r.code != null ? ` (${o.r.code})` : ''}</span></button>)}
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
        <button key={a.id} type="button" className="pv-start cd-start" onClick={() => go(a)} title={visibleText(a.command)} disabled={(c.runs || []).some((r) => r.id === `run:${a.id}` && r.status === 'running')}>
          <Icon name="play" size={12} /><span>{a.name === 'Run' ? t("Conductor's run script") : t("{name} (Conductor's)", { name: visibleText(a.name) })}</span><span className="muted small mono">{visibleText(a.command.split('\n')[0])}</span>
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
