import { useState } from 'react'
import { useWidth } from '../layout.jsx'
import { t, locale } from '../../i18n/index.js'
import { nice } from '../meetings/insights.jsx'
import { shortDay, num } from './week.js'

// Insights › You's two charts, both columns from one baseline: a week's seven days, in one part or two
// (one over the other), and up to twelve weeks of one figure. What a column says is in the line over
// it as you point at it (or tap it), and all of it in a table for a screen reader.
const WEEKDAY = (date) => new Date(`${date}T00:00`).toLocaleDateString(locale(), { weekday: 'narrow' })
const long = (date) => new Date(`${date}T00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })

const HOUR = 3600000
// A length of time: "45 min", "5.2 h", "31 h" (a tenth kept under 100 h, so parts add up to their sum).
export function time(ms) {
  const m = Math.round(ms / 60000)
  if (m < 60) return t('{n} min', { n: m })
  const h = Math.round(ms / (HOUR / 10)) / 10
  return t('{n} h', { n: num(h >= 100 ? Math.round(h) : h) })
}

// parts: [{ key, label, values: seven lengths of time }], the first at the foot; today: the week so far's.
export function Days({ dates, parts, today = null, label }) {
  const [hover, setHover] = useState(null)
  const sum = (i) => parts.reduce((a, p) => a + p.values[i], 0)
  const top = Math.max(...dates.map((_, i) => sum(i)), 1)
  const say = (i) => (parts.length > 1 ? parts.map((p) => `${p.label} ${time(p.values[i])}`).join(' · ') : time(sum(i)))
  const at = hover
  return (
    <figure className="iy-chart" aria-label={label}>
      <figcaption>
        <span className="iy-read" aria-live="polite">{at == null ? label : `${long(dates[at])}: ${say(at)}`}</span>
        {parts.length > 1 && <span className="iy-keys">{parts.map((p) => <span key={p.key} className="iy-key"><i data-part={p.key} />{p.label}</span>)}</span>}
      </figcaption>
      <div className="iy-days" aria-hidden="true" onPointerLeave={() => setHover(null)}>
        {dates.map((d, i) => (
          <span key={d} className={`${d > (today || '9999') ? 'ahead' : ''}${hover === i ? ' at' : ''}`} onPointerEnter={() => setHover(i)} onClick={() => setHover(i)} title={`${long(d)}: ${say(i)}`}>
            <span className="iy-bar" style={{ height: `${sum(i) ? Math.max(4, (sum(i) / top) * 100) : 0}%` }}>
              {parts.map((p) => p.values[i] > 0 && <i key={p.key} data-part={p.key} style={{ flexGrow: p.values[i] }} />)}
            </span>
            <small>{WEEKDAY(d)}</small>
          </span>
        ))}
      </div>
      <table className="iy-table">
        <caption>{label}</caption>
        <thead><tr><th>{t('Day')}</th>{parts.map((p) => <th key={p.key}>{p.label}</th>)}</tr></thead>
        <tbody>{dates.map((d, i) => <tr key={d}><th>{long(d)}</th>{parts.map((p) => <td key={p.key}>{time(p.values[i])}</td>)}</tr>)}</tbody>
      </table>
    </figure>
  )
}

// weeks: [{ from, value }] (null: not known), oldest first; fmt(value): what one says.
export function Weeks({ weeks, fmt, axis, label }) {
  const [hover, setHover] = useState(null)
  const [ref, width] = useWidth()
  const top = nice(Math.max(...weeks.map((w) => w.value || 0), 0))
  const last = weeks.length - 1
  const at = hover ?? last
  const say = (w) => t('Week of {date}: {what}', { date: shortDay(w.from), what: w.value == null ? t('not known') : fmt(w.value) })
  const every = Math.max(1, Math.ceil(weeks.length / Math.max(2, Math.floor((width || 600) / 58))))
  return (
    <figure className="iy-chart iy-trend" aria-label={label} ref={ref}>
      <figcaption><span className="iy-read" aria-live="polite">{say(weeks[at])}</span></figcaption>
      <div className="iy-plot" aria-hidden="true" onPointerLeave={() => setHover(null)}>
        {[1, 0.5].map((f) => <span key={f} className="iy-gl" style={{ bottom: `${f * 100}%` }}><i>{axis(top * f)}</i></span>)}
        {weeks.map((w, i) => (
          <span key={w.from} className={`iy-week${at === i ? ' at' : ''}`} onPointerEnter={() => setHover(i)} onClick={() => setHover(i)} title={say(w)}>
            <i className={w.value == null ? 'none' : ''} style={{ height: `${w.value ? Math.max(3, (w.value / top) * 100) : 0}%` }} />
          </span>
        ))}
      </div>
      <div className="iy-dates" aria-hidden="true">{weeks.map((w, i) => <span key={w.from}>{(last - i) % every === 0 ? shortDay(w.from) : ''}</span>)}</div>
      <table className="iy-table">
        <caption>{label}</caption>
        <tbody>{weeks.map((w) => <tr key={w.from}><th>{shortDay(w.from)}</th><td>{w.value == null ? t('not known') : fmt(w.value)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}
