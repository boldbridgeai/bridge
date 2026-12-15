import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { t, tx, locale } from '../../i18n/index.js'
import { viaRelay, onThisComputer } from '../../api.js'
import { JobView } from '../../lazy.jsx'
import { useJobs, useWorks, useNote, sayNote, stopJob, forget, openJob, fractionOf, groupColor, TOOLS } from './toolsapi.js'

// The tray: the tools at work in this window that aren't in a form now (minimized, closed while
// they ran, or started with nothing to ask), in a corner, quiet; on a phone, just above the tab bar,
// with room kept for it there so it covers nothing. Each card says how far it's got, with Stop, then
// what it made or why it couldn't; a finished one waits there until it's opened or its card is
// closed. A card, or its Open, brings back its form or screen as it was (ToolHost.jsx, PhoneHost.jsx).
// The newest three, and "and 2 more" past that. One minimized that ends says so at the foot of the
// window (with Open), and, with the window in the background, as a notification of the system's
// (a browser's: the desktop app's own come from desktop/toolprogress.js, a phone's from the
// computer's push, server/notify.js). Also the window's line about tools (sayNote), there too.
// hidden: the jobs a form shows now.

const SHOWN = 3
const nf = (n, d = 0) => Number(n || 0).toLocaleString(locale(), { maximumFractionDigits: d })
// What a screen's run found, in a few words (as its screen says it).
function found(j) {
  const d = j.data
  if (!d || j.state !== 'done') return null
  if (j.tool === 'net-speed' && d.down != null) return t('{n} Mbps down', { n: nf(d.down, d.down < 10 ? 1 : 0) })
  if (j.tool === 'disk-speed' && d.read != null) return t('Read {n} MB/s, write {w} MB/s', { n: nf(d.read), w: nf(d.write) })
  if (j.tool === 'pq-check' && d.counted != null) return d.counted ? t('{safe} of {n} addresses take quantum-safe key exchange.', { safe: d.safe, n: d.counted }) : t('Nothing could be checked.')
  return null
}
// A job of the computer's, or work of this window's, as a card shows it.
function asCard(j) {
  const tool = TOOLS.find((x) => x.id === j.tool) || TOOLS.find((x) => x.id === j.screen)
  const state = j.state === 'running' ? 'running' : j.state === 'done' ? 'done' : j.state === 'stopped' ? 'stopped' : 'failed'
  const outs = j.outputs || []
  return {
    // (A screen's own part, What's Using Space's Recommendations, by the screen's name.)
    key: `job:${j.id}`, job: j, name: t(j.screen && j.screen !== j.tool ? TOOLS.find((x) => x.id === j.screen)?.name || j.name : j.name), icon: tool?.icon || 'toolbox', color: tool?.color || groupColor(tool?.group), state, mini: !!j.mini, at: Date.parse(j.at) || 0,
    frac: state === 'running' ? fractionOf(j) : null,
    going: j.total > 1 ? t('{done} of {n}…', { done: j.done, n: j.total }) : t('Working on it…'),
    outs, why: j.error?.why || null, fix: j.error?.fix || null,
    line: state !== 'done' ? null : found(j) || (outs.length ? null : String(j.text || j.notes?.[0] || '').split('\n')[0] || t('Done.')),
  }
}
const ofWork = (w) => ({ ...w, key: `work:${w.key}`, work: w, mini: true, going: w.line || t('Working on it…'), outs: w.outs || [] })
const STATE = { running: tx('Working…'), done: tx('Done'), stopped: tx('Stopped'), failed: tx('Couldn\'t finish') }
const pretty = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`)

const open = (c) => { if (c.work) c.work.open?.(); else openJob(c.job.id) }
const away = () => document.hidden || !document.hasFocus()
// Said as one minimized ends: at the foot of the window and, away from it, by the system.
function tell(c) {
  if (c.state === 'stopped') return
  const done = c.state === 'done'
  const made = c.outs[0]?.name
  // (A why that names it already, as the computer's say it, as it is.)
  const why = c.why || t('It stopped before it finished.')
  sayNote(done ? t('{name} is done.', { name: c.name }) : [c.name, c.job?.name].some((x) => x && why.startsWith(x)) ? why : t('{name} couldn\'t finish: {why}', { name: c.name, why }),
    { tone: done ? 'ok' : 'warn', act: { label: t('Open'), run: () => open(c) }, ms: done ? 8000 : 12000 })
  if (!away() || window.bridgeApp || viaRelay || !('Notification' in window) || Notification.permission !== 'granted') return
  try {
    const n = new Notification(done ? t('{name} finished', { name: c.name }) : t('{name} couldn\'t finish', { name: c.name }),
      { body: done ? (c.outs.length > 1 ? t('{name} and {n} more', { name: made, n: c.outs.length - 1 }) : made || c.line || '') : `${c.why || ''}${c.fix ? ` ${c.fix}` : ''}`, tag: `tool-${c.key}` })
    n.onclick = () => { window.focus(); open(c); n.close() }
  } catch { /* no notifications here */ }
}

export default function JobTray({ hidden = null }) {
  const jobs = useJobs()
  const works = useWorks()
  const n = useNote()
  const [all, setAll] = useState(false)
  const ref = useRef(null)
  const cards = [...jobs.map(asCard), ...works.map(ofWork)]
  const list = cards.filter((c) => !(c.job && hidden?.has(c.job.id))).sort((a, b) => a.at - b.at)
  const shown = all ? list : list.slice(-SHOWN)

  // One minimized that's ended is news (not one a form shows: it's seen there).
  const was = useRef(new Map())
  useEffect(() => {
    for (const c of cards) {
      const before = was.current.get(c.key)
      if (before === 'running' && c.state !== 'running' && c.mini && !(c.job && hidden?.has(c.job.id))) tell(c)
      was.current.set(c.key, c.state)
    }
  })
  useEffect(() => { if (list.length <= SHOWN) setAll(false) }, [list.length])
  // The line goes after a while.
  useEffect(() => {
    if (!n) return undefined
    const tm = setTimeout(() => sayNote(null), n.ms || 4000)
    return () => clearTimeout(tm)
  }, [n])

  // On a phone: just above the tab bar, with that much room kept above it (tools.css), so nothing in
  // the page is under it; with no tab bar (the phone's own tools), at the foot.
  const any = shown.length > 0
  useLayoutEffect(() => {
    const el = ref.current
    const root = document.documentElement
    if (!el) return undefined
    const place = () => {
      const narrow = window.matchMedia?.('(max-width: 760px)').matches
      const bar = narrow ? document.querySelector('.app.narrow > .tabbar') : null
      el.style.bottom = bar ? `${Math.round(window.innerHeight - bar.getBoundingClientRect().top + 8)}px` : ''
      root.style.setProperty('--tl-tray-h', narrow ? `${Math.ceil(el.getBoundingClientRect().height) + 16}px` : '0px')
    }
    place()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    ro?.observe(el)
    window.addEventListener('resize', place)
    return () => { ro?.disconnect(); window.removeEventListener('resize', place); root.style.removeProperty('--tl-tray-h') }
  }, [any])

  return (
    <>
      {any && createPortal(
        <section ref={ref} className={`tl-tray${all ? ' all' : ''}`} aria-label={t('Tools')}>
          {list.length > SHOWN && <button type="button" className="link-btn tl-tray-more" onClick={() => setAll((a) => !a)} aria-expanded={all}>{all ? t('Show fewer') : t('and {n} more', { n: list.length - SHOWN })}</button>}
          {shown.map((c) => <Card key={c.key} c={c} />)}
        </section>,
        document.body,
      )}
      {n && createPortal(
        <div className={`tl-toast${n.act ? ' acts' : ''}`} role={n.tone === 'warn' ? 'alert' : 'status'} data-tone={n.tone || undefined}>
          <span>{n.text}</span>
          {n.act && <button type="button" className="btn small" onClick={() => { sayNote(null); n.act.run() }}>{n.act.label}</button>}
        </div>,
        document.body,
      )}
    </>
  )
}

function Card({ c }) {
  const running = c.state === 'running'
  const stop = () => (c.work ? c.work.stop?.() : stopJob(c.job))
  const close = () => (c.work ? c.work.close?.() : forget(c.job.id))
  return (
    <div className={`tl-card s-${c.state}`} data-job={c.job?.id} data-work={c.work?.key} data-state={c.state}>
      {/* (The card itself opens it, as its Open does.) */}
      <div className="tl-card-head" onClick={(e) => { if (!e.target.closest('button')) open(c) }}>
        <span className="tl-card-ico" data-c={c.color}><Icon name={c.icon} size={13} /></span>
        <span className="tl-card-text">
          <b title={c.name}>{c.name}</b>
          <span className="muted small">{running ? c.going : t(STATE[c.state])}{c.state === 'done' && c.outs[0] && !c.job && <span className="tl-card-made"> · {c.outs.length > 1 ? t('{name} and {n} more', { name: c.outs[0].name, n: c.outs.length - 1 }) : c.outs[0].name}</span>}</span>
        </span>
        <span className="tl-card-acts">
          {running && (c.job || c.work.stop) && <button type="button" className="btn small" onClick={stop}>{t('Stop')}</button>}
          <button type="button" className="btn small" onClick={() => open(c)} aria-label={t('Open {name}', { name: c.name })}>{t('Open')}</button>
          {!running && <button type="button" className="win-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>}
        </span>
      </div>
      {running && <span className={`tl-bar${c.frac == null ? ' busy' : ''}`}><i style={c.frac == null ? undefined : { width: `${Math.round(c.frac * 100)}%` }} /></span>}
      {c.state === 'failed' && <p className="tl-card-why small"><b>{c.why || t('It stopped before it finished.')}</b>{c.fix && <span className="muted"> {c.fix}</span>}</p>}
      {c.state === 'stopped' && <p className="tl-card-why muted small">{t('Stopped. Nothing was made.')}</p>}
      {/* (A job's, with what each needs beside it as its form has them: Open and Show here, Save and
          Share on a phone; JobView, compact.) */}
      {c.state === 'done' && c.outs.length > 0 && c.job && <JobView job={c.job} here={onThisComputer()} compact />}
      {c.state === 'done' && c.outs.length > 0 && !c.job && (
        <ul className="tl-out-list" aria-label={t('Made')}>
          {c.outs.slice(0, 2).map((o, i) => (
            <li key={o.n ?? i} className="tl-out">
              <Icon name={o.folder ? 'folder' : 'check'} size={13} className="tl-ok" />
              <span className="tl-out-text"><b title={o.name}>{o.name}</b>{(o.size != null || o.where) && <span className="muted small">{o.folder ? t('A folder in {where}', { where: o.where }) : [pretty(o.size), o.where].filter(Boolean).join(' · ')}</span>}</span>
            </li>
          ))}
          {c.outs.length > 2 && <li className="muted small">{t('and {n} more', { n: c.outs.length - 2 })}</li>}
        </ul>
      )}
      {c.state === 'done' && c.line && <p className="muted small tl-card-line">{c.line}</p>}
    </div>
  )
}

// Minimize, while a tool runs: in its form's or screen's head (a window's own line, beside Close),
// and as a button beside Stop.
export function MinimizeButton({ onClick }) {
  return <button type="button" className="win-btn tl-min-btn" onClick={onClick} aria-label={t('Minimize')} title={t('Minimize: it keeps going in the corner')}><Icon name="minimize" size={14} /></button>
}
export function MinimizeAct({ onClick }) {
  return <button type="button" className="btn small tl-min-act" onClick={onClick} title={t('It keeps going in the corner while you work')}><Icon name="minimize" size={12} /> {t('Minimize')}</button>
}
