import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { api, usePoll } from '../api.js'
import { usePersisted } from './layout.jsx'
import { t, tx } from '../i18n/index.js'

// What the agent has going on in the background, live, in a tray that sits on the message box at
// the same width: its subagents, the shells it left running and its monitors, one row each with
// what it's doing now. Open a row for more: a subagent's steps, brief and report; a shell's
// command and latest output; a monitor's latest news.
const LABEL = { waiting: tx('Needs approval'), running: tx('Running'), done: tx('Done'), failed: tx('Failed'), killed: tx('Stopped'), stopped: tx('Stopped'), ended: tx('Ended') }
const label = (s) => (LABEL[s] ? t(LABEL[s]) : s)
const KIND = { agent: [tx('{n} subagent'), tx('{n} subagents')], shell: [tx('{n} shell'), tx('{n} shells')], monitor: [tx('{n} monitor'), tx('{n} monitors')] }
const ICON = { agent: 'layers', shell: 'terminal', monitor: 'eye' }
const since = (iso) => {
  if (!iso) return ''
  const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
const ago = (iso) => { const time = since(iso); return !time || /^\d+s$/.test(time) ? t('just now') : t('{time} ago', { time }) }
const lastLine = (s) => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || ''
const exitCode = (summary) => /exit code (\d+)/.exec(summary || '')?.[1]
const counted = (n, kind) => t(KIND[kind][n === 1 ? 0 : 1], { n })
const listed = (parts) => (parts.length < 2 ? parts.join('') : t('{list} and {last}', { list: parts.slice(0, -1).join(', '), last: parts.at(-1) }))
const tally = (rows) => listed(['agent', 'shell', 'monitor'].map((k) => [rows.filter((r) => r.kind === k).length, k]).filter(([n]) => n).map(([n, k]) => counted(n, k)))

// What a row says it's doing now: { tool, text, code }
function doing(it) {
  if (it.kind === 'shell') { const l = lastLine((it.output || []).join('\n')); return { text: l || t('No output yet'), code: !!l } }
  if (it.kind === 'monitor') return { text: lastLine(it.event) || t('Watching, nothing yet') }
  if (it.fromScreen) return { tool: it.type, text: it.description }
  const last = it.steps.at(-1)
  if (!last) return { text: t('Starting…') }
  return last.kind === 'tool' ? { tool: last.tool, text: last.hint, code: true } : { text: last.text.split('\n')[0] }
}
function finished(it) {
  const code = exitCode(it.summary)
  if (it.crossProvider) {
    const q = it.quality
    const bits = [label(it.status)]
    if (it.applied === 'applied') bits.push(t('Applied'))
    else if (it.applied === 'discarded') bits.push(t('Discarded'))
    else if (q?.verifyOk === true && q.verifyCommand) bits.push(t('Verified'))
    else if (q?.verifyOk === false) bits.push(t('Check failed'))
    if (q?.filesChanged?.length) bits.push(t('{n} files (+{ins} -{del})', { n: q.filesChanged.length, ins: q.insertions || 0, del: q.deletions || 0 }))
    return bits.join(' · ')
  }
  if (it.kind === 'agent') return `${label(it.status)} · ${t('{n} steps', { n: it.tools })}`
  return `${label(it.status)}${code != null ? ` · ${t('exit code {code}', { code })}` : ''}`
}

// Output, kept scrolled to its newest line unless you've scrolled up to read.
function Out({ text }) {
  const ref = useRef(null)
  const pinned = useRef(true)
  useLayoutEffect(() => { const e = ref.current; if (e && pinned.current) e.scrollTop = e.scrollHeight }, [text])
  return <pre className="sa-out" ref={ref} onScroll={(ev) => { const e = ev.currentTarget; pinned.current = e.scrollHeight - e.scrollTop - e.clientHeight < 8 }}>{text}</pre>
}

function Step({ s }) {
  return s.kind === 'tool'
    ? <li className="sa-step"><span className="sa-tool">{s.tool}</span><span className="sa-hint">{s.hint}</span><time>{ago(s.ts)}</time></li>
    : <li className="sa-step say"><span className="sa-say">{s.text}</span><time>{ago(s.ts)}</time></li>
}

function Detail({ it, Rich, paneId, onRefresh, onNote }) {
  const [actBusy, setActBusy] = useState(null)
  const runAct = async (endpoint, body, msg) => {
    setActBusy(endpoint)
    try {
      const r = await api(`/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/${endpoint}`, { method: 'POST', body })
      onNote?.(r?.message || msg)
      onRefresh?.()
    } catch (e) {
      onNote?.(e.message)
    } finally {
      setActBusy(null)
    }
  }
  if (it.fromScreen) {
    return <div className="sa-detail"><p className="sa-note">{t("Only its terminal shows this one; its steps aren't in the agent's logs. Open the terminal view to follow it.")}</p></div>
  }
  if (it.kind !== 'agent') {
    return (
      <div className="sa-detail">
        {it.by && <p className="sa-note">{t('Started by its subagent “{name}”.', { name: it.by })}</p>}
        {it.summary && it.status !== 'running' && <p className="sa-note">{it.summary}</p>}
        {it.kind === 'shell' && (
          <section>
            <h5>{it.status === 'running' ? t('Latest output') : t('Last output')}</h5>
            {it.output?.length ? <Out text={it.output.join('\n')} /> : <p className="sa-note">{t('Nothing yet.')}</p>}
          </section>
        )}
        {it.kind === 'monitor' && (
          <section>
            <h5>{t('Latest news')}</h5>
            {it.event ? <Out text={it.event} /> : <p className="sa-note">{t('Nothing yet.')}</p>}
          </section>
        )}
        {it.command && (
          <details className="sa-brief">
            <summary>{t('The command')}</summary>
            <pre className="sa-out">{it.command}</pre>
          </details>
        )}
      </div>
    )
  }
  const q = it.quality
  return (
    <div className="sa-detail">
      {it.crossProvider && (
        <div className="sa-xp-bar">
          <span className="sa-xp-pill">{it.type}</span>
          <span className="sa-xp-pill muted">{it.mode === 'worktree' ? t('Isolated branch') : t('Read-only')}</span>
          {it.status === 'running' && (
            <button type="button" className="btn small" disabled={!!actBusy} onClick={() => runAct('cancel', {}, t('Subagent stopped.'))}>
              <Icon name="stop" size={11} /> {t('Stop')}
            </button>
          )}
          {it.canApply && (
            <>
              <button type="button" className="btn small primary" disabled={!!actBusy} onClick={() => runAct('apply', { discard: false }, t('Applied subagent changes.'))}>
                <Icon name="check" size={11} /> {actBusy === 'apply' ? t('Applying…') : t('Apply changes')}
              </button>
              <button type="button" className="btn small" disabled={!!actBusy} onClick={() => runAct('apply', { discard: true }, t('Discarded subagent changes.'))}>
                {t('Discard')}
              </button>
            </>
          )}
        </div>
      )}
      {it.error && <p className="sa-note error-text">{it.error}</p>}
      {q && (q.filesChanged?.length > 0 || q.verifyCommand || q.warnings?.length > 0) && (
        <section className="sa-quality">
          <h5>
            {t('Quality check')}
            {q.verifyOk === true && q.verifyCommand && <span className="sa-qbadge ok">{t('Passed')}</span>}
            {q.verifyOk === false && <span className="sa-qbadge bad">{t('Failed')}</span>}
            {q.filesChanged?.length > 0 && <span className="sa-qstat">+{q.insertions || 0} -{q.deletions || 0} · {t('{n} files', { n: q.filesChanged.length })}</span>}
          </h5>
          {q.warnings?.map((w, i) => <p key={i} className="sa-note">{w}</p>)}
          {q.diffStat && <pre className="sa-out">{q.diffStat}</pre>}
          {q.verifyOutput && (
            <details className="sa-brief" open={q.verifyOk === false}>
              <summary>{t('Verification: {cmd}', { cmd: q.verifyCommand })}</summary>
              <pre className="sa-out">{q.verifyOutput}</pre>
            </details>
          )}
          {it.patchPreview && (
            <details className="sa-brief">
              <summary>{t('View diff preview')}</summary>
              <pre className="sa-out">{it.patchPreview}</pre>
            </details>
          )}
        </section>
      )}
      {it.result && (
        <section>
          <h5>{it.status === 'done' ? t('What it reported') : t('Last message')}</h5>
          <div className="sa-result"><Rich text={it.result} /></div>
        </section>
      )}
      {it.steps?.length > 0 && (
        <section>
          <h5>{it.status === 'running' ? t('Latest steps') : t('Last steps')} {!it.crossProvider && <span>· {t('{n} tool calls in all', { n: it.tools })}</span>}</h5>
          <ol className="sa-steps">{it.steps.map((s, i) => <Step key={i} s={s} />)}</ol>
        </section>
      )}
      {it.brief && (
        <details className="sa-brief">
          <summary>{t('The brief it was given')}</summary>
          <p>{it.brief}</p>
        </details>
      )}
    </div>
  )
}

export default function Subagents({ paneId, working, onKey = null, hideApproval = false, onNote = null, Rich = ({ text }) => <p>{text}</p> }) {
  const [openId, setOpenId] = useState(null)
  const [showDone, setShowDone] = useState(false)
  const [collapsed, setCollapsed] = usePersisted('cc-sa-collapsed', false)
  const [sending, setSending] = useState(false)
  // A shell can keep running after the agent's turn ends: keep up with it while anything runs.
  const [busy, setBusy] = useState(false)
  // (Idle with nothing running, less often while that stays so: quiet.)
  const { data, refresh } = usePoll(`/agents/${encodeURIComponent(paneId)}/subagents`, working || busy ? 2500 : 15000, { quiet: working || busy ? 0 : 60000 })
  useEffect(() => setBusy(!!data?.running || !!data?.approval), [data?.running, data?.approval])
  const items = [...(data?.items || []).map((i) => ({ ...i, kind: 'agent' })), ...(data?.tasks || [])]
  const approval = data?.approval || null
  // The tray grows upward into the chat; cap it so some of the conversation stays visible (on a
  // phone, where it took most of the screen, at a third of it).
  const trayRef = useRef(null)
  const [maxH, setMaxH] = useState(320)
  useLayoutEffect(() => {
    const fit = () => {
      const c = trayRef.current?.closest('.console')
      if (c) setMaxH(Math.max(120, Math.round((c.clientHeight - 230) * (window.innerWidth < 600 ? 0.35 : 0.6))))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [openId, collapsed, items.length, !!approval])

  if (!items.length && !approval) return null
  const isActive = (i) => i.status === 'running' || i.status === 'waiting'
  const running = items.filter(isActive)
  const recentDone = items.filter((i) => !isActive(i) && Date.now() - new Date(i.updatedAt) < 15 * 60 * 1000)
  const rows = showDone || !running.length ? items : [...running, ...recentDone]
  const hidden = items.length - rows.length

  const sendAction = async (key) => {
    if (!onKey || sending) return
    setSending(true)
    try { await onKey([key]) } finally { setTimeout(() => { refresh?.(); setSending(false) }, 450) }
  }

  // Nothing running and nothing asked for: one quiet line.
  if (!running.length && !approval && !showDone) {
    return (
      <div className="sa-tray quiet" ref={trayRef}>
        <button className="sa-head" onClick={() => setShowDone(true)}>
          <Icon name="layers" size={13} />
          <span className="sa-title">{t('Recently: {list}', { list: tally(items) })}</span>
          <span className="sa-sub">{t('none running')}</span>
          <Icon name="chevron" size={11} className="sa-caret rot-up" />
        </button>
      </div>
    )
  }

  const summary = running.length
    ? `${t('{list} running', { list: tally(running) })}${recentDone.length ? ` · ${t('{n} just finished', { n: recentDone.length })}` : ''}`
    : t('Approval waiting')
  return (
    <div className={`sa-tray ${collapsed ? 'collapsed' : ''}${approval ? ' needs-approval' : ''}`} ref={trayRef}>
      <div className="sa-head">
        <button className="sa-head-main" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
          <span className="sa-dots">{(running.length ? running : [{ id: 'appr', status: 'waiting' }]).slice(0, 5).map((r) => <span key={r.id} className={`sa-dot s-${r.status}`} />)}</span>
          <span className="sa-title">{t('In the background')}</span>
          <span className="sa-sub">{summary}</span>
          {collapsed && running[0] && <span className="sa-peek">{running.map((r) => r.description).join(' · ')}</span>}
        </button>
        {!collapsed && hidden > 0 && <button className="sa-link" onClick={() => setShowDone(true)}>{t('Show {n} finished', { n: hidden })}</button>}
        {!collapsed && showDone && running.length > 0 && <button className="sa-link" onClick={() => setShowDone(false)}>{t('Hide finished')}</button>}
        <button className="sa-icon" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t('Show what runs in the background') : t('Hide what runs in the background')} title={collapsed ? t('Show') : t('Hide')}>
          <Icon name="chevron" size={12} className={collapsed ? 'rot-up' : 'rot90'} />
        </button>
      </div>
      {approval && onKey && !hideApproval && (
        <div className="sa-approval" role="alert" data-subagent-approval>
          <span className="sa-approval-text">{approval.text}</span>
          <span className="sa-approval-acts">
            {approval.actions.map((act) => (
              <button key={act.key} type="button" className={`btn small${act.primary ? ' primary' : ''}`} disabled={sending} onClick={() => sendAction(act.key)}>
                <kbd>{act.badge}</kbd> {t(act.label)}
              </button>
            ))}
          </span>
        </div>
      )}
      {!collapsed && rows.length > 0 && (
        <ul className="sa-list" style={{ maxHeight: maxH }}>
          {rows.map((it) => {
            const d = doing(it)
            const key = `${it.kind}:${it.id}`
            const open = openId === key
            return (
              <li key={key} className={`sa-item k-${it.kind} ${open ? 'open' : ''}`}>
                <button className="sa-row" onClick={() => setOpenId(open ? null : key)} aria-expanded={open}>
                  <span className={`sa-dot s-${it.status}`} title={label(it.status)} />
                  <span className="sa-name">
                    {it.crossProvider
                      ? <AgentMark kind={it.provider} label={it.providerLabel} size={14} />
                      : <Icon name={ICON[it.kind]} size={12} className="sa-kind" />}
                    {it.fromScreen ? it.type : it.description}
                    {it.crossProvider && <span className="sa-xp-tag">{it.type}</span>}
                  </span>
                  <span className="sa-now">
                    {isActive(it)
                      ? <>{d.tool && !it.fromScreen && <b>{d.tool}</b>}<span className={d.code ? 'code' : 'prose'}>{it.status === 'waiting' && !it.fromScreen ? t('Waiting for approval') : d.text}</span></>
                      : <span className={`sa-state s-${it.status}`}>{finished(it)}</span>}
                  </span>
                  <span className="sa-time">{it.fromScreen ? it.elapsed || '' : isActive(it) ? since(it.startedAt) : ago(it.updatedAt)}</span>
                  <Icon name="chevron" size={11} className={`sa-caret ${open ? 'rot90' : ''}`} />
                </button>
                {open && <Detail it={it} Rich={Rich} paneId={paneId} onRefresh={refresh} onNote={onNote} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
