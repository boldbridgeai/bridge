import { useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import Icon from '../Icon.jsx'
import { api } from '../../api.js'
import { t } from '../../i18n/index.js'
import './first.css'

// A meeting is recording, and what was just pressed would stop it: an update of the computer it's
// recorded on (whoever records: this window, another, a phone), or this page loaded again while it
// records here. It's said first, with waiting until the meeting ends as the way out Enter takes, and
// going ahead now, which stops the recording and keeps all of it. (A page closed or reloaded with
// the browser's own buttons gets the browser's question instead: recording.jsx. The desktop app's
// menu, quit and restart ask in a dialog of the app's: desktop/meethold.js.)

// What this window records: { id, title, stop }, null for nothing. Kept until its last sound has gone
// to the computer and the meeting is stopped there (recording.jsx says).
let here = null
const waiting = new Set()
export const recordingHere = () => here
export function setRecordingHere(x) {
  here = x || null
  if (here) return
  for (const f of [...waiting]) { waiting.delete(f); f() }
}
const ended = () => (here ? new Promise((r) => waiting.add(r)) : Promise.resolve())

// Said and answered: 'wait' (until it ends), 'now' (stop it), or null (neither: Cancel, Escape).
// what: 'update' or 'reload'; title: the meeting's.
export function askMeeting(what, { title = '' } = {}) {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const was = document.activeElement
    const done = (v) => { root.unmount(); host.remove(); try { was?.focus?.() } catch { /* gone */ } resolve(v) }
    root.render(<MeetingFirst what={what} title={title} onDone={done} />)
  })
}

const SAYS = {
  update: () => ({ why: t('Updating stops the recording. Everything recorded so far is kept.'), wait: t('Update when it ends'), now: t('Stop it and update now') }),
  reload: () => ({ why: t('Reloading stops the recording. Everything recorded so far is kept.'), wait: t('Reload when it ends'), now: t('Stop it and reload now') }),
}
function MeetingFirst({ what, title, onDone }) {
  const box = useRef(null)
  const first = useRef(null)
  const s = SAYS[what]()
  useEffect(() => { first.current?.focus() }, [])
  const key = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); onDone(null) }
    if (e.key !== 'Tab') return
    const all = [...box.current.querySelectorAll('button')]
    const i = all.indexOf(document.activeElement)
    e.preventDefault()
    all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus()
  }
  return (
    <div className="modal-backdrop rec-first-back" onMouseDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onDone(null) }} onKeyDown={key}>
      <div className="modal rec-first" ref={box} role="alertdialog" aria-modal="true" aria-labelledby="rec-first-title" aria-describedby="rec-first-why" data-what={what}>
        <header className="modal-head"><Icon name="record" size={15} className="rec-first-dot" /><h3 id="rec-first-title">{t('A meeting is recording')}</h3></header>
        <div id="rec-first-why">
          {title && <p className="rec-first-name" title={title}>{title}</p>}
          <p className="muted">{s.why}</p>
        </div>
        <div className="rec-first-acts">
          <button type="button" className="btn primary" ref={first} onClick={() => onDone('wait')}>{s.wait}</button>
          <button type="button" className="btn" onClick={() => onDone('now')}>{s.now}</button>
          <button type="button" className="ghost-btn" onClick={() => onDone(null)}>{t('Cancel')}</button>
        </div>
      </div>
    </div>
  )
}

// go(), asked first while this window records. onWait: told that it goes once the meeting has ended.
export async function reloadFirst(go = () => location.reload(), { onWait = () => {} } = {}) {
  if (!here) return go()
  const how = await askMeeting('reload', { title: here?.title })
  if (!how) return undefined
  if (how === 'now') Promise.resolve(here?.stop?.()).catch(() => {})
  else onWait()
  await ended()
  return go()
}

// Update now, asked first when the computer it updates is recording a meeting (the server says so:
// code 'recording', with the meeting): { started }, { waiting } once it's put off until the meeting
// ends, or { cancelled }. onAsk: told as it's asked (nothing is being updated yet); post: how it's
// sent (ScreenView.jsx: to the computer whose screen it shows).
export async function installAsked(body = {}, { onAsk = () => {}, post = (b) => api('/updates/install', { method: 'POST', body: b }) } = {}) {
  let r
  try { r = await post(body) } catch (e) {
    if (e.code !== 'recording') throw e
    onAsk()
    const how = await askMeeting('update', { title: e.data?.meeting?.title })
    if (!how) return { started: false, cancelled: true }
    r = await post({ ...body, meeting: how })
  }
  if (r?.waiting) window.dispatchEvent(new CustomEvent('bridge-updates-changed'))
  return r
}
export async function notAfterMeeting() {
  await api('/updates/after-meeting', { method: 'DELETE' })
  window.dispatchEvent(new CustomEvent('bridge-updates-changed'))
}

// Update now was put off until a meeting ends (u.after: server/updates.js afterMeeting): said where
// Update now is, with going ahead anyway and not updating then.
export function AfterMeeting({ u, onNow, onError, className = '' }) {
  return (
    <div className={`rec-first-after ${className}`} role="status">
      <p className="small">{u.after.title ? t('Bridge AI updates once "{title}" has ended and its notes are written.', { title: u.after.title }) : t('Bridge AI updates once the meeting has ended and its notes are written.')}</p>
      <div className="update-acts">
        <button type="button" className="btn small" onClick={onNow}>{t('Update now')}</button>
        <button type="button" className="ghost-btn" onClick={() => notAfterMeeting().catch(onError)}>{t("Don't update then")}</button>
      </div>
    </div>
  )
}
