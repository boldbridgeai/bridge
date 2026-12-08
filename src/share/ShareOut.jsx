// Share's sheet (out.js does the sharing): what can be shared, each with its size; one picked comes
// to the phone with how far it's got and Cancel, then goes to the phone's share sheet, and what
// happened is said (in the share sheet now, shared, nothing picked, downloading instead, or why it
// couldn't). From the bottom on a phone, as the app's sheets are; in the middle of a wider screen.
// A video past WARN asks first, saying how big it is and that the sound or the notes are quicker.
// One thing alone (a file, a tool's result: auto) starts as the sheet opens. Closing it stops what's
// under way, and the app deletes what it had of it.
//   items: [{ key, icon, label, sub (its size, in words), size, warn (a video), why (it can't be
//   shared: why), item (out.js shareOut's) }]
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import { shareOut, shareFile, shareName, mb, WARN } from './out.js'
import { iosApp } from '../download.js'
import { where } from '../components/settings/search.js'
import './shareout.css'

export default function ShareOut({ title, items, note = null, loading = false, error = null, auto = false, onClose }) {
  const [job, setJob] = useState(null) // { key, step, got, total }
  const [asking, setAsking] = useState(null) // a big one's key, asked about first
  const [ready, setReady] = useState(null) // { key, file } for the browser's share sheet, on a tap
  const [said, setSaid] = useState(null) // { text, error }
  const stop = useRef(null)
  const started = useRef(false)
  const live = useRef(true)
  useEffect(() => () => { live.current = false; stop.current?.abort() }, [])
  const close = () => { stop.current?.abort(); onClose() }
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const go = async (it) => {
    if (job || it.why) return
    setAsking(null); setReady(null); setSaid(null)
    const ctl = new AbortController()
    stop.current = ctl
    setJob({ key: it.key, step: 'asking', got: 0, total: it.size || 0 })
    const name = shareName(it.item.name)
    try {
      const r = await shareOut(it.item, {
        signal: ctl.signal,
        onStep: (step) => live.current && setJob((j) => (j ? { ...j, step } : j)),
        onProgress: (got, total) => live.current && setJob((j) => (j ? { ...j, step: 'reading', got, total: total || j.total } : j)),
      })
      if (!live.current) return
      const extra = r.note ? `${r.note} ` : ''
      if (r.how === 'web') { setReady({ key: it.key, file: r }); setSaid({ text: extra + t('Ready. Tap Share {name} to pick where it goes.', { name }) }) }
      else if (r.how === 'download') setSaid({ text: extra + t("This browser can't share files, so {name} is downloading to this phone.", { name }) })
      else if (r.cancelled) setSaid({ text: t('Not shared: nothing was picked.') })
      else if (iosApp && !r.sheet) setSaid({ text: extra + t('Shared {name}.', { name }) })
      else setSaid({ text: extra + t('{name} is in the share sheet: pick where it goes.', { name }) })
    } catch (e) {
      if (!live.current) return
      setSaid(e?.name === 'AbortError' ? { text: t('Stopped. Nothing was shared.') } : { error: true, text: t("Couldn't share {name}: {why}", { name, why: e?.message || String(e) }) })
    } finally {
      if (stop.current === ctl) stop.current = null
      if (live.current) setJob(null)
    }
  }
  const pick = (it) => (it.warn && it.size > WARN ? setAsking(it.key) : go(it))
  const tapShare = async () => {
    const r = ready
    setReady(null)
    try {
      const out = await shareFile(r.file)
      setSaid({ text: out.cancelled ? t('Not shared: nothing was picked.') : t('Shared {name}.', { name: r.file.file.name }) })
    } catch (e) { setSaid({ error: true, text: t("Couldn't share {name}: {why}", { name: r.file.file.name, why: e?.message || String(e) }) }) }
  }
  // One thing alone: under way as the sheet opens (a big one asks first).
  useEffect(() => {
    if (!auto || started.current || loading || items.length !== 1 || items[0].why) return
    started.current = true
    pick(items[0])
  }, [items, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  const stepWords = (j) => (j.step === 'asking' ? t('Asking your computer for it…')
    : j.step === 'making' ? t('Making it on this phone…')
      : j.step === 'sheet' ? t('Opening the share sheet…')
        : j.total ? t('{got} of {total}', { got: mb(j.got), total: mb(j.total) }) : t('{got} so far', { got: mb(j.got) }))
  const pct = (j) => (j.step === 'reading' && j.total ? Math.min(100, Math.round((j.got / j.total) * 100)) : null)

  return createPortal(
    <div className="so-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="so-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <span className="so-grip" aria-hidden="true" />
        <header className="so-head">
          <h3>{title}</h3>
          <button type="button" className="win-btn so-x" onClick={close} aria-label={t('Close')}><Icon name="x" size={16} /></button>
        </header>
        {loading && <p className="muted small so-wait" role="status">{t('Looking at what can be shared…')}</p>}
        {error && <p className="error-text small" role="alert">{error}</p>}
        {!loading && !error && !items.length && <p className="muted small">{t('Nothing here can be shared yet.')}</p>}
        <ul className="so-list" aria-label={title}>
          {items.map((it) => {
            const mine = job?.key === it.key
            const p = mine ? pct(job) : null
            return (
              <li key={it.key} className={`so-row${mine ? ' on' : ''}`} data-share={it.key}>
                <button type="button" className="so-pick" onClick={() => pick(it)} disabled={!!job || !!it.why} aria-describedby={`so-sub-${it.key}`}>
                  <span className="so-icon"><Icon name={it.icon || 'file'} size={17} /></span>
                  <span className="so-text">
                    <b>{it.label}</b>
                    <span className="muted small" id={`so-sub-${it.key}`}>{it.why || it.sub}</span>
                  </span>
                  {!it.why && <Icon name="export" size={15} className="so-go" />}
                </button>
                {asking === it.key && (
                  <div className="so-warn" role="alert">
                    <p className="small"><Icon name="alert" size={13} /> {t('This video is {size}; sending it to the phone may take a while. The sound or the notes are quicker.', { size: mb(it.size) })}</p>
                    <p className="muted small">{t('A smaller video size is a recording setting: {place}.', { place: where('screen-video') })}</p>
                    <div className="so-acts">
                      <button type="button" className="btn small" onClick={() => setAsking(null)}>{t('Cancel')}</button>
                      <button type="button" className="btn small primary" onClick={() => go(it)}>{t('Share the Video')}</button>
                    </div>
                  </div>
                )}
                {mine && (
                  <div className="so-job" role="status">
                    <span className={`so-bar${p == null ? ' busy' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p ?? undefined} aria-label={t('Coming to this phone')}><i style={p == null ? undefined : { width: `${p}%` }} /></span>
                    <span className="so-job-line">
                      <span className="muted small">{stepWords(job)}</span>
                      <button type="button" className="btn small" onClick={() => stop.current?.abort()}>{t('Cancel')}</button>
                    </span>
                  </div>
                )}
                {ready?.key === it.key && (
                  <div className="so-acts so-ready">
                    <button type="button" className="btn small primary" onClick={tapShare}><Icon name="export" size={13} /> {t('Share {name}', { name: shareName(it.item.name) })}</button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {note && <p className="muted small so-note">{note}</p>}
        {said && <p className={`small so-said${said.error ? ' error-text' : ''}`} role={said.error ? 'alert' : 'status'}>{said.text}</p>}
        <p className="muted small so-foot">{t('It comes to this phone first. Nothing goes anywhere else until you pick where in the share sheet.')}</p>
      </div>
    </div>,
    document.body,
  )
}
