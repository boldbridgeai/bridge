import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { t, locale } from '../../i18n/index.js'
import { add as count } from '../../counts.js'
import { download } from '../../download.js'
import { contrast, longHex, toward, validHex } from '../../colors.js'
import { canShareOut, shareOut, shareFile } from '../../share/out.js'
import { range, hours, num } from './week.js'
import { time } from './charts.jsx'

// Share Your Week: the week's recap as a picture, for X and the like. It says the sessions, hours
// and how many projects, the tools by name (Claude Code, Codex, Cursor…) and each day's hours; a
// project's name only once you tick it here, so by default it names nothing of yours, and never an
// account, a space or a folder. Your hours in meetings (with Meeting Insights on), your own time in
// Bridge AI, your agents' time while you were away and the time saved, an estimate, each once you tick
// it: a number only. It's drawn here, in the window, and goes nowhere until you copy, save or share
// it: Copy Picture and Save Picture on a computer, Share… on a phone (its share sheet, as Studio's
// files go: src/share/out.js).

export const W = 1200
export const H = 675
const MAX_PROJECTS = 5
const MAX_NUMBERS = 5

// What the card says, from the week and the projects picked: the words drawn, and the picture's
// alt text (all of them), so what it says can be read and checked.
export function cardWords(week, which, picked = [], { meetings = false, extras = [] } = {}) {
  const on = new Set(picked)
  const met = meetings && week.meetings?.n ? week.meetings : null
  const projects = week.top.filter((p) => on.has(p.name)).slice(0, MAX_PROJECTS)
  return {
    title: which === 'now' ? t('My week so far with AI coding agents') : t('My week with AI coding agents'),
    range: range(week),
    numbers: [
      [String(week.sessions), week.sessions === 1 ? t('session') : t('sessions')],
      [hours(week.hours), t('working')],
      [String(week.projects), week.projects === 1 ? t('project') : t('projects')],
      ...(met ? [[hours(met.hours), t('in meetings')]] : []),
      ...extras.map((x) => [x.value, x.label]),
    ].slice(0, MAX_NUMBERS),
    tools: week.tools.slice(0, 4).map((x) => ({ name: x.label, hours: x.hours })),
    projects: projects.map((p) => ({ name: p.name, hours: p.hours })),
    daily: week.daily.map((d) => d.hours),
    days: week.daily.map((d) => new Date(`${d.date}T00:00`).toLocaleDateString(locale(), { weekday: 'narrow' })),
    foot: 'Bridge AI · boldbridge.ai',
  }
}
export const altOf = (w) => [w.title, w.range, ...w.numbers.map((x) => x.join(' ')), ...w.tools.map((x) => `${x.name} ${hours(x.hours)}`), ...w.projects.map((x) => `${x.name} ${hours(x.hours)}`), w.foot].join('. ')

const FONT = '"Geist Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
const C = { bg: '#0f1218', ink: '#f2f4f8', ink2: '#b4bccb', ink3: '#7f889a', bar: '#6e99f2', track: '#252b36' }
// The bars are in your accent, lighter where it wouldn't show on the picture's dark ground.
export const barOf = (accent) => (validHex(accent) ? toward(longHex(accent), '#ffffff', (x) => contrast(x, C.track) >= 3) : C.bar)
const accentNow = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
const fit = (ctx, text, max) => {
  if (ctx.measureText(text).width <= max) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1)
  return `${s}…`
}
const round = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h) }

// Rows with a bar for each one's share of the hours, from y down.
function bars(ctx, rows, x, y, width, fill) {
  const top = Math.max(...rows.map((r) => r.hours), 0.1)
  rows.forEach((r, i) => {
    const yy = y + i * 56
    ctx.font = `500 24px ${FONT}`
    ctx.fillStyle = C.ink
    ctx.textAlign = 'left'
    ctx.fillText(fit(ctx, r.name, width - 110), x, yy)
    ctx.fillStyle = C.ink2
    ctx.textAlign = 'right'
    ctx.fillText(hours(r.hours), x + width, yy)
    ctx.fillStyle = C.track
    round(ctx, x, yy + 12, width, 10, 5); ctx.fill()
    ctx.fillStyle = fill
    round(ctx, x, yy + 12, Math.max(10, (r.hours / top) * width), 10, 5); ctx.fill()
  })
}

export async function draw(w) {
  try { await document.fonts?.load?.(`600 40px ${FONT}`) } catch { /* the system's font, then */ }
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'alphabetic'
  // The title and the week.
  ctx.textAlign = 'left'
  ctx.fillStyle = C.ink
  ctx.font = `650 44px ${FONT}`
  ctx.fillText(fit(ctx, w.title, W - 128), 64, 104)
  ctx.fillStyle = C.ink3
  ctx.font = `500 26px ${FONT}`
  ctx.fillText(w.range, 64, 146)
  // The numbers (three, and what's ticked: five at most).
  const step = Math.min(260, Math.floor((W - 128) / w.numbers.length))
  w.numbers.forEach(([v, label], i) => {
    const x = 64 + i * step
    ctx.fillStyle = C.ink
    ctx.font = `700 ${w.numbers.length > 4 ? 56 : 72}px ${FONT}`
    ctx.fillText(fit(ctx, v, step - 16), x, 248)
    ctx.fillStyle = C.ink2
    ctx.font = `500 ${w.numbers.length > 4 ? 21 : 24}px ${FONT}`
    ctx.fillText(fit(ctx, label, step - 16), x, 284)
  })
  // By tool on the left; the projects picked, else each day, on the right.
  const colW = 480
  ctx.fillStyle = C.ink3
  ctx.font = `600 18px ${FONT}`
  ctx.fillText(t('By tool').toLocaleUpperCase(), 64, 352)
  const fill = barOf(accentNow())
  bars(ctx, w.tools, 64, 392, colW, fill)
  const rx = W - 64 - colW
  ctx.fillStyle = C.ink3
  ctx.font = `600 18px ${FONT}`
  ctx.textAlign = 'left'
  if (w.projects.length) {
    ctx.fillText(t('Projects').toLocaleUpperCase(), rx, 352)
    bars(ctx, w.projects, rx, 392, colW, fill)
  } else {
    ctx.fillText(t('Each day').toLocaleUpperCase(), rx, 352)
    const top = Math.max(...w.daily, 0.1)
    const gap = 14
    const bw = (colW - gap * 6) / 7
    w.daily.forEach((h, i) => {
      const bh = h ? Math.max(8, (h / top) * 160) : 0
      const x = rx + i * (bw + gap)
      ctx.fillStyle = C.track
      round(ctx, x, 376, bw, 160, 8); ctx.fill()
      if (bh) { ctx.fillStyle = fill; round(ctx, x, 376 + 160 - bh, bw, bh, 8); ctx.fill() }
      ctx.fillStyle = C.ink3
      ctx.font = `500 20px ${FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(w.days[i] || '', x + bw / 2, 568)
    })
    ctx.textAlign = 'left'
  }
  // Where it's from.
  ctx.textAlign = 'left'
  ctx.fillStyle = C.ink3
  ctx.font = `500 22px ${FONT}`
  ctx.fillText(w.foot, 64, H - 44)
  return new Promise((resolve, reject) => cv.toBlob((b) => (b ? resolve(b) : reject(new Error(t('The picture couldn\'t be made here.')))), 'image/png'))
}

// What got finished and your own numbers for the week (server/insightsyou.js), each only once ticked.
const ownOf = (w) => (w ? [
  w.done?.merged > 0 && { id: 'merged', name: t('Pull requests merged'), value: num(w.done.merged), label: w.done.merged === 1 ? t('PR merged') : t('PRs merged') },
  !w.done?.merged && w.done?.opened > 0 && { id: 'opened', name: t('Pull requests opened'), value: num(w.done.opened), label: w.done.opened === 1 ? t('PR opened') : t('PRs opened') },
  w.done?.commits > 0 && { id: 'commits', name: t('Commits'), value: num(w.done.commits), label: w.done.commits === 1 ? t('commit') : t('commits') },
  w.you.min > 0 && { id: 'you', name: t('Your time in Bridge AI'), value: time(w.you.min * 60000), label: t('of my own time') },
  w.away.ms > 0 && { id: 'away', name: t('Agents\' time while you were away'), value: time(w.away.ms), label: t('while I was away') },
  w.saved.enough && w.saved.ms > 0 && { id: 'saved', name: t('Time saved, an estimate'), value: `~${time(w.saved.ms)}`, label: t('saved (estimate)') },
].filter(Boolean) : [])

export default function ShareCard({ week, mine = null, which, phone = false, onClose }) {
  const [picked, setPicked] = useState([])
  const [meetings, setMeetings] = useState(false) // the hours in meetings on it: off until ticked
  const [own, setOwn] = useState([]) // which of your own numbers are on it: none until ticked
  const [pic, setPic] = useState(null) // { blob, url }
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null)
  const [err, setErr] = useState(null)
  const [ready, setReady] = useState(null) // a phone browser's file, shared on the next tap
  const box = useRef(null)
  const offered = useMemo(() => ownOf(mine), [mine])
  const words = useMemo(() => cardWords(week, which, picked, { meetings, extras: offered.filter((x) => own.includes(x.id)) }), [week, which, picked, meetings, offered, own])
  const room = MAX_NUMBERS - words.numbers.length
  const full = room <= 0
  const name = `my-week-${week.from}.png`
  const onPhone = phone || canShareOut()
  const canCopy = !onPhone && typeof window.ClipboardItem === 'function' && !!navigator.clipboard?.write

  useEffect(() => {
    let gone = false
    let url = null
    setReady(null)
    draw(words).then((blob) => { if (gone) return; url = URL.createObjectURL(blob); setPic({ blob, url }) }, (e) => { if (!gone) setErr(e.message) })
    return () => { gone = true; if (url) setTimeout(() => URL.revokeObjectURL(url), 1000) }
  }, [words])
  useEffect(() => { if (!said) return undefined; const id = setTimeout(() => setSaid(null), 4000); return () => clearTimeout(id) }, [said])
  // Esc closes it (its own, before the window's: data-esc). onClose kept in a ref, so a render of
  // the page as Esc comes doesn't take the listener away mid-press.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])

  const pick = (p, on) => setPicked((x) => (on ? [...x, p] : x.filter((y) => y !== p)))
  const run = async (fn) => {
    setErr(null); setBusy(true)
    try { await fn() } catch (e) { if (e?.name !== 'AbortError') setErr(e.message) } finally { setBusy(false) }
  }
  const copy = () => run(async () => {
    await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': pic.blob })])
    count('insights.shared')
    setSaid(t('Copied. Paste it into a post.'))
  })
  const save = () => run(async () => {
    download(await pic.blob.arrayBuffer(), name, 'image/png')
    count('insights.shared')
    setSaid(t('Saving {name}.', { name }))
  })
  const share = () => run(async () => {
    if (ready) { const r = await shareFile(ready); setReady(null); if (r.done) count('insights.shared'); return }
    const r = await shareOut({ what: 'result', name, type: 'image/png', size: pic.blob.size, make: () => pic.blob })
    if (r.how === 'web') { setReady(r); setSaid(t('Ready. Tap Share again to pick where it goes.')); return }
    count('insights.shared')
    if (r.how === 'download') setSaid(t('Saving {name}.', { name }))
  })

  return createPortal(
    <div className="ip-modal-back" data-esc onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`ip-modal ip-share${phone ? ' phone' : ''}`} role="dialog" aria-modal="true" aria-labelledby="ip-share-h" ref={box} tabIndex={-1}>
        <header className="ip-modal-head">
          <h3 id="ip-share-h">{t('Share Your Week')}</h3>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <div className="ip-card-pic">{pic ? <img src={pic.url} alt={altOf(words)} /> : <div className="ip-card-wait" />}</div>
        {week.top.length > 0 && (
          <fieldset className="ip-pick">
            <legend>{t('Project names')}</legend>
            <p className="muted small">{t('None are on the picture unless you tick them. It says how many projects either way.')}</p>
            {week.top.map((p) => (
              <label key={p.name} className="ip-pick-row">
                <input type="checkbox" checked={picked.includes(p.name)} onChange={(e) => pick(p.name, e.target.checked)} />
                <span className="ip-pick-name">{p.name}</span>
                <span className="muted small">{hours(p.hours)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {week.meetings?.n > 0 && (
          <fieldset className="ip-pick ip-pick-meet">
            <legend>{t('Meetings')}</legend>
            <label className="ip-pick-row">
              <input type="checkbox" checked={meetings} disabled={full && !meetings} onChange={(e) => setMeetings(e.target.checked)} />
              <span className="ip-pick-name">{t('Time in meetings')}</span>
              <span className="muted small">{hours(week.meetings.hours)}</span>
            </label>
            <p className="muted small">{t('Only the hours: never a meeting\'s name or who was in it.')}</p>
          </fieldset>
        )}
        {offered.length > 0 && (
          <fieldset className="ip-pick ip-pick-own">
            <legend>{t('Your numbers')}</legend>
            {offered.map((x) => (
              <label key={x.id} className="ip-pick-row">
                <input type="checkbox" checked={own.includes(x.id)} disabled={full && !own.includes(x.id)} onChange={(e) => setOwn((l) => (e.target.checked ? [...l, x.id] : l.filter((y) => y !== x.id)))} />
                <span className="ip-pick-name">{x.name}</span>
                <span className="muted small">{x.value}</span>
              </label>
            ))}
            <p className="muted small">{t('None are on the picture unless you tick them.')} {full ? t('It\'s full now.') : room === 1 ? t('It has room for one more number.') : t('It has room for {n} more numbers.', { n: room })}</p>
          </fieldset>
        )}
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="ip-modal-acts">
          {said && <span className="muted small ip-said" role="status">{said}</span>}
          {onPhone
            ? <button type="button" className="btn primary" disabled={!pic || busy} onClick={share}><Icon name="export" size={13} /> {t('Share…')}</button>
            : <>
              {canCopy && <button type="button" className="btn" disabled={!pic || busy} onClick={copy}><Icon name="copy" size={13} /> {t('Copy Picture')}</button>}
              <button type="button" className="btn primary" disabled={!pic || busy} onClick={save}><Icon name="download" size={13} /> {t('Save Picture')}</button>
            </>}
        </div>
        <p className="muted small ip-local">{t('Made right here: nothing is sent anywhere until you copy, save or share it.')}</p>
      </div>
    </div>,
    document.body,
  )
}
