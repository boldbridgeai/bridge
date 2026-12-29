import { useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { acctColor, NOT_KNOWN } from './AccountMenu.jsx'
import { usePersisted, useWidth } from './layout.jsx'
import { Updated } from './Trackers.jsx'
import { usePoll } from '../api.js'
import { fmtTokens } from './Usage.jsx'
import UsageEverywhere from './UsageEverywhere.jsx'
import { Unread, Behind } from './UsageUnread.jsx'
import YearMap from './insights/YearMap.jsx'
import { Pick, nice } from './insights/parts.jsx'
import { useFeature } from '../trials.js'
import { namesFor } from '../models.js'
import { t, tx, locale, midSentence } from '../i18n/index.js'

// Insights › Usage: a year of activity as a heatmap, first and full width, then totals, streaks, each
// day by model, models, accounts, projects, and the weekdays and hours you work, filtered by agent, range,
// model and project. As it was in Today until 3.30, and pinned by suites/usage-page.mjs, so no part of it
// goes missing. Every account of an agent is in it; Claude Code and Codex together until one is picked.
// Every provider is under them (UsageEverywhere.jsx). What's left of your plans now, when each resets and
// the account new agents start on are Today's Usage card, and a phone's own Usage (UsageNow.jsx). How much
// is in the theme's accent; a model and an account go by a colour of their own (styles.css --series-*), the
// same whatever is filtered.
const fmtCost = (n) => `$${n >= 1000 ? Math.round(n).toLocaleString() : n >= 100 ? n.toFixed(0) : n.toFixed(2)}`
// Tokens with no cost are a model whose price isn't known, never one that's free: a dash, not $0.00.
const unpriced = (cost, tokens) => !(cost > 0) && tokens >= 10000
const costOf = (cost, tokens) => (unpriced(cost, tokens) ? '–' : fmtCost(cost))
const fmtNum = (n) => (n >= 1e4 ? fmtTokens(n) : Math.round(n).toLocaleString())
const compact = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const at = (s) => new Date(`${s}T12:00`)
const fmtDate = (s, o = { month: 'short', day: 'numeric' }) => at(s).toLocaleDateString(locale(), o)
const WEEKDAYS = [tx('Mon'), tx('Tue'), tx('Wed'), tx('Thu'), tx('Fri'), tx('Sat'), tx('Sun')]
const WEEKDAYS_SHORT = [tx('Mo'), tx('Tu'), tx('We'), tx('Th'), tx('Fr'), tx('Sa'), tx('Su')] // under the weekday bars
const RANGES = [['7', '7D'], ['30', '30D'], ['90', '90D'], ['180', '6M'], ['all', tx('All')]]
const SLOTS = 8 // the most used models have a colour of their own; the rest share one
const colorAt = (rank) => (rank < SLOTS ? `var(--series-${rank + 1})` : 'var(--series-other)')
const AGENTS = [['all', tx('All')], ['claude', 'Claude'], ['codex', 'Codex']]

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
// 7 and 30 days are that many, also where the logs begin later.
function whole(days, n) {
  if (n > 30 || !days.length || days.length >= n) return days
  const before = Array.from({ length: n - days.length }, (_, i) => {
    const d = at(days[0].date)
    d.setDate(d.getDate() - (n - days.length) + i)
    return { date: d.toLocaleDateString('en-CA'), tokens: 0, cost: 0, byModel: {} }
  })
  return [...before, ...days]
}
function streaks(days) {
  let cur = 0, best = 0, run = 0
  for (const d of days) { run = d.active ? run + 1 : 0; best = Math.max(best, run) }
  // Today with no activity yet doesn't break the streak.
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].active) cur++
    else if (i === days.length - 1) continue
    else break
  }
  return { cur, best }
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

function Tile({ id, label, value, sub, why }) {
  return (
    <div className="us-tile" data-stat={id} title={why || undefined}>
      <span className="us-tile-label">{label}</span>
      <span className="us-tile-val num">{value}</span>
      {sub && <span className="us-tile-sub">{sub}</span>}
    </div>
  )
}
function Card({ id, title, end, wide, children }) {
  return (
    <section className={`us-card${wide ? ' us-wide' : ''}`} data-section={id} aria-label={title}>
      <div className="us-card-head"><h4>{title}</h4>{end}</div>
      {children}
    </section>
  )
}
const Seg = ({ label, value, onPick, choices, data = 'data-pick' }) => (
  <div className="seg small-seg" role="tablist" aria-label={label}>
    {choices.map(([v, l]) => <button key={v} type="button" role="tab" {...{ [data]: v }} aria-selected={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>{l}</button>)}
  </div>
)

// ---------- daily bars, stacked by model ----------
function Trend({ days, names, models, hue, metric }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const weekly = days.length > 120 // long ranges read better by week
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
  const max = nice(Math.max(...rows.map((r) => r[metric]), 0))
  const W = Math.max(240, width || 500), H = 170, B = 20, R = 48
  const bw = (W - R) / rows.length
  const y = (v) => 6 + (1 - v / max) * (H - B - 6)
  const h = hover != null ? rows[hover] : null
  const ticks = [0, Math.floor(rows.length / 2), rows.length - 1].filter((v, i, a) => a.indexOf(v) === i)
  return (
    <div className="us-trend" ref={ref}>
      <svg width={W} height={H} onPointerLeave={() => setHover(null)} role="img" aria-label={weekly ? t('{metric} per week, by model', { metric: t(M.label) }) : t('{metric} per day, by model', { metric: t(M.label) })}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={0} x2={W - R} y1={y(max * f)} y2={y(max * f)} className="grid" />
            {f > 0 && <text x={W} y={y(max * f) + 4} textAnchor="end" className="axis-label">{M.axis(max * f)}</text>}
          </g>
        ))}
        {rows.map((r, i) => {
          // Each bar split by the models' share of tokens (cost the same way), the most used at the foot.
          const parts = Object.entries(r.byModel).sort((a, b) => hue(+a[0]).rank - hue(+b[0]).rank)
          const sum = parts.reduce((n, [, v]) => n + v, 0) || 1
          let top = H - B
          return (
            <g key={r.date} data-day={r.date} onPointerEnter={() => setHover(i)}>
              <rect x={i * bw} y={0} width={bw} height={H - B} className="hit" />
              {r[metric] > 0 && parts.map(([m, v]) => {
                const tall = ((r[metric] * v) / sum / max) * (H - B - 6)
                top -= tall
                return <rect key={m} data-model={models[m]} style={{ fill: hue(+m).color }} x={i * bw + Math.min(1, bw * 0.15)} y={top} width={Math.max(1, bw - Math.min(2, bw * 0.3))} height={Math.max(0.5, tall - (tall > 3 ? 1 : 0))} className={hover === i ? 'hl' : ''} />
              })}
            </g>
          )
        })}
        {ticks.map((i) => <text key={i} x={i === 0 ? 0 : i === rows.length - 1 ? W - R : i * bw + bw / 2} y={H - 4} className="axis-label" textAnchor={i === 0 ? 'start' : i === rows.length - 1 ? 'end' : 'middle'}>{fmtDate(rows[i].date)}</text>)}
      </svg>
      {h && (
        <div className="tooltip" style={{ left: `${((hover * bw + bw / 2) / W) * 100}%`, transform: `translateX(${hover < rows.length * 0.2 ? '-10%' : hover > rows.length * 0.7 ? '-92%' : '-50%'})` }}>
          <div className="muted small">{weekly ? t('Week of {date}', { date: fmtDate(h.date) }) : fmtDate(h.date, { weekday: 'short', month: 'short', day: 'numeric' })}</div>
          <div><b>{fmtTokens(h.tokens)}</b> {t('tokens')} · {fmtCost(h.cost)}</div>
          {Object.entries(h.byModel).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m, n]) => <div key={m} className="small us-tip-row"><i style={{ background: hue(+m).color }} />{names[models[m]]} {fmtTokens(n)}</div>)}
        </div>
      )}
    </div>
  )
}

function Bars({ rows, fmt }) {
  const max = Math.max(...rows.map((r) => r.v), 0) || 1
  const peak = rows.reduce((b, r, i) => (r.v > rows[b].v ? i : b), 0)
  const [hover, setHover] = useState(null)
  const at = hover ?? (rows[peak].v > 0 ? peak : null)
  return (
    <div className="us-cols" onPointerLeave={() => setHover(null)}>
      {rows.map((r, i) => (
        <div key={r.full} className={`us-col ${hover === i ? 'hl' : ''} ${peak === i && r.v > 0 ? 'peak' : ''}`} onPointerEnter={() => setHover(i)} title={`${r.full}: ${fmt(r.v)}`}>
          <span className="us-col-bar"><span style={{ height: `${Math.max(r.v ? 3 : 0, (r.v / max) * 100)}%` }} /></span>
          <span className="us-col-label">{r.label}</span>
        </div>
      ))}
      <span className="us-cols-read">{at != null ? `${rows[at].full} · ${fmt(rows[at].v)}` : ''}</span>
    </div>
  )
}
// A model, an account or a project: its name, its share, tokens, and one thing more. Pressed, only it.
// color: its own, where it's a thing told apart from others by one; else the theme's accent.
function Row({ on, onClick, title, mark, name, share, color, a, b }) {
  const inner = <>
    <span className="us-row-name">{mark}<span className="us-ell">{name}</span></span>
    <span className="us-row-bar"><span style={{ width: `${share * 100}%`, ...(color ? { background: color } : {}) }} /></span>
    <span className="us-row-num num">{a}</span>
    <span className="us-row-num num muted">{b}</span>
  </>
  return onClick ? <button type="button" className={`us-row${on ? ' on' : ''}`} aria-pressed={!!on} title={title} onClick={onClick}>{inner}</button> : <div className="us-row static" title={title}>{inner}</div>
}

export default function UsageStats() {
  const [provider, setProvider] = usePersisted('cc-stats-agent', 'all')
  const [asked, setRange] = usePersisted('cc-stats-range', '30')
  const range = RANGES.some(([v]) => v === asked) ? asked : '30'
  const [metric, setMetric] = usePersisted('cc-stats-metric', 'tokens')
  const [trendMetric, setTrendMetric] = usePersisted('cc-stats-trend', 'tokens')
  const trend = trendMetric === 'cost' ? 'cost' : 'tokens'
  const [model, setModel] = useState('all')
  const [project, setProject] = useState('all')
  const { data, error, errorCode, refresh } = useStats(provider)
  const everywhere = useFeature('usage-everywhere') // Usage Across Every Provider, on unless turned off
  // Messages and sessions come from Claude Code's own counts, so they show on Claude only.
  const counts = provider === 'claude'
  const heat = METRICS[metric] && (counts || METRICS[metric].filtered) ? metric : 'tokens'

  const names = useMemo(() => namesFor(data?.models || []), [data]) // (each by the name it has everywhere)
  const view = useMemo(() => {
    if (!data?.days) return null
    // A colour follows the model, ranked once by all its tokens, so a filter or a range never changes it.
    const ever = data.models.map((_, i) => data.cells.reduce((n, c) => n + (c[2] === i ? c[3] : 0), 0))
    const order = data.models.map((_, i) => i).sort((a, b) => ever[b] - ever[a])
    const hue = (m) => { const rank = order.indexOf(m); return { rank, color: colorAt(rank) } }
    const all = filteredDays(data, model, project).map((d) => ({ ...d, active: d.tokens > 0 || (model === 'all' && project === 'all' && d.messages > 0) }))
    const n = Number(range)
    const days = range === 'all' ? all : whole(all.slice(-n), n)
    const before = range === 'all' ? [] : all.slice(-2 * n, -n)
    const sum = (arr, k) => arr.reduce((s, d) => s + (d[k] || 0), 0)
    // Models and projects within the range (and the other filter).
    const from = days[0]?.date
    const inRange = data.cells.filter((c) => c[0] >= from && (model === 'all' || data.models[c[2]] === model) && (project === 'all' || data.projects[c[1]].id === project))
    const agg = (idx) => {
      const m = new Map()
      for (const c of inRange) { const k = c[idx]; const r = m.get(k) || { k, tokens: 0, cost: 0, days: new Set() }; r.tokens += c[3]; r.cost += c[4]; r.days.add(c[0]); m.set(k, r) }
      return [...m.values()].filter((r) => r.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    }
    // Weekday: the average of each in the range.
    const wd = WEEKDAYS.map((label) => ({ label, v: 0, n: 0 }))
    for (const d of range === 'all' ? all : all.slice(-n)) { const i = (at(d.date).getDay() + 6) % 7; wd[i].v += d[trend]; wd[i].n++ }
    return {
      hue, all, days, sum,
      // (Compared only when all of the days before are in the logs: Claude Code clears old ones.)
      before: before.length === days.length && !(data.tokensFrom && before[0].date < data.tokensFrom) ? before : [],
      active: days.filter((d) => d.active).length, busiest: days.reduce((b, d) => (d.tokens > (b?.tokens || 0) ? d : b), null), streak: streaks(all),
      tokens: sum(days, 'tokens'), byModel: agg(2), byProject: agg(1),
      weekdays: wd.map((w, i) => ({ label: t(WEEKDAYS_SHORT[i]), full: t('{day}, average', { day: t(w.label) }), v: w.n ? w.v / w.n : 0 })),
      hours: data.hours && Array.from({ length: 24 }, (_, h) => { const full = new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' }); return { label: h % 6 === 0 ? full : '', full, v: data.hours[h] || 0 } }),
    }
  }, [data, range, model, project, trend])

  const filtered = model !== 'all' || project !== 'all'
  const clear = () => { setModel('all'); setProject('all') }
  const any = view?.all.some((d) => d.tokens > 0 || d.messages > 0)
  const rangeLabel = range === 'all' ? t('all time') : t('last {range}', { range: RANGES.find((r) => r[0] === range)[1] })
  const change = (k) => {
    const was = view.before.length ? view.sum(view.before, k) : 0
    if (!was) return null
    const p = Math.round(((view.sum(view.days, k) - was) / was) * 100)
    return `${p >= 0 ? '▲' : '▼'} ${t('{pct}% vs prior {n}d', { pct: Math.abs(p), n: view.days.length })}`
  }
  const days = (n) => (n === 1 ? t('{n} day', { n }) : t('{n} days', { n }))
  const nameOf = (p) => p.name || t('No folder')
  const every = everywhere && <UsageEverywhere days={range === 'all' ? 90 : Math.min(90, Number(range))} capped={range === 'all' || Number(range) > 90} />
  return (
    <div className="ustats">
      <div className="us-bar">
        <Seg label={t('Agent')} value={provider} data="data-agent" onPick={(p) => { setProvider(p); clear() }} choices={AGENTS.map(([p, l]) => [p, t(l)])} />
        <Seg label={t('Range')} value={range} data="data-range" onPick={setRange} choices={RANGES.map(([v, l]) => [v, t(l)])} />
        {data?.models?.length > 1 && <Pick className="us-pick" value={model} onPick={setModel} label={t('Model')} choices={[['all', t('All models')], ...data.models.map((m) => [m, names[m]]).sort((a, b) => a[1].localeCompare(b[1]))]} />}
        {data?.projects?.length > 1 && <Pick className="us-pick" value={project} onPick={setProject} label={t('Project')} choices={[['all', t('All projects')], ...data.projects.map((p) => [p.id, nameOf(p)]).sort((a, b) => a[1].localeCompare(b[1]))]} />}
        {filtered && <button type="button" className="link-btn" onClick={clear}>{t('Clear filters')}</button>}
        <span className="us-bar-end"><Updated data={data} onRefresh={() => refresh('?refresh=1')} /></span>
      </div>
      {error && <Unread error={error} code={errorCode} onRetry={() => refresh('?refresh=1')} />}
      {view && !error && <Behind data={data} onRetry={() => refresh('?refresh=1')} />}
      {!view && !error && <div className="skeleton-rows"><div /><div /><div /></div>}
      {view && (
        <>
          <Card id="year" title={t('Activity, past year')} end={<Seg label={t('Heatmap metric')} value={heat} data="data-year" onPick={setMetric} choices={Object.entries(METRICS).filter(([k]) => counts || METRICS[k].filtered).map(([k, m]) => [k, t(m.label)])} />}>
            <Heatmap days={view.all} metric={heat} tokensFrom={data.tokensFrom} />
            {filtered && !METRICS[heat].filtered && <p className="muted small us-note">{t("Messages and sessions aren't split by model or project, so they show everything.")}</p>}
            {!any && <p className="muted small us-note" data-none>{t('Nothing in your agents\' logs yet. Each day they work fills a square.')}</p>}
          </Card>
          {any && <>
            <div className="us-tiles">
              <Tile id="tokens" label={t('Tokens')} value={fmtTokens(view.tokens)} sub={change('tokens') || rangeLabel} />
              <Tile id="cost" label={t('Cost at API prices')} value={costOf(view.sum(view.days, 'cost'), view.tokens)} sub={unpriced(view.sum(view.days, 'cost'), view.tokens) ? t('no known price') : change('cost') || t('not your bill')} why={t('What these tokens would cost through an API key. A plan is paid by the month instead.')} />
              <Tile id="active" label={t('Active days')} value={`${view.active}/${view.days.length}`} sub={t('{pct}% of days', { pct: Math.round((view.active / Math.max(1, view.days.length)) * 100) })} />
              {counts && !filtered && view.sum(view.days, 'sessions') > 0 && <Tile id="sessions" label={t('Sessions')} value={fmtNum(view.sum(view.days, 'sessions'))} sub={t('{n} messages', { n: fmtNum(view.sum(view.days, 'messages')) })} />}
              <Tile id="streak" label={t('Streak')} value={days(view.streak.cur)} sub={t('longest {n}', { n: view.streak.best })} />
              {view.busiest?.tokens > 0 && <Tile id="busiest" label={t('Busiest day')} value={fmtTokens(view.busiest.tokens)} sub={fmtDate(view.busiest.date, { weekday: 'short', month: 'short', day: 'numeric' })} />}
              {view.byModel[0] && model === 'all' && <Tile id="top" label={t('Top model')} value={names[data.models[view.byModel[0].k]]} sub={t('{pct}% of tokens', { pct: Math.round((view.byModel[0].tokens / Math.max(1, view.tokens)) * 100) })} />}
            </div>
            <div className="us-grid">
              <Card id="days" wide title={view.days.length > 120 ? t('Weekly by model · {range}', { range: rangeLabel }) : t('Daily by model · {range}', { range: rangeLabel })} end={<Seg label={t('Which figure')} value={trend} data="data-trend" onPick={setTrendMetric} choices={['tokens', 'cost'].map((k) => [k, t(METRICS[k].label)])} />}>
                <Trend days={view.days} names={names} models={data.models} hue={view.hue} metric={trend} />
              </Card>
              <Card id="models" title={t('Models')} end={<span className="muted small">{t('click to filter')}</span>}>
                <ul className="us-list">
                  {view.byModel.map((r) => { const m = data.models[r.k]; const { color } = view.hue(r.k); return <li key={m} data-model={m}><Row on={model === m} onClick={() => setModel(model === m ? 'all' : m)} title={names[m]} mark={<i className="us-sw" style={{ background: color }} />} name={names[m]} share={r.tokens / (view.tokens || 1)} color={color} a={fmtTokens(r.tokens)} b={costOf(r.cost, r.tokens)} /></li> })}
                  {!view.byModel.length && <li className="muted small">{t('No token logs in this range.')}</li>}
                </ul>
              </Card>
              {data.accounts?.length > 1 && (
                <Card id="accounts" title={t('By account')} end={<span className="muted small">{t('last 30 days')}</span>}>
                  <ul className="us-list">
                    {data.accounts.map((a) => {
                      const name = a.id === '?' ? t('Not known') : a.account
                      const color = a.id === '?' ? NOT_KNOWN : a.color ? acctColor(a) : null
                      return <li key={`${a.kind}:${a.id || a.account}`} data-acct={a.id}><Row mark={<><AgentMark kind={a.kind} label={a.agent} size={15} />{color && <i className="us-sw" style={{ background: color }} />}</>} name={name} share={a.tokens / Math.max(...data.accounts.map((x) => x.tokens), 1)} color={color} a={fmtTokens(a.tokens)} b={a.sessions ? t('{n} h', { n: a.hours }) : a.tokens ? '–' : t('unused')}
                        title={a.sessions === 1 ? t('{agent}, {account} · {n} conversation · {hours} h', { agent: a.agent, account: name, n: a.sessions, hours: a.hours }) : t('{agent}, {account} · {n} conversations · {hours} h', { agent: a.agent, account: name, n: a.sessions, hours: a.hours })} /></li>
                    })}
                  </ul>
                  <p className="muted small us-note">{t('Every account is in the totals. Not known is what nothing ties to one account.')}</p>
                </Card>
              )}
              {data.projects.length > 1 && (
                <Card id="projects" title={t('Projects')} end={<span className="muted small">{t('click to filter')}</span>}>
                  <ul className="us-list">
                    {view.byProject.slice(0, 10).map((r) => { const p = data.projects[r.k]; return <li key={p.id} data-project={p.id}><Row on={project === p.id} onClick={() => setProject(project === p.id ? 'all' : p.id)} title={r.days.size === 1 ? t('{path} · active {n} day', { path: p.path, n: 1 }) : t('{path} · active {n} days', { path: p.path, n: r.days.size })} mark={<Icon name="folder" size={12} />} name={nameOf(p)} share={r.tokens / view.byProject[0].tokens} a={fmtTokens(r.tokens)} b={costOf(r.cost, r.tokens)} /></li> })}
                    {view.byProject.length > 10 && <li className="muted small us-more">{t('and {n} smaller', { n: view.byProject.length - 10 })}</li>}
                    {!view.byProject.length && <li className="muted small">{t('No token logs in this range.')}</li>}
                  </ul>
                </Card>
              )}
              <Card id="weekdays" title={t('By weekday')} end={<span className="muted small">{t('average {metric} · {range}', { metric: midSentence(t(METRICS[trend].label)), range: rangeLabel })}</span>}>
                <Bars rows={view.weekdays} fmt={METRICS[trend].fmt} />
              </Card>
              {view.hours && (
                <Card id="hours" title={t('By hour')} end={<span className="muted small">{provider === 'all' ? t('Claude Code sessions started, all time') : t('sessions started, all time')}</span>}>
                  <Bars rows={view.hours} fmt={(v) => (v === 1 ? t('{n} session', { n: v }) : t('{n} sessions', { n: fmtNum(v) }))} />
                </Card>
              )}
            </div>
          </>}
        </>
      )}
      {(view || error) && every}
      {view && any && (
        <p className="muted small us-src" data-section="counted">
          {data.source}. {data.tokensFrom ? t('Token and cost history starts {date}, since Claude Code clears old logs.', { date: fmtDate(data.tokensFrom, { month: 'short', day: 'numeric', year: 'numeric' }) }) : t('Token and cost history starts when logs start, since Claude Code clears old logs.')}
          {data.totals ? ` ${t('Message and session counts go back to {from} and run through {to}.', { from: fmtDate(data.totals.firstSessionDate.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }), to: fmtDate(data.totals.countsThrough) })}` : ''}
        </p>
      )}
    </div>
  )
}
