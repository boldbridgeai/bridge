// Quiet agents out of the way under Earlier (server/settled.js): Settle, Snooze and Bring back, as
// every list of agents and each agent's own ⋯ menu offer them; the note after, with Undo; the box
// that asks until when; and how long since anything happened on one. SettleHost (App.jsx) shows the
// note and the box, wherever they were asked for from.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './components/Icon.jsx'
import { Dialog } from './components/meetings/tools.jsx'
import { api, apiOn, hostApi, cloudOnly, BASE } from './api.js'
import { store } from './components/layout.jsx'
import { t, locale } from './i18n/index.js'
import './settled.css'

export const tucked = (a) => !!(a?.settled || a?.snoozed)
// When something last happened on it (another computer's from before this says it as doing.at).
export const activityOf = (a) => a?.activity || a?.doing?.at || null

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
export function sinceWords(iso, now = Date.now()) {
  const ms = now - Date.parse(iso || '')
  if (!Number.isFinite(ms)) return ''
  if (ms < MIN) return t('now')
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m`
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`
  return ms < 60 * DAY ? `${Math.floor(ms / DAY)}d` : `${Math.floor(ms / (30 * DAY))}mo`
}
const fmt = (d, o) => new Intl.DateTimeFormat(locale(), o).format(d)
// A time to come, in as few words as say it: 6:00 PM today, Mon 9:00 AM this week, else Jan 12.
export function untilWords(iso, now = Date.now()) {
  const d = new Date(iso)
  const time = { hour: 'numeric', minute: '2-digit' }
  if (d.toDateString() === new Date(now).toDateString()) return fmt(d, time)
  return d - now < 6 * DAY ? fmt(d, { weekday: 'short', ...time }) : fmt(d, { month: 'short', day: 'numeric' })
}
const full = (iso) => fmt(new Date(iso), { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

// One clock for every "12m" on the page.
const ticking = new Set()
let clock = null
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    ticking.add(setNow)
    clock ||= setInterval(() => { if (!document.hidden) for (const f of ticking) f(Date.now()) }, 30_000)
    return () => { ticking.delete(setNow); if (!ticking.size) { clearInterval(clock); clock = null } }
  }, [])
  return now
}
// Quiet and small at the end of its row: how long since anything happened, or when its snooze is over.
export function Since({ agent }) {
  const now = useNow()
  if (agent?.snoozed) return <span className="since" title={t('Snoozed until {when}, or until something happens on it', { when: full(agent.snoozed.until) })}><Icon name="clock" size={10} />{untilWords(agent.snoozed.until, now)}</span>
  const at = activityOf(agent)
  const w = at && sinceWords(at, Math.max(now, Date.now() - 30_000))
  return w ? <span className="since" title={t('Last activity: {when}', { when: full(at) })}>{w}</span> : null
}

// What's shown and what's under Earlier: those last touched first, snoozed ones by when they're back.
export function split(list, of = (x) => x) {
  const shown = [], earlier = []
  for (const x of list) (tucked(of(x)) ? earlier : shown).push(x)
  const key = (x) => { const a = of(x); return a.snoozed ? Date.parse(a.snoozed.until) : -Date.parse(activityOf(a) || 0) }
  earlier.sort((x, y) => !!of(y).snoozed - !!of(x).snoozed || key(x) - key(y))
  return { shown, earlier }
}
export function EarlierFold({ n, open, onToggle, className = '' }) {
  return (
    <button type="button" className={`earlier-fold ${className}`} aria-expanded={open} onClick={onToggle} title={t('Agents with nothing new. They are still open, and come back here when something happens.')}>
      <Icon name="chevron" size={10} className={`caret ${open ? 'rot90' : ''}`} /><span>{t('Earlier ({n})', { n })}</span>
    </button>
  )
}

// ---------- doing it ----------
let shown = { note: null, ask: null }
const watching = new Set()
const show = (patch) => { shown = { ...shown, ...patch }; for (const f of watching) f(shown) }
// (Shared by lists that say something else in the same place, as a closed agent with Undo.)
export const say = (text, undo = null) => show({ note: { text, undo, at: Date.now() } })

// where: { machine (this computer's id for one of your devices; null: the one this page comes from),
// name }; none: the computer shown.
async function post(a, what, body, where) {
  const path = `/agents/${encodeURIComponent(a.paneId)}/${what}`
  try { return await (where?.machine ? apiOn(where.machine, path, { method: 'POST', body }) : where ? hostApi(path, { method: 'POST', body }) : api(path, { method: 'POST', body })) } catch (e) {
    // (A Bridge AI from before this has no such thing to ask for.)
    if (e.status === 404 && (where || BASE)) throw new Error(where?.name ? t('Update Bridge AI on {name} to do this from here.', { name: where.name }) : t('Update Bridge AI on that computer to do this from here.'))
    throw e
  }
}
const nameOf = (a) => { const n = String(a.name || a.title || t('agent')); return n.length > 40 ? `${n.slice(0, 39).trimEnd()}…` : n }
const run = async (fn, text, undo) => { try { await fn(); say(text, undo) } catch (e) { say(e.message) } }
export function settle(a, { where = null, done } = {}) {
  return run(async () => { await post(a, 'settle', { settled: true }, where); done?.() }, t('Moved {name} to Earlier.', { name: nameOf(a) }), async () => { await post(a, 'settle', { settled: false }, where); done?.() })
}
export function bringBack(a, { where = null, done } = {}) {
  const was = a.snoozed
  return run(async () => { await post(a, 'settle', { settled: false }, where); done?.() }, t('{name} is back in the list.', { name: nameOf(a) }), async () => { await (was ? post(a, 'snooze', { until: was.until }, where) : post(a, 'settle', { settled: true }, where)); done?.() })
}
export function snooze(a, until, { where = null, done } = {}) {
  const iso = new Date(until).toISOString()
  return run(async () => { await post(a, 'snooze', { until: iso }, where); done?.() }, t('Snoozed {name} until {when}.', { name: nameOf(a), when: untilWords(iso) }), async () => { await post(a, 'settle', { settled: false }, where); done?.() })
}

// Its lines for a ⋯ menu. None for Chief of Staff (always in sight), a bot's session, or where there's
// no computer to keep it on (the phone apps' Cloud agents).
export function settleItems(a, opts = {}) {
  if (!a || a.chief || a.helper?.list || cloudOnly) return []
  if (tucked(a)) {
    return [
      { icon: 'unsettle', label: t('Bring back'), run: () => bringBack(a, opts) },
      { icon: 'clock', label: a.snoozed ? t('Snooze until another time…') : t('Snooze…'), run: () => show({ ask: { a, opts } }) },
    ]
  }
  return [
    { icon: 'settle', label: t('Settle'), run: () => settle(a, opts) },
    { icon: 'clock', label: t('Snooze…'), run: () => show({ ask: { a, opts } }) },
  ]
}

const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d }
// Later today (in three hours, on the hour, while that's still today), tomorrow at 9, Monday at 9.
export function snoozeTimes(now = new Date()) {
  const later = new Date(now.getTime() + 3 * HOUR)
  if (later.getMinutes() || later.getSeconds()) later.setHours(later.getHours() + 1, 0, 0, 0)
  const monday = (8 - now.getDay()) % 7 || 7
  return [
    later.toDateString() === now.toDateString() && { id: 'today', label: t('Later today'), at: later },
    { id: 'tomorrow', label: t('Tomorrow'), at: at(1, 9) },
    { id: 'week', label: t('Next week'), at: at(monday === 1 ? 8 : monday, 9) },
  ].filter(Boolean)
}
const local = (d) => new Date(d - d.getTimezoneOffset() * MIN).toISOString().slice(0, 16)

function SnoozeBox({ a, opts, onClose }) {
  const [v, setV] = useState(() => local(at(1, 9)))
  const pick = (d) => { onClose(); snooze(a, d, opts) }
  const mine = new Date(v)
  const good = Number.isFinite(mine.getTime()) && mine > new Date()
  return (
    <Dialog title={t('Snooze until')} onClose={onClose}>
      <div className="snooze">
        <p className="muted small">{t('{name} goes under Earlier until then. It comes back sooner if something happens on it.', { name: nameOf(a) })}</p>
        {snoozeTimes().map((x) => (
          <button key={x.id} type="button" className="snooze-opt" data-snooze={x.id} onClick={() => pick(x.at)}><span>{x.label}</span><span className="muted">{untilWords(x.at)}</span></button>
        ))}
        <form className="snooze-own" onSubmit={(e) => { e.preventDefault(); if (good) pick(mine) }}>
          <input type="datetime-local" value={v} min={local(new Date())} onChange={(e) => setV(e.target.value)} aria-label={t('Pick a time')} />
          <button type="submit" className="btn small primary" disabled={!good}>{t('Snooze')}</button>
        </form>
        {!good && <p className="muted small" role="status">{t('Pick a time that is still to come.')}</p>}
      </div>
    </Dialog>
  )
}

export const NOTE_MS = 5000
export function SettleHost() {
  const [s, setS] = useState(shown)
  useEffect(() => { watching.add(setS); setS(shown); return () => watching.delete(setS) }, [])
  const { note, ask } = s
  useEffect(() => {
    if (!note) return undefined
    const tm = setTimeout(() => show({ note: null }), Math.max(NOTE_MS, note.text.length * 60))
    return () => clearTimeout(tm)
  }, [note])
  const undo = async () => { const f = note.undo; show({ note: null }); try { await f() } catch (e) { say(e.message) } }
  return (
    <>
      {ask && <SnoozeBox key={ask.a.paneId} {...ask} onClose={() => show({ ask: null })} />}
      {note && createPortal(
        <div className="undo-note" role="status"><span>{note.text}</span>{note.undo && <button type="button" className="link-btn" onClick={undo}>{t('Undo')}</button>}</div>, document.body)}
    </>
  )
}

// Pinned tabs' agents don't go under Earlier by themselves (server/settled.js): the computer is told
// which are pinned in this window, as they change. (An older Bridge AI has nobody to tell.)
export function PinsSaid({ panes }) {
  const list = panes.join('\n')
  useEffect(() => {
    let id = store.get('cc-window-id', null)
    if (!id) store.set('cc-window-id', (id = Math.random().toString(36).slice(2, 12)))
    if (!list && !store.get('cc-pins-said', false)) return
    store.set('cc-pins-said', !!list)
    api('/settled/pins', { method: 'POST', body: { window: id, panes: list ? list.split('\n') : [] } }).catch(() => {})
  }, [list])
  return null
}
