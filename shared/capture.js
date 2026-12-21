// What a meeting captures, chosen once as it starts (BR-216): Notes and sound (your mic, the call's
// sound and your notes: what every meeting records unless you choose otherwise), Notes, sound and
// screen (the screen watched as well, and kept as a video too with a size picked in Settings), or
// Not this one. "Always for" on the call's card keeps the choice as a rule (meetings.captureRules):
// for a calendar's meetings, a call app's calls, or meetings with people outside your company. The
// first rule that fits a call is used when it starts (server/index.js), and Take notes anywhere
// records as it says (a rule saying Not this one leaves a Take notes you press as notes and sound).
// Settings › Meetings lists them. Pure, for the server, the app and the tests alike.

export const CHOICES = ['notes', 'screen', 'skip']
export const BY = ['calendar', 'app', 'outside']
const MAX = 50
const line = (s, n = 120) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, n)

// Rules as kept: { id, by, value, choice, at }, each by and value once (the newest kept), at most
// 50. value: the calendar's name or the app's; none for outside.
export function cleanRules(list) {
  const out = []
  const seen = new Set()
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || typeof r !== 'object' || !BY.includes(r.by) || !CHOICES.includes(r.choice)) continue
    const value = r.by === 'outside' ? '' : line(r.value)
    if (r.by !== 'outside' && !value) continue
    const key = keyOf(r.by, value)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: /^[\w-]{1,40}$/.test(r.id || '') ? r.id : key.replace(/[^\w-]+/g, '-').slice(0, 40) || 'rule', by: r.by, value, choice: r.choice, at: typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at)) ? r.at : null })
    if (out.length >= MAX) break
  }
  return out
}
const keyOf = (by, value) => `${by}:${String(value || '').toLowerCase()}`

// The list with this rule in it (one for the same calendar, app or outside replaced), newest first.
export function withRule(list, { by, value, choice }, now = new Date()) {
  const v = by === 'outside' ? '' : line(value)
  if (!BY.includes(by) || !CHOICES.includes(choice) || (by !== 'outside' && !v)) throw Object.assign(new Error('Which calendar, app or people is this for?'), { status: 400 })
  const rest = cleanRules(list).filter((r) => keyOf(r.by, r.value) !== keyOf(by, v))
  const id = `${by}-${Math.random().toString(36).slice(2, 10)}`
  return cleanRules([{ id, by, value: v, choice, at: now.toISOString() }, ...rest])
}

const domainOf = (email) => { const m = /@([^@\s]+)$/.exec(String(email || '').toLowerCase()); return m ? m[1] : null }
// Whether a calendar event has people from outside your company on it: someone invited whose
// address isn't at your own domain (the address the calendar marks as you). null when that can't
// be told: no one invited with an address, or no address of yours on it.
export function outsideOf(event) {
  const guests = Array.isArray(event?.guests) ? event.guests : []
  const mine = domainOf(guests.find((g) => g?.you && g.email)?.email)
  if (!mine) return null
  const others = guests.filter((g) => !g?.you && domainOf(g?.email))
  if (!others.length) return null
  return others.some((g) => domainOf(g.email) !== mine)
}

// The rule that fits a call or meeting: its calendar's first, then people outside your company,
// then its app's. app: the call app (Zoom, Microsoft Teams), or none; event: the calendar event
// it's for, or none.
export function ruleFor(rules, { app = null, event = null } = {}) {
  const list = cleanRules(rules)
  const cal = line(event?.calendar).toLowerCase()
  const a = line(app).toLowerCase()
  const outside = outsideOf(event) === true
  return (cal && list.find((r) => r.by === 'calendar' && r.value.toLowerCase() === cal))
    || (outside && list.find((r) => r.by === 'outside'))
    || (a && list.find((r) => r.by === 'app' && r.value.toLowerCase() === a))
    || null
}

// What "Always for" can be for, for a call on app for event, in the order offered: its calendar,
// its app, and people outside your company (only when the event shows there are some).
export function alwaysFor({ app = null, event = null } = {}) {
  const out = []
  if (line(event?.calendar)) out.push({ by: 'calendar', value: line(event.calendar) })
  if (line(app)) out.push({ by: 'app', value: line(app) })
  if (outsideOf(event) === true) out.push({ by: 'outside', value: '' })
  return out
}
