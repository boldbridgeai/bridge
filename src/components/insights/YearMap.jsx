import { useState } from 'react'
import { useWidth } from '../layout.jsx'
import { t, tx, locale } from '../../i18n/index.js'

// A year in squares, a column a week, darker for more: Insights › Usage's tokens and cost, and
// Overview's year (your agents' time, yours, meetings, tokens).
const DAY = 864e5
export const ymd = (d) => d.toLocaleDateString('en-CA')
const at = (s) => new Date(`${s}T12:00`)
const fmtDate = (s, o) => at(s).toLocaleDateString(locale(), o)
const ROWS = [[0, tx('Mon')], [2, tx('Wed')], [4, tx('Fri')]]

// Whether it goes back far enough to be worth a map: with a few days, it's a grid of empty squares, and
// the chart above it shows the same.
export const enough = (entries) => { for (const [k, v] of entries) if (v > 0 && Date.now() - at(k) >= 28 * DAY) return true; return false }
// values: Map date -> number; label: what it's a map of; tip(date): what the pointed-at day says;
// tone: 'agents' (the app's blue) or 'meet' (meetings').
export default function YearMap({ values, label, tip, tone = 'agents' }) {
  const [ref, width] = useWidth()
  const [hover, setHover] = useState(null)
  const LEFT = 30, TOP = 16, GAP = 2
  const today = new Date()
  const end = new Date(today); end.setDate(end.getDate() + (6 - ((today.getDay() + 6) % 7)))
  // From the first month with anything in it, twelve weeks at least and a year at most, as many of them
  // as the width allows.
  let first = null
  for (const [k, v] of values) if (v > 0 && (!first || k < first)) first = k
  const want = first ? Math.max(12, Math.min(53, Math.ceil((at(ymd(end)) - at(`${first.slice(0, 7)}-01`)) / DAY / 7 + 0.1))) : 12
  const cell = Math.max(9, Math.min(20, Math.floor(((width || 600) - LEFT) / want) - GAP))
  const weeks = Math.max(8, Math.min(want, Math.floor(((width || 600) - LEFT) / (cell + GAP))))
  const start = new Date(end.getTime() - (weeks * 7 - 1) * DAY)
  const cols = []
  for (let w = 0; w < weeks; w++) {
    const col = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getTime() + (w * 7 + i) * DAY)
      const key = ymd(d)
      col.push({ key, future: d > today, v: values.get(key) || 0 })
    }
    cols.push(col)
  }
  // Four steps at the quartiles of the active days, so a few huge days don't wash out the rest.
  const vals = cols.flat().map((c) => c.v).filter((v) => v > 0).sort((a, b) => a - b)
  const q = [0.25, 0.5, 0.75].map((p) => vals[Math.floor(p * (vals.length - 1))] || 0)
  const lvl = (v) => (v <= 0 ? 0 : v <= q[0] ? 1 : v <= q[1] ? 2 : v <= q[2] ? 3 : 4)
  const W = LEFT + weeks * (cell + GAP), H = TOP + 7 * (cell + GAP)
  const months = []
  cols.forEach((col, w) => { const d = at(col[0].key); if (d.getDate() <= 7) months.push({ w, label: d.toLocaleDateString(locale(), { month: 'short' }) }) })
  // One phrase, so each language words both ends of the scale together ("More" alone is also the menu button).
  const legend = t('Less {scale} More').split('{scale}')
  return (
    <div className="us-heat" data-tone={tone} ref={ref}>
      <svg width={W} height={H} role="img" aria-label={t('{metric} per day, last {n} weeks', { metric: label, n: weeks })} onPointerLeave={() => setHover(null)}>
        {months.map((m) => <text key={m.w} x={LEFT + m.w * (cell + GAP)} y={10} className="axis-label">{m.label}</text>)}
        {ROWS.map(([i, name]) => <text key={i} x={0} y={TOP + i * (cell + GAP) + cell - 1} className="axis-label">{t(name)}</text>)}
        {cols.map((col, w) => col.map((c, i) => !c.future && (
          <rect key={c.key} data-day={c.key} x={LEFT + w * (cell + GAP)} y={TOP + i * (cell + GAP)} width={cell} height={cell} rx="2.5"
            className={`us-hm l${lvl(c.v)} ${hover?.key === c.key ? 'hl' : ''}`} onPointerEnter={() => setHover({ key: c.key, x: LEFT + w * (cell + GAP), y: TOP + i * (cell + GAP) })} />
        )))}
      </svg>
      {hover && (
        // Open toward the middle so it never runs off the card: left half opens right, right half opens left;
        // lower rows open above the square.
        <div className="tooltip us-tip" style={{
          ...(hover.x < (width || W) / 2 ? { left: hover.x } : { right: Math.max(0, (width || W) - hover.x - cell) }),
          ...(hover.y > H / 2 ? { top: hover.y - 6, transform: 'translateY(-100%)' } : { top: hover.y + cell + 6 }),
        }}>
          <div className="muted small">{fmtDate(hover.key, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</div>
          {tip(hover.key) || <div>{t('No activity')}</div>}
        </div>
      )}
      <div className="us-legend" style={{ maxWidth: W }}><span>{legend[0].trim()}</span>{[0, 1, 2, 3, 4].map((l) => <i key={l} className={`hm-key l${l}`} />)}<span>{legend[1]?.trim()}</span></div>
    </div>
  )
}
