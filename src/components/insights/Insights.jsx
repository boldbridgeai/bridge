import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { usePoll } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import { InsightsView } from '../meetings/insights.jsx'
import { openMeeting, openMeetings } from '../meetings/recording.jsx'
import { meetingsAt, openPerson } from '../memory/open.js'
import { PaneHeader } from '../layout.jsx'
import UsageStats from '../UsageStats.jsx'
import ErrorBoundary from '../ErrorBoundary.jsx'
import ShareCard from './ShareCard.jsx'
import Overview from './Overview.jsx'
import { Empty } from './parts.jsx'
import { askedSection, takeSection, placeOf, IN_MORE } from './open.js'
import { useFindings } from './Findings.jsx'
import { useSide, on } from './side.js'
import { spanOnce } from './week.js'
import '../settings/settings.css'
import '../meetings/meetings.css'
import './insights.css'

// Insights, a place of its own (the sidebar's row, More's on a phone, ⌘K, Home's tiles and Monday's
// notification; a card in Today until 3.29), in three tabs made alike: what's worth knowing first, each
// with what shows it and a button for it (Findings.jsx, server/findings.js), then the numbers (parts.jsx),
// and More, closed, for the rest.
//   Overview (Overview.jsx, server/insightsyou.js): your work with agents, your projects and your year. In
//     its More (OverviewMore.jsx): what to try next, time saved, where you worked from, by agent and
//     computer, what was kept in memory, each week, and the record of your time. Share
//     Your Week makes a picture to post (ShareCard.jsx: no project names, meeting hours or your own time
//     unless you tick them). It was two tabs, You and Agents, until 3.31.
//   Meetings: Meeting Insights (meetings/insights.jsx), which is a tab of Meetings too, with its own
//     switch and turning itself on after 5 meetings. Here what's worth knowing of them comes first.
//   Usage: tokens, cost and activity over time (UsageStats.jsx, a tab of Today until 3.30). What's left
//     of your plans stays in Today's Usage, the usage chip and a phone's Usage.
// Everything is worked out on this computer and stays on your own; only for a report you ask for does a
// little of what was said go to the model you pick, as it says before (Write.jsx).

const Loading = () => <div className="skeleton-rows"><div /><div /></div>
const Fail = ({ children, onAgain }) => <div className="ip-fail"><p className="error-text" role="alert">{children}</p><button type="button" className="btn small" onClick={() => onAgain()}>{t('Try again')}</button></div>

// ---------- Meetings ----------
// Meeting Insights (meetings/insights.jsx): a person opens in Meetings › People, a meeting in Meetings.
// Off: what it is, when it turns on and where.
function MeetingsSection({ found }) {
  const { data: conf } = usePoll('/config', 10 * 60 * 1000)
  const on = conf?.features?.['meeting-insights'] === true
  return (
    <section className="in-page ip-meet" id="ip-meetings" aria-label={t('Meeting Insights')} data-section="meetings">
      {!conf ? <Loading /> : on
        ? <InsightsView found={found} onPerson={(pid) => openPerson(pid)} onOpen={(id) => openMeeting(id)} onPeople={() => { meetingsAt('people'); openMeetings() }} />
        : (
          <Empty id="off" icon="meeting" title={t('See where your meetings go')} action={<button type="button" className="btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'meeting-insights' } }))}>{t('Turn On')}</button>}>
            <p className="muted small" data-off>{t('Your recorded meetings added up: how much time, in which series and with whom. It turns on by itself after 5 meetings, or in {place}.', { place: where('meeting-insights') })}</p>
          </Empty>
        )}
    </section>
  )
}

// ---------- The page ----------
export const TABS = [['overview', 'sparkle', tx('Overview')], ['meetings', 'meeting', tx('Meetings')], ['usage', 'gauge', tx('Usage')]]

export default function InsightsPage({ phone = false }) {
  const [at, setAt] = useState(() => { const s = askedSection(); return s ? { s } : null }) // a part asked for, gone to once it's in
  const [picked, setTab] = useState(() => { const s = askedSection(); spanOnce(s === 'week' ? '7' : null); return s ? placeOf(s)[0] : null })
  const [visit, setVisit] = useState(0)
  // Opened at nothing in particular, it's at Overview, or at Meetings where that's mostly what there is.
  // (Overview is on one side of your work, where there are several: side.js. Meetings are all in one place.)
  const [side, setSide] = useSide()
  const found = useFindings(!picked || picked === 'overview' ? side : '')
  const opens = found.data ? found.data.basis?.opens || 'overview' : found.error ? 'overview' : null
  useEffect(() => { if (!picked && opens) setTab(opens) }, [picked, opens])
  const tab = picked || opens
  const { data, error } = usePoll('/insights', 10 * 60 * 1000)
  const mine = usePoll(on('/insights/you', side), 10 * 60 * 1000, { enabled: tab === 'overview' })
  const [newer, setNewer] = useState(null) // the answer to something pressed here, until the next look
  useEffect(() => { setNewer(null) }, [mine.data, side])
  const you = newer || mine.data
  const [sharing, setSharing] = useState(null) // the week whose picture is being made
  // A tab or a part of one asked for (open.js openInsights: Usage from Today's Usage, Meetings from
  // Home's tile, ⌘K, a link): its tab at once, and to the part once what's above it is in.
  const body = useRef(null)
  useEffect(() => {
    const go = (e) => {
      takeSection()
      const s = e.detail?.section || null
      spanOnce(s === 'week' ? '7' : null)
      if (s === 'week') setVisit((n) => n + 1)
      setTab(s ? placeOf(s)[0] : null)
      setAt({ s })
    }
    window.addEventListener('bridge-insights-at', go)
    return () => window.removeEventListener('bridge-insights-at', go)
  }, [])
  const ready = tab === 'overview' ? !!(you || mine.error) && !!(data || error) : true
  // (More opens for a part inside it first: Overview.jsx.)
  const [asked, setAsked] = useState(at)
  useEffect(() => {
    if (!at || !ready) return
    takeSection()
    setAsked(at)
    const part = placeOf(at.s)[1]
    const to = () => {
      const el = part && (body.current?.querySelector(`[data-section="${part}"]`) || (IN_MORE.has(part) && body.current?.querySelector('[data-section="more"]')))
      if (el) el.scrollIntoView({ block: 'start' })
      else if (body.current) body.current.scrollTop = 0
    }
    setAt(null)
    if (IN_MORE.has(part)) setTimeout(to, 60)
    else to()
  }, [at, ready])
  const show = (id) => { setTab(id); setAt(null); setAsked(null); if (body.current) body.current.scrollTop = 0 }
  const changed = async () => { await mine.refresh(); setNewer(null) }
  return (
    <div className={`ip${phone ? ' phone' : ''}`} data-area="insights">
      <PaneHeader icon="sparkle" title={t('Insights')} subtitle={<span className="sub-where">{tab === 'overview' && (you?.updating || data?.updating) ? <span className="updated-now" role="status">{t('Updating…')}</span> : t('Your agents, your meetings and what they used')}</span>}>
        <div className="seg" role="tablist" aria-label={t('Show')}>
          {TABS.map(([v, icon, label]) => (
            <button key={v} type="button" role="tab" data-view={v} aria-selected={tab === v} aria-label={t(label)} title={t(label)} className={tab === v ? 'on' : ''} onClick={() => show(v)}><Icon name={icon} size={14} /><span>{t(label)}</span></button>
          ))}
        </div>
      </PaneHeader>
      <div className="ip-body" ref={body} data-tab={tab || undefined}>
        {!tab && <div className="in-page"><Loading /></div>}
        {tab === 'overview' && <div className="in-page">
          {!you && !mine.error && <Loading />}
          {!you && mine.error && <Fail onAgain={mine.refresh}>{mine.error === 'Not found' ? t('Bridge AI on this computer is older and doesn\'t have this yet. Update it to see your week here.') : mine.error}</Fail>}
          {you && mine.error && <p className="muted small" role="status">{t('These numbers are from a little earlier. This computer isn\'t answering right now.')}</p>}
          {you && <Overview key={`${visit}:${side}`} side={side} onSide={setSide} you={you} data={data} found={found} at={asked} phone={phone} onData={setNewer} onChanged={changed} onShare={setSharing} />}
        </div>}
        {tab === 'meetings' && <MeetingsSection found={found} />}
        {tab === 'usage' && <ErrorBoundary name="Usage"><UsageStats found={found} /></ErrorBoundary>}
      </div>
      {sharing && data?.week && <ShareCard week={data.week[sharing]} mine={you?.[sharing]} which={sharing} phone={phone} onClose={() => setSharing(null)} />}
    </div>
  )
}
