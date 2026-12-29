import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch, BASE } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { openToKeep, memoryTab } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { usePersisted } from '../layout.jsx'
import { fmtTokens } from '../Usage.jsx'
import { fresh } from '../../../shared/fresh.js'
import { Days, time } from './charts.jsx'
import { said, actOf, going, unit, FOCUS } from './coach.js'
import { IN_MORE } from './open.js'
import { Menu, Numbers, Part, Rows, More } from './parts.jsx'
import Report, { useWriting } from './Report.jsx'
import { on } from './side.js'
import { writingMenu, Old } from './Write.jsx'
import { defaultWeek, range, num, useSpan, shortDay } from './week.js'
import OverviewMore from './OverviewMore.jsx'
import YearMap, { ymd, enough } from './YearMap.jsx'

// Insights › Overview (server/insightsyou.js): the report of the last 30 days first (Report.jsx), then the
// numbers, smaller: a line of figures, agents' hours by day, with you there or not, the projects and
// your year. A part with nothing to say isn't there, and the rest is in More, closed: things worth
// trying, each week, the record of your time. Nothing here counts your hours against anything or says
// how you did.

// ---------- When a file of it can't be read ----------
// A record that can't be read just now, or that was damaged, is said at the top: nothing of it is
// guessed, and nothing written over it (server/mytime.js, myweeks.js). record: off since it was damaged,
// until you turn it on. (A damaged file kept aside is said by the record's switch: OverviewMore.jsx.)
const TROUBLE = {
  'record unread': (x) => t('The record of your time can\'t be read just now ({why}), so your own time isn\'t here and nothing is being kept. The file is left as it is, and tried again.', { why: x.code }),
  'record damaged': () => t('The record of your time was damaged, so it began again and is off. Turn it on under More to keep it from now.'),
  'weeks unread': (x) => t('The weeks kept so far can\'t be read just now ({why}). They\'re left as they are, and tried again.', { why: x.code }),
  'weeks unsaved': (x) => t('Last week couldn\'t be kept on this computer\'s disk ({why}). It\'s tried again every hour.', { why: x.code }),
  'yours unread': (x) => t('What you keep an eye on can\'t be read just now ({why}). It\'s left as it is, and tried again.', { why: x.code }),
}
export function Trouble({ list }) {
  const tell = (list || []).filter((x) => TROUBLE[`${x.what} ${x.why}`])
  return tell.length > 0 && <div className="iy-trouble" role="status" data-trouble={tell.map((x) => `${x.what} ${x.why}`).join()}>{tell.map((x) => <p key={`${x.what}${x.why}`}><Icon name="alert" size={13} /> <span>{TROUBLE[`${x.what} ${x.why}`](x)}</span></p>)}</div>
}

// ---------- The numbers ----------
const COUNTS = [['merged', tx('Pull requests merged')], ['opened', tx('Pull requests opened')], ['commits', tx('Commits')], ['files', tx('Files changed')]]
// The ones there's something of: what was finished, how long agents worked, how much of it on their own,
// and meetings.
function numbers(w) {
  const d = w.done
  return [
    ...COUNTS.filter(([k]) => d?.[k] > 0).filter(([k], i, all) => !(k === 'opened' && all.some(([x]) => x === 'merged'))).slice(0, 2).map(([k, label]) => ({ id: k, label: t(label), value: num(d[k]) })),
    w.agents.ms > 0 && { id: 'worked', label: t('Agents worked'), value: time(w.agents.ms), sub: w.agents.sessions === 1 ? t('1 conversation') : t('{n} conversations', { n: num(w.agents.sessions) }) },
    w.away.ms > 60000 && { id: 'away', label: t('While you were away'), value: time(w.away.ms) },
    w.meetings?.n > 0 && { id: 'met', label: t('Meetings'), value: num(w.meetings.n), sub: time(w.meetings.seconds * 1000) },
  ].filter(Boolean)
}

const daysOf = (w) => { const out = []; for (let d = new Date(`${w.from}T12:00`); ymd(d) <= w.to; d.setDate(d.getDate() + 1)) out.push(ymd(d)); return out }

// What was finished in a project, in a few words.
const N = (n, one, many) => (n === 1 ? one : many)
function finishedIn(d) {
  const pr = d.merged || d.opened
  return [
    pr > 0 && (d.merged ? N(pr, t('1 pull request merged'), t('{n} pull requests merged', { n: num(pr) })) : N(pr, t('1 pull request opened'), t('{n} pull requests opened', { n: num(pr) }))),
    d.commits > 0 && N(d.commits, t('1 commit'), t('{n} commits', { n: num(d.commits) })),
    d.files > 0 && N(d.files, t('1 file changed'), t('{n} files changed', { n: num(d.files) })),
  ].filter(Boolean).slice(0, 2).join(' · ')
}
function Projects({ w }) {
  const list = w.projects.filter((p) => p.agents > 0 || Object.values(p.done).some(Boolean))
  if (!list.some((p) => p.name)) return null
  const top = Math.max(...list.map((p) => p.agents), 1)
  const by = [...list].sort((a, b) => (a.name === null) - (b.name === null) || b.agents - a.agents)
  return (
    <Part id="projects" title={t('Projects')} end={<span className="muted small">{t('Agents\' time')}</span>}>
      <Rows rows={by.map((p) => ({ key: p.name ?? '', name: p.name ?? t('Everything else'), title: p.name ?? undefined, sub: finishedIn(p.done) || null, value: p.agents ? time(p.agents) : '–', share: p.agents / top, data: { 'data-project': p.name ?? '' } }))} />
    </Part>
  )
}

// ---------- Your year ----------
// A square a day, as far back as each is known: agents' time and yours from the weeks kept, meetings
// from Meeting Insights, tokens from the agents' logs. Not until it goes back four weeks (enough).
const YEAR = [['agents', tx('Agents')], ['you', tx('You')], ['meetings', tx('Meetings')], ['tokens', tx('Tokens')]]
function YourYear({ year, all }) {
  const [pick, setPick] = usePersisted('cc-insights-year', 'agents')
  const has = YEAR.filter(([k]) => Object.keys(year?.[k] || {}).length >= 5 && enough(Object.entries(year[k])))
  if (!has.length) return null
  const [key, label] = has.find(([k]) => k === pick) || has[0]
  const by = year[key]
  const fmt = key === 'tokens' ? fmtTokens : time
  return (
    <Part id="year" title={all ? t('Your Year, All Accounts') : t('Your Year')} end={has.length > 1 && (
      <div className="seg small-seg" role="tablist" aria-label={t('Which figure')}>
        {has.map(([k, l]) => <button key={k} type="button" role="tab" data-year={k} aria-selected={k === key} className={k === key ? 'on' : ''} onClick={() => setPick(k)}>{t(l)}</button>)}
      </div>
    )}>
      <YearMap values={new Map(Object.entries(by))} label={t(label)} tip={(d) => by[d] > 0 && <div><b>{fmt(by[d])}</b></div>} />
    </Part>
  )
}

// ---------- Worth trying ----------
// One thing at a time: busy and what went wrong are the row's own.
function useDo(onData, side) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const run = async (path, body) => {
    setBusy(true); setErr(null)
    try { onData(await api(on(`/insights/you/${path}`, side), { method: 'POST', body })); return true } catch (e) { setErr(e.message); return false } finally { setBusy(false) }
  }
  return { busy, err, run }
}
// What Remember This keeps, word for word, and where: shown before it's pressed, and sent back with it.
function Keep({ line, busy, onKeep, onCancel }) {
  return (
    <div className="in-keep" data-keeps>
      <p className="small">{line.project ? t('This goes to To Keep, for {project}\'s memory: "{text}"', { project: line.project, text: line.text }) : t('This goes in About You: "{text}"', { text: line.text })}</p>
      <span><button type="button" className="btn small" disabled={busy} onClick={onKeep}><Icon name="book" size={12} /> {t('Remember This')}</button> <button type="button" className="ghost-btn" onClick={onCancel}>{t('Cancel')}</button></span>
    </div>
  )
}
function Try({ s, may, side, onData }) {
  const { busy, err, run } = useDo(onData, side)
  const [keeping, setKeeping] = useState(false)
  const x = said(s)
  const [label, icon, act] = actOf(s.act)
  return (
    <li className="in-try" data-suggestion={s.id}>
      <span className="in-try-text"><b>{x.title}</b><span>{x.why}</span></span>
      <span className="in-try-acts">
        <button type="button" className="btn small" onClick={() => act(s)}><Icon name={icon} size={12} /> {t(label)}</button>
        <Menu label={t('More for {what}', { what: x.title })} items={[
          may.change && { label: t('Keep an Eye on This'), icon: 'eye', run: () => run('focus', { id: s.id }) },
          may.change && !s.kept && { label: t('Remember This…'), icon: 'book', run: () => setKeeping(true) },
          { label: t('Not Now'), icon: 'x', run: () => run('not-now', { id: s.id }) },
        ]} />
      </span>
      {keeping && !s.kept && <Keep line={s.line} busy={busy} onCancel={() => setKeeping(false)} onKeep={async () => { if (await run('remember', { id: s.id, text: s.line.text })) setKeeping(false) }} />}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </li>
  )
}
function Eye({ f, may, side, onData }) {
  const { busy, err, run } = useDo(onData, side)
  const act = actOf(f.act)
  return (
    <li className="in-try" data-focus={f.id}>
      <span className="in-try-text"><b><Icon name="eye" size={13} /> {t(FOCUS[f.id])}</b><span>{going(f)}</span></span>
      <span className="in-try-acts">
        {act && <button type="button" className="btn small" onClick={() => act[2](f)}><Icon name={act[1]} size={12} /> {t(act[0])}</button>}
        {may.change && <Menu label={t('More for {what}', { what: t(FOCUS[f.id]) })} items={[
          f.weeks.length > 0 && { label: t('Finish'), icon: 'check', run: () => !busy && run('focus/end', { done: true }) },
          { label: t('Stop Keeping an Eye on This'), icon: 'x', run: () => !busy && run('focus/end', {}) },
        ]} />}
      </span>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </li>
  )
}
function Done({ d, may, side, onData }) {
  const { busy, err, run } = useDo(onData, side)
  const [keeping, setKeeping] = useState(false)
  return (
    <li className="in-try" data-done={d.id}>
      <span className="in-try-text"><b><Icon name="check" size={13} /> {t('Finished: {what}', { what: t(FOCUS[d.id]) })}</b><span>{t('{began} when you began, {last} by the end.', { began: unit(d.id, d.base), last: unit(d.id, d.last) })}</span></span>
      {may.change && !keeping && <span className="in-try-acts"><button type="button" className="btn small" onClick={() => setKeeping(true)}><Icon name="book" size={12} /> {t('Remember This…')}</button></span>}
      {keeping && <Keep line={d.line} busy={busy} onCancel={() => setKeeping(false)} onKeep={() => run('remember', { id: d.id, done: d.at, text: d.line.text })} />}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </li>
  )
}
function Worth({ data, side, onData }) {
  const [kept, setKept] = useState(null) // what Remember This just kept, and where
  const took = (d) => { if (d.remembered) { setKept(d.remembered); refetch('/memory') } onData(d) }
  const list = data.better
  if (!list.length && !data.focus && !data.done.length && !kept) return null
  return (
    <Part id="better" title={t('Things to Keep an Eye On')}>
      {kept && (
        <p className="small in-kept" role="status" data-kept><Icon name="check" size={12} /> {kept.project ? t('Waiting in To Keep, for {project}: "{text}"', { project: kept.project, text: kept.text }) : t('Added to About You: "{text}"', { text: kept.text })}{' '}
          <button type="button" className="link-btn" onClick={() => (kept.project ? openToKeep() : (memoryTab({ all: true }), openMeetings()))}>{kept.project ? t('To Keep') : t('Memory')}</button>
        </p>
      )}
      <ul className="in-tries">
        {data.focus && <Eye f={data.focus} may={data.may} side={side} onData={took} />}
        {data.done.map((d) => <Done key={d.at} d={d} may={data.may} side={side} onData={took} />)}
        {list.slice(0, data.focus ? 2 : 3).map((s) => <Try key={s.id} s={s} may={data.may} side={side} onData={took} />)}
      </ul>
    </Part>
  )
}

// ---------- The page ----------
const start = () => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:new' } }))
const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
// (Someone new has only the line of what will show here, and this.)
const First = () => <button type="button" className="btn" data-start onClick={start}><Icon name="agent-plus" size={13} /> {t('Start an Agent')}</button>

// you: /insights/you. data: /insights (what was kept in memory, agents and accounts, Share Your Week, Claude
// Code's own /insights report), null until it's in. at: a part asked for, once: { s }.
// side, onSide: whose side of your work it's on (side.js), and another picked.
export default function Overview({ side, onSide, you, data, found, at, phone, onData, onChanged, onShare }) {
  const first = fresh(you)
  const writing = useWriting(side)
  const [old, setOld] = useState(false)
  const [span, setSpan] = useSpan()
  const [more, setMore] = useState(() => IN_MORE.has(at?.s))
  useEffect(() => { if (IN_MORE.has(at?.s)) setMore(true) }, [at])
  // (One account's of several: the days its logs have. The weeks kept are every account's together.)
  const over = you.side ? Object.keys(you.spans) : null
  const range_ = over && !over.includes(span) ? '30' : span
  const w = you.spans?.[range_] || you.month
  const go = (s) => { setMore(true); setTimeout(() => document.querySelector(`.ip [data-section="${s}"]`)?.scrollIntoView({ block: 'start' }), 60) }
  const share = defaultWeek({ now: { sessions: you.now.agents.sessions } })
  const inMore = <OverviewMore you={you} w={you.month} which={share} data={data} onChanged={async () => { await onChanged(); writing.refresh(); found.refresh() }} bare={!!first} />
  const menu = [
    ...writingMenu(writing, () => setOld(true)),
    data?.claudeReport && { label: t('Claude Code\'s Own Report, {date}', { date: shortDay(data.claudeReport.generatedAt) }), icon: 'external', run: () => window.open(`${BASE}/api/insights/report`, '_blank', 'noreferrer') },
    { label: t('Monday\'s Notification'), icon: 'bell', run: () => settings('notifications') },
    { label: t('The Record of Your Time'), icon: 'clock', run: () => go('record') },
  ]
  if (first === 'none') {
    return <>
      <Trouble list={you.trouble} />
      <Report found={found} you={you} writing={writing} menu={menu} phone={phone} onSide={onSide}><First /></Report>
      {old && <Old onClose={() => setOld(false)} />}
      <More what={t('The record of your time')} open={more} setOpen={setMore}>{inMore}</More>
    </>
  }
  const dates = w.weekly || daysOf(w)
  return <>
    <Trouble list={you.trouble} />
    <Report found={found} you={you} writing={writing} menu={menu} phone={phone} onSide={onSide} end={data?.week?.[share]?.sessions > 0 && <button type="button" className="ghost-btn in-share-btn" onClick={() => onShare(share)} title={t('Share Your Week')}><Icon name="export" size={13} /> {t('Share')}</button>}>{first && <First />}</Report>
    <Numbers range={range_} spans={over} onRange={setSpan} dates={range(w)} figures={numbers(w)}>
      {!numbers(w).length && <p className="muted small" data-range>{t('Nothing in these days.')}{range_ !== '365' && !over ? ` ${t('A longer range has the ones before them.')}` : ''}</p>}
      {w.agents.ms > 0 && (
        <Part id="days" title={t('Agents at Work')}>
          <Days dates={dates} weekly={!!w.weekly} today={w.today} label={w.weekly ? t('Hours a week') : t('Hours a day')} parts={[{ key: 'away', label: t('While you were away'), values: w.away.daily }, { key: 'there', label: t('With you there'), values: w.agents.daily.map((v, i) => Math.max(0, v - w.away.daily[i])) }]} />
        </Part>
      )}
      {/* (With nothing written, What You Worked On is these projects already.) */}
      {writing.data?.report && w.projects.filter((p) => p.name).length > 1 && <Projects w={w} />}
      <YourYear year={you.year} all={!!you.side} />
    </Numbers>
    <More what={t('Things to keep an eye on, time saved, each week')} open={more} setOpen={setMore}>{you.side && <p className="muted small" data-all-accounts>{t('These count all of your accounts together.')}</p>}<Worth data={you} side={side} onData={onData} />{inMore}</More>
    {old && <Old onClose={() => setOld(false)} />}
  </>
}
