import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { api, viaRelay } from '../api.js'
import { t } from '../i18n/index.js'
import './crashReport.css'

// Usage stats and crash reports are on unless turned off (server/counts.js, server/crashes.js): until
// you choose, a card says so, with what's sent and what never is. Nothing is sent before it's been on
// screen (POST /api/counts/shown). OK keeps both on and Turn off turns both off, each a choice kept
// from then on; See what's sent opens Settings › About & Updates. Not through the relay (a phone
// shows nothing of it).
export default function StatsNotice() {
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (viaRelay) return
    api('/counts').then((x) => { setS(x); if (x?.notice) api('/counts/shown', { method: 'POST' }).catch(() => {}) }, () => {})
  }, [])
  if (!s?.notice) return null
  const choose = async (on) => {
    setBusy(true)
    await Promise.all([api('/counts', { method: 'POST', body: { share: on } }), api('/crashes/sending', { method: 'POST', body: { send: on } })]).catch(() => {})
    setS(null)
  }
  const more = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } }))
  return (
    <div className="stats-notice" role="status">
      <Icon name="info" size={15} />
      <div className="stats-notice-text">
        <b>{t('Bridge AI sends anonymous usage stats and crash reports')}</b>
        <span className="muted small">{t('To find bugs and see what to build: which features are used and how much, how long it\'s used, the families of the models that answer, its version and this computer\'s system, as ranges, and crash reports with names, folders, emails and keys taken out. Never your code, what you type or say, or anything from your agents, and no ID for you or this computer.')}</span>
      </div>
      <div className="stats-notice-acts">
        <button type="button" className="btn small" disabled={busy} onClick={() => choose(true)}>{t('OK')}</button>
        <button type="button" className="ghost-btn small" disabled={busy} onClick={() => choose(false)}>{t('Turn off')}</button>
        <button type="button" className="link-btn small" onClick={more}>{t('See what\'s sent')}</button>
      </div>
    </div>
  )
}
