import { useMemo, useState } from 'react'
import AgentMark from './settings/agentMark.jsx'
import { usePersisted } from './layout.jsx'
import { Updated } from './Trackers.jsx'
import { usePoll } from '../api.js'
import { fmtTokens } from './Usage.jsx'
import { acctColor, NOT_KNOWN } from './AccountMenu.jsx'
import UsageEverywhere from './UsageEverywhere.jsx'
import { Unread, Behind } from './UsageUnread.jsx'
import YearMap from './insights/YearMap.jsx'
import { Bar, Headline, Tiles, Tile, Part, Pick, Rows, Columns, More, Empty, longDay } from './insights/parts.jsx'
import { range as between } from './insights/week.js'
import { useFeature } from '../trials.js'
import { namesFor } from '../models.js'
import { t, tx, locale } from '../i18n/index.js'

// Insights › Usage: tokens and their cost over time (a tab of Today until 3.30), made of the same parts
// as Overview and Meetings: a headline, four numbers, the days, the models and projects (one picked
// shows its numbers alone), your accounts, and a year. In its More: every provider (UsageEverywhere.jsx),
// weekdays, hours and where the numbers come from. Every account of an agent is in it; Claude Code and
// Codex together until one is picked. What's left of your plans now, when each resets and the account
// new agents start on are Today's Usage card, and a phone's own Usage (UsageNow.jsx).
const fmtCost = (n) => `$${n >= 1000 ? Math.round(n).toLocaleString() : n >= 100 ? n.toFixed(0) : n.toFixed(2)}`
const fmtNum = (n) => (n >= 1e4 ? fmtTokens(n) : Math.round(n).toLocaleString())
const compact = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const at = (s) => new Date(`${s}T12:00`)
const fmtDate = (s, o = { month: 'short', day: 'numeric' }) => at(s).toLocaleDateString(locale(), o)
const RANGES = [['7', tx('7 days')], ['30', tx('30 days')], ['90', tx('90 days')], ['365', tx('Year')]]
const WEEKDAYS = [tx('Mon'), tx('Tue'), tx('Wed'), tx('Thu'), tx('Fri'), tx('Sat'), tx('Sun')]
const AGENTS = [['all', tx('Claude and Codex')], ['claude', 'Claude'], ['codex', 'Codex']]

const METRICS = {
  tokens: { label: tx('Tokens'), fmt: fmtTokens, axis: compact, filtered: true },
  cost: { label: tx('Cost'), fmt: fmtCost, axis: (v) => (v >= 10 ? `$${compact(v)}` : fmtCost(v)), filtered: true },
  messages: { label: tx('Messages'), fmt: fmtNum },
  sessions: { label: tx('Sessions'), fmt: fmtNum },
}

function useStats(provider) {
  const { data, error, errorCode, refresh } = usePoll(`/usage/${provider}/stats`, 10 * 60 * 1000)
  return { data: data?.provider === provider ? data : null, error, errorCode, refresh }
}

// Per-day totals for the current model/project filter, from the [date, project, model, tokens, cost] cells.
function filteredDays(data, model, project) {
  const by = new Map(data.days.map((d) => [d.date, { ...d, tokens: 0, cost: 0, byModel: {} }]))
  for (const [date, p, m, t, c] of data.cells) {
    if (model !== 'all' && data.models[m] !== model) continue
    if (project !== 'all' && data.projects[p].id !== project) continue
    const d = by.get(date)
    if (!d) continue
    d.tokens += t
    d.cost += c
    d.byModel[m] = (d.byModel[m] || 0) + t
  }
  return [...by.values()]
}

function Heatmap({ days, metric, tokensFrom }) {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const tip = (key) => {
    const hv = byDate.get(key)
    if (!hv || !(hv.tokens || hv.messages)) return null
    return (
      <div>
        {tokensFrom && key < tokensFrom ? <span className="muted">{t('token logs cleared')}</span> : <><b>{fmtTokens(hv.tokens)}</b> {t('tokens')} · {fmtCost(hv.cost)}</>}
        {hv.messages ? <> · {t('{messages} msgs · {sessions} sessions', { messages: fmtNum(hv.messages), sessions: hv.sessions })}</> : null}
      </div>
    )
  }
  return <YearMap values={new Map(days.map((d) => [d.date, d[metric] || 0]))} label={t(METRICS[metric].label)} tip={tip} />
}

// The days as columns, a week each over a long range: what one came to, its cost, and the models in it.
function Days({ days, metric, names, models }) {
  const weekly = days.length > 120
  const rows = useMemo(() => {
    if (!weekly) return days
    const out = []
    days.forEach((d, i) => {
      if (i % 7 === 0) out.push({ date: d.date, tokens: 0, cost: 0, byModel: {} })
      const r = out.at(-1)
      r.tokens += d.tokens; r.cost += d.cost
      for (const [m, n] of Object.entries(d.byModel)) r.byModel[m] = (r.byModel[m] || 0) + n
    })
    return out
  }, [days, weekly])
  const M = METRICS[metric]
  const say = ({ r }) => {
    const top = Object.entries(r.byModel).sort((a, b) => b[1] - a[1])[0]
    return [t('{n} tokens', { n: fmtTokens(r.tokens) }), fmtCost(r.cost), top && t('mostly {model}', { model: names[models[top[0]]] })].filter(Boolean).join(' · ')
  }
  return <Columns label={weekly ? t('{metric} a week', { metric: t(M.label) }) : t('{metric} a day', { metric: t(M.label) })} parts={[{ key: 'agents', label: t(M.label) }]} fmt={M.fmt} axis={M.axis} say={say}
    cols={rows.map((r) => ({ key: r.date, tick: fmtDate(r.date), name: weekly ? t('Week of {date}', { date: fmtDate(r.date) }) : longDay(r.date), values: [r[metric]], r }))} />
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
// The headline, by rules, the first that's true: a quarter more tokens than the days before, or a quarter
// fewer; one model with 60% or more; one project with half or more; else how many there were. Under it,
// the next two of them. only: what a model or project picked is called, whose numbers these are then.
function headline({ tokens, was, days, model, project, only }) {
  const when = days === '365' ? t('in the last year') : t('in the last {n} days', { n: days })
  const n = fmtTokens(tokens)
  if (only) return { id: 'only', text: t('{name} used {n} tokens {when}.', { name: only, n, when }), under: null }
  const all = t('Your agents used {n} tokens {when}.', { n, when })
  const facts = [
    was > 0 && Math.abs(tokens - was) >= was * 0.25 && { id: 'change', text: all, small: tokens > was ? t('Up from {was} in the {days} days before.', { was: fmtTokens(was), days }) : t('It was {was} in the {days} days before.', { was: fmtTokens(was), days }) },
    model?.of > 1 && model.pct >= 60 && { id: 'model', text: t('{model} used {pct}% of your tokens {when}.', { model: model.name, pct: model.pct, when }), small: t('{pct}% went to {model}.', model) },
    project?.of > 1 && project.pct >= 50 && { id: 'project', text: t('{project} used {pct}% of your tokens {when}.', { project: project.name, pct: project.pct, when }), small: t('{pct}% went to {project}.', { pct: project.pct, project: project.name }) },
  ].filter(Boolean)
  const top = facts[0] || { id: 'count', text: all }
  return { id: top.id, text: top.text, under: [...(top.id === 'change' ? [top.small] : []), ...facts.filter((x) => x !== top).map((x) => x.small)].slice(0, 2).join(' ') || null }
}

export default function UsageStats() {
  const [provider, setProvider] = usePersisted('cc-stats-agent', 'all')
  const [saved, setRange] = usePersisted('cc-stats-range', '30')
  const range = RANGES.some(([v]) => v === String(saved)) ? String(saved) : '365' // (6M and All until 3.31)
  const [metric, setMetric] = usePersisted('cc-stats-metric', 'tokens')
  const [trendMetric, setTrendMetric] = usePersisted('cc-stats-trend', 'tokens')
  const [model, setModel] = useState('all')
  const [project, setProject] = useState('all')
  const [more, setMore] = useState(false)
  const { data, error, errorCode, refresh } = useStats(provider)
  const everywhere = useFeature('usage-everywhere') // Usage Across Every Provider, on unless turned off
  // Messages and sessions come from Claude Code's own counts, so they show on Claude only.
  const counts = provider === 'claude'
  const heat = counts || METRICS[metric].filtered ? metric : 'tokens'

  const names = useMemo(() => namesFor(data?.models || []), [data]) // (each by the name it has everywhere)
  const view = useMemo(() => {
    if (!data?.days) return null
    const all = filteredDays(data, model, project)
    const days = all.slice(-Number(range))
    const before = all.slice(-2 * Number(range), -Number(range))
    const sum = (arr, k) => arr.reduce((s, d) => s + (d[k] || 0), 0)
    const busiest = days.reduce((b, d) => (d.tokens > (b?.tokens || 0) ? d : b), null)
    // Models and projects within the range (and the other filter).
    const from = days[0]?.date
    const inRange = data.cells.filter((c) => c[0] >= from && (model === 'all' || data.models[c[2]] === model) && (project === 'all' || data.projects[c[1]].id === project))
    const agg = (idx) => {
      const m = new Map()
      for (const c of inRange) { const k = c[idx]; const r = m.get(k) || { k, tokens: 0, cost: 0, days: new Set() }; r.tokens += c[3]; r.cost += c[4]; r.days.add(c[0]); m.set(k, r) }
      return [...m.values()].filter((r) => r.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    }
    // Weekday: average per weekday in range.
    const wd = WEEKDAYS.map((label) => ({ label, v: 0, n: 0 }))
    for (const d of days) { const i = (at(d.date).getDay() + 6) % 7; wd[i].v += d[trendMetric === 'cost' ? 'cost' : 'tokens']; wd[i].n++ }
    const tokens = sum(days, 'tokens')
    return {
      all, days, busiest, tokens, cost: sum(days, 'cost'), sessions: sum(days, 'sessions'), messages: sum(days, 'messages'),
      // (Compared only when all of the days before are in the logs: Claude Code clears old ones.)
      was: before.length === days.length && !(data.tokensFrom && before[0].date < data.tokensFrom) ? sum(before, 'tokens') : 0,
      byModel: agg(2), byProject: agg(1), weekdays: wd.map((w) => (w.n ? w.v / w.n : 0)),
    }
  }, [data, range, model, project, trendMetric])

  const filtered = model !== 'all' || project !== 'all'
  const only = [model !== 'all' && names[model], project !== 'all' && data?.projects?.find((p) => p.id === project)?.name].filter(Boolean).join(' · ')
  const clear = () => { setModel('all'); setProject('all') }
  const top = (list, name) => (list[0] ? { name: name(list[0].k), pct: pct(list[0].tokens, view.tokens), of: list.length } : null)
  const head = view?.tokens > 0 ? headline({ tokens: view.tokens, was: view.was, days: range, only, model: top(view.byModel, (k) => names[data.models[k]]), project: top(view.byProject, (k) => data.projects[k].name) }) : null
  const any = view?.all.some((d) => d.tokens > 0 || d.messages > 0)
  const trend = METRICS[trendMetric] || METRICS.tokens
  const every = everywhere && <UsageEverywhere days={Math.min(90, Number(range))} capped={Number(range) > 90} />
  return (
    <div className="ustats in-page">
      <Bar choices={RANGES} value={range} onPick={setRange} range={view?.days.length ? between({ from: view.days[0].date, to: view.days.at(-1).date }) : null}>
        <Pick value={provider} onPick={(p) => { setProvider(p); clear() }} label={t('Agent')} choices={AGENTS.map(([p, label]) => [p, t(label)])} />
        <Updated data={data} onRefresh={() => refresh('?refresh=1')} />
      </Bar>
      {error && <Unread error={error} code={errorCode} onRetry={() => refresh('?refresh=1')} />}
      {view && !error && <Behind data={data} onRetry={() => refresh('?refresh=1')} />}
      {!view && !error && <div className="skeleton-rows"><div /><div /><div /></div>}
      {view && !any && <Empty id="usage" icon="gauge" title={t('No tokens to add up yet')}><p className="muted small">{t('What Claude Code and Codex use shows here as they work: by day, model and project, with what it would cost at API prices.')}</p></Empty>}
      {view && any && (
        <>
          <Headline id={head?.id || 'quiet'} more={head?.under}>{head ? head.text : t('No tokens in these days.')}</Headline>
          {filtered && <p className="in-only small" role="status">{t('Showing {name} only', { name: only })} <button type="button" className="link-btn" onClick={clear}>{t('Show everything')}</button></p>}
          {view.tokens > 0 && (
            <Tiles className="us-tiles-top">
              <Tile stat="tokens" label={t('Tokens')} value={fmtTokens(view.tokens)} sub={view.was ? t('{was} the {days} days before', { was: fmtTokens(view.was), days: range }) : null} />
              <Tile stat="cost" label={t('Cost at API prices')} value={fmtCost(view.cost)} sub={t('not your bill')} why={t('What these tokens would cost through an API key. A plan is paid by the month instead.')} />
              {counts && !filtered && view.sessions > 0
                ? <Tile stat="sessions" label={t('Sessions')} value={fmtNum(view.sessions)} sub={t('{n} messages', { n: fmtNum(view.messages) })} />
                : <Tile stat="day" label={t('A day, on average')} value={fmtTokens(view.tokens / view.days.length)} sub={fmtCost(view.cost / view.days.length)} />}
              {view.busiest?.tokens > 0 && <Tile stat="busiest" label={t('Busiest day')} value={fmtTokens(view.busiest.tokens)} sub={longDay(view.busiest.date)} />}
            </Tiles>
          )}
          {view.tokens > 0 && (
            <Part id="days" title={view.days.length > 120 ? t('Week by Week') : t('Day by Day')} end={<Pick value={trendMetric} onPick={setTrendMetric} label={t('Which figure')} choices={['tokens', 'cost'].map((k) => [k, t(METRICS[k].label)])} />}>
              <Days days={view.days} metric={trendMetric === 'cost' ? 'cost' : 'tokens'} names={names} models={data.models} />
            </Part>
          )}
          {view.tokens > 0 && (
            <div className="in-two">
              <Part id="models" title={t('Models')}>
                <Rows rows={view.byModel.map((r) => { const name = data.models[r.k]; return { key: r.k, name: names[name], title: t('Show only {name}', { name }), value: fmtTokens(r.tokens), more: fmtCost(r.cost), share: r.tokens / view.byModel[0].tokens, on: model === name, onClick: () => setModel(model === name ? 'all' : name) } })} />
              </Part>
              {data.projects.length > 1 && (
                <Part id="projects" title={t('Projects')}>
                  <Rows rows={view.byProject.map((r) => { const p = data.projects[r.k]; return { key: p.id, name: p.name, title: t('Show only {name}', { name: p.path }), value: fmtTokens(r.tokens), more: fmtCost(r.cost), share: r.tokens / view.byProject[0].tokens, on: project === p.id, onClick: () => setProject(project === p.id ? 'all' : p.id) } })} />
                </Part>
              )}
            </div>
          )}
          {data.accounts?.length > 1 && !filtered && (
            <Part id="accounts" title={t('By Account')} end={<span className="muted small">{t('last 30 days')}</span>}>
              <Rows rows={data.accounts.map((a) => {
                const name = a.id === '?' ? t('Not known') : a.account
                const color = a.id === '?' ? NOT_KNOWN : a.color ? acctColor(a) : null
                return { key: `${a.kind}:${a.id || a.account}`, icon: <>{color && <i className="us-sw" style={{ background: color }} />}<AgentMark kind={a.kind} label={a.agent} size={16} /></>, name, color, value: fmtTokens(a.tokens), more: a.sessions ? t('{n} h', { n: a.hours }) : a.tokens ? null : t('unused'),
                  share: a.tokens / Math.max(...data.accounts.map((x) => x.tokens), 1), data: { 'data-acct': a.id }, title: a.sessions === 1 ? t('{agent}, {account} · {n} conversation · {hours} h', { agent: a.agent, account: name, n: a.sessions, hours: a.hours }) : t('{agent}, {account} · {n} conversations · {hours} h', { agent: a.agent, account: name, n: a.sessions, hours: a.hours }) }
              })} />
            </Part>
          )}
          <Part id="year" title={t('Your Year')} end={
            <div className="seg small-seg" role="tablist" aria-label={t('Which figure')}>
              {Object.entries(METRICS).filter(([k]) => counts || METRICS[k].filtered).map(([k, m]) => <button key={k} type="button" role="tab" data-year={k} aria-selected={heat === k} className={heat === k ? 'on' : ''} onClick={() => setMetric(k)}>{t(m.label)}</button>)}
            </div>
          }>
            <Heatmap days={view.all} metric={heat} tokensFrom={data.tokensFrom} />
            {filtered && !METRICS[heat].filtered && <p className="muted small">{t("Messages and sessions aren't split by model or project, so they show everything.")}</p>}
          </Part>
          <More what={everywhere ? t('Every provider, days of the week, where the numbers come from') : t('Days of the week, where the numbers come from')} open={more} setOpen={setMore}>
            {every}
            {view.tokens > 0 && view.days.length >= 14 && (
              <Part id="weekdays" title={t('By Day of the Week')}>
                <Columns label={trendMetric === 'cost' ? t('Cost, on average') : t('Tokens, on average')} parts={[{ key: 'agents', label: t('On average') }]} fmt={trend.fmt} axis={trend.axis} cols={view.weekdays.map((v, i) => ({ key: i, tick: t(WEEKDAYS[i]), name: new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'long' }), values: [v] }))} />
              </Part>
            )}
            {data.hours && (
              <Part id="hours" title={t('By Hour')} end={<span className="muted small">{t('Claude Code, all time')}</span>}>
                <Columns label={t('Sessions started')} parts={[{ key: 'agents', label: t('Sessions') }]} fmt={(v) => (v === 1 ? t('{n} session', { n: v }) : t('{n} sessions', { n: fmtNum(v) }))} axis={fmtNum}
                  cols={Array.from({ length: 24 }, (_, h) => { const name = new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' }); return { key: h, tick: name, name, values: [data.hours[h] || 0] } })} />
              </Part>
            )}
            <Part id="counted" title={t('Where the Numbers Come From')}>
              <p className="muted small us-src">
                {data.source}. {data.tokensFrom ? t('Token and cost history starts {date}, since Claude Code clears old logs.', { date: fmtDate(data.tokensFrom, { month: 'short', day: 'numeric', year: 'numeric' }) }) : t('Token and cost history starts when logs start, since Claude Code clears old logs.')}
                {data.totals ? ` ${t('Message and session counts go back to {from} and run through {to}.', { from: fmtDate(data.totals.firstSessionDate.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }), to: fmtDate(data.totals.countsThrough) })}` : ''}
                {data.accounts?.length > 1 ? ` ${t('Every account is in the totals. Not known is what nothing ties to one account.')}` : ''}
              </p>
            </Part>
          </More>
        </>
      )}
      {(!view && error) || (view && !any) ? every : null}
    </div>
  )
}
