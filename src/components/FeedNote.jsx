import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { usePoll } from '../api.js'
import { t, locale } from '../i18n/index.js'

// Markets and News' feeds (server/keptfeed.js) answer at once with what they have. While the
// server is still fetching (the first time, or a refresh that's taking a moment) it says so
// (feedLoading, refreshing), and this asks again every few seconds (for up to a minute), rather
// than at the next interval.
export function useFeed(path, intervalMs) {
  const poll = usePoll(path, intervalMs)
  const again = !!poll.data?.refreshing || poll.errorCode === 'feedLoading'
  const { refresh } = poll
  const [tries, setTries] = useState(0)
  useEffect(() => { if (!again) setTries(0) }, [again])
  useEffect(() => {
    if (!again || tries >= 24) return undefined
    const id = setTimeout(() => { setTries((n) => n + 1); refresh() }, 2500)
    return () => clearTimeout(id)
  }, [again, tries, refresh])
  return poll
}

// When the data shown is from earlier: today's time, or the day and time.
export const shownAt = (iso) => {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// What a feed's card says when its source didn't answer: that it couldn't, what's shown instead
// and from when, and Try again. Nothing while all is well. poll: useFeed's; source: the source's
// name; partial: what to say when only part of it didn't refresh (some quotes); onRetry: how to ask
// again (the feed's path with refresh=1).
export default function FeedNote({ poll, source, partial, onRetry, className = '' }) {
  const [busy, setBusy] = useState(false)
  const { error, errorCode } = poll
  const data = poll.stale ? null : poll.data // (an answer for what was shown before: a chart's last range)
  let text = null
  let retry = true
  if (!data && errorCode === 'feedLoading') { text = t('Still loading from {source}…', { source }); retry = false }
  else if (!data && errorCode === 'feedDown') text = t("Couldn't reach {source}.", { source })
  else if (!data && error) { text = error; retry = false } // (said by the computer: the demo's "needs Bridge AI")
  else if (data?.stale) text = t("Couldn't reach {source}; showing {time}.", { source, time: shownAt(data.fetchedAt) })
  else if (partial) text = partial
  if (!text) return null
  const again = async () => { setBusy(true); try { await onRetry() } finally { setBusy(false) } }
  return (
    <p className={`feed-note ${retry ? 'warn' : ''} ${className}`} role="status">
      {retry && <Icon name="alert" size={12} />}
      <span>{text}</span>
      {retry && onRetry && <button type="button" className="link-btn" onClick={again} disabled={busy}>{busy ? t('Trying again…') : t('Try again')}</button>}
    </p>
  )
}
