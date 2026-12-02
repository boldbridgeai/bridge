import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { api, viaRelay, machineId } from '../api.js'
import { t } from '../i18n/index.js'
import './crashReport.css'

// Usage stats and crash reports are on unless turned off (server/counts.js, server/crashes.js): until
// you choose, a card says so, with what's sent and what never is. Nothing is sent before it's been on
// screen (POST /api/counts/shown). OK keeps both on and Turn off turns both off, each a choice kept
// from then on; See what's sent opens Settings › About & Updates. Not through the relay (a phone
// shows nothing of it).
// A choice made in one window takes the card away in every other (another window, another computer's
// page of this one): each looks again when the live feed says a choice was made (bridge-counts) and as
// it comes back to the front. A choice that couldn't be saved says why, and the card stays.
// 3.22.1 offered usage counts beside Bridge AI's relay, and kept its No thanks in this browser only.
// That was a no, so it's saved as one (usage counts off, your choice) as this window next opens, while
// they're on by default, rather than said to be on now. Through the relay too, where no card shows.
const DECLINED = 'cc-stats-offer-declined'
async function keepDeclined() {
  let no = false
  try { no = localStorage.getItem(DECLINED) === '1' } catch { /* nothing kept here */ }
  if (!no || !(await api('/counts').catch(() => null))?.notice) return
  await api('/counts', { method: 'POST', body: { share: false } })
  try { localStorage.removeItem(DECLINED) } catch { /* left: it acts only while they're on by default */ }
}
export default function StatsNotice() {
  const [s, setS] = useState(null)
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState(null)
  const look = () => api('/counts').then((x) => { setS(x); return x }, () => null)
  useEffect(() => {
    if (viaRelay) { keepDeclined().catch(() => {}); return }
    let told = false
    const again = () => keepDeclined().catch(() => {}).then(look).then((x) => { if (x?.notice && !told) { told = true; api('/counts/shown', { method: 'POST' }).catch(() => {}) } })
    const back = () => { if (!document.hidden) again() }
    again()
    window.addEventListener('bridge-counts', again)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('bridge-counts', again); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [])
  if (!s?.notice) return null
  const choose = async (on) => {
    setBusy(true)
    setWhy(null)
    const [counted, crashes] = await Promise.allSettled([api('/counts', { method: 'POST', body: { share: on } }), api('/crashes/sending', { method: 'POST', body: { send: on } })])
    // (The card goes once the choice is kept: what this computer says now, not what was asked.)
    const now = await look()
    setBusy(false)
    if (now && !now.notice) return
    const failed = [counted, crashes].find((r) => r.status === 'rejected')
    setWhy(failed?.reason?.message || t('This computer didn\'t answer.'))
  }
  const more = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'about' } }))
  return (
    <div className="stats-notice" role="status">
      <Icon name="info" size={15} />
      <div className="stats-notice-text">
        <b>{machineId && s.computer ? t('Bridge AI on {name} sends anonymous usage stats and crash reports', { name: s.computer }) : t('Bridge AI sends anonymous usage stats and crash reports')}</b>
        <span className="muted small">{t('To find bugs and see what to build: which features are used and how much, how long it\'s used, the families of the models that answer, its version and this computer\'s system, as ranges, and crash reports with names, folders, emails and keys taken out. Never your code, what you type or say, or anything from your agents, and no ID for you or this computer.')}</span>
        {why && <span className="small error-text" role="alert">{t('Couldn\'t save that: {why}', { why })}</span>}
      </div>
      <div className="stats-notice-acts">
        <button type="button" className="btn small" disabled={busy} onClick={() => choose(true)}>{t('OK')}</button>
        <button type="button" className="ghost-btn small" disabled={busy} onClick={() => choose(false)}>{t('Turn off')}</button>
        <button type="button" className="link-btn small" onClick={more}>{t('See what\'s sent')}</button>
      </div>
    </div>
  )
}
