import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { api, viaRelay, machineId } from '../api.js'
import { t } from '../i18n/index.js'
import './crashReport.css'

// Usage stats and crash reports are on unless turned off (server/counts.js, server/crashes.js): until
// you choose, a short card says so in a line, with OK, Details and the Privacy Policy. Nothing is
// sent before it's been on screen (POST /api/counts/shown, once it's in view: in the narrow layout it
// waits while the Settings tab shows, crashReport.css). OK keeps usage stats on, and crash reports as
// they are, each a choice kept from then on. Details opens Settings › About & Updates at Privacy
// (UsageCounts.jsx), which says what's sent and what never is, beside the switches that turn each off.
// Neither Details nor leaving the card alone is an OK: the card stays until you choose, and goes once
// usage stats are turned off there. Not through the relay (a phone shows nothing of it).
// A choice made in one window takes the card away in every other (another window, another computer's
// page of this one): each looks again when the live feed says a choice was made (bridge-counts) and as
// it comes back to the front. A choice that couldn't be saved says why, and the card stays.
// The privacy policy, on the website (made from PRIVACY.md), opened in the browser.
const POLICY = 'https://boldbridge.ai/privacy'
// How long the card is in view before it counts as seen.
const SEEN_MS = 1000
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
  const card = useRef(null)
  const told = useRef(false)
  const look = () => api('/counts').then((x) => { setS(x); return x }, () => null)
  useEffect(() => {
    if (viaRelay) { keepDeclined().catch(() => {}); return }
    const again = () => keepDeclined().catch(() => {}).then(look)
    const back = () => { if (!document.hidden) again() }
    again()
    window.addEventListener('bridge-counts', again)
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('bridge-counts', again); window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [])
  // On screen: from now on what's counted can go. In view for a second, not just there: hidden, or
  // drawn for a moment before the Settings tab it waits behind has loaded, it hasn't been seen.
  const notice = !!s?.notice
  useEffect(() => {
    const el = card.current
    if (!notice || !el || told.current) return undefined
    const say = () => { told.current = true; api('/counts/shown', { method: 'POST' }).catch(() => {}) }
    if (!window.IntersectionObserver) { say(); return undefined }
    let soon = null
    const io = new IntersectionObserver((seen) => {
      clearTimeout(soon)
      if (seen[seen.length - 1]?.isIntersecting) soon = setTimeout(() => { io.disconnect(); say() }, SEEN_MS)
    })
    io.observe(el)
    return () => { clearTimeout(soon); io.disconnect() }
  }, [notice])
  if (!notice) return null
  // OK: usage stats on, as a choice, and crash reports as they are (on, unless turned off in Details).
  const keep = async () => {
    setBusy(true)
    setWhy(null)
    const crashes = await api('/crashes/sending').catch(() => null)
    const saved = await Promise.allSettled([api('/counts', { method: 'POST', body: { share: true } }), crashes?.send && api('/crashes/sending', { method: 'POST', body: { send: true } })])
    // (The card goes once the choice is kept: what this computer says now, not what was asked.)
    const now = await look()
    setBusy(false)
    if (now && !now.notice) return
    const failed = saved.find((r) => r.status === 'rejected')
    setWhy(failed?.reason?.message || t('This computer didn\'t answer.'))
  }
  const more = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'privacy' } }))
  return (
    <div className="stats-notice" role="status" ref={card}>
      <Icon name="info" size={15} />
      <div className="stats-notice-text">
        <p className="stats-notice-says">{machineId && s.computer ? t('Bridge AI on {name} sends anonymous usage stats and crash reports to help make it better. Never your code or what you type.', { name: s.computer }) : t('Bridge AI sends anonymous usage stats and crash reports to help make it better. Never your code or what you type.')}</p>
        {why && <span className="small error-text" role="alert">{t('Couldn\'t save that: {why}', { why })}</span>}
      </div>
      <div className="stats-notice-acts">
        <button type="button" className="btn small primary" disabled={busy} onClick={keep}>{t('OK')}</button>
        <button type="button" className="ghost-btn small" onClick={more}>{t('Details')}</button>
        <a className="stats-notice-policy small" href={POLICY} target="_blank" rel="noopener noreferrer">{t('Privacy Policy')}</a>
      </div>
    </div>
  )
}
