import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon, { StatusDot } from './Icon.jsx'
import { api, usePoll, fmtRelative, viaRelay, machineId } from '../api.js'
import { usePersisted, NextStep } from './layout.jsx'
import { InstallFix } from './PermissionFix.jsx'
import { PrDialog } from '../lazy.jsx'
import { wantedNow, shown } from '../issuesLink.js'
import { t, tn, tx } from '../i18n/index.js'
import './issues.css'

// Issues (server/issues.js): the GitHub issues of the repos your agents work in, assigned to you or
// picked by you, beside your agents; an agent started on one in one press, on a branch named for it;
// the pull requests your agents made, with their checks and reviews; Fix the checks, review comments
// back to the agent, a reply on GitHub, and Merge, each from the computer or the phone. What goes
// out under your name (a merge, a reply) asks first, saying exactly what will happen.

const enc = encodeURIComponent
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${enc(v)}`).join('&')
const METHOD = { squash: tx('Squash and merge'), merge: tx('Create a merge commit'), rebase: tx('Rebase and merge') }
const REVIEW = { APPROVED: tx('Approved'), CHANGES_REQUESTED: tx('Changes requested'), REVIEW_REQUIRED: tx('Review required') }
const when = (iso) => (iso ? (Date.now() - Date.parse(iso) < 60000 ? t('just now') : fmtRelative(iso)) : '')
const took = (s) => (s == null ? '' : s < 60 ? t('{n} s', { n: s }) : t('{n} m', { n: Math.round(s / 60) }))
const issueKey = (i) => `issue:${i.key}`
const prKey = (p) => `pr:${p.key}`
// Where merging and replying are done, when it isn't here: on the computer itself (in its app) or
// on a phone paired with it; another computer's window and a browser tab only look.
const WHERE_TO_ACT = () => (machineId ? t('Merging and replying on GitHub are done on that computer, in its Bridge AI app, or on a phone paired with it.') : t('Merging and replying on GitHub are done in the Bridge AI app on this computer, or on a phone paired with it: not from a browser tab.'))

function Labels({ list }) {
  if (!list?.length) return null
  return list.slice(0, 4).map((l) => <span key={l.name} className="is-label" style={l.color ? { '--lc': `#${l.color}` } : undefined}>{l.name}</span>)
}

function checksLine(c) {
  const total = c ? c.pass + c.fail + c.pending + (c.skip || 0) : 0
  if (!total) return null
  if (c.fail) return { cls: 'bad', text: t('{n} of {total} checks failing', { n: c.fail, total }) }
  if (c.pending) return { cls: 'wait', text: t('{n} of {total} checks running', { n: c.pending, total }) }
  return { cls: 'ok', text: total === 1 ? t('Check passed') : t('{n} checks passed', { n: total }) }
}

// The agent kinds to hand an issue to, the last one you picked first.
function useKinds() {
  const [kinds, setKinds] = useState(null)
  const [last, setLast] = usePersisted('cc-issues-kind', null)
  useEffect(() => { api('/agent-kinds').then((k) => setKinds((k || []).filter((x) => x.kind !== 'chat'))).catch(() => setKinds([])) }, [])
  const pick = kinds?.find((k) => k.kind === last) || kinds?.find((k) => k.kind === 'claude') || kinds?.[0] || null
  return { kinds, pick, setLast }
}

// One press does it; ▾ beside it for the other ways (items: [{ key, label, icon, run }]).
function SplitButton({ icon, label, title, busy, onPress, items = [], more, primary = true, err }) {
  const [menu, setMenu] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!menu) return
    const down = (e) => { if (!ref.current?.contains(e.target)) setMenu(false) }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [menu])
  const cls = `btn small ${primary ? 'primary' : ''}`
  return (
    <span className="is-hand" ref={ref}>
      <span className="is-split">
        <button type="button" className={cls} disabled={busy} onClick={onPress} title={title}><Icon name={icon} size={12} /> {label}</button>
        {items.length > 0 && <button type="button" className={`${cls} is-caret`} disabled={busy} onClick={() => setMenu(!menu)} aria-label={more} aria-expanded={menu}><Icon name="down" size={11} /></button>}
      </span>
      {menu && (
        <span className="menu right is-menu" role="menu">
          {items.map((it) => <button key={it.key} type="button" role="menuitem" className="menu-item" onClick={() => { setMenu(false); it.run() }}><Icon name={it.icon || 'bot'} size={13} /> {it.label}</button>)}
        </span>
      )}
      {err && <span className="error-text small is-err" role="alert">{err}</span>}
    </span>
  )
}

// Hand to <agent>, and ▾ for another: one press starts it.
function HandTo({ issue, kinds, onStarted }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async (kind) => {
    setBusy(true); setErr(null)
    try { kinds.setLast(kind); onStarted(await api('/issues/start', { method: 'POST', body: { repo: issue.repo, number: issue.number, kind } })) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  if (!kinds.kinds) return null
  if (!kinds.pick) return <span className="muted small">{t('Install an agent to hand this to it.')}</span>
  return (
    <SplitButton icon="bot" busy={busy} err={err} onPress={() => go(kinds.pick.kind)} label={busy ? t('Starting…') : t('Hand to {agent}', { agent: kinds.pick.label })}
      title={t('Start {agent} on this issue, on a branch named for it, with its text, comments and labels as its task', { agent: kinds.pick.label })}
      more={t('Hand to another agent')} items={kinds.kinds.length > 1 ? kinds.kinds.map((k) => ({ key: k.kind, label: k.label, run: () => go(k.kind) })) : []} />
  )
}

// What's done with an issue: the agent on it, and its pull request.
function WorkLine({ w, onOpenAgent }) {
  if (!w) return null
  return (
    <span className="is-work">
      {w.live ? <StatusDot status={w.status} size={7} /> : <Icon name="bot" size={11} />}
      <span>{w.live ? w.kindLabel : t('{agent}, closed', { agent: w.kindLabel })}</span>
      {w.pr && <span className={`is-pr-tag s-${String(w.pr.state).toLowerCase()}`}>{w.pr.state === 'MERGED' ? t('PR #{n} merged', { n: w.pr.number }) : t('PR #{n}', { n: w.pr.number })}</span>}
      {w.live && onOpenAgent && <button type="button" className="link-btn" onClick={(e) => { e.stopPropagation(); onOpenAgent(w.paneId) }}>{t('Open')}</button>}
    </span>
  )
}

// ---------- A pull request ----------
function Check({ c }) {
  return (
    <li className={`is-check s-${c.state}`}>
      <span className="is-ck" aria-hidden="true">{c.state === 'pass' ? <Icon name="check" size={11} /> : c.state === 'fail' ? <Icon name="x" size={11} /> : c.state === 'skip' ? <Icon name="minus" size={11} /> : <Icon name="refresh" size={11} className="spin" />}</span>
      <span className="is-ck-name">{c.name}{c.workflow && <span className="muted"> · {c.workflow}</span>}</span>
      <span className="muted small">{c.state === 'pending' ? t('running') : c.state === 'skip' ? t('skipped') : took(c.took)}</span>
      {c.url && <a className="ghost-btn is-ck-link" href={c.url} target="_blank" rel="noreferrer" aria-label={t('Open {name} on GitHub', { name: c.name })}><Icon name="external" size={11} /></a>}
    </li>
  )
}

function Comment({ c }) {
  const where = c.kind === 'line' && c.path ? `${c.path}${c.line ? `:${c.line}` : ''}` : c.kind === 'review' ? (REVIEW[c.state] ? t(REVIEW[c.state]) : t('Review')) : null
  return (
    <li className={`is-comment ${c.sent ? 'sent' : ''}`}>
      <div className="is-c-head">
        <b>@{c.author || t('someone')}</b>
        {where && <span className="mono small">{where}</span>}
        {c.yours ? <span className="is-outside" title={t('Yours go to the agent only when you send them: one an agent posts as you looks the same')}>{t('yours')}</span>
          : !c.trusted && <span className="is-outside" title={t('No write access to this repository: it goes to the agent only when you send it')}>{c.bot ? t('bot') : t('outside')}</span>}
        <span className="muted small">{when(c.at)}</span>
        {c.sent && <span className="is-sent small"><Icon name="check" size={10} /> {t('Sent')}</span>}
      </div>
      <p className="is-c-body">{String(c.body).slice(0, 400)}{String(c.body).length > 400 ? '…' : ''}</p>
    </li>
  )
}

// Merge: what will happen, said in full, then your press. Never by itself.
// The pull request as it was when the confirm opened (shown): what's merged is that commit into that
// base, never what a later look found. live: as it is now; a new commit or another base since, and
// Merge waits for you to look again.
function MergeDialog({ pr: live, onClose, onDone }) {
  const [pr] = useState(live)
  const moved = live.head !== pr.head || live.base !== pr.base
  const ways = pr.mergeWith || { methods: ['merge'], default: 'merge' }
  const [method, setMethod] = usePersisted(`cc-merge-${pr.repo}`, ways.default)
  const how = ways.methods.includes(method) ? method : ways.default
  const [del, setDel] = useState(!ways.deletesBranch)
  const canTidy = !!pr.agent
  const [tidy, setTidy] = useState(canTidy)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const warn = [
    pr.checks.fail ? (pr.checks.fail === 1 ? t('1 check is failing.') : t('{n} checks are failing.', { n: pr.checks.fail })) : null,
    pr.checks.pending ? (pr.checks.pending === 1 ? t('1 check is still running.') : t('{n} checks are still running.', { n: pr.checks.pending })) : null,
    pr.review === 'CHANGES_REQUESTED' ? t('A reviewer asked for changes.') : null,
    pr.mergeable === 'CONFLICTING' ? t('It has conflicts with {base}.', { base: pr.base }) : null,
  ].filter(Boolean)
  const go = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    if (moved) return
    try { onDone(await api('/issues/pr/merge', { method: 'POST', body: { repo: pr.repo, number: pr.number, method: how, head: pr.head, base: pr.base, deleteBranch: !ways.deletesBranch && del, tidy: canTidy && tidy } })); onClose() } catch (x) { setErr(x.message); setBusy(false) }
  }
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <form className="modal is-dialog" onSubmit={go} role="dialog" aria-label={t('Merge pull request #{n}?', { n: pr.number })} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }}>
        <header className="modal-head"><Icon name="git-merge" size={15} /><h3>{t('Merge pull request #{n}?', { n: pr.number })}</h3></header>
        <p className="is-what">{tn('{how} {branch} into {base} in {repo}, on GitHub.', { how: <b>{t(METHOD[how])}</b>, branch: <span className="mono">{pr.branch}</span>, base: <span className="mono">{pr.base}</span>, repo: <b>{pr.slug}</b> })}</p>
        <p className="small muted">{tn('{title}, at commit {commit}', { title: pr.title, commit: <span className="mono is-sha">{String(pr.head || '').slice(0, 7)}</span> })}</p>
        <fieldset className="is-methods">
          <legend className="na-label">{t('How')}</legend>
          {ways.methods.map((m) => (
            <label key={m} className="is-method"><input type="radio" name="method" checked={how === m} onChange={() => setMethod(m)} /> <span>{t(METHOD[m])}</span></label>
          ))}
        </fieldset>
        {!ways.deletesBranch && <label className="is-opt small"><input type="checkbox" checked={del} onChange={(e) => setDel(e.target.checked)} /> <span>{tn('Then delete {branch} on GitHub', { branch: <span className="mono">{pr.branch}</span> })}</span></label>}
        {canTidy && <label className="is-opt small"><input type="checkbox" checked={tidy} onChange={(e) => setTidy(e.target.checked)} /> <span>{pr.agent.live ? t('Then close {agent} and tidy its worktree (its conversation is kept in History)', { agent: pr.agent.name }) : t('Then tidy its worktree')}</span></label>}
        {warn.length > 0 && <p className="small na-warn">{warn.join(' ')} {t('GitHub may turn it down.')}</p>}
        {moved && <p className="error-text small is-moved" role="alert">{live.base !== pr.base ? t('It goes into {base} now, not {was}. Close this and look again before you merge.', { base: live.base, was: pr.base }) : t('A new commit ({commit}) is on {branch} since you opened this. Close this and look again before you merge.', { commit: String(live.head || '').slice(0, 7), branch: pr.branch })}</p>}
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="modal-foot">
          <button type="button" className="btn small" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
          <button type="submit" className="btn small primary" disabled={busy || moved} autoFocus><Icon name="git-merge" size={12} /> {busy ? t('Merging…') : t('Merge into {base}', { base: pr.base })}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

// A reply on GitHub: the agent's answer, as you leave it, posted as one comment from you saying it's
// from the agent. Only on your press.
function ReplyDialog({ pr, onClose, onDone }) {
  const [d, setD] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => { api(`/issues/pr/reply?${q({ repo: pr.repo, number: pr.number })}`).then((x) => { setD(x); setText(x.text || '') }, (e) => setErr(e.message)) }, [pr.repo, pr.number])
  const go = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try { onDone(await api('/issues/pr/reply', { method: 'POST', body: { repo: pr.repo, number: pr.number, text } })); onClose() } catch (x) { setErr(x.message); setBusy(false) }
  }
  const who = d?.agent || pr.agent?.name || t('the agent')
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <form className="modal is-dialog" onSubmit={go} role="dialog" aria-label={t('Reply on GitHub')} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }}>
        <header className="modal-head"><Icon name="chat" size={15} /><h3>{t('Reply on GitHub')}</h3></header>
        <p className="is-what">{tn('One comment on {repo} #{n}, posted as you, with a line saying it\'s from {agent} in Bridge AI and which review comments it answers.', { repo: <b>{pr.slug}</b>, n: pr.number, agent: <b>{who}</b> })}</p>
        {d?.footer && <p className="small muted">{tn('It ends with: {line}', { line: <i>{d.footer}</i> })}</p>}
        <label className="na-field"><span className="na-label">{t('{agent}\'s answer', { agent: who })}</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={d && !d.text ? t('Nothing from the agent yet. Write the reply yourself, or wait for its answer.') : t('Loading…')} />
        </label>
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="modal-foot">
          <button type="button" className="btn small" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
          <button type="submit" className="btn small primary" disabled={busy || !text.trim()}>{busy ? t('Posting…') : t('Post on GitHub')}</button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

function PrCard({ prKey: key, summary, kinds, onOpenAgent, onChanged }) {
  const [repo, number] = [key.slice(0, key.lastIndexOf('#')), key.slice(key.lastIndexOf('#') + 1)]
  const merged = summary?.state === 'MERGED'
  const { data, error, refresh } = usePoll(merged ? null : `/issues/pr?${q({ repo, number })}`, 30000)
  // Merged: as the list has it now (what was looked up before is of the pull request still open).
  const pr = merged ? summary : data || summary
  const [dialog, setDialog] = useState(null) // 'merge' | 'reply'
  const [note, setNote] = useState(null)
  const [busy, setBusy] = useState(false)
  if (!pr) return error ? <p className="error-text small">{error}</p> : <div className="skeleton-rows pad"><div /><div /></div>
  const line = checksLine(pr.checks)
  const unsent = Array.isArray(pr.comments) ? pr.comments.filter((c) => !c.sent) : []
  const lastSent = pr.sent?.[pr.sent.length - 1]
  const done = () => { refresh?.(); onChanged?.() }
  const sendComments = async () => {
    setBusy(true); setNote(null)
    try { const r = await api('/issues/pr/comments', { method: 'POST', body: { repo: pr.repo, number: pr.number, ids: unsent.map((c) => c.id), to: pr.agent?.live ? 'agent' : 'new', kind: pr.agent?.kind || kinds.pick?.kind } }); setNote({ ok: true, text: r.n === 1 ? t('1 review comment went to {agent}.', { agent: r.to.name }) : t('{n} review comments went to {agent} as one message.', { n: r.n, agent: r.to.name }) }); done() } catch (e) { setNote({ text: e.message }) } finally { setBusy(false) }
  }
  // Fix the checks, in one press: the failing jobs' logs to the agent that made it (or, with none
  // running, a new one on its branch); ▾ for a new agent of another kind.
  const fixKind = pr.agent?.kind || kinds.pick?.kind
  const fixWith = async (to, kind) => {
    setBusy(true); setNote(null)
    try { const r = await api('/issues/pr/fix', { method: 'POST', body: { repo: pr.repo, number: pr.number, to, kind } }); setNote({ ok: true, text: r.to.queued ? t('The logs went to {agent}, to read once it\'s free.', { agent: r.to.name }) : t('The logs went to {agent}.', { agent: r.to.name }) }); done() } catch (e) { setNote({ text: e.message }) } finally { setBusy(false) }
  }
  const fixTo = pr.agent?.live ? pr.agent.name : t('a new {agent} on its branch', { agent: kinds.kinds?.find((k) => k.kind === fixKind)?.label || t('agent') })
  return (
    <section className="is-pr" aria-label={t('Pull request #{n}', { n: pr.number })}>
      <div className="is-pr-head">
        <Icon name={merged ? 'git-merge' : 'branch'} size={14} />
        <div className="is-pr-titles">
          <b>{t('PR #{n}', { n: pr.number })} · {pr.title}</b>
          <span className="muted small">{[pr.agent ? (pr.agent.live ? pr.agent.name : t('{agent}, closed', { agent: pr.agent.name })) : null, pr.branch, pr.files != null ? (pr.files === 1 ? t('1 file') : t('{n} files', { n: pr.files })) : null].filter(Boolean).join(' · ')}{pr.adds != null && <> · <span className="plus">+{pr.adds}</span> <span className="minus">−{pr.dels}</span></>}</span>
        </div>
        {pr.url && <a className="ghost-btn" href={pr.url} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('GitHub')}</a>}
      </div>
      {merged ? (
        <p className="is-notice ok">{pr.merged ? t('Merged {when} with {how}, from {where}.', { when: when(pr.merged.at), how: t(METHOD[pr.merged.method] || METHOD.merge).toLowerCase(), where: pr.merged.via === 'phone' ? t('a phone') : t('this computer') }) : t('Merged.')}</p>
      ) : (
        <>
          {pr.checks.list.length > 0 && (
            <div className="is-checks">
              <div className="is-row-between"><span className={`pr-checks ${line?.cls || ''}`}>{line?.text}</span>
                {pr.checks.fail > 0 && pr.mine !== false && (
                  <SplitButton icon="tool" busy={busy} label={t('Fix the checks')} onPress={() => fixWith(pr.agent?.live ? 'agent' : 'new', fixKind)}
                    title={t('Send the failing checks\' logs to {agent}', { agent: fixTo })} more={t('Fix the checks with a new agent')}
                    items={(kinds.kinds || []).map((k) => ({ key: k.kind, icon: 'bot', label: t('A new {agent} on its branch', { agent: k.label }), run: () => fixWith('new', k.kind) }))} />
                )}
              </div>
              <ul className="is-check-list">{pr.checks.list.map((c) => <Check key={`${c.name}-${c.workflow || ''}`} c={c} />)}</ul>
              {pr.checks.fail > 0 && !pr.fix && pr.mine !== false && <p className="small muted">{pr.checks.fail === 1 ? tn('Fix the checks sends the failing log to {agent}, which fixes it on {branch}, commits and pushes that branch. It never merges.', { agent: <b>{fixTo}</b>, branch: <span className="mono">{pr.branch}</span> }) : tn('Fix the checks sends the {n} failing logs to {agent}, which fixes them on {branch}, commits and pushes that branch. It never merges.', { n: pr.checks.fail, agent: <b>{fixTo}</b>, branch: <span className="mono">{pr.branch}</span> })}{pr.checks.pending ? ` ${t('It\'s told when the {n} still running finish.', { n: pr.checks.pending })}` : ''}</p>}
            </div>
          )}
          {!pr.checks.list.length && <p className="small muted">{t('No checks on it.')}</p>}
          {pr.fix && <p className="is-notice">{pr.fix.names.length === 1 ? t('The log of {name} went to {agent} {when}.', { name: pr.fix.names[0], agent: pr.fix.to || t('the agent'), when: when(pr.fix.at) }) : t('The logs of {n} checks went to {agent} {when}.', { n: pr.fix.names.length, agent: pr.fix.to || t('the agent'), when: when(pr.fix.at) })} {pr.fix.watching ? t('It\'s told when the {n} still running finish.', { n: pr.fix.watching }) : pr.fix.told ? t('It was told how the rest went.') : ''}</p>}
          {pr.review && <p className={`is-review r-${pr.review.toLowerCase()}`}><Icon name={pr.review === 'APPROVED' ? 'check' : 'users'} size={12} /> {t(REVIEW[pr.review] || pr.review)}</p>}
          {lastSent && <p className="is-notice">{lastSent.n === 1 ? t('1 review comment from {from} went to {agent} {when}.', { from: lastSent.from.map((x) => `@${x}`).join(', ') || t('a reviewer'), agent: lastSent.to || t('the agent'), when: when(lastSent.at) }) : t('{n} review comments from {from} went to {agent} as one message, {when}.', { n: lastSent.n, from: lastSent.from.map((x) => `@${x}`).join(', ') || t('reviewers'), agent: lastSent.to || t('the agent'), when: when(lastSent.at) })}
            {' '}{pr.canAct !== false && <button type="button" className="link-btn" onClick={() => setDialog('reply')}>{t('Reply on GitHub')}</button>}</p>}
          {Array.isArray(pr.comments) && pr.comments.length > 0 && (
            <details className="is-comments" open={unsent.length > 0}>
              <summary>{pr.comments.length === 1 ? t('1 review comment') : t('{n} review comments', { n: pr.comments.length })}{unsent.length > 0 && <span className="is-new">{t('{n} not sent', { n: unsent.length })}</span>}</summary>
              <ul>{pr.comments.map((c) => <Comment key={c.id} c={c} />)}</ul>
              {unsent.length > 0 && pr.mine !== false && <button type="button" className="btn small" disabled={busy} onClick={sendComments}><Icon name="send" size={12} /> {pr.agent?.live ? t('Send {n} to {agent}', { n: unsent.length, agent: pr.agent.name }) : t('Send {n} to a new agent', { n: unsent.length })}</button>}
            </details>
          )}
          {pr.comments?.error && <p className="small muted">{pr.comments.error}</p>}
          {pr.mine === false && <p className="is-notice">{t('This pull request isn\'t from your agents\' branches (another fork\'s, or one whose repository is gone), so nothing here goes to an agent, and it isn\'t merged from here.')}</p>}
          {pr.mine !== false && <div className="is-merge-row">
            {pr.agent?.live && onOpenAgent && <button type="button" className="btn small" onClick={() => onOpenAgent(pr.agent.paneId)}><Icon name="chat" size={12} /> {t('Open {agent}', { agent: pr.agent.name })}</button>}
            <span className="muted small is-merge-why">{pr.draft ? t('A draft: mark it ready on GitHub to merge it.') : pr.checks.fail ? t('After the checks pass') : pr.checks.pending ? t('Checks still running') : pr.review === 'CHANGES_REQUESTED' ? t('Changes were asked for') : pr.mergeable === 'CONFLICTING' ? t('It has conflicts') : t('Ready to merge')}</span>
            {data && data.canAct === false ? null : <button type="button" className={`btn small ${!pr.draft && !pr.checks.fail && !pr.checks.pending && pr.review !== 'CHANGES_REQUESTED' && pr.mergeable !== 'CONFLICTING' ? 'primary' : ''}`} disabled={pr.draft || !pr.head || !data} onClick={() => setDialog('merge')}><Icon name="git-merge" size={12} /> {t('Merge')}</button>}
          </div>}
          {data && data.canAct === false && pr.mine !== false && <p className="small muted is-where">{WHERE_TO_ACT()}</p>}
        </>
      )}
      {note && <p className={`small ${note.ok ? 'ok-text' : 'error-text'}`} role="status">{note.text}</p>}
      {dialog === 'merge' && <MergeDialog pr={pr} onClose={() => setDialog(null)} onDone={(r) => { setNote({ ok: true, text: mergedNote(r) }); done() }} />}
      {dialog === 'reply' && <ReplyDialog pr={pr} onClose={() => setDialog(null)} onDone={() => { setNote({ ok: true, text: t('Posted on GitHub.') }); done() }} />}
    </section>
  )
}
// What became of the agent and its worktree after a merge, in one sentence.
function mergedNote(r) {
  const w = r.tidied?.worktrees?.[0]
  const tree = !w ? '' : w.removed ? t(' Its worktree was removed; the branch {branch} stays.', { branch: w.branch }) : w.kept ? t(' Its worktree was kept: {why}.', { why: w.kept }) : ''
  return `${r.tidied?.closed ? t('Merged, and its agent closed.') : t('Merged.')}${tree}${r.tidied?.error ? ` ${r.tidied.error}` : ''}`
}

// ---------- Pick an issue ----------
function PickDialog({ repos, kinds, onClose, onChanged, onStarted }) {
  const [repo, setRepo] = useState(repos[0]?.key || '')
  const [words, setWords] = useState('')
  const [list, setList] = useState(null)
  const [err, setErr] = useState(null)
  const look = useCallback(() => {
    if (!repo) return
    setErr(null)
    api(`/issues/browse?${q({ repo, q: words })}`).then((r) => setList(r.issues), (e) => { setErr(e.message); setList([]) })
  }, [repo, words])
  useEffect(() => { const id = setTimeout(look, words ? 300 : 0); return () => clearTimeout(id) }, [look, words])
  const pick = async (i, on) => {
    try { await api('/issues/pick', { method: 'POST', body: { repo: i.repo, number: i.number, on } }); setList((l) => l.map((x) => (x.key === i.key ? { ...x, picked: on } : x))); onChanged() } catch (e) { setErr(e.message) }
  }
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal is-dialog is-pick" role="dialog" aria-label={t('Pick an issue')} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
        <header className="modal-head"><Icon name="issue" size={15} /><h3>{t('Pick an issue')}</h3><button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button></header>
        <div className="is-pick-bar">
          {repos.length > 1 && <select className="st-input" value={repo} onChange={(e) => { setRepo(e.target.value); setList(null) }} aria-label={t('Repository')}>{repos.map((r) => <option key={r.key} value={r.key}>{r.slug}</option>)}</select>}
          <input className="st-input" type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={t('Find an open issue, or its number')} aria-label={t('Find an open issue, or its number')} autoFocus />
        </div>
        {err && <p className="error-text small" role="alert">{err}</p>}
        {!list && !err && <div className="skeleton-rows"><div /><div /></div>}
        {list && !list.length && !err && <p className="muted small">{words ? t('No open issue matches.') : t('No open issues in {repo}.', { repo: repos.find((r) => r.key === repo)?.slug || '' })}</p>}
        <ul className="is-pick-list">
          {(list || []).map((i) => (
            <li key={i.key} className="is-pick-row">
              <span className="is-title"><span className="muted">#{i.number}</span> {i.title}</span>
              <span className="is-pick-acts">
                <button type="button" className={`ghost-btn ${i.picked ? 'on' : ''}`} aria-pressed={!!i.picked} onClick={() => pick(i, !i.picked)}><Icon name="pin" size={12} /> {i.picked ? t('Picked') : t('Pick')}</button>
                <HandTo issue={i} kinds={kinds} onStarted={(r) => { onStarted(r); onClose() }} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  )
}

// ---------- The view ----------
// phone: one column, a row opens its details with a way back. onOpenAgent(paneId): an agent's tab.
export default function Issues({ phone = false, onOpenAgent = null }) {
  const list = usePoll('/issues', 60000)
  const prs = usePoll('/issues/prs', 30000)
  const kinds = useKinds()
  const [repo, setRepo] = usePersisted('cc-issues-repo', 'all')
  const [sel, setSel] = useState(() => wantedNow())
  useEffect(() => { if (sel) shown(sel) }, [sel])
  const [picking, setPicking] = useState(false)
  const [prFor, setPrFor] = useState(null) // the agent whose pull request is being opened
  const [note, setNote] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => {
    const on = (e) => { if (e.detail?.key) setSel(e.detail.key) }
    window.addEventListener('bridge-issues-show', on)
    return () => window.removeEventListener('bridge-issues-show', on)
  }, [])
  const d = list.data
  const reload = () => { list.refresh('?refresh=1'); prs.refresh('?refresh=1') }
  const again = async () => { setRefreshing(true); await Promise.all([list.refresh('?refresh=1'), prs.refresh('?refresh=1')]); setRefreshing(false) }
  const repos = d?.repos || []
  const shownRepo = repo !== 'all' && repos.some((r) => r.key === repo) ? repo : 'all'
  const issues = (d?.issues || []).filter((i) => shownRepo === 'all' || i.repo === shownRepo)
  const prList = (prs.data?.prs || []).filter((p) => shownRepo === 'all' || p.repo === shownRepo)
  const issuePrs = new Set(issues.map((i) => i.work?.pr?.key).filter(Boolean))
  const loose = prList.filter((p) => !issuePrs.has(p.key))
  const selIssue = sel?.startsWith('issue:') ? issues.find((i) => issueKey(i) === sel) : null
  const selPr = sel?.startsWith('pr:') ? sel.slice(3) : selIssue?.work?.pr?.key || null
  const prSummary = selPr ? (prs.data?.prs || []).find((p) => p.key === selPr) : null
  const started = (r) => { setNote({ ok: true, text: t('{name} is on it, on {branch}.', { name: r.name, branch: r.branch }) }); reload() }
  const many = repos.length > 1

  const fix = !d ? null : !d.gh ? 'gh' : d.signIn ? 'gh-login' : null
  const head = (
    <header className="is-head">
      <div className="is-titles">
        <h2><Icon name="issue" size={16} /> {t('Issues')}</h2>
        {d && <p className="muted">{d.gh && !d.signIn ? (issues.length === 1 ? t('1 issue, assigned to you or picked') : t('{n} issues, assigned to you or picked', { n: issues.length })) : t('From GitHub, beside your agents')}</p>}
      </div>
      {many && <select className="st-input is-repo" value={shownRepo} onChange={(e) => setRepo(e.target.value)} aria-label={t('Repository')}><option value="all">{t('All repositories')}</option>{repos.map((r) => <option key={r.key} value={r.key}>{r.slug}</option>)}</select>}
      {d?.gh && !d.signIn && repos.length > 0 && <button type="button" className="btn small" onClick={() => setPicking(true)} aria-label={t('Pick an issue')}><Icon name="plus" size={12} /> {phone ? t('Pick') : t('Pick an issue')}</button>}
      <button type="button" className="win-btn" onClick={again} disabled={refreshing} aria-label={t('Look again')} title={t('Look again on GitHub')}><Icon name="refresh" size={14} className={refreshing ? 'spin' : ''} /></button>
    </header>
  )

  const fixCard = fix === 'gh' ? (
    <div className="is-fix"><InstallFix what="gh" label={t('Install GitHub CLI')} onCheck={reload}><p>{t('Issues and pull requests come from GitHub through its gh tool, which isn\'t installed on this computer.')} {viaRelay ? null : t('Install it, then sign in. Nothing else to set up.')}</p></InstallFix></div>
  ) : fix === 'gh-login' ? (
    <div className="is-fix"><InstallFix what="gh-login" label={t('Sign in to GitHub')} icon="users" onCheck={reload}><p>{t('gh isn\'t signed in to GitHub yet, so issues and pull requests can\'t be listed.')}</p></InstallFix></div>
  ) : null

  const empty = d && !fix && !repos.length && !d.elsewhere?.length ? (
    <NextStep className="is-empty" icon="issue" title={d.git === false ? t('Git is not installed yet') : t('No GitHub repositories yet')}
      actions={d.git !== false && onOpenAgent && <button type="button" className="btn small primary" onClick={() => onOpenAgent('view:new')}><Icon name="edit" size={12} /> {t('Start an agent')}</button>}>
      {d.git === false ? t('Issues needs git, which isn\'t on this computer yet.') : t('Issues lists the GitHub issues of the repos your agents work in and of your projects: start an agent in one, or add it as a project.')}
    </NextStep>
  ) : null

  const rowFor = (i) => (
    <li key={i.key}>
      <div className={`is-row ${sel === issueKey(i) ? 'on' : ''} ${i.state !== 'OPEN' ? 'closed' : ''}`}>
        <button type="button" className="is-row-main" onClick={() => setSel(issueKey(i))}>
          <span className="is-title"><span className="muted">#{i.number}</span> {i.title}</span>
          <span className="is-meta">
            {i.state !== 'OPEN' && <span className="is-state">{t('Closed')}</span>}
            <Labels list={i.labels} />
            {many && shownRepo === 'all' && <span className="muted small">{i.slug}</span>}
            {i.picked && !i.assigned && <span className="muted small"><Icon name="pin" size={10} /> {t('Picked')}</span>}
          </span>
        </button>
        <span className="is-row-side">{i.work ? <WorkLine w={i.work} onOpenAgent={onOpenAgent} /> : i.state === 'OPEN' && <HandTo issue={i} kinds={kinds} onStarted={started} />}</span>
      </div>
    </li>
  )
  const prRow = (p) => (
    <li key={p.key}>
      <div className={`is-row ${sel === prKey(p) ? 'on' : ''}`}>
        <button type="button" className="is-row-main" onClick={() => setSel(prKey(p))}>
          <span className="is-title"><span className="muted">{t('PR #{n}', { n: p.number })}</span> {p.title}</span>
          <span className="is-meta">
            {p.agent && <span className="is-work">{p.agent.live ? <StatusDot status={p.agent.status} size={7} /> : <Icon name="bot" size={11} />} {p.agent.kindLabel || p.agent.name}</span>}
            {p.state === 'MERGED' ? <span className="pr-checks ok">{t('Merged')}</span> : checksLine(p.checks) && <span className={`pr-checks ${checksLine(p.checks).cls}`}>{checksLine(p.checks).text}</span>}
            {many && shownRepo === 'all' && <span className="muted small">{p.slug}</span>}
          </span>
        </button>
      </div>
    </li>
  )

  const listPane = (
    <div className="is-list">
      {list.error && !d && <p className="error-text small">{list.error}</p>}
      {!d && !list.error && <div className="skeleton-rows pad"><div /><div /><div /></div>}
      {fixCard}
      {empty}
      {d?.repos?.filter((r) => r.error && !r.signIn).map((r) => <p key={r.key} className="small muted is-repo-err">{t('{repo}: {why}', { repo: r.slug, why: r.error })}</p>)}
      {d?.elsewhere?.length > 0 && <p className="small muted is-repo-err">{d.elsewhere.length === 1 ? t('{repo} is on GitLab: Issues lists GitHub\'s issues for now.', { repo: d.elsewhere[0].slug }) : t('{repos} are on GitLab: Issues lists GitHub\'s issues for now.', { repos: d.elsewhere.map((r) => r.slug).join(', ') })}</p>}
      {note && <p className={`small ${note.ok ? 'ok-text' : 'error-text'} is-note`} role="status">{note.text}</p>}
      {d?.gh && !d.signIn && repos.length > 0 && (
        <>
          <h3 className="is-sec">{t('Issues')}</h3>
          {issues.length ? <ul className="is-rows">{issues.map(rowFor)}</ul> : (
            <NextStep inline className="is-none" icon="issue" title={t('None assigned to you.')}
              actions={<button type="button" className="btn small" onClick={() => setPicking(true)}><Icon name="plus" size={12} /> {t('Pick an issue')}</button>}>
              {t('Pick one to work on, and it stays here.')}
            </NextStep>
          )}
          {loose.length > 0 && <><h3 className="is-sec">{t('Pull Requests')}</h3><ul className="is-rows">{loose.map(prRow)}</ul></>}
          {prs.data?.error && !prs.data.signIn && <p className="small muted">{prs.data.error}</p>}
          <label className="is-auto small" title={d.canAct === false ? t('Changed in the Bridge AI app on the computer, or on a phone paired with it') : undefined}>
            <input type="checkbox" checked={d.autoComments !== false} disabled={d.canAct === false} onChange={(e) => api('/issues/settings', { method: 'POST', body: { autoComments: e.target.checked } }).then(() => list.refresh(), (x) => setNote({ text: x.message }))} />
            <span>{t('Review comments from people with write access go to the agent by themselves, at most one message every ten minutes. Yours and anyone else\'s wait for Send.')}</span>
          </label>
        </>
      )}
    </div>
  )

  const detail = selIssue || selPr ? (
    <div className="is-detail">
      {phone && <button type="button" className="ghost-btn m-view-back" onClick={() => setSel(null)}><Icon name="back" size={14} /> {t('Issues')}</button>}
      {selIssue && (
        <section className="is-issue">
          <h3 className="is-issue-title"><span className="muted">#{selIssue.number}</span> {selIssue.title}</h3>
          <p className="is-meta"><Labels list={selIssue.labels} /><span className="muted small">{[selIssue.slug, selIssue.author ? t('opened by @{who}', { who: selIssue.author }) : null, selIssue.updatedAt ? t('updated {when}', { when: when(selIssue.updatedAt) }) : null].filter(Boolean).join(' · ')}</span></p>
          <div className="is-issue-acts">
            {!selIssue.work && selIssue.state === 'OPEN' && <HandTo issue={selIssue} kinds={kinds} onStarted={started} />}
            {selIssue.work && <WorkLine w={selIssue.work} onOpenAgent={onOpenAgent} />}
            {selIssue.work?.live && !selIssue.work.pr && <button type="button" className="btn small" onClick={() => setPrFor(selIssue.work)}><Icon name="branch" size={12} /> {t('Open a pull request')}</button>}
            <a className="ghost-btn" href={selIssue.url} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('GitHub')}</a>
            {selIssue.picked && <button type="button" className="ghost-btn" onClick={() => api('/issues/pick', { method: 'POST', body: { repo: selIssue.repo, number: selIssue.number, on: false } }).then(() => { setSel(null); reload() }, (e) => setNote({ text: e.message }))}>{t('Take off the list')}</button>}
          </div>
          {selIssue.work && !selIssue.work.live && !selIssue.work.pr && <p className="small muted">{t('Its agent was closed before a pull request was opened. Resume it from History to carry on, or hand the issue to another agent.')}</p>}
        </section>
      )}
      {selPr && <PrCard key={selPr} prKey={selPr} summary={prSummary} kinds={kinds} onOpenAgent={onOpenAgent} onChanged={reload} />}
    </div>
  ) : !phone ? <div className="is-detail is-detail-empty"><p className="muted">{t('Pick an issue or a pull request to see it here.')}</p></div> : null

  return (
    <div className={`issues ${phone ? 'phone' : ''}`}>
      {(!phone || !detail) && head}
      {phone ? (detail || listPane) : <div className="is-split-view">{listPane}{detail}</div>}
      {picking && <PickDialog repos={repos.filter((r) => !r.off)} kinds={kinds} onClose={() => setPicking(false)} onChanged={() => list.refresh('?refresh=1')} onStarted={started} />}
      {prFor && <PrDialog pane={prFor.paneId} branch={prFor.branch} uncommitted={0} onClose={() => setPrFor(null)} onDone={(r) => { setNote({ ok: true, text: r.number ? t('Opened pull request #{n}', { n: r.number }) : t('Opened the pull request') }); reload() }} />}
    </div>
  )
}
