import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { api, usePoll } from '../api.js'
import { t } from '../i18n/index.js'
import { where } from './settings/search.js'
import './crashReport.css'

// Usage stats and crash reports are on unless you turn them off (server/counts.js, Saying they're
// on): said once, before anything is sent, with what they are, a link to what's sent and Turn off in
// one click. In setup's first step (StatsLine, in Onboarding.jsx), and for a computer set up before
// (one updated from 3.22.1, where never choosing meant off) in a card in the corner (StatsNotice,
// beside a crash's: CrashReport.jsx), on a phone too, until it's put away. Nothing goes until one of
// them has been on screen.
const POLICY = 'https://github.com/sahil1/bridge/blob/main/PRIVACY.md'
// 3.22.1 offered usage counts beside Bridge AI's relay, and its No thanks was kept in this browser
// only. That was a no, so it's saved as one (usage counts off) rather than said to be on now.
const DECLINED = 'cc-stats-offer-declined'

// What the notice says, and its buttons. inSetup: setup's first step, which says it in place, so
// it's put away as it's shown (OK there is going on with setup).
export function useStatsNotice({ inSetup = false } = {}) {
  const [n, setN] = useState(null) // GET /api/counts/notice: { show, stats, crashes, shown }
  const [busy, setBusy] = useState(false)
  const [off, setOff] = useState(false) // turned off from here
  const [err, setErr] = useState(null)
  useEffect(() => {
    let live = true
    const look = () => api('/counts/notice').catch(() => null)
    look().then(async (x) => {
      let no = false
      try { no = localStorage.getItem(DECLINED) === '1' } catch { /* nothing kept here */ }
      if (x?.stats && no) x = await api('/counts', { method: 'POST', body: { share: false } }).then(look, () => x)
      if (live) setN(x)
    })
    return () => { live = false }
  }, [])
  const show = !!n?.show
  // Said once it's on screen: a window in the background hasn't shown it to anyone yet.
  useEffect(() => {
    if (!show || (n.shown && !inSetup)) return undefined
    let said = false
    const say = () => {
      if (said || document.visibilityState === 'hidden') return
      said = true
      api('/counts/notice', { method: 'POST', body: inSetup ? { closed: true } : { seen: true } }).catch(() => {})
    }
    say()
    document.addEventListener('visibilitychange', say)
    return () => document.removeEventListener('visibilitychange', say)
  }, [show]) // eslint-disable-line react-hooks/exhaustive-deps
  const turnOff = async () => {
    setBusy(true); setErr(null)
    try { await api('/counts/notice', { method: 'POST', body: { off: true } }); setOff(true) } catch (e) { setErr(e.message || t('Couldn\'t turn them off')) }
    setBusy(false)
  }
  const close = () => { setN(null); setOff(false); api('/counts/notice', { method: 'POST', body: { closed: true } }).catch(() => {}) }
  return { n: show ? n : null, off, busy, err, turnOff, close }
}

// Its words: what's on (either or both), and what it is.
function said(n, off) {
  if (n.stats && n.crashes) return [off ? t('Usage stats and crash reports are off') : t('Usage stats and crash reports are on'), t('They help find bugs and see what to build: counts and ranges of what\'s used, and crash reports with names, folders, emails and keys taken out. Never what you type, say or open, and no ID for you or this computer.')]
  if (n.stats) return [off ? t('Usage stats are off') : t('Usage stats are on'), t('They help see what to build and fix: counts and ranges of what\'s used, and this computer\'s kind. Never what you type, say or open, and no ID for you or this computer.')]
  return [off ? t('Crash reports are off') : t('Crash reports are on'), t('When something in Bridge AI crashes, its report goes to Bold Bridge to help fix it, with names, folders, emails and keys taken out, and no ID for you or this computer.')]
}
const policy = (n) => `${POLICY}#${n.stats ? 'usage-stats-on-unless-you-turn-them-off' : 'crash-reports-on-unless-you-turn-them-off'}`
const again = () => t('You can turn them on again in {place}.', { place: where('privacy') })

// The card, for a computer set up before: until OK, or Turn off (which says so, then goes by itself).
// Not while setup is still to do: its first step says it.
export default function StatsNotice() {
  const conf = usePoll('/config', 10 * 60 * 1000).data
  return conf?.setupDone ? <StatsCard /> : null
}
function StatsCard() {
  const s = useStatsNotice()
  useEffect(() => {
    if (!s.off) return undefined
    const x = setTimeout(s.close, 6000)
    return () => clearTimeout(x)
  }, [s.off]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s.n) return null
  const [title, what] = said(s.n, s.off)
  return (
    <div className="stats-notice" role="status" data-notice="stats">
      <Icon name={s.off ? 'check' : 'info'} size={15} />
      <div className="stats-notice-text">
        <b>{title}</b>
        <span className="muted small">{s.off ? again() : what}</span>
        {s.err && <span className="error-text small" role="alert">{s.err}</span>}
      </div>
      <div className="stats-notice-acts">
        <button type="button" className="btn small" onClick={s.close}>{t('OK')}</button>
        {!s.off && <button type="button" className="ghost-btn small" disabled={s.busy} onClick={s.turnOff}>{t('Turn off')}</button>}
        {!s.off && <a className="link-btn small" href={policy(s.n)} target="_blank" rel="noreferrer">{t('What\'s sent')}</a>}
      </div>
    </div>
  )
}

// Setup's first step: the same, in a line of its own under the rest (s: useStatsNotice({ inSetup })
// in Onboarding, so going back to the step still shows it).
export function StatsLine({ s }) {
  if (!s.n) return null
  const [title, what] = said(s.n, s.off)
  return (
    <div className="wiz-awake wiz-phone wiz-stats" role="note" data-notice="stats">
      <Icon name={s.off ? 'check' : 'bar-chart'} size={14} />
      <b>{title}</b>
      <small>
        {s.off ? again() : <>{what} <a className="link-btn" href={policy(s.n)} target="_blank" rel="noreferrer">{t('What\'s sent')}</a> · <button type="button" className="link-btn small" disabled={s.busy} onClick={s.turnOff}>{t('Turn off')}</button></>}
        {s.err && <span className="error-text" role="alert"> {s.err}</span>}
      </small>
    </div>
  )
}
