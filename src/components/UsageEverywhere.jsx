import { useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import { Part, Tiles, Tile, Rows, Columns, longDay } from './insights/parts.jsx'
import { usePoll } from '../api.js'
import { fmtTokens } from './Usage.jsx'
import { modelLabel } from '../models.js'
import { t, tx, locale } from '../i18n/index.js'

// Every provider in one view (Usage Across Every Provider, on unless turned off in Settings › Agents &
// Models › Model Providers; server/usageall.js): the tokens each
// provider and model used, by day and by what in Bridge AI used them, with the cost where an API
// key has a price and the time a model took on this computer. A provider whose numbers can't be read,
// or that keeps none, says so on its row. It all stays on this computer.
const FEATURES = {
  chat: tx('Chat'), meetings: tx('Meeting notes'), assist: tx('AI Assist in meetings'), board: tx('Whiteboards'), dictation: tx('Dictation cleanup'),
  'voice-edit': tx('Edit by voice'), studio: tx('Studio'), insights: tx('Insights'), pr: tx('Pull requests'), consult: tx('Questions from agents'), subagent: tx('Subagents'), mail: tx('AI Assist in Mail'), files: tx('AI Assist in Files'), tools: tx('Translate in Tools'), 'screen-pilot': tx('Computer Use'), agents: tx("Agents' own work"), talk: tx('Talk to Chief of Staff'), other: tx('Other'),
}
const VIA = { agent: tx('agent'), key: tx('API key'), cloud: tx('cloud'), local: tx('on this computer') }
const VIA_ICON = { agent: 'bot', key: 'unlock', cloud: 'cloud', local: 'laptop' }
const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`)
const fmtCost = (n) => (n > 0 && n < 0.01 ? '<$0.01' : `$${n >= 1000 ? Math.round(n).toLocaleString(locale()) : n.toFixed(2)}`)
const fmtTime = (s) => { if (s < 59.5) return t('{n} s', { n: Math.round(s) }); const m = Math.round(s / 60); return m < 60 ? t('{n} min', { n: m }) : t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) }
const fmtDay = (d) => new Date(`${d}T12:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
const axisTok = (n) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)

// rows: [date, source, model, feature, tokens, in, out, cost, seconds, answers]
function summarize(data, pick) {
  if (!data?.rows) return null
  const rows = data.rows.filter((r) => !pick || r[1] === pick)
  const blank = (k, more) => ({ k, tokens: 0, cost: 0, seconds: 0, answers: 0, priced: false, timed: false, ...more })
  const into = (x, r) => {
    x.tokens += r[4] || 0
    x.answers += r[9] || 0
    if (r[7] != null) { x.cost += r[7]; x.priced = true }
    if (r[8] != null) { x.seconds += r[8]; x.timed = true }
  }
  const add = (m, k, r, more) => { if (!m.has(k)) m.set(k, blank(k, more)); into(m.get(k), r) }
  const total = blank('all')
  const sources = new Map(), models = new Map(), features = new Map(), days = new Map()
  for (const r of rows) {
    into(total, r)
    add(sources, r[1], r)
    add(models, `${r[1]}|${r[2]}`, r, { model: r[2], source: r[1] })
    add(features, r[3], r)
    const d = days.get(r[0]) || {}
    d[r[1]] = (d[r[1]] || 0) + (r[4] || 0)
    days.set(r[0], d)
  }
  const order = (m) => [...m.values()].sort((a, b) => b.tokens - a.tokens || b.answers - a.answers)
  // Each provider keeps its color whatever's picked: ranked once over everything.
  const all = new Map()
  for (const r of data.rows) all.set(r[1], (all.get(r[1]) || 0) + (r[4] || 0))
  const rank = [...data.sources.map((s) => s.id)].sort((a, b) => (all.get(b) || 0) - (all.get(a) || 0))
  const colorOf = (id) => SERIES[rank.indexOf(id)] || 'var(--series-other)'
  const dates = []
  for (let d = new Date(`${data.from}T12:00`); d.toLocaleDateString('en-CA') <= data.to; d = new Date(d.getTime() + 864e5)) dates.push(d.toLocaleDateString('en-CA'))
  const listed = [...data.sources].sort((a, b) => rank.indexOf(a.id) - rank.indexOf(b.id))
  return { total, listed, sources: order(sources), models: order(models).filter((m) => m.tokens || m.answers), features: order(features), days: dates.map((date) => ({ date, by: days.get(date) || {} })), colorOf }
}

// Why a provider's numbers are missing or partial, in its words.
function notesFor(s) {
  const name = s.label
  const out = []
  if (s.error) out.push(t("Couldn't read {name}'s numbers: {error}", { name, error: s.error }))
  if (s.counts === 'none' && s.via === 'agent' && !s.uncounted) out.push(t("{name}'s logs don't record tokens, so there's nothing to count.", { name }))
  if (s.counts === 'none-found') out.push(t("{name}'s logs from these days have no token counts in them (older versions don't write them).", { name }))
  if (s.counts === 'partial') out.push(t('{name} writes only the tokens out until a session ends, so some sessions count those alone.', { name }))
  if (s.uncounted) out.push(s.via === 'agent' ? (s.uncounted === 1 ? t("1 answer through your {name} sign-in didn't say how many tokens it took: its one-shot mode doesn't report them.", { name }) : t("{n} answers through your {name} sign-in didn't say how many tokens they took: its one-shot mode doesn't report them.", { n: s.uncounted, name })) : s.uncounted === 1 ? t("1 answer didn't say how many tokens it took.") : t("{n} answers didn't say how many tokens they took.", { n: s.uncounted }))
  if (s.unpriced) out.push(t('No price is pinned for some of its models, so their cost is left out.'))
  return out
}

const label = (data, id) => data.sources.find((s) => s.id === id)?.label || id

// Insights › Usage's More: every provider, its models, the days and what used them. A provider picked
// shows only its own numbers, and says so, with the way back to all of them. days: the tab's period, 90
// at most (capped: it's longer).
export default function UsageEverywhere({ days = 30, capped = false }) {
  const [pick, setPick] = useState(null)
  const { data, error } = usePoll(`/usage-everywhere?days=${days}`, 5 * 60 * 1000)
  const view = useMemo(() => summarize(data, pick), [data, pick])
  const top = (list) => Math.max(1, ...list.map((x) => x.tokens))
  const asOf = data?.pricesAsOf ? new Date(`${data.pricesAsOf}-15T12:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) : ''
  // (One provider alone: its total and its days are the tab's own, above.)
  const many = new Set((data?.rows || []).filter((r) => r[4] > 0).map((r) => r[1])).size > 1
  const sum = (d) => Object.values(d.by).reduce((a, b) => a + b, 0)
  // (Claude Code and Codex alone, with nothing to say of them: it's all above.)
  if (view && !error && !view.total.answers && !data.log?.error && data.sources.every((s) => ['cli:claude', 'cli:codex'].includes(s.id) && !notesFor(s).length)) return null
  const answers = (n) => (n === 1 ? t('1 answer') : t('{n} answers', { n: n.toLocaleString(locale()) }))
  return (
    <Part id="providers" className="ue us-card us-every" title={t('Every Provider')} end={capped && <span className="muted small">{t('last 90 days')}</span>}>
      {error && <p className="error-text small" role="alert">{t("Couldn't add up what every provider used: {error}", { error })}</p>}
      {!view && !error && <div className="skeleton-rows"><div /><div /></div>}
      {view && (
        <>
          {pick && (
            <p className="ue-picked small" role="status">
              <span>{t('Showing {name} only', { name: label(data, pick) })}</span>
              <button type="button" className="link-btn" onClick={() => setPick(null)}>{t('Show every provider')}</button>
            </p>
          )}
          {data.rows.length > 0 ? (
            <>
              {(many || view.total.answers > 0) && <Tiles>
                <Tile stat="tokens" label={t('Tokens')} value={fmtTokens(view.total.tokens)} sub={pick ? label(data, pick) : t('every provider')} />
                {view.total.priced && <Tile stat="cost" label={t('Cost on API keys')} value={fmtCost(view.total.cost)} sub={t('at list prices')} why={t('What the answers through an API key cost, at its list price. A plan or a model on this computer has no cost here.')} />}
                {view.total.timed && <Tile stat="local" label={t('Time on this computer')} value={fmtTime(view.total.seconds)} sub={t('local models')} why={t('How long the models on this computer took to answer.')} />}
                {view.total.answers > 0 && <Tile stat="answers" label={t("Bridge AI's own answers")} value={view.total.answers.toLocaleString(locale())} sub={t('notes, chat, AI Assist and more')} why={t('Answers Bridge AI asked a model for itself: chat, meeting notes, AI Assist, whiteboards, dictation, pull requests.')} />}
              </Tiles>}
              {many && view.days.some((d) => sum(d)) && (
                <Columns className="ue-days" label={t('Tokens a day')} parts={[{ key: 'agents', label: t('Tokens') }]} fmt={fmtTokens} axis={axisTok}
                  say={({ d }) => [t('{n} tokens', { n: fmtTokens(sum(d)) }), ...Object.entries(d.by).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => `${label(data, id)} ${fmtTokens(v)}`)].join(' · ')}
                  cols={view.days.map((d) => ({ key: d.date, tick: fmtDay(d.date), name: longDay(d.date), values: [sum(d)], d }))} />
              )}
            </>
          ) : <p className="muted small ue-none" role="status">{t('Nothing used in these days yet. Tokens show here as your agents and the models Bridge AI calls are used.')}</p>}
          <div className="ue-part" data-part="providers">
            <h4 className="in-sub">{t('By provider')}</h4>
            {data.sources.length ? <Rows most={12} rows={view.listed.map((s) => {
              const x = view.sources.find((v) => v.k === s.id) || { tokens: 0, cost: 0, seconds: 0, answers: 0 }
              return {
                key: s.id, icon: <Icon name={VIA_ICON[s.via] || 'bot'} size={15} />, name: s.label, title: `${s.label} · ${t(VIA[s.via] || s.via)}`,
                value: s.counts === 'none' && !x.tokens ? '–' : fmtTokens(x.tokens), more: x.priced ? fmtCost(x.cost) : x.timed ? fmtTime(x.seconds) : null,
                share: x.tokens / top(view.sources), on: pick === s.id, onClick: () => setPick(pick === s.id ? null : s.id), data: { 'data-source': s.id },
                under: notesFor(s).map((n) => <p key={n} className="ue-why small"><Icon name="alert" size={11} /> {n}</p>),
              }
            })} /> : <p className="muted small">{t('No provider used in these days.')}</p>}
          </div>
          {view.models.length > 0 && (
            <div className="ue-part" data-part="models">
              <h4 className="in-sub">{t('By model')}</h4>
              <Rows rows={view.models.map((m) => ({ key: m.k, name: m.model ? modelLabel(m.model) : t('Model not said'), title: m.model || undefined, sub: !pick ? label(data, m.source) : null, value: fmtTokens(m.tokens), more: m.priced ? fmtCost(m.cost) : m.timed ? fmtTime(m.seconds) : null, share: m.tokens / top(view.models) }))} />
            </div>
          )}
          {view.features.length > 0 && (
            <div className="ue-part" data-part="features">
              <h4 className="in-sub">{t('By feature')}</h4>
              <Rows most={12} rows={view.features.map((f) => ({ key: f.k, name: t(FEATURES[f.k] || FEATURES.other), value: fmtTokens(f.tokens), more: f.answers ? answers(f.answers) : null, share: f.tokens / top(view.features), data: { 'data-feature': f.k } }))} />
            </div>
          )}
          {data.log?.error && <p className="error-text small" role="alert">{t("Bridge AI couldn't write down what its models used: {error}", { error: data.log.error })}</p>}
          {data.log?.full && <p className="error-text small" role="alert">{t("This month's record of what its models used is full, so answers since {date} aren't in it.", { date: fmtDay(data.log.full.since.slice(0, 10)) })}</p>}
          <p className="muted small us-src">{t('Kept on this computer and never part of the usage counts sent. Cost here is for API keys, at list prices as of {date}; Claude Code and Codex at API prices are at the top of this tab.', { date: asOf })}</p>
        </>
      )}
    </Part>
  )
}

// The usage panel's line: the last week across every provider. The way to all of it is the panel's
// own Stats, patterns and history under it (Trackers.jsx), so it has no second button to the same.
export function UsageEverywhereBrief() {
  const { data } = usePoll('/usage-everywhere?days=7', 5 * 60 * 1000)
  const view = useMemo(() => summarize(data, null), [data])
  if (!view) return null
  const shown = view.sources.filter((s) => s.tokens > 0).slice(0, 3)
  // (One that couldn't be read isn't in the total: said, and no 0 made of it.)
  const unread = view.listed.filter((s) => s.error).map((s) => s.label).join(', ')
  if (unread && !view.total.tokens) return <div className="ue-brief"><p className="small">{t("What {names} used in the last 7 days couldn't be read just now.", { names: unread })}</p></div>
  return (
    <div className="ue-brief">
      <p className="small">
        <b>{t('Last 7 days: {tokens} tokens', { tokens: fmtTokens(view.total.tokens) })}</b>
        {view.total.priced && <span className="muted"> · {t('{cost} on API keys', { cost: fmtCost(view.total.cost) })}</span>}
      </p>
      {unread && <p className="muted small">{t("Couldn't be read just now, so not counted: {names}", { names: unread })}</p>}
      {shown.length > 0 && (
        <ul className="ue-brief-list">
          {shown.map((s) => <li key={s.k}><i className="us-sw" style={{ background: view.colorOf(s.k) }} /><span className="us-ell">{label(data, s.k)}</span><span className="num">{fmtTokens(s.tokens)}</span></li>)}
        </ul>
      )}
    </div>
  )
}
