import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll, refetch, BASE } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import { InsightsView } from '../meetings/insights.jsx'
import { openMeeting, openMeetings } from '../meetings/recording.jsx'
import { meetingsAt, openPerson, openProjectMemory, openToKeep } from '../memory/open.js'
import { PaneHeader } from '../layout.jsx'
import UsageStats from '../UsageStats.jsx'
import ErrorBoundary from '../ErrorBoundary.jsx'
import ShareCard from './ShareCard.jsx'
import { bare, Trouble, WeekTop, YourYear, WhereTime, Away, FromWhere, Saved, Better, OverTime, Record, Range } from './You.jsx'
import { askedSection, takeSection, placeOf } from './open.js'
import { defaultWeek, hrs, hours, num, shortDay } from './week.js'
import '../settings/settings.css'
import '../meetings/meetings.css'
import './insights.css'
import ModelSelect from '../picker/ModelSelect.jsx'

// Insights, a place of its own (the sidebar's row, More's on a phone, ⌘K, Home's tiles and Monday's
// notification; a card in Today until 3.29), in four tabs:
//   You (You.jsx, server/insightsyou.js): your week, where your time went, what your agents did while
//     you were away, where you worked from, time saved (an estimate), what you can do better and what
//     you're working on, What You Learned (the week's kept notes in project memory, each opening in
//     Memory), each week over time, and the record of your time with its switch. Share Your Week makes
//     a picture to post (ShareCard.jsx: no project names, meeting hours or your own time unless you
//     tick them).
//   Agents: the last 30 days (server/insights.js, read from the agents' own logs), and a write-up of
//     them and of your weeks in numbers by one of your agents, its Try next items each with Propose to
//     memory (to To Keep, never kept by itself).
//   Meetings: Meeting Insights (meetings/insights.jsx, a tab of Meetings until 3.31), with its own
//     switch and turning itself on after 5 meetings.
//   Usage: tokens, cost and activity over time (UsageStats.jsx, a tab of Today until 3.30). What's left
//     of your plans stays in Today's Usage, the usage chip and a phone's Usage.
// Everything is worked out on this computer and stays on your own; only a write-up you ask for goes
// to the agent or key you pick, with your meetings and your time as numbers only, as it says by the
// button.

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

// ---------- What You Learned ----------
// The week's kept notes in project memory, by project: decisions kept, open items closed, rules
// added (never a proposal). Each opens its note in Memory, as Memory's own links do. Nothing kept:
// one line saying so.
const LEARNED = [['decisions', 'flag', tx('Decision kept')], ['closed', 'check', tx('Open item closed')], ['rules', 'book', tx('Rule added')]]
function Learned({ learned, which, w }) {
  const list = Array.isArray(learned) ? learned : []
  return (
    <section className="ip-sec ip-learned" id="ip-learned" aria-labelledby="ip-learned-h" data-section="learned">
      <header className="ip-sec-head">
        <h3 id="ip-learned-h">{t('What You Learned')}</h3>
        <Range w={w} which={which} />
      </header>
      {learned?.error
        ? <p className="error-text small" role="alert">{t('Project Memory couldn\'t be read: {error}', { error: learned.error })}</p>
        : !list.length
          ? <p className="muted small ip-none">{which === 'last' ? t('Nothing kept in project memory last week: no decisions, closed open items or new rules.') : t('Nothing kept in project memory this week yet: no decisions, closed open items or new rules.')}</p>
          : (
            <div className="ip-learn">
              {list.map((p) => (
                <div key={p.id} className="ip-learn-proj" data-project={p.id}>
                  <h4><Icon name="shapes" size={12} /> {p.name}</h4>
                  <ul>
                    {LEARNED.flatMap(([k, icon, one]) => p[k].map((n) => (
                      <li key={`${k}${n.id}`} data-kind={k}>
                        <button type="button" className="ip-learn-row" onClick={() => openProjectMemory(p.id, { note: n.id })} title={t('Open it in Memory')}>
                          <Icon name={icon} size={12} className="muted" />
                          <span className="ip-learn-title">{n.title}</span>
                          <span className="muted small ip-learn-kind">{t(one)}</span>
                        </button>
                      </li>
                    )))}
                  </ul>
                </div>
              ))}
            </div>
          )}
    </section>
  )
}

// ---------- The last 30 days, and the write-up ----------
const WRITER = 'bridge-insights-writer'
const SECTIONS = [['working', tx("What's working")], ['friction', tx("What's in your way")], ['tryNext', tx('Try next')]]

// A Try next item proposed to a project's memory: one click, to the project it's about (as the
// write-up says, else your most worked-on), changed in the menu beside it. It waits in To Keep.
function Propose({ g, i, targets, onDone }) {
  const fit = targets.find((x) => g.project && x.name.toLowerCase() === g.project.toLowerCase())?.name
  const [to, setTo] = useState(fit || targets[0]?.name || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  if (g.proposed) {
    return (
      <p className="ip-propose done small" role="status">
        <Icon name="check" size={12} /> {t('Proposed to {project}. It waits in To Keep.', { project: g.proposed.to })}{' '}
        <button type="button" className="link-btn" onClick={() => openToKeep()}>{t('To Keep')}</button>
      </p>
    )
  }
  const go = async () => {
    setBusy(true); setErr(null)
    try { await api('/insights/propose', { method: 'POST', body: { item: i, to } }); refetch('/memory'); onDone() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="ip-propose">
      <button type="button" className="btn small" disabled={busy || !to} onClick={go}><Icon name="book" size={12} /> {t('Propose to memory')}</button>
      {targets.length > 1
        ? <select className="ip-propose-to" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('Which project\'s memory')} title={t('Which project\'s memory')}>{targets.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</select>
        : <span className="muted small ip-propose-to"><Icon name="shapes" size={11} /> {to}</span>}
      {err && <span className="error-text small" role="alert">{err}</span>}
    </div>
  )
}

function ThirtyDays({ data, refresh, setFast }) {
  const [open, setOpen] = useState(null)
  const [flash, setFlash] = useFlash()
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WRITER) || '' } catch { return '' } })
  const s = data.stats
  const r = data.report
  const writers = data.writers || []
  const targets = data.targets || []
  const pick = writers.some((w) => w.id === who) ? who : writers.some((w) => w.id === r?.who) ? r.who : writers[0]?.id || ''
  const ageDays = r ? (Date.now() - new Date(r.generatedAt)) / 864e5 : null
  const choose = (id) => { setWho(id); try { localStorage.setItem(WRITER, id) } catch { /* private window */ } }
  const write = async () => {
    try { await api('/insights/run', { method: 'POST', body: { who: pick } }); setFast(true); refresh() } catch (e) { setFlash(e.message) }
  }
  const empty = !s.totals.sessions
  const top = Math.max(...s.daily.map((d) => d.hours), 0.1)
  return (
    <section className="ip-sec ip-month" aria-labelledby="ip-month-h" data-section="agents">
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
            {s.totals.waitingHours != null && <div title={t('Time agents spent waiting for you to answer')}><b>{hours(s.totals.waitingHours)}</b><span>{t('Waited on you')}</span></div>}
          </div>
          <div className="ins-days" role="img" aria-label={t('Hours working each day, {from} to {to}', { from: shortDay(s.from), to: shortDay(s.to) })}>
            {s.daily.map((d) => <i key={d.date} title={`${shortDay(d.date)}: ${t('{n} h', { n: num(d.hours) })}`} style={{ height: `${d.hours ? Math.max(8, (d.hours / top) * 100) : 0}%` }} />)}
          </div>
          <div className="ip-cols">
            <Split title={t('By agent')} rows={s.agents.map((a) => ({ key: a.kind, kind: a.kind, name: a.label, hint: a.fromBridge ? t('{agent}: counted while Bridge AI ran it', { agent: a.label }) : a.label, sessions: a.sessions, hours: a.hours }))} />
            {s.accounts.length > 0 && <Split title={t('By account')} rows={s.accounts.map((a) => { const name = a.id === '?' ? t('Not known') : a.account; return { key: `${a.kind}:${a.id || a.account}`, kind: a.kind, name, hint: a.id === '?' ? t('{agent}: conversations nothing ties to one account', { agent: a.agent }) : `${a.agent}: ${name}`, sessions: a.sessions, hours: a.hours } })} />}
          </div>
          <Split title={t('Projects')} rows={s.projects.slice(0, 5).map((p) => ({ key: p.name, name: p.name, hint: `${p.name}: ${p.agents.join(', ')}`, sessions: p.sessions, hours: p.hours }))} />
        </>
      )}
      {r && (
        <div className="ins-report" data-section="writeup">
          <p className="ins-by muted small">{t('Written by {name}, {date}', { name: r.by, date: shortDay(r.generatedAt) })}</p>
          {r.summary && <p className="ins-summary">{r.summary}</p>}
          {SECTIONS.filter(([k]) => r[k]?.length).map(([k, label]) => (
            <div key={k}>
              <h4>{t(label)}</h4>
              <ul className="ins-glance">
                {r[k].map((g, i) => {
                  const id = `${k}${i}`
                  return (
                    <li key={id} className={open === id ? 'open' : ''} data-item={id}>
                      <button onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
                        <Icon name="chevron" size={11} className={`caret ${open === id ? 'rot90' : ''}`} />
                        <b>{g.title}</b>
                      </button>
                      <p>{g.detail}</p>
                      {k === 'tryNext' && targets.length > 0 && <Propose g={g} i={i} targets={targets} onDone={refresh} />}
                    </li>
                  )
                })}
              </ul>
              {k === 'tryNext' && !targets.length && <p className="muted small ip-propose-none">{t('To propose these to a project\'s memory, start an agent in that project from Bridge AI first.')}</p>}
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
                      <ModelSelect label={t('Write with')} value={pick} onChange={choose} rows={writers.map((w) => ({ id: w.id, name: w.label, mark: w.kind ? { kind: w.kind } : null }))} />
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
      {!empty && writers.length > 0 && !data.running && <p className="muted small ins-gives" data-gives>{t('{name} is given these sessions, with what you asked and the last reply, cut short. It also gets your meetings and your weeks from You as numbers, and what you\'re working on.', { name: writers.find((w) => w.id === pick)?.label || writers[0].label })}</p>}
      {data.claudeReport && <a className="ins-claude" href={`${BASE}/api/insights/report`} target="_blank" rel="noreferrer">{t("Claude Code's own /insights report, {date}", { date: shortDay(data.claudeReport.generatedAt) })} <Icon name="external" size={10} /></a>}
    </section>
  )
}

// ---------- Meetings ----------
// Meeting Insights (meetings/insights.jsx): a person opens in Meetings › People, a meeting in Meetings. Off: a line saying what it is, when it turns on and where.
function MeetingsSection() {
  const { data: conf } = usePoll('/config', 10 * 60 * 1000)
  const on = conf?.features?.['meeting-insights'] === true
  return (
    <section className="ip-sec ip-meet" id="ip-meetings" aria-labelledby="ip-meet-h" data-section="meetings">
      <h3 id="ip-meet-h" className="ip-hid">{t('Meeting Insights')}</h3>
      {!conf ? <Loading /> : on
        ? <InsightsView onPerson={(pid) => openPerson(pid)} onOpen={(id) => openMeeting(id)} onPeople={() => { meetingsAt('people'); openMeetings() }} />
        : (
          <p className="muted small ip-none" data-off>
            {t('Meeting Insights adds up your recorded meetings: how much time, when, in which series and with whom. It turns on by itself after 5 meetings, or in {place}.', { place: where('meeting-insights') })}{' '}
            <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'meeting-insights' } }))}>{t('Turn on')}</button>
          </p>
        )}
    </section>
  )
}

// ---------- The page ----------
export const TABS = [['you', 'user', tx('You')], ['agents', 'bot', tx('Agents')], ['meetings', 'meeting', tx('Meetings')], ['usage', 'gauge', tx('Usage')]]

export default function InsightsPage({ phone = false }) {
  const [at, setAt] = useState(() => { const s = askedSection(); return s ? { s } : null }) // a part asked for, gone to once it's in
  const [tab, setTab] = useState(() => placeOf(askedSection())[0])
  const [fast, setFast] = useState(false)
  const { data, error, refresh } = usePoll('/insights', fast ? 4000 : 10 * 60 * 1000)
  const mine = usePoll('/insights/you', 10 * 60 * 1000, { enabled: tab === 'you' })
  const [newer, setNewer] = useState(null) // the answer to something pressed here, until the next look
  useEffect(() => { setNewer(null) }, [mine.data])
  const you = newer || mine.data
  const [which, setWhich] = useState(null) // null: the week it opens at (defaultWeek)
  const [sharing, setSharing] = useState(false)
  useEffect(() => { if (data) setFast(!!data.running) }, [data])
  // A tab or a part of one asked for (open.js openInsights: Usage from Today's Usage, Meetings from
  // Home's tile, ⌘K, a link): its tab at once, and to the part once what's above it is in.
  const body = useRef(null)
  useEffect(() => {
    const on = (e) => { takeSection(); const s = e.detail?.section || null; setTab(placeOf(s)[0]); setAt({ s }) }
    window.addEventListener('bridge-insights-at', on)
    return () => window.removeEventListener('bridge-insights-at', on)
  }, [])
  const ready = tab === 'you' ? !!(you || mine.error) && !!(data || error) : tab === 'agents' ? !!(data || error) : true
  useEffect(() => {
    if (!at || !ready) return
    takeSection()
    const part = placeOf(at.s)[1]
    const el = part && body.current?.querySelector(`[data-section="${part}"]`)
    if (el) el.scrollIntoView({ block: 'start' })
    else if (body.current) body.current.scrollTop = 0
    setAt(null)
  }, [at, ready])
  const show = (id) => { setTab(id); setAt(null); if (body.current) body.current.scrollTop = 0 }
  const week = data?.week
  const shown = which || (week ? defaultWeek(week) : you ? defaultWeek({ now: { sessions: you.now.agents.sessions || you.now.you.min } }) : 'last')
  const changed = async () => { await mine.refresh(); setNewer(null) }
  const w = you?.[shown]
  return (
    <div className={`ip${phone ? ' phone' : ''}`} data-area="insights">
      <PaneHeader icon="sparkle" title={t('Insights')} subtitle={<span className="sub-where">{(tab === 'you' ? you?.updating : tab === 'agents' && data?.updating) ? <span className="updated-now" role="status">{t('Updating…')}</span> : t('Worked out on this computer')}</span>}>
        <div className="seg" role="tablist" aria-label={t('Show')}>
          {TABS.map(([v, icon, label]) => (
            <button key={v} type="button" role="tab" data-view={v} aria-selected={tab === v} aria-label={t(label)} title={t(label)} className={tab === v ? 'on' : ''} onClick={() => show(v)}><Icon name={icon} size={14} /><span>{t(label)}</span></button>
          ))}
        </div>
      </PaneHeader>
      {tab === 'usage' ? <ErrorBoundary name="Usage"><UsageStats /></ErrorBoundary> : (
        <div className="ip-body" ref={body} data-tab={tab}>
          {tab === 'you' && <>
            {!you && !mine.error && <Loading />}
            {!you && mine.error && <div className="ip-fail"><p className="error-text" role="alert">{mine.error === 'Not found' ? t('Bridge AI on this computer is older and doesn\'t have this yet. Update it to see your week here.') : mine.error}</p><button type="button" className="btn small" onClick={() => mine.refresh()}>{t('Try again')}</button></div>}
            {you && mine.error && <p className="muted small ip-none" role="status">{t('These numbers are from a little earlier. This computer isn\'t answering right now.')}</p>}
            {you && <Trouble list={you.trouble} />}
            {w && <>
              <WeekTop w={w} r={week?.[shown]} which={shown} setWhich={setWhich} onShare={() => setSharing(true)} />
              <YourYear year={you.year} />
              {!bare(w) && <WhereTime w={w} which={shown} record={you.record} />}
              <Away w={w} which={shown} record={you.record} />
              {!bare(w) && <FromWhere w={w} />}
              {!bare(w) && <Saved w={w} how={you.how} onChanged={changed} />}
              {(!bare(w) || you.better.length > 0 || you.focus || you.done.length > 0) && <Better data={you} onData={setNewer} />}
            </>}
            {week && <Learned learned={data.learned?.[shown]} which={shown} w={week[shown]} />}
            {you && <OverTime weeks={you.weeks} record={you.record} />}
            {you && <Record record={you.record} may={you.may} trouble={you.trouble} onChanged={changed} />}
          </>}
          {tab === 'agents' && <>
            {!data && !error && <Loading />}
            {error && !data && <div className="ip-fail"><p className="error-text" role="alert">{error}</p><button type="button" className="btn small" onClick={() => refresh()}>{t('Try again')}</button></div>}
            {data && <ThirtyDays data={data} refresh={refresh} setFast={setFast} />}
          </>}
          {tab === 'meetings' && <MeetingsSection />}
        </div>
      )}
      {sharing && week && <ShareCard week={week[shown]} mine={w} which={shown} phone={phone} onClose={() => setSharing(false)} />}
    </div>
  )
}
