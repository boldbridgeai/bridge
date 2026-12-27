import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { api, onThisComputer } from '../api.js'
import { t } from '../i18n/index.js'
import { placeOf } from '../../shared/appplaces.js'
import './aiconsent.css'

// In a browser tab on the computer Bridge AI's app runs on, what only you can do is done in the app's
// own window: a tab is let in by a key any program here can read, so Bridge AI can't tell you from
// one there. When something asked for in a tab is turned down for that (code 'person'), or a save waits
// for you to keep it (waits), this line by the bottom of the window offers Open in Bridge AI, which
// opens the same place there. The page's own words stay where they are. Never in the app itself, on a
// phone, on another of your computers, or where there's no app to open (that page may do it: the
// server's pageHere, or the words say to use your phone).
const here = () => onThisComputer() && !window.bridgeApp?.desktop
// The same, beside a page's own words that something is done in the app (To Keep): nothing where
// there's no app to open.
export function OpenInAppButton({ place }) {
  const [app, setApp] = useState(null)
  const [said, setSaid] = useState(null)
  useEffect(() => { if (here()) api('/app/show').then((x) => setApp(x?.app || null), () => {}) }, [])
  if (!app) return null
  const open = () => { setSaid(t('Opening…')); api('/app/show', { method: 'POST', body: { place } }).then(() => setSaid(t('Opened in Bridge AI\'s own window. Do it there.')), (e) => setSaid(e.message)) }
  return said ? <span role="status">{said}</span> : <button type="button" className="link-btn" onClick={open}>{t('Open in Bridge AI')}</button>
}
// Said at the top of something whose last steps are done in the app (setting up a bot), before you
// start it in a tab: nothing in the app itself, nor where there's no app to open.
export function InAppFirst({ place, children }) {
  const [app, setApp] = useState(null)
  useEffect(() => { if (here()) api('/app/show').then((x) => setApp(x?.app || null), () => {}) }, [])
  return app ? <p className="aic-first small" role="note" data-in-app-first><Icon name="lock" size={13} /><span>{children} <OpenInAppButton place={place} /></span></p> : null
}
export default function OpenInApp() {
  const [at, setAt] = useState(null) // { place, waits, computer }
  const [said, setSaid] = useState(null) // { ok } | { error }
  const put = useRef(false) // a save that waits, closed: not said again at each save of it
  useEffect(() => {
    if (!here()) return
    const on = async (e) => {
      const { url, waits = null } = e.detail || {}
      const place = placeOf(url, { waits: !!waits })
      if (!place || (waits && put.current)) return
      const x = await api('/app/show').catch(() => null)
      if (!x?.app) return
      setSaid(null)
      setAt({ place, waits, computer: x.computer })
    }
    window.addEventListener('bridge-in-app', on)
    return () => window.removeEventListener('bridge-in-app', on)
  }, [])
  useEffect(() => {
    if (!said?.ok) return
    const id = setTimeout(() => setAt(null), 8000)
    return () => clearTimeout(id)
  }, [said])
  if (!at) return null
  const close = () => { if (at.waits) put.current = true; setAt(null) }
  const open = async () => {
    setSaid({ busy: true })
    try { await api('/app/show', { method: 'POST', body: { place: at.place } }); setSaid({ ok: true }) } catch (err) { setSaid({ error: err.message }) }
  }
  return (
    <div className="aic-line free" role="group" aria-label={t('Open in Bridge AI')} data-place={at.place} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <p className="aic-line-say" aria-live="polite"><Icon name="lock" size={14} /><span>{said?.ok
        ? t('Opened in Bridge AI\'s own window. Do it there.')
        : at.waits ? at.waits : t('This is done in Bridge AI\'s own window, or on a phone paired with this computer. In a browser tab, Bridge AI can\'t tell it\'s you.')}</span></p>
      {said?.error && <p className="error-text small" role="alert">{said.error}</p>}
      <div className="aic-line-acts">
        <span className="aic-grow" />
        <button type="button" className="ghost-btn small aic-no" onClick={close}>{t('Close')}</button>
        {!said?.ok && <button type="button" className="btn small primary aic-yes" disabled={!!said?.busy} onClick={open}><Icon name="external" size={12} /> {t('Open in Bridge AI')}</button>}
      </div>
    </div>
  )
}
