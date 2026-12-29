import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, apiUrl, usePoll, refetch, viaRelay } from '../../api.js'
import PermissionFix, { useRecheck } from '../PermissionFix.jsx'
import { t, tx } from '../../i18n/index.js'
// (With the first page, for MailView too: styles.css goes over them, as ever.)
import '../aiassist.css'
import './mail.css'

// What Home and the Today tabs show of mail (its count, the few threads that need you, why it can't be
// read yet), with the first screen; Mail itself (MailView.jsx) loads when it's opened.

// Messages read once, kept here a while (MailView.jsx readBody), until Mail's index changes.
export const bodies = new Map() // id -> { at, data }

// Why Mail can't be read yet, and one button that fixes it: Allow access (Full Disk Access), or
// Open Mail to add your account and let it sync. Checks again when you come back to the window.
export function MailSetup({ data, onCheck }) {
  if (data.reason === 'noAccess') return <PermissionFix pane="full-disk" onCheck={onCheck}><p>{t(data.setup)}</p></PermissionFix>
  if (data.reason === 'noMail') return <MailNotSetUp text={t(data.setup)} onCheck={onCheck} />
  return <><p>{t(data.setup)}</p><button className="ghost-btn" onClick={onCheck}><Icon name="refresh" size={12} /> {t('Check again')}</button></>
}
// The server's reasons, in your language.
tx("Bridge AI needs Full Disk Access to read Mail's local index. Nothing leaves this computer."); tx("The inbox reads Apple Mail on macOS. It isn't available on this platform yet."); tx('Mail has nothing on this Mac yet. Add your account to Mail and open it once, so it can sync.')

function MailNotSetUp({ text, onCheck }) {
  const [opened, setOpened] = useState(false)
  const [err, setErr] = useState(null)
  // Mail syncs for a while after you add an account: look every 20 seconds once you've opened it.
  useRecheck(onCheck, opened ? 20000 : 0)
  const run = async (path, body) => {
    setErr(null)
    try { await api(path, { method: 'POST', body }); setOpened(true) } catch (e) { setErr(e.message) }
  }
  return (
    <div className="perm-fix">
      <p>{text}</p>
      {viaRelay ? <p className="muted small">{t('Do this in Mail on your computer.')}</p> : (
        <div className="perm-acts">
          <button type="button" className="btn small primary" onClick={() => run('/fix/app', { app: 'mail' })}><Icon name="mail" size={12} /> {t('Open Mail')}</button>
          <button type="button" className="ghost-btn" onClick={() => run('/fix/settings', { pane: 'internet-accounts' })}><Icon name="external" size={12} /> {t('Internet Accounts')}</button>
          <button type="button" className="ghost-btn" onClick={onCheck}><Icon name="refresh" size={12} /> {t('Check again')}</button>
        </div>
      )}
      {opened && <p className="muted small">{t('Your mail shows up here once Mail has synced.')}</p>}
      {err && <p className="error-text">{err}</p>}
    </div>
  )
}

// New mail the moment Mail's index changes (server: /api/mail/live), while anything shows mail on
// a computer that reads it: one stream for all of them, which has every view of /mail look again.
// A stream that drops is opened again a little later; the two-minute look carries on meanwhile.
let liveUsers = 0
let stream = null
let again = null
function listen() {
  clearTimeout(again)
  if (stream || !liveUsers || typeof EventSource === 'undefined') return
  try {
    stream = new EventSource(apiUrl('/mail/live'))
    stream.onmessage = (e) => { try { if (JSON.parse(e.data).changed) { bodies.clear(); refetch('/mail') } } catch { /* a partial line */ } }
    stream.onerror = () => { stream?.close(); stream = null; again = setTimeout(listen, 30_000) }
  } catch { stream = null }
}
function useMailLive(on) {
  useEffect(() => {
    if (!on) return
    liveUsers++
    listen()
    return () => { if (--liveUsers === 0) { clearTimeout(again); stream?.close(); stream = null } }
  }, [on])
}
export function useMail() {
  useMailLive(!!usePoll('/config', 10 * 60 * 1000).data?.mail)
  return usePoll('/mail', 2 * 60 * 1000)
}

// One row per conversation, keeping its best-scored message as the lead.
export const threadKey = (m) => (m.conv ? `c${m.conv}` : `m${m.id}`)
export function threads(messages) {
  const by = new Map()
  for (const m of messages) {
    const k = threadKey(m)
    const t = by.get(k)
    if (!t) by.set(k, { key: k, lead: m, latest: m, count: 1, unread: m.read ? 0 : 1, score: m.score, people: [m.from] })
    else {
      t.count++
      if (!m.read) t.unread++
      if (m.score > t.score) { t.score = m.score; t.lead = m }
      if (m.received > t.latest.received) t.latest = m
      if (!t.people.includes(m.from)) t.people.push(m.from)
    }
  }
  return [...by.values()]
}

const REASON_TONE = { Reminder: 'hot', Urgent: 'hot', VIP: 'hot', 'Asks you': 'warm', 'Action needed': 'warm', 'Just to you': 'warm', Flagged: 'warm' }
// The server's words for why a mail matters, shown in your language (they stay English as keys).
tx('Reminder'); tx('Urgent'); tx('VIP'); tx('Asks you'); tx('Action needed'); tx('Just to you'); tx('Flagged'); tx('To you'); tx('CC'); tx('Your thread'); tx('External'); tx('You write to them'); tx("You've written to them"); tx('Muted')
export function Reasons({ list, max = 3 }) {
  const rank = (r) => (REASON_TONE[r] === 'hot' ? 0 : REASON_TONE[r] === 'warm' ? 1 : 2)
  const shown = list.filter((r) => r !== 'You replied').sort((a, b) => rank(a) - rank(b)).slice(0, max)
  if (!shown.length) return null
  return <span className="reasons">{shown.map((r) => <span key={r} className={`reason ${REASON_TONE[r] || ''}`}>{t(r)}</span>)}</span>
}
