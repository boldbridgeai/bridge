import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import { Dialog } from '../meetings/tools.jsx'
import { openToKeep, memoryTab } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { Days, Weeks, time } from './charts.jsx'
import { said, actOf, going, unit, FOCUS } from './coach.js'
import { WEEKS, range, shortDay, num } from './week.js'
import YearMap, { Tile, streaks, ymd } from './YearMap.jsx'
import { fmtTokens } from '../Usage.jsx'
import { usePersisted } from '../layout.jsx'

// Insights › You (server/insightsyou.js): the week in a line or two and four numbers at most; where
// your time went and your agents'; what they did while you were away; where you were; time saved, an
// estimate that says how it's worked out; what you can do better, and what you're working on; and each
// week over time. Your own time is a record this computer keeps for you, with its switch and Delete
// This Record at the foot.
const HOUR = 3600000
const MIN = 60000

function Head({ id, title, children }) {
  return <header className="ip-sec-head"><h3 id={id}>{title}</h3>{children}</header>
}
export const Which = ({ which, setWhich }) => (
  <div className="seg small-seg" role="tablist" aria-label={t('Which week')}>
    {WEEKS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={which === id} className={which === id ? 'on' : ''} onClick={() => setWhich(id)}>{t(label)}</button>)}
  </div>
)
export const Range = ({ w, which }) => <span className="muted small ip-range">{range(w)}{which === 'now' ? ` · ${t('so far')}` : ''}</span>

// Nothing of yours or your agents' in a week: its parts have nothing to say, so they're left out.
export const bare = (w) => !w.you.min && !w.agents.ms

// ---------- When a file of it can't be read ----------
// A record that can't be read just now, or that was damaged, is said at the top: nothing of it is
// guessed, and nothing written over it (server/mytime.js, myweeks.js). record: off since it was damaged,
// until you turn it on. (A damaged file kept aside is said at the foot, by the record: ASIDE.)
const TROUBLE = {
  'record unread': (x) => t('The record of your time can\'t be read just now ({why}), so your own time isn\'t here and nothing is being kept. The file is left as it is, and tried again.', { why: x.code }),
  'record damaged': () => t('The record of your time was damaged, so it began again and is off. Turn it on at the foot of this page to keep it from now.'),
  'weeks unread': (x) => t('The weeks kept so far can\'t be read just now ({why}). They\'re left as they are, and tried again.', { why: x.code }),
  'weeks unsaved': (x) => t('Last week couldn\'t be kept on this computer\'s disk ({why}). It\'s tried again every hour.', { why: x.code }),
  'yours unread': (x) => t('What you\'re working on can\'t be read just now ({why}). It\'s left as it is, and tried again.', { why: x.code }),
}
export function Trouble({ list }) {
  const say = (list || []).filter((x) => TROUBLE[`${x.what} ${x.why}`])
  return say.length > 0 && <div className="iy-trouble" role="status" data-trouble={say.map((x) => `${x.what} ${x.why}`).join()}>{say.map((x) => <p key={`${x.what}${x.why}`}><Icon name="alert" size={13} /> <span>{TROUBLE[`${x.what} ${x.why}`](x)}</span></p>)}</div>
}

// What's done at the computer itself, or on a phone it keeps (server/insightsyou.js person): said
// where, in place of a button that would be refused. (The app only where there is one.)
const notHere = (may, what) => (!may.keepFirst && !may.app ? t('{what} in Bridge AI on {computer} itself, or on a phone paired with it.', { what, computer: may.computer }) : may.keepFirst ? t('Keep this phone in Bridge AI on {computer} first. {what} here after that.', { computer: may.computer, what }) : t('{what} in the Bridge AI app on {computer}, or on a phone paired with it.', { what, computer: may.computer }))

// ---------- The week ----------
function change(r) {
  if (!r?.before?.hours || !r.hours) return null
  const p = Math.round(((r.hours - r.before.hours) / r.before.hours) * 100)
  if (!p) return t('Same as the week before')
  return p > 0 ? t('{pct}% more than the week before', { pct: p }) : t('{pct}% less than the week before', { pct: -p })
}
const sessions = (n) => (n === 1 ? t('{n} session', { n }) : t('{n} sessions', { n }))

// w: the week (insightsyou.js shown); r: the same week's recap (insights.js), for Share Your Week,
// the week before and your working week.
export function WeekTop({ w, r, which, setWhich, onShare }) {
  const own = w.you.min != null
  const worked = w.agents.ms > 0
  const m = r?.meetings
  const agents = time(w.agents.ms)
  const line = own && worked ? t('You spent {you} in Bridge AI, and your agents worked {agents}. {away} of that was while you were away.', { you: time(w.you.min * MIN), agents, away: time(w.away.ms) })
    : own && w.you.min > 0 ? t('You spent {you} in Bridge AI. Your agents did no work.', { you: time(w.you.min * MIN) })
      : worked ? t('Your agents worked {agents}, {away} of it while you were away.', { agents, away: time(w.away.ms) })
        : which === 'last' ? t('No sessions with your agents last week.') : t('No sessions with your agents this week yet.')
  const vs = which === 'last' && worked ? change(r) : null
  return (
    <section className="ip-sec ip-week" aria-labelledby="ip-week-h" data-week={which} data-section="week">
      <Head id="ip-week-h" title={t('Your Week')}><Which which={which} setWhich={setWhich} /><Range w={w} which={which} /></Head>
      <p className="iy-lead" data-lead>{line}{m?.n > 0 && ` ${t('Meetings took {meetings} h, which leaves {left} h of your {week}-hour week.', { meetings: m.hours, left: m.left, week: m.workWeek })}`}</p>
      {bare(w) && <p className="muted small ip-none" data-bare>{t('Where your time went, what your agents did while you were away and the time saved show here once there\'s a week to go by.')}</p>}
      {(w.you.min > 0 || worked || m?.n > 0) && (
        <div className="ins-stats ip-stats">
          {own && <div data-stat="you"><b>{time(w.you.min * MIN)}</b><span>{t('Your time')}</span>{w.you.since && <small>{t('kept since {date}', { date: shortDay(w.you.since) })}</small>}</div>}
          <div data-stat="agents"><b>{agents}</b><span>{t('Agents worked')}</span><small>{sessions(w.agents.sessions)}</small></div>
          <div data-stat="away"><b>{time(w.away.ms)}</b><span>{t('While you were away')}</span>{worked && <small>{t('{pct}% of their time', { pct: Math.round((w.away.ms / w.agents.ms) * 100) })}</small>}</div>
          {m && <div data-stat="meetings" title={t('Meetings recorded on this computer. Your working week is the days and hours in {place}.', { place: where('find-a-time') })}><b>{time(m.hours * HOUR)}</b><span>{t('In meetings')}</span><small>{m.n === 1 ? t('{n} meeting', { n: 1 }) : t('{n} meetings', { n: m.n })}</small></div>}
        </div>
      )}
      {vs && <p className="muted small ip-vs">{t('Agents: {change}', { change: vs })}</p>}
      <div className="ip-week-foot">
        {r?.sessions > 0 && <button type="button" className="btn ip-share" onClick={onShare}><Icon name="export" size={13} /> {t('Share Your Week')}</button>}
        <p className="muted small">
          {t('On Monday, last week comes as a notification.')}{' '}
          <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'notifications' } }))}>{t('Notifications')}</button>
        </p>
      </div>
    </section>
  )
}

// ---------- Your year ----------
// A square a day, as far back as each is known: agents' time and yours from the weeks kept, meetings
// from Meeting Insights, tokens from the agents' logs.
const YEAR = [['agents', tx('Agents')], ['you', tx('You')], ['meetings', tx('Meetings')], ['tokens', tx('Tokens')]]
export function YourYear({ year }) {
  const [pick, setPick] = usePersisted('cc-insights-year', 'agents')
  const has = YEAR.filter(([k]) => Object.keys(year?.[k] || {}).length)
  if (!has.length) return null
  const [key, label] = has.find(([k]) => k === pick) || has[0]
  const fmt = key === 'tokens' ? fmtTokens : time
  const by = year[key]
  const values = new Map(Object.entries(by))
  const first = [...values.keys()].sort()[0]
  const days = []
  for (let d = new Date(`${first}T12:00`); ymd(d) <= ymd(new Date()); d.setDate(d.getDate() + 1)) days.push({ date: ymd(d), v: by[ymd(d)] || 0, active: by[ymd(d)] > 0 })
  const st = streaks(days)
  const top = days.reduce((a, d) => (d.v > (a?.v || 0) ? d : a), null)
  const nDays = (n) => (n === 1 ? t('{n} day', { n }) : t('{n} days', { n }))
  return (
    <section className="ip-sec iy-line iy-year" aria-labelledby="iy-year-h" data-section="year">
      <Head id="iy-year-h" title={t('Your Year')}>
        {has.length > 1 && <div className="seg small-seg" role="tablist" aria-label={t('Which figure')}>
          {has.map(([k, l]) => <button key={k} type="button" role="tab" data-year={k} aria-selected={k === key} className={k === key ? 'on' : ''} onClick={() => setPick(k)}>{t(l)}</button>)}
        </div>}
      </Head>
      <YearMap values={values} label={t(label)} tip={(d) => by[d] > 0 && <div><b>{fmt(by[d])}</b></div>} />
      <div className="us-tiles">
        <Tile stat="active" label={t('Active days')} value={num(values.size)} sub={t('since {date}', { date: new Date(`${first}T12:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric', ...(first.slice(0, 4) !== ymd(new Date()).slice(0, 4) ? { year: 'numeric' } : {}) }) })} />
        <Tile stat="streak" label={t('Streak')} value={nDays(st.cur)} sub={t('longest {n}', { n: st.best })} />
        <Tile stat="busiest" label={t('Busiest day')} value={fmt(top.v)} sub={shortDay(top.date)} />
      </div>
    </section>
  )
}

// ---------- Where your time went ----------
const PARTS = { agents: tx('Agents'), chief: tx('Chief of Staff'), meetings: tx('Meetings & Dictations'), studio: tx('Studio'), tools: tx('Tools'), bots: tx('Bots'), mail: tx('Mail & Calendar'), home: tx('Home & Today'), insights: tx('Insights'), settings: tx('Settings'), other: tx('Everything else') }
const BY = [['projects', tx('Projects')], ['spaces', tx('Spaces')], ['parts', tx('Parts of Bridge AI')]]

// Rows of a name, your time and your agents', with a bar for the agents' share.
function Two({ rows, own, agents = true, nameless }) {
  const [all, setAll] = useState(false)
  const top = Math.max(...rows.map((r) => (agents ? r.agents : r.you)), 1)
  const shown = all ? rows : rows.slice(0, 6)
  return (
    <div className="iy-rows" role="table">
      <div className="iy-row head" role="row" data-cols={own && agents ? 2 : 1}><span role="columnheader">{t('Name')}</span><span className="iy-rbar" />{own && <span role="columnheader">{t('You')}</span>}{agents && <span role="columnheader">{t('Agents')}</span>}</div>
      {shown.map((r) => (
        <div key={r.name ?? ''} className="iy-row" role="row" data-cols={own && agents ? 2 : 1}>
          <span role="cell" className="iy-name" title={r.name ?? nameless}>{r.name ?? nameless}</span>
          <span className="iy-rbar" aria-hidden="true"><i style={{ width: `${((agents ? r.agents : r.you) / top) * 100}%` }} /></span>
          {own && <span role="cell" className="num">{r.you ? time(r.you) : '–'}</span>}
          {agents && <span role="cell" className="num">{r.agents ? time(r.agents) : '–'}</span>}
        </div>
      ))}
      {rows.length > 6 && <button type="button" className="link-btn iy-more" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show {n} more', { n: rows.length - 6 })}</button>}
    </div>
  )
}
export function WhereTime({ w, which, record }) {
  const [by, setBy] = useState('projects')
  const own = w.you.min != null
  const parts = own ? Object.entries(w.you.parts).sort((a, b) => b[1] - a[1]).map(([k, m]) => ({ name: t(PARTS[k] || PARTS.other), you: m * MIN, agents: 0 })) : []
  const rows = by === 'projects' ? w.projects : by === 'spaces' ? w.spaces : parts
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-where-h" data-section="where">
      <Head id="iy-where-h" title={t('Where Your Time Went')} />
      {own && w.you.min > 0 && <Days dates={daysOf(w)} today={w.today} label={t('Your time in Bridge AI, by day')} parts={[{ key: 'one', label: t('You'), values: w.you.daily.map((m) => m * MIN) }]} />}
      {!own && record.why !== 'unread' && <p className="muted small ip-none" data-unkept>{record.on ? t('Your own time is kept from {date} on. Before that, only your agents\' is known.', { date: shortDay(record.since) }) : t('The record of your time is off, so only your agents\' is here. Turn it on at the foot of this page.')}</p>}
      <div className="seg small-seg iy-by" role="tablist" aria-label={t('By')}>
        {BY.filter(([k]) => own || k !== 'parts').map(([k, label]) => <button key={k} type="button" role="tab" data-by={k} aria-selected={by === k} className={by === k ? 'on' : ''} onClick={() => setBy(k)}>{t(label)}</button>)}
      </div>
      {rows.length ? <Two rows={rows} own={own} agents={by !== 'parts'} nameless={by === 'spaces' ? t('Spaces closed since') : t('Everything else')} />
        : <p className="muted small ip-none">{by === 'spaces' ? t('No time in a space {week}.', { week: said2(which) }) : t('No time in a project {week}.', { week: said2(which) })}</p>}
    </section>
  )
}
const said2 = (which) => (which === 'last' ? t('last week') : t('this week yet'))
const daysOf = (w) => Array.from({ length: 7 }, (_, i) => { const d = new Date(`${w.from}T00:00`); d.setDate(d.getDate() + i); return d.toLocaleDateString('en-CA') })

// ---------- While you were away ----------
const at = (iso) => new Date(iso).toLocaleString(locale(), { weekday: 'long', hour: 'numeric', minute: '2-digit' })
const once = (n) => (n === 1 ? t('one') : num(n))
function Computers({ which, mine }) {
  const { data: got, error, stale } = usePoll(`/insights/you/computers?week=${which}`, 10 * 60 * 1000)
  const data = stale ? null : got // (the other week's, until this one's comes)
  const waiting = !data && !error
  const [slow, setSlow] = useState(false)
  useEffect(() => { setSlow(false); if (!waiting) return; const id = setTimeout(() => setSlow(true), 1500); return () => clearTimeout(id) }, [waiting, which])
  if (error && !data) return <p className="muted small ip-none">{t('Your other computers couldn\'t be asked: {why}', { why: error })}</p>
  if (waiting && slow) return <p className="muted small ip-none" role="status">{t('Asking your other computers…')}</p>
  if (!data?.computers?.length) return null
  return (
    <div className="iy-sub" data-computers>
      <h4>{t('On your computers')}</h4>
      <ul className="iy-list">
        <li><span className="iy-name"><Icon name="laptop" size={13} /> {t('This computer')}</span><b className="num">{time(mine)}</b></li>
        {data.computers.map((c) => (
          <li key={c.id} data-state={c.state}>
            <span className="iy-name" title={c.name}><Icon name="laptop" size={13} /> {c.name}</span>
            {c.state === 'ok' && c.sessions > 0 && <span className="muted small iy-with" data-with>{[sessions(c.sessions), c.tools.map((x) => `${x.label} ${time(x.ms)}`).join(', '), c.projects.map((p) => `${p.name} ${time(p.ms)}`).join(', ')].filter(Boolean).join(' · ')}</span>}
            {c.state === 'ok' ? <b className="num">{time(c.ms)}</b>
              : <span className="muted small">{c.state === 'offline' ? t('Offline, so its hours aren\'t here') : c.state === 'older' ? t('Update Bridge AI on it to see its hours') : t('Couldn\'t be read: {why}', { why: c.why })}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
export function Away({ w, which, record }) {
  const a = w.away
  const worked = w.agents.ms > 0
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-away-h" data-section="away">
      <Head id="iy-away-h" title={t('While You Were Away')} />
      {!worked ? <p className="muted small ip-none">{t('Your agents did no work {week}.', { week: said2(which) })}</p> : <>
        <p className="iy-lead">
          {a.ms ? t('Agents worked {time} with you elsewhere.', { time: time(a.ms) }) : t('Agents worked only while you were there.')}
          {a.longest && ` ${t('Their longest stretch alone was {time}, from {when}.', { time: time(a.longest.ms), when: at(a.longest.at) })}`}
          {' '}{a.most > 1 ? t('At most {most} worked at once, and {typical} typically.', { most: once(a.most), typical: once(a.typical) }) : t('Never two at once.')}
        </p>
        <Days dates={daysOf(w)} today={w.today} label={t('Agents\' time, by day')} parts={[{ key: 'away', label: t('You were away'), values: a.daily }, { key: 'there', label: t('You were there'), values: w.agents.daily.map((v, i) => Math.max(0, v - a.daily[i])) }]} />
        {a.by !== 'record' && <p className="muted small ip-none" data-by-messages>{record.why === 'unread' ? t('While the record can\'t be read, the time you were there is worked out from when you wrote to an agent.') : record.on ? t('For days before {date}, the time you were there is worked out from when you wrote to an agent.', { date: shortDay(record.since) }) : t('With the record of your time off, the time you were there is worked out from when you wrote to an agent.')}</p>}
        {w.agents.waiting > 0 && <p className="small ip-none" data-waiting>{t('They waited {time} for you, asking {n} times.', { time: time(w.agents.waiting), n: w.agents.asks })}</p>}
        <div className="iy-tools">{w.agents.tools.map((x) => <span key={x.kind}><AgentMark kind={x.kind} label={x.label} size={15} /> {x.label} <b className="num">{time(x.ms)}</b></span>)}</div>
      </>}
      <Computers which={which} mine={w.agents.ms} />
    </section>
  )
}

// ---------- From where ----------
const FROM = [['computer', 'laptop', tx('This computer')], ['phone', 'phone', tx('Your phone')], ['other', 'laptop', tx('Another computer')]]
export function FromWhere({ w }) {
  if (w.you.min == null) return null
  const rows = FROM.map(([k, icon, label]) => ({ k, icon, label, min: w.you.from[k] || 0, did: w.did?.[k] || {} }))
  const s = w.screens
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-from-h" data-section="from">
      <Head id="iy-from-h" title={t('Where You Worked From')} />
      <div className="iy-from" role="table">
        <div role="row" className="head"><span role="columnheader">{t('From')}</span><span role="columnheader">{t('Time')}</span><span role="columnheader">{t('Messages')}</span><span role="columnheader">{t('Answers')}</span><span role="columnheader" title={t('Agents started')}>{t('Started')}</span></div>
        {rows.map((r) => (
          <div role="row" key={r.k} data-from={r.k}>
            <span role="cell" className="iy-name"><Icon name={r.icon} size={13} /> {t(r.label)}</span>
            {[r.min ? time(r.min * MIN) : '–', ...['messages', 'answers', 'started'].map((k) => (r.did[k] ? num(r.did[k]) : '–'))].map((v, i) => <span role="cell" className="num" key={i}>{v}</span>)}
          </div>
        ))}
      </div>
      <p className="muted small ip-none">{s.n ? (s.n === 1 ? t('Computer Use ran once, for {time}.', { time: time(s.seconds * 1000) }) : t('Computer Use ran {n} times, for {time} in all.', { n: s.n, time: time(s.seconds * 1000) })) : t('Computer Use didn\'t run.')}</p>
    </section>
  )
}

// ---------- Time saved, an estimate ----------
const RATES = [[0.5, tx('half an hour of yours')], [1, tx('an hour of yours')], [2, tx('two hours of yours')]]
function Num({ value, min, max, label, onSave }) {
  const [v, setV] = useState(String(value))
  useEffect(() => setV(String(value)), [value])
  const save = () => { const n = Math.round(Number(v)); if (v.trim() && n >= min && n <= max) { if (n !== value) onSave(n) } else setV(String(value)) }
  return <input className="iy-num" type="number" inputMode="numeric" min={min} max={max} value={v} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}
export function Saved({ w, how, onChanged }) {
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState(null)
  const s = w.saved
  const set = async (patch) => { setErr(null); try { await api('/insights/you/how', { method: 'POST', body: patch }); onChanged() } catch (e) { setErr(e.message) } }
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-saved-h" data-section="saved">
      <Head id="iy-saved-h" title={t('Time Saved')}><span className="iy-tag">{t('An estimate')}</span></Head>
      {!s.enough
        ? <p className="muted small ip-none">{t('Too little to go by yet: it takes an hour of agents\' work, 200 dictated words or one meeting\'s notes in a week.')}</p>
        : <>
          <p className="iy-lead">{t('Agents worked {agents}. You were with them for {with}.', { agents: time(s.agents.ms), with: time(s.agents.with) })}</p>
          <p className="iy-figure" data-saved><b>{t('About {time}', { time: time(s.ms) })}</b> <span className="muted">{t('of your own work saved, by this estimate')}</span></p>
        </>}
      <div>
        <button type="button" className="link-btn iy-how" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" size={11} className={`caret ${open ? 'rot90' : ''}`} /> {t('How this is worked out')}</button>
        {open && (
          <ul className="iy-lines">
            <li data-line="agents">
              <span>
                {t('Agents: {time} of work, each hour counted as', { time: time(s.agents.ms) })}{' '}
                <select className="us-select" value={how.rate} onChange={(e) => set({ rate: Number(e.target.value) })} aria-label={t('What an hour of an agent\'s work counts as')}>{RATES.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}</select>
                {t(', less the {time} you spent with them', { time: time(s.agents.with) })}
              </span>
              <b className="num">{time(s.agents.saved)}</b>
            </li>
            <li data-line="dictation">
              <span>
                {t('Dictation: {n} words, at', { n: num(s.dictation.words) })}{' '}
                <Num value={how.wpm} min={10} max={150} label={t('Words you type in a minute')} onSave={(wpm) => set({ wpm })} />{' '}
                {t('typed words a minute, less the {time} you spoke', { time: time(s.dictation.ms) })}
              </span>
              <b className="num">{time(s.dictation.saved)}</b>
            </li>
            <li data-line="notes">
              <span>
                {s.notes.n === 1 ? t('Meeting notes: {n} meeting, at', { n: 1 }) : t('Meeting notes: {n} meetings, at', { n: s.notes.n })}{' '}
                <Num value={how.note} min={0} max={120} label={t('Minutes saved by a meeting\'s notes')} onSave={(note) => set({ note })} />{' '}
                {t('minutes each')}
              </span>
              <b className="num">{time(s.notes.saved)}</b>
            </li>
          </ul>
        )}
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}

// ---------- What you can do better ----------
// One thing at a time: busy and what went wrong are the card's own.
function useDo(onData) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const run = async (path, body) => {
    setBusy(true); setErr(null)
    try { onData(await api(`/insights/you/${path}`, { method: 'POST', body })) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return { busy, err, run }
}
function Act({ act, primary = false }) {
  const a = actOf(act)
  return a && <button type="button" className={`btn small${primary ? ' primary' : ''}`} onClick={a[2]}><Icon name={a[1]} size={12} /> {t(a[0])}</button>
}
function Focus({ f, may, onData }) {
  const { busy, err, run } = useDo(onData)
  const g = going(f)
  return (
    <div className="iy-card iy-focus" data-focus={f.id} data-better={f.better == null ? '' : String(f.better)}>
      <p className="iy-over"><Icon name="flag" size={12} /> {t('You\'re working on')}</p>
      <h4>{t(FOCUS[f.id])}</h4>
      <p>{g.line} {g.then}</p>
      {f.weeks.length > 1 && <ol className="iy-steps" aria-label={t('Each week since')}>{f.weeks.map((x) => <li key={x.from}><span>{shortDay(x.from)}</span><b className="num">{unit(f.id, x.value)}</b></li>)}</ol>}
      <div className="iy-acts">
        <Act act={f.act} />
        {may.change && f.weeks.length > 0 && <button type="button" className="btn small" disabled={busy} onClick={() => run('focus/end', { done: true })}><Icon name="check" size={12} /> {t('Finish')}</button>}
        {may.change && <button type="button" className="link-btn" disabled={busy} onClick={() => run('focus/end', {})}>{t('Work on something else')}</button>}
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </div>
  )
}
// What Remember This keeps, word for word, and where: shown before it's pressed, and sent back with it.
const Keeps = ({ line }) => <p className="muted small iy-keeps" data-keeps>{line.project ? t('Remember This proposes to {project}\'s memory: "{text}"', { project: line.project, text: line.text }) : t('Remember This adds to About You: "{text}"', { text: line.text })}</p>
function Suggestion({ s, focused, may, onData }) {
  const { busy, err, run } = useDo(onData)
  const x = said(s)
  return (
    <li className="iy-card" data-suggestion={s.id}>
      <h4>{x.title} <span className="muted small">{s.id === 'open' ? t('now') : s.last ? t('last week') : t('this week')}</span></h4>
      <p>{x.why}</p>
      <div className="iy-acts">
        <Act act={s.act} primary />
        {may.change && <button type="button" className="btn small" disabled={busy} onClick={() => run('focus', { id: s.id })} title={focused ? t('In place of what you\'re working on now') : t('Keep an eye on this number, week by week')}><Icon name="flag" size={12} /> {t('Work on This')}</button>}
        {may.change && !s.kept && <button type="button" className="link-btn" disabled={busy} onClick={() => run('remember', { id: s.id, text: s.line.text })}>{t('Remember This')}</button>}
        <button type="button" className="link-btn" disabled={busy} onClick={() => run('not-now', { id: s.id })} title={t('Hidden for four weeks')}>{t('Not Now')}</button>
      </div>
      {may.change && !s.kept && <Keeps line={s.line} />}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </li>
  )
}
function Done({ d, may, onData }) {
  const { busy, err, run } = useDo(onData)
  return (
    <div className="iy-card" data-done={d.id}>
      <h4><Icon name="check" size={13} /> {t('Finished: {what}', { what: t(FOCUS[d.id]) })}</h4>
      <p>{d.id === 'open' ? t('{began} when you began, {last} by the end.', { began: unit(d.id, d.base), last: unit(d.id, d.last) }) : t('{began} a week when you began, {last} by the end.', { began: unit(d.id, d.base), last: unit(d.id, d.last) })}</p>
      {may.change && <div className="iy-acts"><button type="button" className="btn small" disabled={busy} onClick={() => run('remember', { id: d.id, done: d.at, text: d.line.text })}><Icon name="book" size={12} /> {t('Remember This')}</button></div>}
      {may.change && <Keeps line={d.line} />}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </div>
  )
}
export function Better({ data, onData }) {
  const [kept, setKept] = useState(null) // what Remember This just kept, and where
  const took = (d) => { if (d.remembered) { setKept(d.remembered); refetch('/memory') } onData(d) }
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-better-h" data-section="better">
      <Head id="iy-better-h" title={t('What You Can Do Better')} />
      {data.focus && <Focus f={data.focus} may={data.may} onData={took} />}
      {data.done.map((d) => <Done key={d.at} d={d} may={data.may} onData={took} />)}
      {kept && (
        <p className="small ip-none" role="status" data-kept><Icon name="check" size={12} /> {kept.project ? t('Proposed to {project}: "{text}" It waits in To Keep.', { project: kept.project, text: kept.text }) : t('Added to About You: "{text}"', { text: kept.text })}{' '}
          <button type="button" className="link-btn" onClick={() => (kept.project ? openToKeep() : (memoryTab({ all: true }), openMeetings()))}>{kept.project ? t('To Keep') : t('Memory')}</button>
        </p>
      )}
      {data.better.length > 0
        ? <ul className="iy-cards">{data.better.map((s) => <Suggestion key={s.id} s={s} focused={!!data.focus} may={data.may} onData={took} />)}</ul>
        : !data.focus && !data.done.length && <p className="muted small ip-none">{t('Nothing stands out. Suggestions come from a week\'s numbers, and only when there\'s enough to go by.')}</p>}
      {!data.may.change && (data.better.length > 0 || data.focus || data.done.length > 0) && <p className="muted small ip-none" data-not-here>{notHere(data.may, t('Work on This and Remember This are pressed'))}</p>}
    </section>
  )
}

// ---------- Over time ----------
const FIGS = [['agents', tx('Agents worked'), 'h'], ['away', tx('While you were away'), 'h'], ['you', tx('Your time'), 'h'], ['waiting', tx('Agents waited for you'), 'h'], ['remote', tx('From a phone or another computer'), 'h'], ['saved', tx('Time saved (estimate)'), 'h'], ['meetings', tx('In meetings'), 'h'], ['dictated', tx('Words dictated'), 'n']]
export function OverTime({ weeks, record }) {
  const [fig, setFig] = useState('agents')
  const has = FIGS.filter(([k]) => weeks.some((w) => w[k] != null))
  const [key, label, kind] = has.find(([k]) => k === fig) || has[0] || FIGS[0]
  const fmt = (v) => (kind === 'h' ? t('{n} h', { n: num(v) }) : t('{n} words', { n: num(v) }))
  return (
    <section className="ip-sec iy-line" aria-labelledby="iy-over-h" data-section="over">
      <Head id="iy-over-h" title={t('Over Time')}>
        {weeks.length >= 3 && <select className="us-select iy-fig" value={key} onChange={(e) => setFig(e.target.value)} aria-label={t('Which figure')}>{has.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>}
      </Head>
      {weeks.length >= 3
        ? <Weeks weeks={weeks.map((w) => ({ from: w.from, value: w[key] ?? null }))} fmt={fmt} axis={(v) => (kind === 'h' ? t('{n} h', { n: num(v) }) : num(v))} label={t('{figure}, by week', { figure: t(label) })} />
        : <p className="muted small ip-none">{!record.on ? t('Weeks aren\'t kept while the record of your time is off.') : weeks.length === 0 ? t('Each week is kept once it\'s over. After three, they show here side by side.') : t('Each week is kept once it\'s over. After three, they show here side by side ({n} so far).', { n: weeks.length })}</p>}
    </section>
  )
}

// ---------- The record ----------
const ASIDE = { weeks: tx('The weeks kept before were damaged, so they began again. The damaged file is kept beside the new one until you delete this record.'), yours: tx('What you were working on was damaged, so it began again. The damaged file is kept beside the new one until you delete this record.') }
export function Record({ record, may, trouble = [], onChanged }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async (fn) => { setBusy(true); setErr(null); try { await fn(); await onChanged(); setAsking(false) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  return (
    <section className="ip-sec iy-line iy-record" aria-labelledby="iy-record-h" data-section="record">
      <label className="iy-switch">
        <span><b id="iy-record-h">{t('Keep a Record of My Time')}</b>
          <span className="muted small">{t('Which minutes you were in Bridge AI, from which device, and in which part, project and space, with counts of messages, answers and agents started. Never your words, titles or file names. It isn\'t part of usage statistics, and it stays on this computer unless you press Write insights, which gives your weeks as numbers to the agent or key you pick.')}</span></span>
        <input type="checkbox" role="switch" className="tg" checked={record.on} disabled={busy || !(may.change || (may.off && record.on)) || record.why === 'unread'} onChange={(e) => { const on = e.target.checked; go(() => api('/insights/you/record', { method: 'POST', body: { on } })) }} />
      </label>
      {record.failed && <p className="error-text small" role="alert">{t('The last minutes couldn\'t be saved to this computer\'s disk ({why}). They\'re tried again.', { why: record.failed })}</p>}
      {trouble.filter((x) => x.why === 'aside').map((x) => <p key={x.what} className="muted small ip-none" data-aside={x.what}>{t(ASIDE[x.what])}</p>)}
      {may.change
        ? <p className="ip-none"><button type="button" className="link-btn danger" onClick={() => { setErr(null); setAsking(true) }}>{t('Delete This Record…')}</button></p>
        : <p className="muted small ip-none" data-not-here>{may.off && record.on && <>{t('You can turn it off here.')} </>}{notHere(may, may.off ? t('It\'s turned on again, and deleted,') : t('It\'s turned on or off, and deleted,'))}</p>}
      {err && !asking && <p className="error-text small" role="alert">{err}</p>}
      {asking && (
        <Dialog title={t('Delete this record?')} onClose={() => setAsking(false)}>
          <div className="mt-fix mt-confirm iy-del">
            <p>{t('Your minutes, what you did, every week kept so far, what you\'re working on, and a write-up made with them are deleted.')} {t("This can't be undone.")}</p>
            <p className="muted small">{t('Your agents\' own conversations, your meetings and your dictations stay, and so do the hours they show. Lines you had remembered stay in Memory.')}</p>
            {err && <p className="error-text small" role="alert">{err}</p>}
            <div className="mt-dialog-acts">
              <button type="button" className="btn" onClick={() => setAsking(false)}>{t('Cancel')}</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => go(() => api('/insights/you/record', { method: 'DELETE' }))}>{t('Delete')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
