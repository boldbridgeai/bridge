import { useState } from 'react'
import Icon from '../Icon.jsx'
import { usePoll } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { usePersisted, useWidth } from '../layout.jsx'
import { Bar, Headline, Tiles, Tile as Stat, Part, Pick, Rows, Columns, More, Empty, nice } from '../insights/parts.jsx'
import { time } from '../insights/charts.jsx'

// Meeting Insights (meetings.insights), Insights' Meetings tab (insights/Insights.jsx; a tab of Meetings
// until 3.31), made of the same parts as the other two: a headline, four numbers beside the days
// before, your weeks in meetings (what's in a series solid, one-off lighter), the series and people that
// take your time, and when in the week you meet. In its More: by weekday, your share of the talk by
// kind, signals and what each is based on, and how it's all counted. The server works it out from the
// transcripts and invites on this computer (server/meetinsights.js); none of it scores anyone.
// People, a tab of Meetings, is in people.jsx.

const RANGES = [['30', tx('30 days')], ['90', tx('90 days')], ['365', tx('Year')], ['all', tx('All')]]
export const KINDS = { one_on_one: tx('1:1s'), customer: tx('Customer calls'), standup: tx('Standups'), interview: tx('Interviews'), brainstorm: tx('Brainstorms'), recurring: tx('Recurring'), group: tx('Group meetings'), other: tx('Other') }
const KIND_WHY = {
  one_on_one: tx('One other person invited or named on the transcript, or 1:1 in its name.'),
  customer: tx("Someone invited from another company (an email domain that isn't yours, or a customer in Memory), or Customer call picked."),
  standup: tx('Standup in its name, or picked.'),
  interview: tx('Interview in its name, or picked.'),
  brainstorm: tx('Brainstorm in its name, or picked.'),
  recurring: tx('The same name three times or more.'),
  group: tx('Two or more other people.'),
  other: tx('Nobody else known.'),
}
const METRICS = [['hours', tx('Hours')], ['meetings', tx('Meetings')], ['share', tx('Your share of the talk')], ['words', tx('Words')]]
// Under this many, the parts that need more say what's coming instead.
const ENOUGH = 5

export const num = (n) => Math.round(n).toLocaleString(locale())
const compact = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
export const hours = (s) => { const m = Math.round(s / 60); return m < 60 ? t('{n} min', { n: m }) : t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) }
// A short stretch of time: seconds under a minute, else as hours() has it.
const span = (s) => (s < 59.5 ? t('{n} s', { n: Math.round(s) }) : hours(s))
export const day = (iso, o = { month: 'short', day: 'numeric' }) => new Date(iso.length === 10 ? `${iso}T12:00` : iso).toLocaleDateString(locale(), o)
export const when = (iso) => new Date(iso).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
// A weekday by its number, Monday first (1 January 2024 was a Monday), and an hour, in your language.
export const weekday = (i, o = 'short') => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: o })
const hourName = (h) => new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' })
const meetingsN = (n) => (n === 1 ? t('{n} meeting', { n }) : t('{n} meetings', { n }))

// People's tiles (people.jsx): what it counts, the number, and under it what it's out of.
export function Tile({ label, value, sub, why }) {
  return (
    <div className="us-tile mi-tile" title={why || undefined}>
      <span className="us-tile-label">{label}</span>
      <span className="us-tile-val num">{value}</span>
      {sub && <span className="us-tile-sub">{sub}</span>}
    </div>
  )
}

// The weeks as columns, Monday to Sunday, the last one this week so far. Hours and meetings split into
// the part in a series (at the foot) and one-off meetings; words, yours under what you heard.
function WeekBars({ weeks: all, metric }) {
  // (A year of weeks begins with the first that has a meeting, thirteen at least.)
  const weeks = all.length > 14 ? all.slice(Math.min(Math.max(0, all.findIndex((w) => w.n > 0)), all.length - 13)) : all
  const split = metric === 'hours' || metric === 'meetings'
  const val = (w) => (metric === 'hours' ? [w.rec * 1000, (w.seconds - w.rec) * 1000] : metric === 'meetings' ? [w.recN, w.n - w.recN] : metric === 'share' ? [w.talk ? pct(w.you, w.talk) : null] : [w.words, w.heard])
  const axis = (v) => (metric === 'hours' ? time(v) : metric === 'share' ? `${Math.round(v)}%` : metric === 'words' ? compact(v) : (Math.round(v * 10) / 10).toLocaleString(locale()))
  const parts = split ? [{ key: 'meet', label: t('In a series') }, { key: 'once', label: t('One-off') }] : metric === 'words' ? [{ key: 'meet', label: t('Words you spoke') }, { key: 'once', label: t('Words heard') }] : [{ key: 'meet', label: t('You spoke') }]
  const say = (c) => {
    const w = c.w
    if (metric === 'hours') return w.rec && w.rec < w.seconds ? t('{time}, {part} of it in a series', { time: time(w.seconds * 1000), part: time(w.rec * 1000) }) : time(w.seconds * 1000)
    if (metric === 'meetings') return meetingsN(w.n)
    if (metric === 'share') return w.talk ? t('you spoke {pct}% of the talk', { pct: pct(w.you, w.talk) }) : t('who spoke isn\'t known')
    return t('{you} words spoken by you, {heard} heard', { you: num(w.words), heard: num(w.heard) })
  }
  const last = weeks.length - 1
  const sum = (w) => val(w).reduce((a, b) => a + (b || 0), 0)
  // A round number of hours or minutes at the top, and the average of the weeks that are over.
  const most = Math.max(...weeks.map(sum), 0)
  const step = most > 3600000 ? 3600000 : 600000
  const over = weeks.slice(0, -1)
  over.splice(0, over.findIndex((w) => w.n > 0)) // (not the weeks before the first meeting)
  return (
    <Columns className="mi-weeks" label={t('{metric} by week', { metric: t(METRICS.find((m) => m[0] === metric)[1]) })} parts={parts} fmt={axis} say={say} rest={last}
      top={metric === 'share' ? 100 : metric === 'hours' ? nice(most / step) * step : null} average={split && over.length >= 2 ? over.reduce((a, w) => a + sum(w), 0) / over.length : null}
      cols={weeks.map((w, i) => ({ key: w.week, tick: day(w.week), name: i === last ? t('This week so far') : t('Week of {date}', { date: day(w.week) }), values: val(w), now: i === last, w }))} />
  )
}

// When in the week you meet: a square for each weekday and hour (8 to 6 at least, wider when your
// meetings are), darker for more time in meetings in it over the range, at the quartiles of the
// hours that have any. On hover: the hour, the time and how many meetings.
// Its squares are mi-cell, not Usage's hm: Home's page is .hm too, and its height would stretch them.
function HourMap({ cells }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const by = new Map(cells.map((c) => [c[0] * 24 + c[1], c]))
  const hs = cells.map((c) => c[1])
  const h0 = Math.min(8, ...hs), h1 = Math.max(18, ...hs.map((h) => h + 1))
  const n = h1 - h0
  const LEFT = 34, TOP = 16, GAP = 3
  const cw = Math.max(9, Math.floor((width - LEFT) / n) - GAP)
  const ch = Math.max(14, Math.min(22, cw))
  const vals = cells.map((c) => c[2]).filter((v) => v > 0).sort((a, b) => a - b)
  const q = [0.25, 0.5, 0.75].map((p) => vals[Math.floor(p * (vals.length - 1))] || 0)
  const lvl = (v) => (v <= 0 ? 0 : v <= q[0] ? 1 : v <= q[1] ? 2 : v <= q[2] ? 3 : 4)
  const W = LEFT + n * (cw + GAP), H = TOP + 7 * (ch + GAP)
  const every = cw + GAP < 30 ? 3 : 2
  const hv = hover && by.get(hover.d * 24 + hover.h)
  const legend = t('Less {scale} More').split('{scale}')
  // Drawn once its room is known, so it's never wider than the card for a moment.
  if (!width) return <div className="us-heat mi-heat" data-tone="meet" ref={ref} />
  return (
    <div className="us-heat mi-heat" data-tone="meet" ref={ref}>
      <svg width={W} height={H} role="img" aria-label={t('Time in meetings by weekday and hour')} onPointerLeave={() => setHover(null)}>
        {Array.from({ length: n }, (_, i) => h0 + i).filter((h) => h % every === 0).map((h) => <text key={h} x={LEFT + (h - h0) * (cw + GAP)} y={10} className="axis-label">{hourName(h)}</text>)}
        {Array.from({ length: 7 }, (_, d) => <text key={d} x={0} y={TOP + d * (ch + GAP) + ch - 4} className="axis-label">{weekday(d)}</text>)}
        {Array.from({ length: 7 }, (_, d) => Array.from({ length: n }, (_, i) => {
          const h = h0 + i, c = by.get(d * 24 + h)
          const x = LEFT + i * (cw + GAP), y = TOP + d * (ch + GAP)
          return <rect key={`${d}-${h}`} x={x} y={y} width={cw} height={ch} rx="3" className={`mi-cell l${lvl(c?.[2] || 0)}${hover?.d === d && hover?.h === h ? ' hl' : ''}`} onPointerEnter={() => setHover({ d, h, x, y })} />
        }))}
      </svg>
      {hover && (
        <div className="tooltip us-tip" style={{
          ...(hover.x < (width || W) / 2 ? { left: hover.x } : { right: Math.max(0, (width || W) - hover.x - cw) }),
          ...(hover.y > H / 2 ? { top: hover.y - 6, transform: 'translateY(-100%)' } : { top: hover.y + ch + 6 }),
        }}>
          <div className="muted small">{`${weekday(hover.d, 'long')} · ${hourName(hover.h)}–${hourName((hover.h + 1) % 24)}`}</div>
          <div>{hv ? (hv[3] === 1 ? t('{time} in {n} meeting', { time: time(hv[2] * 1000), n: hv[3] }) : t('{time} in {n} meetings', { time: time(hv[2] * 1000), n: hv[3] })) : t('No meetings')}</div>
        </div>
      )}
      <div className="us-legend" style={{ maxWidth: W }}><span>{legend[0].trim()}</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`hm-key l${l}`} />)}<span>{legend[1]?.trim()}</span></div>
    </div>
  )
}

// A name in its own color, the same wherever it shows (People's map, lists, a person's page).
const hashOf = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h }
export const colorOf = (id) => `var(--series-${(hashOf(id) % 8) + 1})`
export const initial = (name) => (String(name).trim()[0] || '?').toUpperCase()
export const Avatar = ({ id, name, big = false }) => <span className={`mi-av${big ? ' big' : ''}`} style={{ '--av': colorOf(id) }} aria-hidden="true">{initial(name)}</span>

// The series and the people that take the most of it, each opening where it leads.
const Series = ({ data, onOpen }) => (
  <Part id="series" title={t('Series')} end={<span className="muted small">{t('{pct}% of the time', { pct: pct(data.recurring.seconds, data.seconds) })}</span>}>
    <Rows tone="meet" rows={data.series.map((s) => ({ key: s.key, name: s.title, sub: meetingsN(s.n), value: time(s.seconds * 1000), share: s.seconds / (data.series[0].seconds || 1), title: t('Open the latest, {date}', { date: day(s.last) }), onClick: () => onOpen?.(s.id) }))} />
  </Part>
)
const People = ({ data, onPerson, onPeople }) => (
  <Part id="people" title={t('People')} end={<button type="button" className="link-btn mi-all" onClick={onPeople}>{data.met.n === 1 ? t('{n} person', { n: 1 }) : t('All {n} people', { n: num(data.met.n) })}</button>}>
    <Rows tone="meet" rows={data.people.slice(0, 5).map((p) => ({ key: p.id, icon: <Avatar id={p.id} name={p.name} />, name: p.name, sub: meetingsN(p.n), value: time(p.s * 1000), share: p.s / (data.people[0].s || 1), title: t('Open {name}', { name: p.name }), onClick: () => onPerson?.(p.id) }))} />
  </Part>
)
// A day of the week's average.
function Weekdays({ data }) {
  const v = data.weekdays.map((w) => (w.days ? (w.s / w.days) * 1000 : 0))
  const step = Math.max(...v) > 3600000 ? 3600000 : 600000
  return (
    <Part id="weekdays" title={t('By Day of the Week')} end={data.busiest && <span className="muted small">{t('Busiest: {date}, {time}', { date: day(data.busiest.date, { weekday: 'short', month: 'short', day: 'numeric' }), time: time(data.busiest.seconds * 1000) })}</span>}>
      <Columns label={t('Time in meetings, on average')} parts={[{ key: 'meet', label: t('On average') }]} fmt={time} top={nice(Math.max(...v) / step) * step} cols={v.map((x, i) => ({ key: i, tick: weekday(i), name: weekday(i, 'long'), values: [x] }))} />
    </Part>
  )
}

// What a talk number is based on: the meetings where who spoke is known (a call: your mic and the
// call's sound; a room: voices told apart, one of them you), and the ones left out, saying why.
function talkBasis(d) {
  const { told, untold } = d.talk
  const out = [told === 1 ? t('From {n} meeting where who spoke is known: on a call, your mic and the call\'s sound; in a room, voices told apart and one of them you.', { n: told }) : t('From {n} meetings where who spoke is known: on a call, your mic and the call\'s sound; in a room, voices told apart and one of them you.', { n: told })]
  if (untold.room) out.push(untold.room === 1 ? t('{n} in a room without the voices told apart isn\'t counted.', { n: untold.room }) : t('{n} in a room without the voices told apart aren\'t counted.', { n: untold.room }))
  if (untold.noyou) out.push(untold.noyou === 1 ? t('{n} with voices told apart, none of them known to be you, isn\'t counted.', { n: untold.noyou }) : t('{n} with voices told apart, none of them known to be you, aren\'t counted.', { n: untold.noyou }))
  if (untold.silent) out.push(untold.silent === 1 ? t('{n} with nothing transcribed isn\'t counted.', { n: untold.silent }) : t('{n} with nothing transcribed aren\'t counted.', { n: untold.silent }))
  return out.join(' ')
}

// The headline, by rules, the first that's true: a series that took a fifth of the time or more; half as
// many again as the days before, or half as many; someone in a third of the time or more; else how
// many there were. Under it, who took the most of it and when you mostly meet. (People come most time first.)
function headline(d, days) {
  const when = days === 'all' ? t('so far') : days === '365' ? t('in the last year') : t('in the last {n} days', { n: days })
  const s = d.series[0]
  const p = d.people[0]
  const was = d.prev?.meetings
  const c = d.heat.length && d.meetings >= ENOUGH ? d.heat.reduce((b, x) => (x[2] > b[2] ? x : b)) : null
  const who = p?.n >= 2 ? t('You spent the most time with {name}: {time} in {n} meetings.', { name: p.name, n: num(p.n), time: time(p.s * 1000) }) : null
  const mostly = c ? t('{day} around {hour} is when you meet most.', { day: weekday(c[0], 'long'), hour: hourName(c[1]) }) : null
  const all = d.meetings === 1 ? t('You had 1 meeting {when}.', { when }) : t('You had {n} meetings {when}.', { n: num(d.meetings), when })
  const vs = was ? (d.meetings > was ? t('Up from {was} in the {days} days before.', { was: num(was), days }) : d.meetings < was ? t('It was {was} in the {days} days before.', { was: num(was), days }) : t('As many as in the {days} days before.', { days })) : null
  const under = (...x) => x.filter(Boolean).slice(0, 2).join(' ')
  if (d.meetings >= ENOUGH && s?.n >= 3 && s.seconds >= d.seconds * 0.2) return { id: 'series', text: t('{series} took {pct}% of your meeting time {when}.', { series: s.title, pct: pct(s.seconds, d.seconds), when }), under: under(who, mostly) }
  if (d.meetings >= ENOUGH && was >= 3 && Math.abs(d.meetings - was) >= was / 2) return { id: 'change', text: all, under: under(vs, who, mostly) }
  if (d.meetings >= ENOUGH && p?.n >= 3 && p.s >= d.seconds / 3) return { id: 'person', text: t('You spent more time with {name} than anyone {when}: {time} in {n} meetings.', { name: p.name, when, n: num(p.n), time: time(p.s * 1000) }), under: under(vs, mostly) }
  return { id: 'count', text: all, under: under(vs, who, mostly) }
}

export function InsightsView({ onPerson, onOpen, onPeople }) {
  const [saved, setDays] = usePersisted('cc-mi-range', '90')
  const days = RANGES.some(([v]) => v === String(saved)) ? String(saved) : '90' // (6 months was one until 3.31)
  const [kind, setKind] = useState('all')
  const [metric, setMetric] = usePersisted('cc-mi-metric', 'hours')
  const [more, setMore] = useState(false)
  // Another range or kind picked: what was shown stays, dimmed and said to be loading, until the
  // new numbers come (they looked like the new range's, and weren't). An answer for one left since
  // isn't shown (usePoll).
  const { data, error, stale } = usePoll(`/meetings/insights?days=${days}&kind=${kind}`, 60_000)
  if (error && !data) return <p className="error-text small" role="alert">{error}</p>
  if (!data) return <div className="skeleton-rows"><div /><div /><div /></div>
  if (!data.total && !data.failed) {
    return (
      <Empty id="meetings" icon="meeting" className="mi-empty" title={t('No meetings to add up yet')}>
        <p className="muted small">{t('Record a meeting and it\'s added up here: how much time, in which series and with whom. All of it is worked out on this computer.')}</p>
        {data.recording > 0 && <p className="muted small">{t("The one recording now is counted once it ends.")}</p>}
      </Empty>
    )
  }
  const talk = data.talk.you + data.talk.others + data.talk.unknown
  const prev = data.prev?.meetings ? data.prev : null
  const known = data.byKind.filter((k) => k.talk > 0)
  const youPct = pct(data.talk.you, talk)
  const head = data.meetings ? headline(data, days) : null
  const was = (show) => (prev ? t('{was} the {days} days before', { was: show(prev), days: data.days }) : null)
  const none = data.prev && !prev ? t('none the {days} days before', { days: data.days }) : null
  const peak = data.heat.length ? data.heat.reduce((b, x) => (x[2] > b[2] ? x : b)) : null
  return (
    <div className={`mi${stale ? ' mi-stale' : ''}`} aria-busy={stale || undefined}>
      <Bar className="mi-bar" choices={RANGES} value={days} onPick={setDays} busy={stale} range={range(data, days)}>
        {stale && (error ? <span className="error-text small" role="alert">{error}</span> : <span className="muted small mi-loading" role="status"><Icon name="refresh" size={12} className="spin" /> {t('Loading…')}</span>)}
        {data.kinds.length > 1 && <Pick className="mi-kinds" label={t('Kind of meeting')} value={kind} onPick={setKind} choices={[['all', t('All kinds')], ...data.kinds.map((k) => [k.id, `${t(KINDS[k.id])} (${k.n})`])]} />}
      </Bar>
      {data.failed > 0 && <p className="error-text small" data-failed>{data.failed === 1 ? t("{n} meeting couldn't be read, so it isn't counted.", { n: data.failed }) : t("{n} meetings couldn't be read, so they aren't counted.", { n: data.failed })}</p>}
      {kind !== 'all' && <p className="muted small mi-why">{t(KINDS[kind])}: {t(KIND_WHY[kind])}</p>}
      {!data.meetings ? <Empty id="range" icon="meeting" className="quiet" title={kind === 'all' ? t('No recorded meetings in this range.') : t('No meetings of this kind in this range.')}>{kind === 'all' && days !== 'all' && <p className="muted small">{t('A longer range, or All, has the ones before it.')}</p>}</Empty> : (
        <>
          <Headline id={head.id} more={head.under}>{head.text}</Headline>
          <Tiles className="mi-tiles">
            <Stat stat="meetings" label={t('Meetings')} value={num(data.meetings)} why={t('Recorded meetings; the calendar\'s other meetings aren\'t counted.')} sub={was((p) => num(p.meetings)) || (days === '365' ? null : none) || t('since {date}', { date: day(data.from, { month: 'short', day: 'numeric', year: 'numeric' }) })} />
            <Stat stat="time" label={t('Time in meetings')} value={time(data.seconds * 1000)} why={t('How long each was recorded.')} sub={was((p) => time(p.seconds * 1000)) || t('{time} each, on average', { time: time((data.seconds / data.meetings) * 1000) })} />
            {data.met.n > 0 && <Stat stat="people" label={t('People you met')} value={num(data.met.n)} why={t('Everyone invited or named on a transcript, you left out, and rooms, groups and mailboxes left out too.')} sub={data.met.fresh != null && data.met.fresh < data.met.n ? t('{n} for the first time', { n: data.met.fresh }) : null} />}
            {data.talk.told > 0 && <Stat stat="talk" label={t('You spoke')} value={`${youPct}%`} why={talkBasis(data)} sub={prev?.talk.told ? was((p) => `${pct(p.talk.you, p.talk.all)}%`) : t('of the talk')} />}
          </Tiles>
          {data.weeks.length > 1 && (
            <Part id="weeks" title={t('Week by Week')} end={<Pick value={metric} onPick={setMetric} label={t('Which figure')} choices={METRICS.map(([k, l]) => [k, t(l)])} />}>
              <WeekBars weeks={data.weeks} metric={metric} />
              {(metric === 'share' || metric === 'words') && <p className="muted small">{t('Only meetings where who spoke is known.')}</p>}
            </Part>
          )}
          {data.total < ENOUGH && <Empty id="few" icon="info" className="quiet" title={t('{n} of {of} meetings so far', { n: data.total, of: ENOUGH })}><p className="muted small">{t('After {of}: when in the week you meet, the series that take your time and who you spend it with.', { of: ENOUGH })}</p></Empty>}
          {(data.recurring.n > 0 || data.people.length > 0) && <div className="in-two">
            {data.recurring.n > 0 && <Series data={data} onOpen={onOpen} />}
            {data.people.length > 0 && <People data={data} onPerson={onPerson} onPeople={onPeople} />}
          </div>}
          {data.meetings >= ENOUGH && peak && (
            <Part id="when" title={t('When You Meet')} end={<span className="muted small">{t('most: {day} {hour}', { day: weekday(peak[0]), hour: hourName(peak[1]) })}</span>}>
              <HourMap cells={data.heat} />
            </Part>
          )}
          <More what={t('Days of the week, your share of the talk, how it\'s counted')} open={more} setOpen={setMore}>
            {data.meetings >= ENOUGH && <Weekdays data={data} />}
            {known.length > 0 && (
              <Part id="talk" title={t('Your Share of the Talk')} end={<span className="muted small">{t('by kind of meeting')}</span>}>
                <Rows tone="meet" rows={known.map((k) => ({ key: k.id, name: t(KINDS[k.id]), title: t(KIND_WHY[k.id]), sub: meetingsN(k.n), value: `${pct(k.you, k.talk)}%`, share: k.you / k.talk }))} />
              </Part>
            )}
            <Signals s={data.signals} />
            <Part id="counted" title={t('How It\'s Counted')}>
              <p className="muted small mi-lede">{data.total === 1 ? t('Worked out on this computer from {n} recorded meeting, its transcript and invite. The calendar\'s other meetings aren\'t counted. Nothing here is sent anywhere, and none of it scores anyone.', { n: data.total }) : t('Worked out on this computer from {n} recorded meetings, their transcripts and invites. The calendar\'s other meetings aren\'t counted. Nothing here is sent anywhere, and none of it scores anyone.', { n: num(data.total) })}{data.archived ? ` ${t('Archived meetings are left out, as they are from search.')}` : ''}</p>
              {data.talk.told > 0 && <p className="muted small mi-basis" data-basis="talk">{talkBasis(data)}</p>}
            </Part>
          </More>
        </>
      )}
    </div>
  )
}
// "Sep 28 – Dec 27", and the year where it isn't this one.
function range(d, days) {
  const to = new Date()
  const from = new Date(`${d.from}T12:00`)
  const f = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', ...(from.getFullYear() !== to.getFullYear() ? { year: 'numeric' } : {}) })
  try { return days === 'all' ? t('since {date}', { date: f.format(from) }) : f.formatRange(from, to) } catch { return `${f.format(from)} – ${f.format(to)}` }
}

// The signals: what each is worked out from under its name, and only the ones there's something to say of.
function Signals({ s }) {
  const list = [
    s.questions.meetings > 0 && { id: 'questions', icon: 'chat', name: t('Questions you asked'), value: t('{n} a meeting', { n: (Math.round((s.questions.n / s.questions.meetings) * 10) / 10).toLocaleString(locale()) }), how: t('Your lines with a question mark, in meetings where who spoke is known.') },
    s.longest.meetings > 0 && { id: 'longest', icon: 'meeting', name: t('Your longest stretch'), value: span(s.longest.s), how: t('Your longest run of talking with nobody else between, on average.') },
    s.ranOver.of > 0 && { id: 'ranOver', icon: 'clock', name: t('Meetings that ran over'), value: t('{n} of {of}', { n: s.ranOver.n, of: s.ranOver.of }), of: s.ranOver.n / s.ranOver.of, how: t("The recording's end against the invite's, 5 minutes or more past it. Only meetings with an invite's times.") },
    s.backToBack.days > 0 && { id: 'backToBack', icon: 'calendar', name: t('Back to back'), value: s.backToBack.days === 1 ? t('{n} day', { n: 1 }) : t('{n} days', { n: s.backToBack.days }), how: t('Days with 3 or more recorded meetings under 5 minutes apart.') },
    s.followed.of > 0 && { id: 'followed', icon: 'check', name: t('Action items done'), value: t('{n} of {of}', { n: s.followed.done, of: s.followed.of }), of: s.followed.done / s.followed.of, how: t('Yours from the summaries, ticked or marked done.') },
  ].filter(Boolean)
  if (!list.length) return null
  return (
    <Part id="signals" title={t('In Your Meetings')}>
      <Rows tone="meet" most={9} rows={list.map((x) => ({ key: x.id, icon: <Icon name={x.icon} size={15} />, name: x.name, sub: x.how, value: x.value, share: x.of || 0, data: { 'data-signal': x.id, ...(x.of == null ? { 'data-nobar': '' } : {}) } }))} />
    </Part>
  )
}
