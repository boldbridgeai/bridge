import { useState } from 'react'
import { useWidth } from '../layout.jsx'
import { fmtTokens } from '../Usage.jsx'
import { t, locale } from '../../i18n/index.js'
import { time } from './charts.jsx'
import { shortDay, num } from './week.js'
import { openMeeting } from '../meetings/recording.jsx'

// What each finding shows for itself (Findings.jsx): one drawing a finding, made for the point it makes,
// so none is a chart you'd have to read twice. A dot, a row or a meeting that stands for something opens
// it. Its colours are the theme's (insights.css): the accent for what it's about, amber for
// stopped by a limit, and grey for what it's held against.
const DAY = 864e5
const clock = (t0) => new Date(t0).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const dayStart = (t0) => { const d = new Date(t0); d.setHours(0, 0, 0, 0); return d.getTime() }

// ---------- Over the last 30 days ----------
// The days along the foot, a date every ten.
function Axis({ x, y, days = 30, now = Date.now() }) {
  const at = [days - 1, Math.round((days * 2) / 3), Math.round(days / 3), 0]
  return at.map((d) => { const t0 = dayStart(now) - d * DAY; return <text key={d} x={x(t0)} y={y} className="evi-axis" textAnchor={d === days - 1 ? 'start' : d === 0 ? 'end' : 'middle'}>{d === 0 ? t('today') : shortDay(new Date(t0).toISOString())}</text> })
}
// A dot a conversation, one over another on a day with several. line: a day it changed at, and what it was.
export function Strip({ rows, onOpen, line = null, split = null, days = 30 }) {
  const [ref, w] = useWidth()
  const [hot, setHot] = useState(null)
  const now = Date.now()
  const R = 5, GAP = 13
  const x0 = dayStart(now) - (days - 1) * DAY
  const x = (t0) => R + 1 + (Math.max(0, dayStart(t0) - x0) / ((days - 1) * DAY)) * Math.max(0, w - 2 * R - 2)
  const seen = {}
  const dots = [...rows].reverse().map((r, i) => { const d = dayStart(Date.parse(r.at)); const k = seen[d] = (seen[d] || 0) + 1; return { r, i, x: x(d), k } })
  const tall = Math.max(2, ...Object.values(seen))
  const base = tall * GAP + (split ? 22 : 4)
  const say = hot ? `${shortDay(hot.at)} · ${hot.name}` : line
  return (
    <figure className="evi" ref={ref}>
      {w > 0 && <svg width={w} height={base + 22} role="img" aria-label={line}>
        <line x1="0" x2={w} y1={base + 3.5} y2={base + 3.5} className="evi-base" />
        {split && <><line x1={x(split.at) - GAP / 2} x2={x(split.at) - GAP / 2} y1="0" y2={base + 3} className="evi-mark" /><text x={x(split.at) - GAP / 2 + (x(split.at) > w * 0.6 ? -7 : 7)} y="11" textAnchor={x(split.at) > w * 0.6 ? 'end' : 'start'} className="evi-label">{split.label}</text></>}
        {dots.map(({ r, i, x: cx, k }) => (
          <g key={i} className={`evi-dot${hot === r ? ' hot' : ''}`} onPointerEnter={() => setHot(r)} onPointerLeave={() => setHot(null)} onClick={() => onOpen(r)}>
            <rect x={cx - GAP / 2} y={base - k * GAP + 1} width={GAP} height={GAP} fill="transparent" />
            <circle cx={cx} cy={base - k * GAP + GAP / 2 + 1} r={R} />
          </g>
        ))}
        <Axis x={x} y={base + 18} days={days} />
      </svg>}
      {say && <figcaption className="evi-note">{say}</figcaption>}
    </figure>
  )
}

// ---------- The same question, and what you said ----------
export function Asks({ waits, a }) {
  const list = [...waits].reverse()
  const shown = list.slice(0, 7)
  const top = Math.max(...shown.map((x) => x[1]), 1)
  return (
    <table className="evi evi-asks">
      <thead className="evi-axis"><tr><th scope="col">{t('Asked')}</th><th scope="col">{t('Waited for you')}</th><th scope="col">{t('You said')}</th></tr></thead>
      <tbody>{shown.map(([at, ms, same]) => (
        <tr key={at}><th scope="row">{shortDay(new Date(at).toISOString())}</th><td><div><i style={{ '--w': Math.max(0.03, ms / top) }} /><span>{time(ms)}</span></div></td><td>{same ? a : t('something else')}</td></tr>
      ))}</tbody>
      {list.length > shown.length && <tfoot><tr><td colSpan={3}>{t('and {n} before those', { n: list.length - shown.length })}</td></tr></tfoot>}
    </table>
  )
}

// ---------- A file each, and a mark for each conflict in it ----------
export function Files({ files }) {
  const [ref, w] = useWidth()
  const now = Date.now()
  const x0 = now - 30 * DAY
  const x = (t0) => 4 + Math.max(0, Math.min(1, (t0 - x0) / (30 * DAY))) * Math.max(0, w - 8)
  return (
    <figure className="evi evi-files">
      {files.map((f, i) => (
        <div key={f.file} className={i ? '' : 'top'}>
          <span className="evi-file" title={f.file}><code>{f.file}</code><b className="num">{num(f.n)}</b></span>
          <span ref={i ? undefined : ref} className="evi-lane">{w > 0 && <svg width={w} height={i ? 14 : 26} aria-hidden="true">
            <line x1="0" x2={w} y1={i ? 7 : 13} y2={i ? 7 : 13} className="evi-base" />
            {f.marks.map((m, k) => <rect key={k} x={x(m) - 1.5} y={i ? 2 : 1} width="3" height={i ? 10 : 24} rx="1.5" className={i ? 'evi-tick rest' : 'evi-tick'} />)}
          </svg>}</span>
        </div>
      ))}
      {w > 0 && <svg width={w} height="14" className="evi-foot" aria-hidden="true"><Axis x={x} y={11} /></svg>}
    </figure>
  )
}

// ---------- What each reply of the longest one read ----------
export function Saw({ line, one, other }) {
  const [ref, w] = useWidth()
  const [at, setAt] = useState(null)
  const H = 190, TOP = 22, RIGHT = 52
  const most = Math.max(...line.map((p) => p[1]))
  const step = [50e3, 100e3, 200e3, 250e3, 500e3, 1e6].find((s) => most / s <= 4.2) || 2e6
  const top = Math.ceil(most / step) * step
  const n = line.at(-1)[0]
  const x = (r) => (r / n) * Math.max(0, w - RIGHT)
  const y = (v) => TOP + (1 - v / top) * (H - TOP)
  const d = line.map(([r, v], i) => `${i ? 'L' : 'M'}${x(r).toFixed(1)} ${y(v).toFixed(1)}`).join('')
  const pick = (e) => { const r = ((e.clientX - e.currentTarget.getBoundingClientRect().left) / Math.max(1, w - RIGHT)) * n; setAt(line.reduce((b, p) => (Math.abs(p[0] - r) < Math.abs(b[0] - r) ? p : b))) }
  const read = at ? t('Reply {n} read {tokens} tokens', { n: num(at[0]), tokens: fmtTokens(at[1]) }) : t('Tokens read for each reply, in the longest of them: {n} replies', { n: num(one.replies) })
  return (
    <figure className="evi" ref={ref}>
      <figcaption className="evi-note top">{read}</figcaption>
      {w > 0 && <svg width={w} height={H + 24} role="img" aria-label={read} onPointerMove={pick} onPointerLeave={() => setAt(null)}>
        {Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step).map((v) => <g key={v}><line x1="0" x2={w} y1={y(v)} y2={y(v)} className="evi-grid" /><text x={w} y={y(v) + 13} textAnchor="end" className="evi-axis">{fmtTokens(v).replace(/\.0+(?=[KMB])/, '')}</text></g>)}
        <path d={`${d}L${x(n)} ${y(0)}L${x(line[0][0])} ${y(0)}Z`} className="evi-area" />
        <path d={d} className="evi-line" />
        <line x1="0" x2={w - RIGHT} y1={y(other)} y2={y(other)} className="evi-level" />
        <line x1="0" x2={w} y1={y(0)} y2={y(0)} className="evi-base" />
        {at && <g><line x1={x(at[0])} x2={x(at[0])} y1={TOP} y2={y(0)} className="evi-cross" /><circle cx={x(at[0])} cy={y(at[1])} r="4.5" className="evi-at" /></g>}
        <text x="0" y={H + 18} className="evi-axis">{t('first reply')}</text>
        <text x={w - RIGHT} y={H + 18} textAnchor="end" className="evi-axis">{t('latest')}</text>
      </svg>}
      <p className="evi-note"><span className="evi-key"><i className="level" />{t('Your other conversations: {n} a reply', { n: fmtTokens(other).replace(/\.\d(?=K)/, '') })}</span></p>
    </figure>
  )
}

// ---------- One account stopped, the other not ----------
export function Lanes({ out, free, span }) {
  const [ref, w] = useWidth()
  const [a, b] = span
  const x = (t0) => ((Math.max(a, Math.min(b, t0)) - a) / (b - a)) * w
  const top = Math.max(...out.bins, ...free.bins, 1)
  const H = 46
  const lane = (l, y0, stops) => (
    <g>
      {stops?.map(([p, q], i) => <rect key={i} x={x(p)} y={y0} width={Math.max(2, x(q) - x(p))} height={H} className="evi-stop" />)}
      {l.bins.map((v, i) => { const h = v > 0 ? Math.max(1.5, (v / top) * (H - 4)) : 0; const bw = w / l.bins.length; return h > 0 && <rect key={i} x={i * bw + 0.75} y={y0 + H - h} width={Math.max(1, bw - 1.5)} height={h} rx={Math.min(1.5, h / 2)} className="evi-bar" /> })}
      <line x1="0" x2={w} y1={y0 + H + 0.5} y2={y0 + H + 0.5} className="evi-base" />
    </g>
  )
  const wide = [...out.stops].sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0]
  // The word goes in the widest of them; on a phone, where none has room for it, in the line under the chart.
  const fits = x(wide[1]) - x(wide[0]) >= 62
  return (
    <figure className="evi evi-lanes" ref={ref}>
      {w > 0 && <svg width={w} height={2 * H + 86} role="img" aria-label={t('{out} and {free} over the last 30 days, and when {out} was stopped', { out: out.name, free: free.name })}>
        <text x="0" y="12" className="evi-label strong">{out.name}</text>
        <g>{lane(out, 20, out.stops)}</g>
        {fits && <text x={x(wide[0]) + 5} y="33" className="evi-label stop">{t('stopped')}</text>}
        <text x="0" y={H + 42} className="evi-label strong">{free.name}</text>
        <g>{out.stops.map(([p, q], i) => <rect key={i} x={x(p)} y={H + 50} width={Math.max(2, x(q) - x(p))} height={H} className="evi-room" />)}{lane(free, H + 50)}</g>
        <Axis x={(t0) => x(t0 < a + DAY ? a : t0 + DAY > b ? b : t0 + DAY / 2)} y={2 * H + 68} now={b} />
      </svg>}
      <figcaption className="evi-note">{t('Hours of work, over the last 30 days')}{w > 0 && !fits && <span className="evi-key"><i className="stop" />{t('stopped')}</span>}</figcaption>
    </figure>
  )
}

// ---------- What each project's replies are made of ----------
export function Carried({ projects }) {
  const top = Math.max(...projects.map((p) => Math.max(p.each, p.start)))
  return (
    <figure className="evi evi-carried">
      <figcaption className="evi-note top"><span className="evi-key"><i className="a" />{t('Loaded before you type')}</span><span className="evi-key"><i className="b" />{t('The rest of what an average reply reads')}</span></figcaption>
      {projects.map((p, i) => (
        <div key={p.name} className={i ? '' : 'top'}>
          <span className="evi-name">{p.name}</span>
          <span className="evi-two"><i className="a" style={{ width: `${(p.start / top) * 100}%` }} /><i className="b" style={{ width: `${(Math.max(0, p.each - p.start) / top) * 100}%` }} /></span>
          <b className="num">{fmtTokens(p.start).replace(/\.\d(?=K)/, '')}</b>
        </div>
      ))}
    </figure>
  )
}

// ---------- The nights ----------
// Each hangs from when you stopped to when the last agent did, on one clock.
export function Nights({ nights }) {
  const [ref, w] = useWidth()
  const [hot, setHot] = useState(null)
  const H = 168, LEFT = 46
  const from = (n) => { const d = new Date(`${n.day}T00:00`); d.setHours(16); return d.getTime() }
  const hours = 16 // 4 in the afternoon to 8
  const y = (n, t0) => 6 + Math.max(0, Math.min(1, (t0 - from(n)) / (hours * 36e5))) * (H - 12)
  const cw = (w - LEFT) / Math.max(1, nights.length)
  const say = hot ? (hot.over ? `${shortDay(hot.day)}: ${t('you stopped at {a}, the last agent at {b}', { a: clock(hot.last), b: clock(hot.end) })}${hot.pr ? `. ${t('A pull request by morning.')}` : ''}` : `${shortDay(hot.day)}: ${t('all stopped by {b}', { b: clock(hot.end) })}`) : t('Each line is a night: from your last message to when the last agent stopped')
  return (
    <figure className="evi" ref={ref}>
      {w > 0 && <svg width={w} height={H + 20} role="img" aria-label={say} onPointerLeave={() => setHot(null)}>
        {[16, 20, 0, 4, 8].map((h, i) => { const yy = 6 + ((i * 4) / hours) * (H - 12); return <g key={h}><line x1={LEFT} x2={w} y1={yy} y2={yy} className="evi-grid" /><text x="0" y={yy + 4} className="evi-axis">{new Date(2000, 0, 1, h).toLocaleTimeString(locale(), { hour: 'numeric' })}</text></g> })}
        {nights.map((n, i) => {
          const long = n.over
          const x = LEFT + (i + 0.5) * cw
          return (
            <g key={n.day} onPointerEnter={() => setHot(n)} className={`evi-night${long ? ' long' : ''}${hot === n ? ' hot' : ''}`}>
              <rect x={x - cw / 2} y="0" width={cw} height={H} fill="transparent" />
              <rect x={x - (long ? 4 : 2.5)} y={y(n, n.last)} width={long ? 8 : 5} height={Math.max(5, y(n, n.end) - y(n, n.last))} rx={long ? 4 : 2.5} />
              {n.pr && long && <path d={`M${x - 4} ${y(n, n.end) + 11}l3 3 5.5-6`} className="evi-check" />}
            </g>
          )
        })}
        <text x={LEFT} y={H + 16} className="evi-axis">{shortDay(nights[0].day)}</text>
        <text x={w} y={H + 16} textAnchor="end" className="evi-axis">{shortDay(nights.at(-1).day)}</text>
      </svg>}
      <figcaption className="evi-note">{say}</figcaption>
    </figure>
  )
}

// ---------- One meeting after another ----------
export function Chain({ run }) {
  return (
    <ol className="evi evi-chain">
      {run.slice(-5).map((m) => (
        <li key={m.id}><button type="button" onClick={() => openMeeting(m.id)} title={t('Open the meeting')}><time>{new Date(m.at).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })}</time><span>{m.text}</span></button></li>
      ))}
    </ol>
  )
}

// ---------- Days until each was done ----------
// Filled: done, that many days on. Open: not yet, and how long it has been.
export function Dots({ rows }) {
  const [ref, w] = useWidth()
  const [hot, setHot] = useState(null)
  const top = Math.max(7, ...rows.flatMap((r) => r.dots.map((d) => d.days)))
  const x = (d) => 6 + (d / top) * Math.max(0, w - 12)
  const R = 5, ROW = 72
  const say = hot ? `${hot.text} · ${hot.done ? (hot.days < 1 ? t('done the same day') : t('done after {n} days', { n: Math.round(hot.days) })) : t('open for {n} days', { n: Math.round(hot.days) })}` : null
  return (
    <figure className="evi" ref={ref}>
      {w > 0 && <svg width={w} height={rows.length * ROW + 22} role="img" aria-label={t('Days until each was done')}>
        {rows.map((r, i) => {
          const base = i * ROW + ROW - 8
          const seen = {}
          return (
            <g key={r.label}>
              <text x="0" y={i * ROW + (i ? 22 : 13)} className="evi-label strong">{r.label}</text>
              <line x1="0" x2={w} y1={base + 7.5} y2={base + 7.5} className="evi-base" />
              {r.dots.map((d, k) => {
                const b = Math.round(x(d.days) / 12)
                const up = seen[b] = (seen[b] || 0) + 1
                return <circle key={k} cx={b * 12} cy={base - (up - 1) * 12} r={d.done ? R : R - 1} className={`evi-item${d.done ? ' done' : ''}${hot === d ? ' hot' : ''}`} onPointerEnter={() => setHot(d)} onPointerLeave={() => setHot(null)} onClick={() => openMeeting(d.meeting.id)} />
              })}
            </g>
          )
        })}
        <text x="0" y={rows.length * ROW + 17} className="evi-axis">{t('the same day')}</text>
        <text x={w} y={rows.length * ROW + 17} textAnchor="end" className="evi-axis">{t('{n} days', { n: Math.round(top) })}</text>
      </svg>}
      <figcaption className="evi-note">{say || <><span className="evi-key"><i className="dot" />{t('Done')}</span><span className="evi-key"><i className="dot open" />{t('Still open')}</span></>}</figcaption>
    </figure>
  )
}

// ---------- What was said, and the meetings since ----------
export function Since({ items }) {
  return (
    <ul className="evi evi-since">
      {items.map((x) => (
        <li key={x.key}>
          <button type="button" onClick={() => openMeeting(x.meeting.id)} title={t('Open the meeting')}>
            {items.length > 1 && <span className="evi-said">{x.text}</span>}
            <span className="evi-met"><time>{shortDay(x.meeting.at)}</time><i className="said" />{(x.since || []).slice(-30).map((m) => <i key={m.id} />)}</span>
            {x.since && <small>{t('{meeting}, then {n} meetings together without it', { meeting: x.meeting.title, n: x.since.length })}</small>}
            {!x.since && <small>{x.meeting.title}</small>}
          </button>
        </li>
      ))}
    </ul>
  )
}
