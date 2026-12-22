import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll, BASE } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import ShareCard from './ShareCard.jsx'
import { WEEKS, defaultWeek, range, hrs, shortDay } from './week.js'
import './insights.css'

// Insights, a place of its own (the sidebar's row, More's on a phone, ⌘K, Home's tile and Monday's
// notification; a card in Today until 3.29): every session with your coding agents on this computer,
// whichever agent and account (server/insights.js). On top, the week's recap: last week whole and
// this week so far, with its sessions, hours, projects and tools, and Share Your Week, a picture to
// post (ShareCard.jsx: no project names unless you pick them). Under it, the last 30 days, and a
// write-up of them by one of your agents. The numbers are read from the agents' own logs here and
// never leave this computer; only a write-up you ask for goes to the agent or key you pick.

const Loading = () => <div className="skeleton-rows"><div /><div /></div>

function useFlash() {
  const [msg, setMsg] = useState(null)
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(null), 4000); return () => clearTimeout(id) }, [msg])
  return [msg, setMsg]
}

// Rows with a bar for each one's share of the hours.
function Split({ title, rows }) {
  const top = Math.max(...rows.map((r) => r.hours), 0.1)
  return (
    <div className="ins-split">
      <h4>{title}</h4>
      <ul>
        {rows.map((r) => (
          <li key={r.key} className={r.kind ? '' : 'noicon'}>
            {r.kind && <AgentMark kind={r.kind} label={r.name} size={16} />}
            <span className="ins-name" title={r.hint || r.name}>{r.name}</span>
            <span className="ins-bar" aria-hidden="true"><i style={{ width: `${Math.max(3, (r.hours / top) * 100)}%` }} /></span>
            <span className="ins-num">{r.sessions === 1 ? t('{hours} h · {n} session', { hours: hrs(r.hours), n: r.sessions }) : t('{hours} h · {n} sessions', { hours: hrs(r.hours), n: r.sessions })}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- The week ----------
const WEEKDAY = (date) => new Date(`${date}T00:00`).toLocaleDateString(locale(), { weekday: 'narrow' })
function change(w) {
  if (!w.before?.hours || !w.hours) return null
  const p = Math.round(((w.hours - w.before.hours) / w.before.hours) * 100)
  if (!p) return t('Same as the week before')
  return p > 0 ? t('{pct}% more than the week before', { pct: p }) : t('{pct}% less than the week before', { pct: -p })
}

function WeekRecap({ week, which, setWhich, onShare }) {
  const w = week[which]
  const top = Math.max(...w.daily.map((d) => d.hours), 0.1)
  const vs = which === 'last' ? change(w) : null
  return (
    <section className="ip-sec ip-week" aria-labelledby="ip-week-h" data-week={which}>
      <header className="ip-sec-head">
        <h3 id="ip-week-h">{t('Your Week')}</h3>
        <div className="seg small-seg" role="tablist" aria-label={t('Which week')}>
          {WEEKS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={which === id} className={which === id ? 'on' : ''} onClick={() => setWhich(id)}>{t(label)}</button>)}
        </div>
        <span className="muted small ip-range">{range(w)}{which === 'now' ? ` · ${t('so far')}` : ''}</span>
      </header>
      {!w.sessions
        ? <p className="muted small ip-none">{which === 'last' ? t('No sessions with your agents last week.') : t('No sessions with your agents this week yet.')}</p>
        : (
          <>
            <div className="ins-stats ip-stats">
              <div><b>{w.sessions}</b><span>{t('Sessions')}</span></div>
              <div><b>{hrs(w.hours)}</b><span>{t('Hours working')}</span></div>
              <div><b>{w.projects}</b><span>{t('Projects')}</span></div>
            </div>
            {vs && <p className="muted small ip-vs">{vs}</p>}
            <div className="ip-days" role="img" aria-label={t('Hours working each day, {from} to {to}', { from: shortDay(w.from), to: shortDay(w.to) })}>
              {w.daily.map((d) => (
                <span key={d.date} className={d.date > (w.today || '9999') ? 'ahead' : ''} title={`${shortDay(d.date)}: ${d.hours} h`}>
                  <i style={{ height: `${d.hours ? Math.max(6, (d.hours / top) * 100) : 0}%` }} />
                  <small>{WEEKDAY(d.date)}</small>
                </span>
              ))}
            </div>
            <div className="ip-cols">
              <Split title={t('By tool')} rows={w.tools.map((a) => ({ key: a.kind, kind: a.kind, name: a.label, sessions: a.sessions, hours: a.hours }))} />
              <Split title={t('Top projects')} rows={w.top.map((p) => ({ key: p.name, name: p.name, sessions: p.sessions, hours: p.hours }))} />
            </div>
          </>
        )}
      <div className="ip-week-foot">
        {w.sessions > 0 && <button type="button" className="btn primary ip-share" onClick={onShare}><Icon name="export" size={13} /> {t('Share Your Week')}</button>}
        <p className="muted small">
          {t('On Monday, last week comes as a notification.')}{' '}
          <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'notifications' } }))}>{t('Notifications')}</button>
        </p>
      </div>
    </section>
  )
}

// ---------- The last 30 days, and the write-up ----------
const WRITER = 'bridge-insights-writer'
const SECTIONS = [['working', tx("What's working")], ['friction', tx("What's in your way")], ['tryNext', tx('Try next')]]

function ThirtyDays({ data, refresh, setFast }) {
  const [open, setOpen] = useState(null)
  const [flash, setFlash] = useFlash()
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WRITER) || '' } catch { return '' } })
  const s = data.stats
  const r = data.report
  const writers = data.writers || []
  const pick = writers.some((w) => w.id === who) ? who : writers.some((w) => w.id === r?.who) ? r.who : writers[0]?.id || ''
  const ageDays = r ? (Date.now() - new Date(r.generatedAt)) / 864e5 : null
  const choose = (id) => { setWho(id); try { localStorage.setItem(WRITER, id) } catch { /* private window */ } }
  const write = async () => {
    try { await api('/insights/run', { method: 'POST', body: { who: pick } }); setFast(true); refresh() } catch (e) { setFlash(e.message) }
  }
  const empty = !s.totals.sessions
  const top = Math.max(...s.daily.map((d) => d.hours), 0.1)
  return (
    <section className="ip-sec ip-month" aria-labelledby="ip-month-h">
      <header className="ip-sec-head">
        <h3 id="ip-month-h">{t('Last {n} days', { n: s.days })}</h3>
        {!empty && <span className="muted small ip-range">{t('{n} sessions, {hours} h in {days} days', { n: s.totals.sessions, hours: hrs(s.totals.hours), days: s.days })}</span>}
      </header>
      {empty && <p className="muted small">{t('No sessions with your agents in the last {n} days yet. This fills in as you work with them, whichever agent and account you use.', { n: s.days })}</p>}
      {!empty && (
        <>
          <div className="ins-stats">
            <div><b>{s.totals.sessions}</b><span>{t('Sessions')}</span></div>
            <div><b>{hrs(s.totals.hours)}</b><span>{t('Hours working')}</span></div>
            <div><b>{s.totals.projects}</b><span>{t('Projects')}</span></div>
            {s.totals.waitingHours != null && <div title={t('Time agents spent waiting for you to answer')}><b>{hrs(s.totals.waitingHours)} h</b><span>{t('Waited on you')}</span></div>}
          </div>
          <div className="ins-days" role="img" aria-label={t('Hours working each day, {from} to {to}', { from: shortDay(s.from), to: shortDay(s.to) })}>
            {s.daily.map((d) => <i key={d.date} title={`${shortDay(d.date)}: ${d.hours} h`} style={{ height: `${d.hours ? Math.max(8, (d.hours / top) * 100) : 0}%` }} />)}
          </div>
          <div className="ip-cols">
            <Split title={t('By agent')} rows={s.agents.map((a) => ({ key: a.kind, kind: a.kind, name: a.label, hint: a.fromBridge ? t('{agent}: counted while Bridge AI ran it', { agent: a.label }) : a.label, sessions: a.sessions, hours: a.hours }))} />
            {s.accounts.length > 0 && <Split title={t('By account')} rows={s.accounts.map((a) => { const name = a.id === '?' ? t('Not known') : a.account; return { key: `${a.kind}:${a.id || a.account}`, kind: a.kind, name, hint: a.id === '?' ? t('{agent}: conversations nothing ties to one account', { agent: a.agent }) : `${a.agent}: ${name}`, sessions: a.sessions, hours: a.hours } })} />}
          </div>
          <Split title={t('Projects')} rows={s.projects.slice(0, 5).map((p) => ({ key: p.name, name: p.name, hint: `${p.name}: ${p.agents.join(', ')}`, sessions: p.sessions, hours: p.hours }))} />
        </>
      )}
      {r && (
        <div className="ins-report">
          <p className="ins-by muted small">{t('Written by {name}, {date}', { name: r.by, date: shortDay(r.generatedAt) })}</p>
          {r.summary && <p className="ins-summary">{r.summary}</p>}
          {SECTIONS.filter(([k]) => r[k]?.length).map(([k, label]) => (
            <div key={k}>
              <h4>{t(label)}</h4>
              <ul className="ins-glance">
                {r[k].map((g, i) => {
                  const id = `${k}${i}`
                  return (
                    <li key={id} className={open === id ? 'open' : ''}>
                      <button onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
                        <Icon name="chevron" size={11} className={`caret ${open === id ? 'rot90' : ''}`} />
                        <b>{g.title}</b>
                      </button>
                      <p>{g.detail}</p>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {r.agents?.length > 0 && (
            <div>
              <h4>{t('Your agents')}</h4>
              <ul className="ins-notes">{r.agents.map((a) => <li key={a.agent}><b>{a.agent}</b> {a.note}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {!empty && !r && !data.running && <p className="muted small ins-lead">{t("The numbers above cost nothing. For what's working and what to try next, one of your agents reads them and writes it up.")}</p>}
      {data.error && !data.running && <p className="error-text">{data.error}</p>}
      {flash && <p className="r-flash">{flash}</p>}
      {!empty && (
        writers.length
          ? (
            <div className="ins-actions">
              {data.running
                ? <p className="ins-running muted small"><Icon name="refresh" size={11} className="spin" /> {t('{name} is writing it. Usually a minute or two; you can close this.', { name: data.running.label })}</p>
                : <>
                  {writers.length > 1 && (
                    <label className="ins-who"><span>{t('Write with')}</span>
                      <select value={pick} onChange={(e) => choose(e.target.value)}>{writers.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>
                    </label>
                  )}
                  <button className="btn" onClick={write}><Icon name="sparkle" size={12} /> {!r ? (writers.length > 1 ? t('Write insights') : t('Write with {name}', { name: writers[0].label })) : ageDays > 7 ? t('Refresh ({n}d old)', { n: Math.round(ageDays) }) : t('Write again')}</button>
                </>}
            </div>
          )
          : (
            <div className="ins-actions">
              <p className="muted small">{t('To get a write-up, sign in to an agent or add an API key for any provider.')}</p>
              <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))}><Icon name="layers" size={12} /> {t('Model Providers')}</button>
            </div>
          )
      )}
      {data.claudeReport && <a className="ins-claude" href={`${BASE}/api/insights/report`} target="_blank" rel="noreferrer">{t("Claude Code's own /insights report, {date}", { date: shortDay(data.claudeReport.generatedAt) })} <Icon name="external" size={10} /></a>}
    </section>
  )
}

export default function InsightsPage({ phone = false }) {
  const [fast, setFast] = useState(false)
  const { data, error, refresh } = usePoll('/insights', fast ? 4000 : 10 * 60 * 1000)
  const [which, setWhich] = useState(null) // null: the week it opens at (defaultWeek)
  const [sharing, setSharing] = useState(false)
  useEffect(() => { if (data) setFast(!!data.running) }, [data])
  const week = data?.week
  const shown = which || (week ? defaultWeek(week) : 'last')
  return (
    <div className={`ip${phone ? ' phone' : ''}`} data-area="insights">
      <header className="ip-head">
        <div className="ip-titles">
          <h2><Icon name="sparkle" size={16} /> {t('Insights')}</h2>
          <p className="muted">{t('Every session with your coding agents, whichever agent and account. Read from their logs on this computer, and kept here.')}</p>
        </div>
      </header>
      <div className="ip-body">
        {!data && !error && <Loading />}
        {error && !data && <p className="error-text">{error}</p>}
        {week && <WeekRecap week={week} which={shown} setWhich={setWhich} onShare={() => setSharing(true)} />}
        {data && <ThirtyDays data={data} refresh={refresh} setFast={setFast} />}
      </div>
      {sharing && week && <ShareCard week={week[shown]} which={shown} phone={phone} onClose={() => setSharing(false)} />}
    </div>
  )
}
