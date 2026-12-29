import { useState } from 'react'
import { locale, t, tx } from '../../i18n/index.js'
import { usePersisted } from '../layout.jsx'

// The week's recap as Insights, Home's tile and the share card say it (server/insights.js recapOf:
// { last, now }, each { from, to, sessions, hours, projects, tools, top, daily, before }).

// The days the numbers are of, in all three tabs: picked in one, it's the others' too.
export const SPANS = [['7', tx('7 days')], ['30', tx('30 days')], ['90', tx('90 days')], ['365', tx('Year')]]
let once = null // the days it's opened at for this visit: Monday's notification is about last week
export const spanOnce = (v) => { once = v }
export function useSpan() {
  const [v, set] = usePersisted('cc-insights-range', '30')
  const [now, setNow] = useState(once)
  const is = now || String(v)
  return [SPANS.some(([id]) => id === is) ? is : '30', (x) => { once = null; setNow(null); set(x) }]
}
// The week it opens at: last week on Monday and Tuesday (its recap is news then) or while this week
// has nothing yet, else this week so far.
export function defaultWeek(week, now = new Date()) {
  const d = now.getDay()
  if (d === 1 || d === 2) return 'last'
  return week?.now?.sessions ? 'now' : 'last'
}
// A YYYY-MM-DD is a local day.
const dayOf = (d) => new Date(/^\d{4}-\d\d-\d\d$/.test(d) ? `${d}T00:00` : d)
export const shortDay = (d) => dayOf(d).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
// "Dec 14 – 20" (in your language's order), or "Dec 28 – Jan 3" across two months.
export function range(w) {
  const a = dayOf(w.from)
  const b = dayOf(w.to)
  const f = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' })
  try { return f.formatRange(a, b) } catch { return `${f.format(a)} – ${f.format(b)}` }
}
// A number as your language writes it ("1,240", "5,2"), and hours: a tenth kept under ten ("5.2 h", "31 h").
export const num = (n) => n.toLocaleString(locale())
export const hrs = (h) => num(h >= 10 ? Math.round(h) : h)
export const hours = (h) => t('{n} h', { n: hrs(h) })
// What's done at the computer itself, or on a phone it keeps (server/insightsyou.js person): said where, in
// place of a button that would be refused. (The app only where there is one.)
export const notHere = (may, what) => (!may.keepFirst && !may.app ? t('{what} in Bridge AI on {computer} itself, or on a phone paired with it.', { what, computer: may.computer }) : may.keepFirst ? t('Keep this phone in Bridge AI on {computer} first. {what} here after that.', { computer: may.computer, what }) : t('{what} in the Bridge AI app on {computer}, or on a phone paired with it.', { what, computer: may.computer }))
