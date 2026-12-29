import { useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from './agentMark.jsx'
import { api } from '../../api.js'
import { More } from './Advanced.jsx'
import { checkOwn, lineOf, NAME_MAX } from '../../../shared/ownagents.js'
import { t } from '../../i18n/index.js'
import './ownagents.css'
import { undoable } from '../../undoable.js'

// Settings › Agents & Models › Agents › Your Own Agents: any agent CLI by its name, the command that
// starts it, how its first message goes in and, if it can, how it picks up its last conversation
// (server/agents.js own, shared/ownagents.js). Each is checked as you type, the same way the server
// checks it as it's saved, and shown with how it starts. Once saved, each says whether it was found
// here and, when it wasn't, where Bridge AI looked. What its runtime can't use isn't offered: with
// herdr, agents aren't started again after a restart, so there's no resuming to say.
const HOWS = () => [['type', t('Typed in once it starts')], ['last', t('As its last argument')], ['flag', t('After a flag')]]
const EXAMPLE = 'Fix the login page'
const howSaid = (o) => (o.firstMessage === 'last' ? t('First message as its last argument') : o.firstMessage === 'flag' ? t('First message after {flag}', { flag: o.flag }) : t('First message typed in'))

function Form({ start, taken, herdr, win, onCancel, onSaved }) {
  const [f, setF] = useState(() => ({ name: start?.name || '', command: start?.command || '', firstMessage: start?.firstMessage || 'type', flag: start?.flag || '', resume: start?.resume || '' }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setError(null) }
  let def = null
  let problem = null
  try { def = checkOwn(f, { taken, kind: start?.kind || null, win }) } catch (e) { problem = e }
  const submit = async (e) => {
    e.preventDefault()
    if (problem || busy) return
    setBusy(true); setError(null)
    try {
      const r = await api(start ? `/agents/own/${encodeURIComponent(start.kind)}` : '/agents/own', { method: start ? 'PUT' : 'POST', body: f })
      onSaved(r)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  const bad = (field) => (problem?.field === field && (f[field] || field === 'flag') ? 'bad' : '')
  return (
    <form className="own-form" onSubmit={submit} autoComplete="off" aria-label={start ? t('Change {name}', { name: start.name }) : t('Add your own agent')}>
      <div className="own-fields">
        <label className="own-field">
          <span>{t('Name')}</span>
          <input className={bad('name')} value={f.name} onChange={set('name')} placeholder="Kiro" maxLength={NAME_MAX + 10} spellCheck={false} aria-label={t('Name')} autoFocus />
        </label>
        <label className="own-field">
          <span>{t('Command')}</span>
          <input className={`mono ${bad('command')}`} value={f.command} onChange={set('command')} placeholder="kiro-cli chat" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={t('Command')} />
        </label>
        <p className="own-field wide muted small">{t('The program and its arguments, as you\'d type them: its name on your PATH, or its full path. Bridge AI starts it itself, not through a shell, so no quotes, pipes or $.')}</p>
        <div className="own-field wide">
          <span>{t('Its first message')}</span>
          <div className="own-how">
            <div className="seg own-seg" role="radiogroup" aria-label={t('Its first message')}>
              {HOWS().map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={f.firstMessage === k} className={f.firstMessage === k ? 'on' : ''} onClick={() => { setF((x) => ({ ...x, firstMessage: k })); setError(null) }}>{label}</button>)}
            </div>
            {f.firstMessage === 'flag' && <input className={`mono own-flag ${bad('flag')}`} value={f.flag} onChange={set('flag')} placeholder="--prompt" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={t('The flag')} />}
          </div>
        </div>
        {!herdr && (
          <label className="own-field wide">
            <span>{t('Resume')} <small className="muted">{t('optional')}</small></span>
            <input className={`mono ${bad('resume')}`} value={f.resume} onChange={set('resume')} placeholder="--resume" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={t('Resume')} />
            <span className="muted small own-note">{t('What to add to its command to go on with its last conversation in that folder, used when Bridge AI starts it again after a restart or an update.')} <More>{t('Its own flag for that, as its documentation says: --resume, --continue or -c, say. Empty: it starts fresh there instead.')}</More></span>
          </label>
        )}
      </div>
      {def && (
        <div className="own-preview small" aria-label={t('How it starts')}>
          <span>{t('Starts as')}</span><code>{lineOf(def, { prompt: EXAMPLE })}</code>
          {def.firstMessage === 'type' && <span className="muted">{t('then your first message is typed in once it\'s ready')}</span>}
          {!herdr && def.resume && <><span>{t('Starts again as')}</span><code>{lineOf(def, { again: true })}</code></>}
        </div>
      )}
      {error && <p className="st-note bad own-error" role="alert"><Icon name="alert" size={13} /><span>{error}</span></p>}
      <div className="own-actions">
        {problem && (f.name || f.command) && <span className="muted small own-problem">{problem.message}</span>}
        <button type="button" className="btn small" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn small primary" disabled={!!problem || busy}>{busy ? t('Saving…') : start ? t('Save') : t('Add')}</button>
      </div>
    </form>
  )
}

// list: the catalog's own ones (agents.js catalog: own, installed, path, why). names: every agent's
// name here, built in or yours. problems: ones in your settings that couldn't be read, and why.
export default function OwnAgents({ list, names, problems = [], herdr, win, busy, onChanged, onStart }) {
  const [open, setOpen] = useState(null) // null, 'new', or the kind being changed
  const [msg, setMsg] = useState(null)
  const [removing, setRemoving] = useState(null)
  const saved = (r) => {
    const name = r.agent?.name || ''
    setMsg(r.found ? { ok: t('{name} is ready, found at {path}. Start it from New Agent.', { name, path: r.found }) } : { warn: t('{name} is saved, but it can\'t start yet: {why}.', { name, why: r.why }) })
    setOpen(null)
    onChanged()
  }
  const remove = async (a) => {
    setMsg(null)
    try { await undoable(() => api(`/agents/own/${encodeURIComponent(a.kind)}`, { method: 'DELETE' }), { text: t('Removed {name}.', { name: a.label }), back: t('{title} is back.', { title: a.label }), changed: () => { setRemoving(null); onChanged() } }) } catch (e) { setMsg({ error: e.message }) }
  }
  const editing = list.find((a) => a.kind === open)
  const takenFor = (kind) => names.filter((n) => n !== list.find((a) => a.kind === kind)?.label)
  return (
    <section className="st-sec own-sec" data-setting="own-agents">
      <div className="st-row between">
        <h4>{t('Your Own Agents')}</h4>
        {open === null && <button type="button" className="btn small" onClick={() => { setOpen('new'); setMsg(null) }}><Icon name="plus" size={12} /> {t('Add Your Own')}</button>}
      </div>
      <p className="muted small">{t('Any other agent CLI: its name, the command that starts it, how it takes its first message and how it resumes. It shows wherever your agents do, in its terminal.')}</p>
      {problems.map((p) => <p key={p} className="st-note warn"><Icon name="alert" size={13} /><span>{p}</span></p>)}
      {msg?.ok && <p className="st-note ok" role="status"><Icon name="check" size={13} /><span>{msg.ok}</span></p>}
      {msg?.warn && <p className="st-note warn" role="status"><Icon name="alert" size={13} /><span>{msg.warn}</span></p>}
      {msg?.error && <p className="st-note bad" role="alert"><Icon name="alert" size={13} /><span>{msg.error}</span></p>}
      {open === 'new' && <Form taken={names} herdr={herdr} win={win} onCancel={() => setOpen(null)} onSaved={saved} />}
      {list.length > 0 && (
        <ul className="st-agents">
          {list.map((a) => (open === a.kind && editing
            ? <li key={a.kind} className="own-editing"><Form start={{ ...a.own, kind: a.kind }} taken={takenFor(a.kind)} herdr={herdr} win={win} onCancel={() => setOpen(null)} onSaved={saved} /></li>
            : (
              <li key={a.kind} className={`st-agent-row own-row ${a.installed ? '' : 'off'}`} data-setting={`agent-${a.kind}`} data-own={a.kind}>
                <AgentMark kind={a.kind} label={a.label} size={34} />
                <div className="st-agent-text">
                  <b>{a.label}</b>
                  <span className={`st-chip ${a.installed ? 'good' : 'warn'}`}>{a.installed ? t('Found') : t('Not found')}</span>
                  <code className="st-cmd" title={a.path || undefined}>{a.own.command}</code>
                  <span className="muted small own-how-said">{[howSaid(a.own), !herdr && (a.own.resume ? t('resumes with {words}', { words: a.own.resume }) : t('starts fresh after a restart'))].filter(Boolean).join(' · ')}</span>
                  {!a.installed && a.why && <span className="own-why small">{a.why}</span>}
                </div>
                <div className="st-agent-acts">
                  {removing === a.kind ? (
                    <>
                      <button type="button" className="btn small danger-btn" onClick={() => remove(a)}>{t('Remove {name}', { name: a.label })}</button>
                      <button type="button" className="btn small" onClick={() => setRemoving(null)}>{t('Keep')}</button>
                    </>
                  ) : (
                    <>
                      {a.installed && <button type="button" className="btn" disabled={busy === a.kind} onClick={() => onStart(a)}>{t('New chat')}</button>}
                      <button type="button" className="ghost-btn" onClick={() => { setOpen(a.kind); setMsg(null) }} aria-label={t('Change {name}', { name: a.label })}><Icon name="edit" size={12} /> {t('Change')}</button>
                      <button type="button" className="ghost-btn" onClick={() => setRemoving(a.kind)} aria-label={t('Remove {name}', { name: a.label })}><Icon name="trash" size={12} /></button>
                    </>
                  )}
                </div>
              </li>
            )))}
        </ul>
      )}
    </section>
  )
}
