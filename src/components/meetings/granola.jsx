import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t, locale } from '../../i18n/index.js'
import { store, useMedia } from '../layout.jsx'
import './meetings.css'

// Meetings › Bring In From Granola (server/granola.js): your Granola history brought in through
// Granola's MCP server, with your own sign-in. One panel at the top of Meetings: what it reads and
// that it's kept here, Sign In (Granola's sign-in opens in the browser on the computer, whichever
// device you're on), Bring In and how it's going, and how the last one went, with the meetings that
// couldn't come, by name. Opened from Meetings' ⋯, the empty list's link, or anywhere with
// openGranola(); shown by itself while a Bring In runs and once it's done, until put away (or for two
// days), on every device (the phone too).
export const openGranola = () => window.dispatchEvent(new CustomEvent('bridge-open-granola'))
const SEEN = 'cc-granola-seen' // the last Bring In put away on this device (its start)
const dateOf = (iso) => new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' })

export function useGranolaOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = () => setOpen(true)
    window.addEventListener('bridge-open-granola', on)
    return () => window.removeEventListener('bridge-open-granola', on)
  }, [])
  return [open, setOpen]
}

const going = (s) => !!s && (s.running || s.import.state === 'listing' || s.import.state === 'bringing')

export function GranolaPanel({ open, onClose }) {
  const fast = useRef(false)
  const { data: s, refresh } = usePoll('/granola', fast.current ? 1200 : 10_000)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [seen, setSeen] = useState(() => store.get(SEEN, null))
  const phone = useMedia('(pointer: coarse)') || !!window.bridgeNative || !!window.bridgeAndroid
  fast.current = going(s) || !!s?.signingIn
  // Each one that comes in shows in Meetings as it does.
  const doneN = s?.import.done || 0
  const was = useRef(doneN)
  useEffect(() => { if (doneN !== was.current) refetch('/meetings'); was.current = doneN }, [doneN])
  const run = s?.import
  // (How the last one went stays until put away here, or for two days.)
  const fresh = !!run?.startedAt && run.startedAt !== seen && run.state !== 'idle' && Date.now() - Date.parse(run.endedAt || run.startedAt) < 2 * 864e5
  if (!s || (!open && !going(s) && !fresh)) return null
  const act = (what, fn) => async () => { setBusy(what); setErr(null); try { await fn(); await refresh() } catch (e) { setErr(e.message) } finally { setBusy(null) } }
  const signIn = act('sign-in', () => api('/granola/sign-in', { method: 'POST', body: {} }))
  const bringIn = act('import', () => api('/granola/import', { method: 'POST', body: {} }))
  const close = () => { if (run?.startedAt) { store.set(SEEN, run.startedAt); setSeen(run.startedAt) } onClose?.() }
  return (
    <section className="tf-panel gr-panel" aria-label={t('Bring In From Granola')} data-state={going(s) ? 'going' : s.signingIn ? 'signing-in' : s.signedIn ? 'signed-in' : 'signed-out'}>
      <header>
        <Icon name="download" size={14} />
        <b>{t('Bring In From Granola')}</b>
        <span className="mt-grow" />
        {!going(s) && <button type="button" className="ghost-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={13} /></button>}
      </header>
      {going(s) ? <Going s={s} onStop={act('stop', () => api('/granola/import/stop', { method: 'POST' }))} busy={busy} />
        : <>
          {run && run.state !== 'idle' && <Result s={s} />}
          {s.signingIn ? (
            <div className="gr-row">
              <p className="small">{phone ? t('Finish signing in to Granola in the browser that opened on your computer.') : t('Finish signing in to Granola in the browser that opened on this computer.')}</p>
              <span className="gr-acts">
                <button type="button" className="btn small" onClick={signIn} disabled={!!busy}>{t('Open It Again')}</button>
                <button type="button" className="btn small" onClick={act('cancel', () => api('/granola/sign-in/cancel', { method: 'POST' }))} disabled={!!busy}>{t('Cancel')}</button>
              </span>
            </div>
          ) : s.signedIn ? (
            <div className="gr-row">
              <p className="small">
                {s.account?.email ? t('Signed in to Granola as {who}.', { who: s.account.workspace ? `${s.account.email} · ${s.account.workspace}` : s.account.email }) : t('Signed in to Granola.')}
                {' '}{s.here > 0 ? t('{n} of your Granola meetings are here. Bring In adds only what\'s new.', { n: s.here }) : t('Bring In adds each of your Granola meetings to Meetings.')}
              </p>
              <span className="gr-acts">
                <button type="button" className="btn small primary" onClick={bringIn} disabled={!!busy}>{busy === 'import' ? t('Starting…') : t('Bring In')}</button>
                <button type="button" className="link-btn small" onClick={act('sign-out', () => api('/granola/sign-out', { method: 'POST' }))} disabled={!!busy}>{t('Sign Out')}</button>
              </span>
            </div>
          ) : (
            <div className="gr-row">
              <p className="small">{t('Each of your Granola meetings, brought into Meetings: its title, when it was, who was there, your notes and Granola\'s, the transcript where your plan has it, and a link back. Read through Granola\'s MCP server with your own sign-in, and kept on this computer only.')}</p>
              <span className="gr-acts">
                <button type="button" className="btn small primary" onClick={signIn} disabled={!!busy}>{busy === 'sign-in' ? t('Opening…') : t('Sign In to Granola')}</button>
              </span>
              {s.signInError && <p className="error-text small" role="alert">{s.signInError}</p>}
            </div>
          )}
        </>}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}

function Going({ s, onStop, busy }) {
  const r = s.import
  const todo = Math.max(0, r.found - r.skipped)
  const text = r.state === 'listing' ? t('Finding your Granola meetings: {n} so far…', { n: r.found })
    : t('Bringing in your Granola meetings: {done} of {n}…', { done: r.done + r.failedCount, n: todo })
  const pct = r.state === 'bringing' && todo ? Math.round(((r.done + r.failedCount) / todo) * 100) : null
  return (
    <div className="gr-row" role="status">
      <p className="small">{text}{r.at && <span className="muted"> {r.at}</span>}</p>
      {pct != null && <span className="vs-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={text}><span style={{ width: `${pct}%` }} /></span>}
      <span className="gr-acts"><button type="button" className="btn small" onClick={onStop} disabled={!!busy}>{t('Stop')}</button></span>
    </div>
  )
}

// How the last Bring In went: how many came, how many were here already, the transcripts, what
// stopped it (with how to carry on), and each meeting that couldn't come, by name.
function Result({ s }) {
  const r = s.import
  const head = r.done === 1 ? t('1 meeting brought in') : t('{n} meetings brought in', { n: r.done })
  const more = r.skipped > 0 ? (r.skipped === 1 ? t('1 was here already') : t('{n} were here already', { n: r.skipped })) : null
  return (
    <div className="gr-result" data-state={r.state}>
      <p className="small"><b>{head}</b>{more && <span className="muted">, {more}.</span>}</p>
      {r.transcripts?.why && <p className="small muted">{r.transcripts.why}</p>}
      {r.error && <p className={`small ${r.why === 'auth' || r.state === 'failed' ? 'error-text' : 'gr-stopped'}`} role="alert">{r.error}</p>}
      {r.failedCount > 0 && (
        <details className="gr-failed" open={r.failedCount <= 5}>
          <summary className="small">{r.failedCount === 1 ? t('1 couldn\'t be brought in') : t('{n} couldn\'t be brought in', { n: r.failedCount })}</summary>
          <ul>{r.failed.map((x) => <li key={x.id} className="small"><b>{x.title || x.id}</b> <span className="muted">{x.why}</span></li>)}</ul>
        </details>
      )}
    </div>
  )
}

// On a meeting brought in from Granola: where it came from, with the way back to it there.
export function ImportedFrom({ data }) {
  const x = data.imported
  if (!x) return null
  const link = (data.links || []).find((l) => l.from === 'import' && l.url) || (x.url ? { url: x.url } : null)
  return (
    <p className="mt-imported small muted" role="note">
      <Icon name="download" size={12} /> <span>{t('Brought in from {app} on {day}.', { app: x.app, day: dateOf(x.at) })}</span>
      {link && <> <a className="link-btn" href={link.url} target="_blank" rel="noopener noreferrer">{t('Open in {app}', { app: x.app })}</a></>}
    </p>
  )
}
