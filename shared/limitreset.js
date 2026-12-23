// When a usage limit resets, from the words that said it was reached: a time in milliseconds, or null
// when they don't say (or can't be read, so nobody waits on a guess). As the agents and providers say it:
//   "You've hit your weekly limit · resets 4am (America/Los_Angeles)", "resets Oct 29 at 5am",
//   "resets 3:15pm", "Try again in 2 hours 5 minutes", "try again at 3:15 PM", "reset after 1h30m",
//   "Claude AI usage limit reached|1760000000".
// A time of day is the next one from now, in the time zone it names, else this computer's.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const UNIT = { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }
const DAY = 864e5
// Further off than this is a misreading: the longest limits are a month's.
const FURTHEST = 32 * DAY

// The parts of a moment in a time zone.
const partsIn = (at, timeZone) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(at).map((p) => [p.type, Number(p.value)]))
// A date and time on the clocks of a time zone, as a moment (looked at twice, for the hour clocks change).
function momentIn(y, mo, d, h, mi, timeZone) {
  const want = Date.UTC(y, mo, d, h, mi)
  let at = want
  for (let i = 0; i < 2; i++) { const p = partsIn(at, timeZone); at += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) }
  return at
}
const zoneOf = (s) => { try { return new Intl.DateTimeFormat('en-US', { timeZone: s || undefined }).resolvedOptions().timeZone } catch { return null } }

export function resetAt(text, now = Date.now()) {
  const s = String(text || '').slice(0, 2000)
  const ok = (t) => (Number.isFinite(t) && t > now && t - now <= FURTHEST ? t : null)
  const stamp = /limit reached\s*\|\s*(\d{10})\b/i.exec(s)
  if (stamp) return ok(Number(stamp[1]) * 1000)
  // In so long: "in 2 hours 5 minutes", "after 1h30m", "in 6m0s".
  const wait = /\b(?:(?:try|retry)\s+again\s+(?:in|after)|resets?\s+(?:in|after)|reset\s+after)\s+((?:(?:about\s+)?\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])[\s,]*(?:and\s+)?|\d+(?:\.\d+)?[dhms](?!s\b))+)/i.exec(s)
  if (wait) {
    let ms = 0
    for (const [, n, u] of wait[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) ms += Number(n) * UNIT[u.toLowerCase()]
    return ms ? ok(now + ms) : null
  }
  // At a time, on a day it may name.
  const said = /\b(?:resets?(?:\s+(?:at|on))?|(?:try|retry)\s+again\s+(?:at|on))\s+([^\n·•(]{1,60})(?:\(([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*)\))?/i.exec(s)
  if (!said) return null
  const zone = zoneOf(said[2])
  if (!zone) return null
  const time = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(said[1]) || /\b(\d{1,2}):(\d{2})\b/.exec(said[1])
  const day = new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?\\b`, 'i').exec(said[1])
  if (!time && !day) return null
  let h = time ? Number(time[1]) : 0
  const mi = time ? Number(time[2] || 0) : 0
  if (time?.[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (/pm/i.test(time[3]) ? 12 : 0) }
  if (h > 23 || mi > 59) return null
  const here = partsIn(now, zone)
  if (day) {
    const mo = MONTHS.indexOf(day[1].toLowerCase())
    const at = momentIn(day[3] ? Number(day[3]) : here.year, mo, Number(day[2]), h, mi, zone)
    // (Said in December of a day in January: next year's.)
    return ok(at) || (day[3] || now - at < 180 * DAY ? null : ok(momentIn(here.year + 1, mo, Number(day[2]), h, mi, zone)))
  }
  const at = momentIn(here.year, here.month - 1, here.day, h, mi, zone)
  // (Only just past: it's resetting now, not in a day.)
  if (at <= now && now - at < 15 * 6e4) return null
  return ok(at > now ? at : momentIn(here.year, here.month - 1, here.day + 1, h, mi, zone))
}
