import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { openToKeep, memoryTab } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { usePersisted } from '../layout.jsx'
import { fmtTokens } from '../Usage.jsx'
import { headline, fresh } from '../../../shared/headline.js'
import { Days, time } from './charts.jsx'
import { said, actOf, going, unit, FOCUS } from './coach.js'
import { say } from './headline.js'
import { IN_MORE } from './open.js'
import { Bar, Menu, Headline, Tiles, Tile, Part, Rows, More, Empty } from './parts.jsx'
import { PERIODS, defaultWeek, range, num } from './week.js'
import OverviewMore from './OverviewMore.jsx'
import YearMap, { ymd } from './YearMap.jsx'

// Insights › Overview (server/insightsyou.js): what your agents got done, in the order that's worth
// reading. The headline, picked by rules (shared/headline.js); four numbers beside the period before's;
// agents' hours by day, with you there or not; up to three things worth trying, each with one button; the
// projects; your year. A part with nothing to say isn't there, and the rest is in More, closed. Nothing
// here counts your hours against anything or says how you did.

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
const sessions = (n) => (n === 1 ? t('{n} session', { n }) : t('{n} sessions', { n: num(n) }))
// Four at most, the ones that say something: what was finished, how long agents worked, how much of it on
// their own, and what they waited for. The headline's own number isn't said twice when there are others.
function numbers(w, which, top) {
  const was = (now, before, show) => (!before || which === 'month' ? null : which === 'now' ? t('{was} by now last week', { was: show(before) }) : t('{was} the week before', { was: show(before) }))
  const d = w.done
  const made = d ? COUNTS.filter(([k]) => d[k] > 0).filter(([k], i, all) => !(k === 'opened' && all.some(([x]) => x === 'merged'))) : []
  const places = (k) => w.projects.filter((p) => p.name && p.done[k] > 0).length
  const list = [
    ...made.map(([k, label]) => ({ id: k, label: t(label), value: num(d[k]), sub: was(d[k], w.before?.done?.[k], num) || (places(k) > 1 ? t('in {n} projects', { n: places(k) }) : null) })),
    w.agents.ms > 0 && { id: 'worked', label: t('Agents worked'), value: time(w.agents.ms), sub: was(w.agents.ms, w.before?.ms, time) || sessions(w.agents.sessions) },
    w.away.ms > 60000 && { id: 'away', label: t('While you were away'), value: time(w.away.ms), sub: w.agents.ms > 0 ? t('{pct}% of their time', { pct: Math.min(100, Math.round((w.away.ms / w.agents.ms) * 100)) }) : null },
    w.agents.waiting >= 60000 && { id: 'waited', label: t('Waited for answers'), value: time(w.agents.waiting), sub: w.agents.asks === 1 ? t('asked once') : t('asked {n} times', { n: num(w.agents.asks) }) },
    w.meetings?.n > 0 && { id: 'met', label: t('Meetings'), value: num(w.meetings.n), sub: time(w.meetings.seconds * 1000) },
  ].filter(Boolean)
  const rest = list.filter((x) => x.id !== (top === 'held' ? 'waited' : top))
  const from = rest.length >= 3 ? rest : list
  // (At most two of what was finished, so there's room for the rest.)
  const finished = from.filter((x) => COUNTS.some(([k]) => k === x.id)).slice(0, 2)
  return [...finished, ...from.filter((x) => !COUNTS.some(([k]) => k === x.id))].slice(0, 4)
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
// from Meeting Insights, tokens from the agents' logs. Not until there's a week or so of it to see.
const YEAR = [['agents', tx('Agents')], ['you', tx('You')], ['meetings', tx('Meetings')], ['tokens', tx('Tokens')]]
function YourYear({ year }) {
  const [pick, setPick] = usePersisted('cc-insights-year', 'agents')
  const has = YEAR.filter(([k]) => Object.keys(year?.[k] || {}).length >= 5)
  if (!has.length) return null
  const [key, label] = has.find(([k]) => k === pick) || has[0]
  const by = year[key]
  const fmt = key === 'tokens' ? fmtTokens : time
  return (
    <Part id="year" title={t('Your Year')} end={has.length > 1 && (
      <div className="seg small-seg" role="tablist" aria-label={t('Which figure')}>
        {has.map(([k, l]) => <button key={k} type="button" role="tab" data-year={k} aria-selected={k === key} className={k === key ? 'on' : ''} onClick={() => setPick(k)}>{t(l)}</button>)}
      </div>
    )}>
      <YearMap values={new Map(Object.entries(by))} label={t(label)} tone={key === 'meetings' ? 'meet' : 'agents'} tip={(d) => by[d] > 0 && <div><b>{fmt(by[d])}</b></div>} />
    </Part>
  )
}

// ---------- Worth trying ----------
// One thing at a time: busy and what went wrong are the row's own.
function useDo(onData) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const run = async (path, body) => {
    setBusy(true); setErr(null)
    try { onData(await api(`/insights/you/${path}`, { method: 'POST', body })); return true } catch (e) { setErr(e.message); return false } finally { setBusy(false) }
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
function Try({ s, may, onData }) {
  const { busy, err, run } = useDo(onData)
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
function Eye({ f, may, onData }) {
  const { busy, err, run } = useDo(onData)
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
function Done({ d, may, onData }) {
  const { busy, err, run } = useDo(onData)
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
function Worth({ data, onData }) {
  const [kept, setKept] = useState(null) // what Remember This just kept, and where
  const took = (d) => { if (d.remembered) { setKept(d.remembered); refetch('/memory') } onData(d) }
  const list = data.better
  if (!list.length && !data.focus && !data.done.length && !kept) return null
  return (
    <Part id="better" title={t('Worth Trying')}>
      {kept && (
        <p className="small in-kept" role="status" data-kept><Icon name="check" size={12} /> {kept.project ? t('Waiting in To Keep, for {project}: "{text}"', { project: kept.project, text: kept.text }) : t('Added to About You: "{text}"', { text: kept.text })}{' '}
          <button type="button" className="link-btn" onClick={() => (kept.project ? openToKeep() : (memoryTab({ all: true }), openMeetings()))}>{kept.project ? t('To Keep') : t('Memory')}</button>
        </p>
      )}
      <ul className="in-tries">
        {data.focus && <Eye f={data.focus} may={data.may} onData={took} />}
        {data.done.map((d) => <Done key={d.at} d={d} may={data.may} onData={took} />)}
        {list.slice(0, data.focus ? 2 : 3).map((s) => <Try key={s.id} s={s} may={data.may} onData={took} />)}
      </ul>
    </Part>
  )
}

// ---------- The page ----------
const start = () => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:new' } }))
const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
// Someone new: what will be here, and the one thing to do.
function Welcome({ updating }) {
  return (
    <Empty id="new" icon="sparkle" title={t('See what your agents get done')} action={<button type="button" className="btn primary" onClick={start}><Icon name="agent-plus" size={13} /> {t('Start an Agent')}</button>}>
      <ul className="in-coming">
        <li><Icon name="check" size={14} /> {t('What they finished: pull requests, commits and files')}</li>
        <li><Icon name="moon" size={14} /> {t('How long they ran while you were away')}</li>
        <li><Icon name="bulb" size={14} /> {t('Where they waited for you, and what to try next')}</li>
      </ul>
      <p className="muted small">{updating ? t('Reading what Claude Code and Codex did here before…') : t('It fills in after the first one works. Claude Code\'s and Codex\'s earlier work on this computer counts too.')}</p>
    </Empty>
  )
}

// you: /insights/you. data: /insights (the write-up, What was kept in memory, agents and accounts, Share
// Your Week), null until it's in. at: a part asked for, once: { s }.
export default function Overview({ you, data, at, onData, onChanged, refresh, setFast, onShare }) {
  const first = fresh(you)
  const [which, setWhich] = useState(null) // null: the one it opens at (defaultWeek)
  const [more, setMore] = useState(() => IN_MORE.has(at?.s))
  useEffect(() => { if (IN_MORE.has(at?.s)) setMore(true); if (at?.s === 'week') setWhich('last') }, [at])
  const period = which || (first === 'few' ? 'now' : defaultWeek({ now: { sessions: you.now.agents.sessions } }))
  const w = you[period] || you.last
  const week = period === 'month' ? null : data?.week?.[period]
  const go = (s) => { setMore(true); setTimeout(() => document.querySelector(`.ip [data-section="${s}"]`)?.scrollIntoView({ block: 'start' }), 60) }
  const inMore = <OverviewMore you={you} w={w} which={period} data={data} refresh={refresh} setFast={setFast} onChanged={onChanged} bare={!!first} />
  if (first === 'none') {
    return <>
      <Trouble list={you.trouble} />
      <Welcome updating={you.updating} />
      <More what={t('The record of your time')} open={more} setOpen={setMore}>{inMore}</More>
    </>
  }
  const dates = daysOf(w)
  const tiles = numbers(w, period, headline(w).top?.id)
  const head = say(w, period, tiles.map((x) => x.id))
  return <>
    <Bar choices={PERIODS} value={period} onPick={setWhich} range={`${range(w)}${period === 'now' ? ` · ${t('so far')}` : ''}`}>
      {week?.sessions > 0 && <button type="button" className="ghost-btn in-share-btn" onClick={() => onShare(period)} title={t('Share Your Week')}><Icon name="export" size={13} /> {t('Share')}</button>}
      <Menu label={t('Insights options')} items={[
        { label: t('Write It Up'), icon: 'sparkle', run: () => go('writeup') },
        { label: t('Monday\'s Notification'), icon: 'bell', run: () => settings('notifications') },
        { label: t('The Record of Your Time'), icon: 'clock', run: () => go('record') },
      ]} />
    </Bar>
    <Trouble list={you.trouble} />
    <Headline id={head?.id || 'quiet'} more={head?.under || (head ? null : t('What they finish shows here as they work.'))}>
      {head ? head.text : period === 'last' ? t('Your agents had last week off.') : period === 'now' ? t('Nothing from your agents yet this week.') : t('Nothing from your agents in the last 30 days.')}
    </Headline>
    {tiles.length > 0 && <Tiles>{tiles.map((x) => <Tile key={x.id} stat={x.id} label={x.label} value={x.value} sub={x.sub} />)}</Tiles>}
    {w.agents.ms > 0 && (
      <Part id="days" title={t('Agents at Work')}>
        <Days dates={dates} today={w.today} label={dates.length > 7 ? t('Hours a day, over the last 30 days') : t('Hours a day')} parts={[{ key: 'away', label: t('While you were away'), values: w.away.daily }, { key: 'there', label: t('With you there'), values: w.agents.daily.map((v, i) => Math.max(0, v - w.away.daily[i])) }]} />
      </Part>
    )}
    <Worth data={you} onData={onData} />
    <Projects w={w} />
    {first === 'few'
      ? <Empty id="few" className="quiet" title={t('More shows here as the days add up')} action={<button type="button" className="btn small" onClick={start}><Icon name="agent-plus" size={12} /> {t('Start an Agent')}</button>}><p className="muted small">{t('After a week: this week beside last. After a few: your year, how things change, and what\'s worth trying.')}</p></Empty>
      : <YourYear year={you.year} />}
    <More what={t('Time saved, where you worked from, each week, a write-up')} open={more} setOpen={setMore}>{inMore}</More>
  </>
}
