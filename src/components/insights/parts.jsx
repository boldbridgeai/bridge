import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { useWidth } from '../layout.jsx'
import { t, locale } from '../../i18n/index.js'
import { MoreMenu } from '../memory/notes.jsx'
import { SPANS } from './week.js'

// What Insights' three tabs are made of (insights.css .in-*), so they read as one page: the bar with the
// period, the headline, tiles, a part with its heading, rows with a bar, columns, More at the foot, and
// what stands in an empty place. A colour means one thing everywhere: your agents' (solid with you away,
// lighter with you there), and meetings'.

// A round number at or above x (1, 2, 2.5 or 5 times a power of ten), for the top of a chart.
export const nice = (x) => { if (!(x > 0)) return 1; const p = 10 ** Math.floor(Math.log10(x)); return [1, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= x * 0.999) }
export const longDay = (date, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(`${date}T12:00`).toLocaleDateString(locale(), o)

// choices: [[id, label]]. children: what else the tab can be asked, at its other end. busy: another
// period's numbers are on their way.
export function Bar({ choices, value, onPick, range, busy = false, className = '', children }) {
  return (
    <div className={`in-bar ${className}`}>
      <div className="seg small-seg in-period" role="tablist" aria-label={t('Period')}>
        {choices.map(([id, label]) => <button key={id} type="button" role="tab" data-period={id} aria-selected={String(value) === String(id)} aria-busy={(busy && String(value) === String(id)) || undefined} className={String(value) === String(id) ? 'on' : ''} onClick={() => onPick(id)}>{t(label)}</button>)}
      </div>
      {range && <span className="muted small in-range">{range}</span>}
      <span className="in-bar-end">{children}</span>
    </div>
  )
}
export const Menu = MoreMenu

// The one thing worth knowing, and at most a line under it. id: which of the candidates it is.
export const Headline = ({ id, children, more }) => (
  <div className="in-top" data-headline={id}>
    <h3 className="in-headline">{children}</h3>
    {more && <p className="in-under">{more}</p>}
  </div>
)

export const Tiles = ({ children, className = '' }) => <div className={`in-stats ${className}`}>{children}</div>
export const Tile = ({ label, value, sub, why, stat }) => (
  <div className="in-stat" data-stat={stat} title={why || undefined}>
    <span className="in-stat-label">{label}</span>
    <span className="in-stat-val num">{value}</span>
    {sub && <span className="in-stat-sub">{sub}</span>}
  </div>
)

// A part of the page: its heading, what's beside it (a figure to pick, or what the numbers are) and it.
export function Part({ id, title, end, children, className = '' }) {
  return (
    <section className={`in-part ${className}`} data-section={id} aria-labelledby={`in-${id}`}>
      <header className="in-head"><h3 id={`in-${id}`}>{title}</h3>{end && <span className="in-head-end">{end}</span>}</header>
      {children}
    </section>
  )
}
// One of several, picked from a list of our own (a menu, not the system's): a figure beside a heading,
// an agent, a kind of meeting. Its arrows and Escape are a menu's.
export function Pick({ value, onPick, choices, label, className = '' }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const btn = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    ref.current?.querySelector('[aria-checked="true"]')?.focus()
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const key = (e) => {
    if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); btn.current?.focus(); return }
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    if (!open) return setOpen(true)
    const all = [...ref.current.querySelectorAll('[role="menuitemradio"]')]
    all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
  }
  return (
    <span className={`ch in-pick ${className}`} ref={ref} onKeyDown={key}>
      <button type="button" ref={btn} className="ch-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`${label}: ${choices.find(([id]) => id === value)?.[1] || ''}`} onClick={() => setOpen(!open)}><span>{choices.find(([id]) => id === value)?.[1]}</span><Icon name="chevron" size={11} /></button>
      {open && <div className="menu" role="menu" aria-label={label}>{choices.map(([id, name]) => <button key={id} type="button" role="menuitemradio" aria-checked={id === value} className="menu-item" onClick={() => { onPick(id); setOpen(false); btn.current?.focus() }}><Icon name="check" size={12} />{name}</button>)}</div>}
    </span>
  )
}

// The numbers, under what's worth telling: the days they're of (the same for the three tabs), a line of
// figures, and the tab's charts and rows. children after figures.
export function Numbers({ range, onRange, dates, busy, end, figures, className = '', children }) {
  return (
    <section className={`nm ${className}`} data-section="numbers" aria-label={t('The Numbers')}>
      <header className="nm-head">
        <h3>{t('The Numbers')}</h3>
        <div className="seg small-seg in-period" role="tablist" aria-label={t('Period')}>
          {SPANS.map(([id, label]) => <button key={id} type="button" role="tab" data-period={id} aria-selected={range === id} aria-busy={(busy && range === id) || undefined} className={range === id ? 'on' : ''} onClick={() => onRange(id)}>{t(label)}</button>)}
        </div>
        {dates && <span className="muted small in-range">{dates}</span>}
        <span className="in-bar-end">{end}</span>
      </header>
      {figures?.length > 0 && <dl className="nm-figs">{figures.filter(Boolean).slice(0, 6).map((x) => <div key={x.id} data-stat={x.id} title={x.why || undefined}><dt>{x.label}</dt><dd>{x.value}{x.sub && <small>{x.sub}</small>}</dd></div>)}</dl>}
      {children}
    </section>
  )
}

// Rows: a name (what it's about under it), its share as a bar, and its number. rows: [{ key, name, icon,
// sub, value, more, share, color, title, on, onClick, data }]. most: how many before Show more.
export function Rows({ rows, most = 5, tone = 'agents' }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, most)
  // The numbers' column is as wide as the longest of them, so every bar starts and ends together.
  const wide = Math.max(4, ...rows.map((r) => String(r.value).length))
  const two = rows.some((r) => r.more != null)
  return (
    <div className="in-rows-wrap">
      <ul className="in-rows" data-tone={tone} style={{ '--in-val': `max(64px, ${wide}ch${two ? ' + 70px' : ''})` }}>
        {shown.map((r) => {
          const inner = (
            <>
              <span className="in-name">
                {r.icon}
                <span className="in-name-text"><b>{r.name}</b>{r.sub && <small>{r.sub}</small>}</span>
              </span>
              <span className="in-share" aria-hidden="true"><i style={{ width: `${r.share > 0 ? Math.max(1.5, Math.min(1, r.share) * 100) : 0}%`, ...(r.color ? { background: r.color } : {}) }} /></span>
              <span className="in-val num">{r.value}{r.more != null && <small>{r.more}</small>}</span>
            </>
          )
          return (
            <li key={r.key} {...r.data}>
              {r.onClick
                ? <button type="button" className={`in-row${r.on ? ' on' : ''}`} aria-pressed={r.on === undefined ? undefined : !!r.on} title={r.title} onClick={r.onClick}>{inner}</button>
                : <div className="in-row" title={r.title}>{inner}</div>}
              {r.under}
            </li>
          )
        })}
      </ul>
      {rows.length > most && <button type="button" className="link-btn in-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show {n} more', { n: rows.length - most })}</button>}
    </div>
  )
}

// Columns from one baseline, a line at the top and the middle with what it's worth. What the one pointed
// at (or tapped) says is over them, else what they are (rest: or one of theirs); all of it in a table for
// a screen reader. cols: [{ key, tick, name, values: one a part (null: not known), ahead, now }];
// parts: [{ key, label }], the first at the foot; fmt(v), axis(v): in words, and short; top: the scale's.
export function Columns({ label, cols, parts, fmt, axis = fmt, rest = null, say = null, average = null, top = null, height = 120, className = '' }) {
  const [hover, setHover] = useState(null)
  const [ref, width] = useWidth()
  const sum = (c) => c.values.reduce((a, v) => a + (v || 0), 0)
  const max = top ?? nice(Math.max(...cols.map(sum), average || 0, 0))
  const read = (c) => `${c.name}: ${say && sum(c) ? say(c) : c.values.every((v) => v == null) ? t('not known') : !sum(c) ? t('none') : parts.length > 1 ? parts.map((p, i) => `${p.label} ${fmt(c.values[i] || 0)}`).join(' · ') : fmt(sum(c))}`
  const at = hover ?? rest
  // As many dates under them as there's room for, counted back from the last.
  const every = Math.max(1, Math.ceil(cols.length / Math.max(2, Math.floor((width || 600) / (cols.length <= 7 ? 40 : 58)))))
  return (
    <figure className={`in-chart ${className}`} aria-label={label} ref={ref}>
      <figcaption>
        <span className="in-read" aria-live="polite">{at == null ? label : read(cols[at])}</span>
        {parts.length > 1 && <span className="in-keys">{parts.map((p) => <span key={p.key}><i data-part={p.key} />{p.label}</span>)}</span>}
      </figcaption>
      <div className="in-plot" style={{ height }} aria-hidden="true" onPointerLeave={() => setHover(null)}>
        {[1, 0.5].map((f) => <span key={f} className="in-line" style={{ bottom: `${f * 100}%` }}><i>{axis(max * f)}</i></span>)}
        {average > 0 && <span className="in-line avg" style={{ bottom: `${(average / max) * 100}%` }}><i>{t('average {n}', { n: fmt(average) })}</i></span>}
        {cols.map((c, i) => (
          <span key={c.key} className={`in-col${at === i ? ' at' : ''}${c.now ? ' now' : ''}`} onPointerEnter={() => setHover(i)} onClick={() => setHover(i)} title={read(c)}>
            <span className="in-stack" style={{ height: `${sum(c) ? Math.max(2.5, (sum(c) / max) * 100) : 0}%` }}>
              {parts.map((p, k) => c.values[k] > 0 && <i key={p.key} data-part={p.key} style={{ flexGrow: c.values[k] }} />)}
            </span>
          </span>
        ))}
      </div>
      <div className="in-ticks" aria-hidden="true">{cols.map((c, i) => <span key={c.key} className={c.ahead ? 'ahead' : ''}>{cols.length <= 7 || ((cols.length - 1 - i) % every === 0 && (i > 0 || every < 3)) ? c.tick : ''}</span>)}</div>
      <div className="in-table"><table>
        <caption>{label}</caption>
        <thead><tr><td />{parts.map((p) => <th key={p.key}>{p.label}</th>)}</tr></thead>
        <tbody>{cols.map((c) => <tr key={c.key}><th>{c.name}</th>{parts.map((p, i) => <td key={p.key}>{c.values[i] == null ? t('not known') : fmt(c.values[i])}</td>)}</tr>)}</tbody>
      </table></div>
    </figure>
  )
}

// More, closed at the foot of each tab: what nobody needs at first sight. what: what's in it, in a few words.
export function More({ what, open, setOpen, children }) {
  return (
    <section className="in-more" data-section="more">
      <button type="button" className="in-more-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="chevron" size={12} className={`caret ${open ? 'rot90' : ''}`} /> <b>{t('More')}</b> {!open && <span className="muted small">{what}</span>}
      </button>
      {open && <div className="in-more-body">{children}</div>}
    </section>
  )
}

// Nothing to show yet: what it will be, and the one thing to do.
export const Empty = ({ icon = 'trend', title, children, action, className = '', id }) => (
  <div className={`in-empty ${className}`} role="status" data-empty={id}>
    <Icon name={icon} size={22} />
    <p className="in-empty-title">{title}</p>
    {children}
    {action}
  </div>
)
