import { t, locale } from '../../i18n/index.js'
import { Columns, longDay } from './parts.jsx'
import { shortDay, num } from './week.js'

// Overview's two charts, both parts.jsx's Columns: agents' time by day, with you there or not, and up to
// twelve weeks of one figure.
const HOUR = 3600000
// A length of time: "45 min", "5.2 h", "31 h" (a tenth kept under 100 h, so parts add up to their sum).
export function time(ms) {
  const m = Math.round(ms / 60000)
  if (m < 60) return t('{n} min', { n: m })
  const h = Math.round(ms / (HOUR / 10)) / 10
  return t('{n} h', { n: num(h >= 100 ? Math.round(h) : h) })
}
// (A scale in hours, or in minutes when the whole of it is under one.)
const scale = (ms) => { const step = ms > HOUR ? HOUR : 10 * 60000; const x = ms / step; const p = 10 ** Math.floor(Math.log10(x || 1)); return ([1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= x * 0.999) || 1) * step }

// parts: [{ key, label, values: a length of time a day }]; today: the period so far's.
export function Days({ dates, parts, today = null, label, weekly = false }) {
  const week = dates.length <= 7 && !weekly
  const cols = dates.map((d, i) => ({ key: d, tick: week ? new Date(`${d}T00:00`).toLocaleDateString(locale(), { weekday: 'short' }) : shortDay(d), name: weekly ? t('Week of {date}', { date: shortDay(d) }) : longDay(d), values: parts.map((p) => p.values[i] || 0), ahead: d > (today || '9999'), now: d === today }))
  return <Columns label={label} cols={cols} parts={parts} fmt={time} top={scale(Math.max(...cols.map((c) => c.values.reduce((a, b) => a + b, 0)), 1))} />
}

// weeks: [{ from, value }] (null: not known), oldest first; fmt(value): what one says.
export const Weeks = ({ weeks, fmt, axis, label }) => (
  <Columns label={label} cols={weeks.map((w) => ({ key: w.from, tick: shortDay(w.from), name: t('Week of {date}', { date: shortDay(w.from) }), values: [w.value] }))} parts={[{ key: 'away', label }]} fmt={fmt} axis={axis} rest={weeks.length - 1} />
)
