import { usePoll } from '../../api.js'
import { t } from '../../i18n/index.js'
import { Loading, Failed } from '../tiles/parts.jsx'
import { defaultWeek, hrs, hours } from './week.js'

// Home's Insights tile (one you add: Add a Tile, or Agents' place in it): your week with your coding
// agents, as Insights' recap says it (server/insights.js recapOf). Last week on Monday and Tuesday,
// else this week so far; its hours, a bar for each day, sessions and projects, and the tools most
// used; with Meeting Insights on, your hours in meetings too (never a meeting's name). A click opens
// Insights.
const said = (w) => ({
  sessions: w.sessions === 1 ? t('1 session') : t('{n} sessions', { n: w.sessions }),
  projects: w.projects === 1 ? t('1 project') : t('{n} projects', { n: w.projects }),
})

export function RecapBody() {
  const { data, error, refresh } = usePoll('/insights/week', 10 * 60_000)
  if (error && !data) return <Failed what={t('Insights')} why={error} retry={refresh} />
  if (!data) return <Loading />
  const which = defaultWeek(data)
  const w = data[which]
  const top = Math.max(...w.daily.map((d) => d.hours), 0.0001)
  const met = w.meetings ? t('{hours} h in meetings', { hours: hrs(w.meetings.hours) }) : null
  if (!w.sessions) return <p className="ht-none">{which === 'last' ? t('No sessions with your agents last week.') : t('No sessions with your agents this week yet.')}{w.meetings?.n ? ` ${met}.` : ''}</p>
  return (
    <div className="hw hr-recap" data-week={which}>
      <div className="hw-num"><span className="ht-big">{hours(w.hours)}</span><span className="hw-bars if-roomy" aria-hidden="true">{w.daily.map((d) => <i key={d.date} style={{ height: `${Math.max(6, Math.round((d.hours / top) * 100))}%` }} />)}</span></div>
      <p className="muted small">{which === 'last' ? t('Last week: {sessions}, {projects}', said(w)) : t('This week: {sessions}, {projects}', said(w))}{met ? <span className="hr-meet"> · {met}</span> : null}</p>
      <ul className="hw-legend if-h2">{w.tools.slice(0, 3).map((x) => <li key={x.kind}><span>{x.label}</span><b>{hours(x.hours)}</b></li>)}</ul>
    </div>
  )
}
