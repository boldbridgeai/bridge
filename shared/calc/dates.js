// Dates and times: days until and since, between two dates, a date plus some days (or business
// days, or months), age, week numbers, the day of the week, leap years, the holidays' dates (Easter
// worked out), times in other places (the zones from Intl, so their summer time is the one this
// device knows), hours between two times, times added up, a time card, and the 24-hour clock.
// "days until 15 Dec", "9am PT in London", "age 17 May 1990", "9:15 to 17:45".
import { tx, norm, shown, upTo, result, why, money, plural } from './num.js'

const DAY = 864e5
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const WD_RE = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)'
const monthOf = (w) => MONTHS.indexOf(w.slice(0, 3)) + 1
const wdOf = (w) => WEEKDAYS.findIndex((d) => d.startsWith(w.slice(0, 3)))

// ---------- Calendar days ----------
// A day as { y, m, d }, and as a number of days since 1970 (so days are counted, never hours).
export const dayNo = ({ y, m, d }) => Math.round(Date.UTC(y, m - 1, d) / DAY)
export const fromNo = (n) => { const t = new Date(n * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() } }
export const weekday = (day) => new Date(dayNo(day) * DAY).getUTCDay()
export const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const valid = ({ y, m, d }) => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m)
// Today where this device is (or the zone given).
export function today(now, zone) { const w = wall(now, zone); return { y: w.y, m: w.m, d: w.d } }
// Easter Sunday (the Western churches'), by the Anonymous Gregorian algorithm.
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  return { y, m: month, d: ((h + l - 7 * m + 114) % 31) + 1 }
}
// The nth weekday of a month (Thanksgiving: the 4th Thursday of November).
const nth = (y, m, wd, n) => { const first = weekday({ y, m, d: 1 }); return { y, m, d: 1 + ((wd - first + 7) % 7) + (n - 1) * 7 } }
export const HOLIDAYS = {
  christmas: (y) => ({ y, m: 12, d: 25 }), 'christmas day': (y) => ({ y, m: 12, d: 25 }), 'christmas eve': (y) => ({ y, m: 12, d: 24 }), xmas: (y) => ({ y, m: 12, d: 25 }),
  'new year': (y) => ({ y, m: 1, d: 1 }), 'new year\'s': (y) => ({ y, m: 1, d: 1 }), 'new years': (y) => ({ y, m: 1, d: 1 }), 'new year\'s day': (y) => ({ y, m: 1, d: 1 }), 'new years day': (y) => ({ y, m: 1, d: 1 }),
  'new year\'s eve': (y) => ({ y, m: 12, d: 31 }), 'new years eve': (y) => ({ y, m: 12, d: 31 }),
  halloween: (y) => ({ y, m: 10, d: 31 }), 'valentine\'s day': (y) => ({ y, m: 2, d: 14 }), 'valentines day': (y) => ({ y, m: 2, d: 14 }), valentines: (y) => ({ y, m: 2, d: 14 }), 'valentine\'s': (y) => ({ y, m: 2, d: 14 }),
  thanksgiving: (y) => nth(y, 11, 4, 4), easter, 'easter sunday': easter,
}
const HOLIDAY_RE = Object.keys(HOLIDAYS).sort((a, b) => b.length - a.length).map((k) => k.replace(/'/g, "'?")).join('|')

// A date as typed: { day: {y,m,d}, year: whether it said the year } or null. When it doesn't say
// the year, the next one (ahead: true) or the last one (ahead: false) from today.
export function readDate(s, ctx, { ahead = true } = {}) {
  s = norm(s).replace(/^(?:on|the)\s+/, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
  const t = today(ctx.now, ctx.zone)
  const tn = dayNo(t)
  const pick = (f) => {
    const thisYear = f(t.y)
    const n = dayNo(thisYear)
    if (ahead ? n >= tn : n <= tn) return thisYear
    return f(t.y + (ahead ? 1 : -1))
  }
  const yearOf = (w) => (w.length === 2 ? 2000 + Number(w) : Number(w))
  let m
  if (s === 'today' || s === 'now') return { day: t, year: false }
  if (s === 'tomorrow') return { day: fromNo(tn + 1), year: false }
  if (s === 'yesterday') return { day: fromNo(tn - 1), year: false }
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { const day = { y: +m[1], m: +m[2], d: +m[3] }; return valid(day) ? { day, year: true } : null }
  if ((m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH_RE}(?: '?(\\d{4}|\\d{2}))?$`).exec(s)) || (m = new RegExp(`^${MONTH_RE} (\\d{1,2})(?:st|nd|rd|th)?(?: '?(\\d{4}|\\d{2}))?$`).exec(s))) {
    const [d, mo] = /^\d/.test(m[1]) ? [+m[1], monthOf(m[2])] : [+m[2], monthOf(m[1])]
    if (m[3]) { const day = { y: yearOf(m[3]), m: mo, d }; return valid(day) ? { day, year: true } : null }
    if (mo === 2 && d === 29) { let y = t.y; while (!leap(y) || (ahead ? dayNo({ y, m: 2, d: 29 }) < tn : dayNo({ y, m: 2, d: 29 }) > tn)) y += ahead ? 1 : -1; return { day: { y, m: 2, d: 29 }, year: false } }
    const day = pick((y) => ({ y, m: mo, d }))
    return valid(day) ? { day, year: false } : null
  }
  if ((m = new RegExp(`^${MONTH_RE} (\\d{4})$`).exec(s))) return { day: { y: +m[2], m: monthOf(m[1]), d: 1 }, year: true }
  if ((m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})$/.exec(s))) {
    // 12/15/2026 where the month comes first (the US), else 15/12/2026; a number over 12 settles it.
    let [a, b] = [+m[1], +m[2]]
    const monthFirst = /^en-(us|ph)$|^es-us$/i.test(ctx.locale || 'en-US')
    let [mo, d] = monthFirst ? [a, b] : [b, a]
    if (mo > 12 && d <= 12) [mo, d] = [d, mo]
    const day = { y: yearOf(m[3]), m: mo, d }
    return valid(day) ? { day, year: true } : null
  }
  if ((m = new RegExp(`^(?:(next|this|last|coming) )?${WD_RE}$`).exec(s))) {
    const wd = wdOf(m[2])
    const now = weekday(t)
    let diff = (wd - now + 7) % 7
    if (m[1] === 'last') return { day: fromNo(tn - ((now - wd + 7) % 7 || 7)), year: false }
    if (diff === 0 || m[1] === 'next' && diff === 0) diff = 7
    return { day: fromNo(tn + diff), year: false }
  }
  if ((m = new RegExp(`^(${HOLIDAY_RE})(?: (\\d{4}))?$`).exec(s))) {
    const f = HOLIDAYS[m[1]] || HOLIDAYS[m[1].replace(/(\w)s\b/, "$1's")] || HOLIDAYS[Object.keys(HOLIDAYS).find((k) => k.replace(/'/g, '') === m[1].replace(/'/g, ''))]
    if (!f) return null
    if (m[2]) return { day: f(+m[2]), year: true, holiday: m[1] }
    return { day: pick(f), year: false, holiday: m[1] }
  }
  return null
}
// A date as this language writes it: Tue, Dec 15, 2026.
export const dateText = (day, locale, { weekday: wd = true } = {}) => new Intl.DateTimeFormat(locale || 'en-US', { timeZone: 'UTC', ...(wd ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(dayNo(day) * DAY))
const weekdayName = (day, locale) => new Intl.DateTimeFormat(locale || 'en-US', { timeZone: 'UTC', weekday: 'long' }).format(new Date(dayNo(day) * DAY))
// Weekdays after a and up to b (Saturdays and Sundays left out).
export function businessDays(a, b) {
  const [lo, hi, s] = a <= b ? [a, b, 1] : [b, a, -1]
  let n = 0
  for (let x = lo + 1; x <= hi; x++) { const w = new Date(x * DAY).getUTCDay(); if (w !== 0 && w !== 6) n++ }
  return n * s
}
export function addBusinessDays(a, n) {
  let x = a
  const step = Math.sign(n) || 1
  for (let left = Math.abs(n); left > 0;) { x += step; const w = new Date(x * DAY).getUTCDay(); if (w !== 0 && w !== 6) left-- }
  return x
}
// Months added as a calendar does: 31 Jan + 1 month is 28 (or 29) Feb.
export function addMonths(day, n) {
  const total = day.y * 12 + (day.m - 1) + n
  const y = Math.floor(total / 12), m = (total % 12) + 1
  return { y, m, d: Math.min(day.d, daysIn(y, m)) }
}
// The years, months and days from a to b (a ≤ b), as a person counts them.
export function ymd(a, b) {
  let y = b.y - a.y, m = b.m - a.m, d = b.d - a.d
  if (d < 0) { m--; const pm = b.m === 1 ? 12 : b.m - 1; d += daysIn(pm === 12 ? b.y - 1 : b.y, pm) }
  if (m < 0) { y--; m += 12 }
  return { y, m, d }
}
const ymdText = ({ y, m, d }, locale) => [y && plural(y, 'year', 'years', locale), m && plural(m, 'month', 'months', locale), (d || (!y && !m)) && plural(d, 'day', 'days', locale)].filter(Boolean).join(', ')
// The ISO week: { week, year }.
export function isoWeek(day) {
  const n = dayNo(day)
  const wd = (weekday(day) + 6) % 7 // Monday 0
  const thursday = fromNo(n - wd + 3)
  const jan1 = dayNo({ y: thursday.y, m: 1, d: 1 })
  return { week: 1 + Math.floor((dayNo(thursday) - jan1) / 7), year: thursday.y }
}
const weeksDays = (n, locale) => { const w = Math.floor(Math.abs(n) / 7), d = Math.abs(n) % 7; return w ? `${plural(w, 'week', 'weeks', locale)}${d ? `, ${plural(d, 'day', 'days', locale)}` : ''}` : plural(Math.abs(n), 'day', 'days', locale) }

// ---------- Readers: dates ----------
const DATE_TAIL = '(.+)'
export function readDays(line, ctx) {
  const s = norm(line).replace(/^how (?:many|long) /, '').replace(/ (?:are there|is it|left|to go)$/, '').replace(/ from (?:today|now)$/, '')
  const L = ctx.locale
  const t = dayNo(today(ctx.now, ctx.zone))
  let m
  // days until X, business days to X, countdown to christmas
  if ((m = new RegExp(`^(?:(business|working|work|week) ?days?|days?|weeks?|months?|time|countdown)? ?(?:until|till|til|to|before|left until|left till) ${DATE_TAIL}$`).exec(s))) {
    const r = readDate(m[2], ctx, { ahead: true })
    if (!r) return null
    const n = dayNo(r.day) - t
    if (m[1] && /business|working|work|week ?day/.test(m[1])) {
      const b = businessDays(t, dayNo(r.day))
      return result({ answer: plural(b, 'business day', 'business days', L), value: b, unit: 'days', line: `Business days until ${dateText(r.day, L)} = ${b}`,
        rows: [[tx('Every day'), plural(n, 'day', 'days', L)], [tx('Falls on'), dateText(r.day, L)]], note: tx('Saturdays and Sundays left out; public holidays aren\'t.') })
    }
    const answer = n === 0 ? tx('Today') : n < 0 ? `${plural(-n, 'day', 'days', L)} ago` : plural(n, 'day', 'days', L)
    return result({ answer, value: n, unit: 'days', line: `Days until ${dateText(r.day, L)} = ${n}`,
      rows: [[tx('Falls on'), dateText(r.day, L)], n >= 7 && [tx('Or'), weeksDays(n, L)], [tx('Business days'), shown(businessDays(t, dayNo(r.day)), L)]], copy: String(n) })
  }
  // days since X
  if ((m = new RegExp(`^(?:days?|weeks?|time|business days|working days)? ?since ${DATE_TAIL}$`).exec(s))) {
    const r = readDate(m[1], ctx, { ahead: false })
    if (!r) return null
    const n = t - dayNo(r.day)
    return result({ answer: plural(n, 'day', 'days', L), value: n, unit: 'days', line: `Days since ${dateText(r.day, L)} = ${n}`,
      rows: [[tx('Counted from'), dateText(r.day, L)], n >= 7 && [tx('Or'), weeksDays(n, L)], n > 0 && [tx('Or'), ymdText(ymd(r.day, today(ctx.now, ctx.zone)), L)]], copy: String(n) })
  }
  // between X and Y, from X to Y
  if ((m = new RegExp(`^(?:(business|working) )?(?:days?|weeks?|time|date difference|difference)? ?(?:between|from) ${DATE_TAIL} (?:and|to|until|till) ${DATE_TAIL}$`).exec(s)) || (m = new RegExp('^()(?:)(.+?) (?:to|until|-) (.+)$').exec(s))) {
    const a = readDate(m[2], ctx, { ahead: false }), b = a && readDate(m[3], ctx, { ahead: true })
    if (!a || !b) return null
    // (Neither said its year: both this year's.)
    let [da, db] = [a.day, b.day]
    if (!a.year && !b.year && !a.holiday && !b.holiday && /\d/.test(m[2] + m[3])) { const ty = today(ctx.now, ctx.zone).y; da = { ...da, y: ty }; db = { ...db, y: ty } }
    if (!a.year && b.year) da = { ...da, y: db.y }
    if (a.year && !b.year && !b.holiday && /\d/.test(m[3])) db = { ...db, y: da.y }
    const n = dayNo(db) - dayNo(da)
    if (m[1]) {
      const bd = businessDays(dayNo(da), dayNo(db))
      return result({ answer: plural(bd, 'business day', 'business days', L), value: bd, line: `Business days from ${dateText(da, L)} to ${dateText(db, L)} = ${bd}`, rows: [[tx('Every day'), plural(n, 'day', 'days', L)]], note: tx('Saturdays and Sundays left out; public holidays aren\'t. The first day isn\'t counted, the last is.') })
    }
    const [lo, hi] = n >= 0 ? [da, db] : [db, da]
    return result({ answer: plural(Math.abs(n), 'day', 'days', L), value: Math.abs(n), unit: 'days', line: `${dateText(da, L)} to ${dateText(db, L)} = ${Math.abs(n)} days`,
      rows: [[tx('Or'), ymdText(ymd(lo, hi), L)], Math.abs(n) >= 7 && [tx('In weeks'), weeksDays(n, L)], [tx('Business days'), shown(businessDays(dayNo(lo), dayNo(hi)), L)], [tx('Counting both ends'), plural(Math.abs(n) + 1, 'day', 'days', L)]], copy: String(Math.abs(n)) })
  }
  return null
}
// X + 30 days, 30 days from today, 90 days before X, add 3 months to X, today + 10 business days
const UNIT_RE = '(business days?|working days?|days?|weeks?|months?|years?)'
export function readAddDays(line, ctx) {
  const s = norm(line)
  const L = ctx.locale
  let m, base, n, unit
  if ((m = new RegExp(`^(.+?) (\\+|-|plus|minus) (\\d+) ${UNIT_RE}$`).exec(s))) { base = m[1]; n = +m[3] * (/^(-|minus)$/.test(m[2]) ? -1 : 1); unit = m[4] }
  else if ((m = new RegExp(`^(\\d+) ${UNIT_RE} (from|after|before|since|ago)(?: (.+))?$`).exec(s))) { base = m[4] || 'today'; n = +m[1] * (/before|ago/.test(m[3]) ? -1 : 1); unit = m[2] }
  else if ((m = new RegExp(`^(add|subtract) (\\d+) ${UNIT_RE} (?:to|from) (.+)$`).exec(s))) { base = m[4]; n = +m[2] * (m[1] === 'subtract' ? -1 : 1); unit = m[3] }
  else if ((m = new RegExp(`^in (\\d+) ${UNIT_RE}$`).exec(s))) { base = 'today'; n = +m[1]; unit = m[2] }
  else return null
  const r = readDate(base, ctx, { ahead: n >= 0 })
  if (!r) return null
  const from = dayNo(r.day)
  let out
  if (/business|working/.test(unit)) out = fromNo(addBusinessDays(from, n))
  else if (/^day/.test(unit)) out = fromNo(from + n)
  else if (/^week/.test(unit)) out = fromNo(from + n * 7)
  else if (/^month/.test(unit)) out = addMonths(r.day, n)
  else out = addMonths(r.day, n * 12)
  const answer = dateText(out, L)
  return result({ answer, value: dayNo(out) - dayNo(today(ctx.now, ctx.zone)), line: `${dateText(r.day, L)} ${n < 0 ? '−' : '+'} ${Math.abs(n)} ${unit} = ${answer}`,
    rows: [[tx('Counted from'), dateText(r.day, L)], [tx('Days from today'), shown(dayNo(out) - dayNo(today(ctx.now, ctx.zone)), L)], /business|working/.test(unit) && [tx('Note'), tx('Saturdays and Sundays skipped; public holidays aren\'t.')]] })
}
export function readAge(line, ctx) {
  const s = norm(line).replace(/^(?:how old am i|how old|my age|age)(?: if| when)?(?: i was| i'm)?(?: born)?(?: on| in)?\s*/, (x) => (x ? 'age ' : '')).replace(/^born(?: on| in)?\s+/, 'age ')
  const m = /^age (?:calculator )?(?:of |from |since )?(?:born )?(.+?)(?: (?:on|at|as of|to|until) (.+))?$/.exec(s)
  if (!m) return null
  const b = readDate(m[1], ctx, { ahead: false }) || (/^\d{4}$/.test(m[1]) ? { day: { y: +m[1], m: 1, d: 1 }, year: true, yearOnly: true } : null)
  if (!b) return null
  const at = m[2] ? readDate(m[2], ctx, { ahead: true })?.day : today(ctx.now, ctx.zone)
  if (!at) return null
  const L = ctx.locale
  if (dayNo(b.day) > dayNo(at)) return why(tx('That birthday hasn\'t happened yet.'))
  const a = ymd(b.day, at)
  let next = { ...b.day, y: at.y }
  if (b.day.m === 2 && b.day.d === 29 && !leap(at.y)) next = { y: at.y, m: 3, d: 1 }
  if (dayNo(next) < dayNo(at)) next = b.day.m === 2 && b.day.d === 29 && !leap(at.y + 1) ? { y: at.y + 1, m: 3, d: 1 } : { ...b.day, y: at.y + 1 }
  const untilNext = dayNo(next) - dayNo(at)
  if (b.yearOnly) return result({ answer: `${a.y} or ${a.y - 1} years old`, value: a.y, line: `Born in ${b.day.y}: ${a.y - 1} or ${a.y} years old`, rows: [[tx('Note'), tx('Give the whole date for the exact age.')]] })
  return result({ answer: ymdText(a, L), value: a.y, unit: 'years', line: `Born ${dateText(b.day, L)}: ${ymdText(a, L)}`,
    rows: [[tx('Years'), shown(a.y, L)], [tx('In days'), shown(dayNo(at) - dayNo(b.day), L)], [tx('Next birthday'), untilNext === 0 ? tx('Today') : `${dateText(next, L)} (in ${plural(untilNext, 'day', 'days', L)})`], [tx('Born on a'), weekdayName(b.day, L)]], copy: String(a.y) })
}
export function readWeekNumber(line, ctx) {
  const s = norm(line)
  const m = /^(?:what (?:is the )?)?(?:iso )?week(?: number)?(?: is it)?(?: (?:of|for|on|is))?(?: (.+))?$/.exec(s) || /^(.+) week(?: number)?$/.exec(s)
  if (!m || /\d+ weeks?/.test(s)) return null
  const r = m[1] ? readDate(m[1], ctx, { ahead: true }) : { day: today(ctx.now, ctx.zone) }
  if (!r) return null
  const w = isoWeek(r.day)
  return result({ answer: `Week ${w.week}`, value: w.week, line: `${dateText(r.day, ctx.locale)} is in week ${w.week} of ${w.year}`, rows: [[tx('Year it belongs to'), String(w.year)], [tx('Counted'), tx('ISO 8601: weeks start on Monday, week 1 has the year\'s first Thursday.')]], copy: String(w.week) })
}
// A date alone, as 2026-12-07 (not a sum: 2026 − 12 − 7): its day of the week, and how far it is.
export function readIsoDate(line, ctx) {
  const s = norm(line)
  if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) return null
  const r = readDate(s, ctx)
  if (!r) return why(tx('That isn\'t a date: {date} doesn\'t exist.'), { date: s, id: 'weekday' })
  const L = ctx.locale
  const n = dayNo(r.day) - dayNo(today(ctx.now, ctx.zone))
  const answer = new Intl.DateTimeFormat(L || 'en-US', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(dayNo(r.day) * DAY))
  const w = isoWeek(r.day)
  const inYear = dayNo(r.day) - dayNo({ y: r.day.y, m: 1, d: 1 }) + 1
  return result({ answer, value: n, unit: 'days', line: `${s} = ${answer}`, copy: answer, more: { id: 'weekday' },
    rows: [[tx('From today'), n === 0 ? tx('Today') : n > 0 ? `in ${plural(n, 'day', 'days', L)}` : `${plural(-n, 'day', 'days', L)} ago`], [tx('Week'), `${w.week} of ${w.year}`], [tx('Day of the year'), `${inYear} of ${leap(r.day.y) ? 366 : 365}`]] })
}
export function readWeekday(line, ctx) {
  const s = norm(line)
  const m = /^(?:what )?(?:day (?:of the week )?(?:is|was|will be|for|of)|weekday(?: of)?|day of (?:the )?week(?: (?:of|for))?) (.+?)(?: on)?$/.exec(s) || /^(?:what day (?:of the week )?)?(.+?) (?:is|was|falls on) (?:a|on a|what day)(?: of the week)?$/.exec(s)
  if (!m) return null
  const r = readDate(m[1], ctx, { ahead: true })
  if (!r) return null
  const answer = weekdayName(r.day, ctx.locale)
  return result({ answer, value: weekday(r.day), line: `${dateText(r.day, ctx.locale, { weekday: false })} = ${answer}`, rows: [[tx('Date'), dateText(r.day, ctx.locale)]] })
}
export function readLeap(line, ctx) {
  const s = norm(line)
  const m = /^(?:is )?(\d{1,5})(?: is)?(?: a)? leap(?: year)?$/.exec(s) || /^leap(?: year)?(?: check(?:er)?)? (\d{1,5})$/.exec(s) || /^is (\d{1,5}) a leap year$/.exec(s)
  if (!m) return null
  const y = +m[1]
  const yes = leap(y)
  const nextLeap = (() => { let x = y + 1; while (!leap(x)) x++; return x })()
  return result({ answer: yes ? `Yes, ${y} is a leap year` : `No, ${y} isn't a leap year`, value: yes ? 1 : 0, line: `${y}: ${yes ? 'a leap year (366 days)' : 'not a leap year (365 days)'}`,
    rows: [[tx('Days'), yes ? '366' : '365'], [tx('Next leap year'), String(nextLeap)], [tx('The rule'), tx('Every 4th year, but not a 100th unless it\'s a 400th.')]], copy: yes ? 'Yes' : 'No' })
}
// "when is easter 2027", "thanksgiving 2026", "christmas"
export function readHoliday(line, ctx) {
  const s = norm(line).replace(/^(?:when is|date of|what date is) /, '')
  const m = new RegExp(`^(${HOLIDAY_RE})(?: (\\d{4}))?$`).exec(s)
  if (!m) return null
  const r = readDate(s, ctx, { ahead: true })
  if (!r) return null
  const n = dayNo(r.day) - dayNo(today(ctx.now, ctx.zone))
  return result({ answer: dateText(r.day, ctx.locale), value: n, line: `${s} = ${dateText(r.day, ctx.locale)}`, rows: [[tx('Days from today'), shown(n, ctx.locale)]] })
}

// ---------- Times and time zones ----------
// The places people name, and the abbreviations they use (summer time is in the zone already).
export const ZONES = {
  pt: 'America/Los_Angeles', pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pacific: 'America/Los_Angeles', 'pacific time': 'America/Los_Angeles',
  mt: 'America/Denver', mst: 'America/Denver', mdt: 'America/Denver', mountain: 'America/Denver', 'mountain time': 'America/Denver',
  ct: 'America/Chicago', cst: 'America/Chicago', cdt: 'America/Chicago', central: 'America/Chicago', 'central time': 'America/Chicago',
  et: 'America/New_York', est: 'America/New_York', edt: 'America/New_York', eastern: 'America/New_York', 'eastern time': 'America/New_York',
  akt: 'America/Anchorage', akst: 'America/Anchorage', akdt: 'America/Anchorage', hst: 'Pacific/Honolulu', hawaii: 'Pacific/Honolulu',
  at: 'America/Halifax', ast: 'America/Halifax', adt: 'America/Halifax', nt: 'America/St_Johns', nst: 'America/St_Johns', ndt: 'America/St_Johns',
  utc: 'UTC', gmt: 'UTC', z: 'UTC', zulu: 'UTC', uk: 'Europe/London', bst: 'Europe/London', ireland: 'Europe/Dublin', wet: 'Europe/Lisbon', west: 'Europe/Lisbon', // private-ok: city and zone names every user's list has, not anyone's location
  cet: 'Europe/Paris', cest: 'Europe/Paris', 'central european time': 'Europe/Paris', eet: 'Europe/Athens', eest: 'Europe/Athens', msk: 'Europe/Moscow',
  ist: 'Asia/Kolkata', india: 'Asia/Kolkata', pkt: 'Asia/Karachi', npt: 'Asia/Kathmandu', ict: 'Asia/Bangkok', wib: 'Asia/Jakarta', sgt: 'Asia/Singapore', hkt: 'Asia/Hong_Kong',
  jst: 'Asia/Tokyo', japan: 'Asia/Tokyo', kst: 'Asia/Seoul', korea: 'Asia/Seoul', china: 'Asia/Shanghai', aest: 'Australia/Sydney', aedt: 'Australia/Sydney', acst: 'Australia/Adelaide', acdt: 'Australia/Adelaide', awst: 'Australia/Perth',
  nzst: 'Pacific/Auckland', nzdt: 'Pacific/Auckland', nzt: 'Pacific/Auckland', gst: 'Asia/Dubai', uae: 'Asia/Dubai', sast: 'Africa/Johannesburg', wat: 'Africa/Lagos', eat: 'Africa/Nairobi', cat: 'Africa/Maputo', brt: 'America/Sao_Paulo', art: 'America/Argentina/Buenos_Aires',
  'new york': 'America/New_York', nyc: 'America/New_York', ny: 'America/New_York', boston: 'America/New_York', miami: 'America/New_York', washington: 'America/New_York', dc: 'America/New_York', atlanta: 'America/New_York',
  'san francisco': 'America/Los_Angeles', sf: 'America/Los_Angeles', la: 'America/Los_Angeles', seattle: 'America/Los_Angeles', 'silicon valley': 'America/Los_Angeles', 'bay area': 'America/Los_Angeles', portland: 'America/Los_Angeles', 'san diego': 'America/Los_Angeles',
  austin: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago', 'mexico city': 'America/Mexico_City', 'sao paulo': 'America/Sao_Paulo', 'são paulo': 'America/Sao_Paulo', 'buenos aires': 'America/Argentina/Buenos_Aires',
  bangalore: 'Asia/Kolkata', bengaluru: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', mumbai: 'Asia/Kolkata', chennai: 'Asia/Kolkata', hyderabad: 'Asia/Kolkata', pune: 'Asia/Kolkata', gurgaon: 'Asia/Kolkata', noida: 'Asia/Kolkata',
  beijing: 'Asia/Shanghai', 'tel aviv': 'Asia/Jerusalem', 'abu dhabi': 'Asia/Dubai', 'kuala lumpur': 'Asia/Kuala_Lumpur', 'ho chi minh city': 'Asia/Ho_Chi_Minh', saigon: 'Asia/Ho_Chi_Minh', 'cape town': 'Africa/Johannesburg', 'washington dc': 'America/New_York',
  'los angeles': 'America/Los_Angeles', 'hong kong': 'Asia/Hong_Kong', kolkata: 'Asia/Kolkata', calcutta: 'Asia/Kolkata', kathmandu: 'Asia/Kathmandu', nepal: 'Asia/Kathmandu', yangon: 'Asia/Yangon', rangoon: 'Asia/Yangon', kyiv: 'Europe/Kiev', kiev: 'Europe/Kiev', 'ho chi minh': 'Asia/Ho_Chi_Minh', 'st louis': 'America/Chicago', osaka: 'Asia/Tokyo', wellington: 'Pacific/Auckland', 'gold coast': 'Australia/Brisbane',
}
let ALL = null
const allZones = () => {
  if (ALL) return ALL
  ALL = new Map()
  let list = []
  try { list = Intl.supportedValuesOf('timeZone') } catch { list = [] }
  for (const z of list) { const city = z.split('/').pop().replace(/_/g, ' ').toLowerCase(); if (!ALL.has(city)) ALL.set(city, z) }
  return ALL
}
// A place or an abbreviation as an IANA zone: { zone, name } or null. here: this device's.
export function zoneOf(w, ctx) {
  const s = norm(w).replace(/^(?:the )?/, '').replace(/ time$/, '').replace(/[.]/g, '').trim()
  if (!s) return null
  if (/^(here|local|my time|mine|me|this computer|this phone)$/.test(s)) return { zone: ctx.zone, name: tx('here') }
  let m = /^(?:utc|gmt)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/.exec(s)
  if (m) { const h = +m[2], mi = +(m[3] || 0); if (h > 14) return null; return { fixed: (m[1] === '-' ? -1 : 1) * (h * 60 + mi), name: s.toUpperCase() } }
  const z = ZONES[s] || allZones().get(s) || (s.includes('/') && [...allZones().values()].find((x) => x.toLowerCase() === s)) || null
  if (!z) return null
  return { zone: z, name: ZONES[s] && s.length <= 5 ? s.toUpperCase() : titleCase(s) }
}
const titleCase = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase())
// The wall clock in a zone at an instant: { y, m, d, h, mi, s }.
export function wall(ms, zone) {
  if (zone && typeof zone === 'object' && zone.fixed != null) { const t = new Date(ms + zone.fixed * 6e4); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() } }
  const z = typeof zone === 'object' ? zone?.zone : zone
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z || undefined, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second }
}
// Minutes ahead of UTC in a zone at an instant.
export function offset(ms, zone) {
  if (zone && typeof zone === 'object' && zone.fixed != null) return zone.fixed
  const w = wall(ms, zone)
  return Math.round((Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000) / 6e4)
}
// The instant a wall clock in a zone shows a time: { ms, gap (the clocks went forward past it), twice
// (they went back, and it came round twice: the first is taken) }.
export function instant(day, h, mi, zone) {
  const guess = Date.UTC(day.y, day.m - 1, day.d, h, mi)
  const o1 = offset(guess, zone)
  let ms = guess - o1 * 6e4
  const o2 = offset(ms, zone)
  if (o2 !== o1) ms = guess - o2 * 6e4
  const w = wall(ms, zone)
  const gap = w.h !== h || w.mi !== mi
  if (gap) ms = guess - Math.min(o1, o2) * 6e4
  // The same wall time an hour earlier or later, at the other offset: it comes round twice (the first is taken).
  const same = (t) => { const x = wall(t, zone); return x.h === h && x.mi === mi && x.d === day.d }
  const before = !gap && same(ms - 36e5), after = !gap && same(ms + 36e5)
  return { ms: before ? ms - 36e5 : ms, gap, twice: before || after }
}
// 12- or 24-hour, as the language has it.
const twelve = (locale) => { try { return /h1[12]/.test(new Intl.DateTimeFormat(locale || 'en-US', { hour: 'numeric' }).resolvedOptions().hourCycle || '') } catch { return true } }
export function clock(h, mi, locale, h12 = twelve(locale)) {
  const mm = String(mi).padStart(2, '0')
  if (!h12) return `${String(h).padStart(2, '0')}:${mm}`
  if (h === 12 && mi === 0) return tx('noon')
  if (h === 0 && mi === 0) return tx('midnight')
  return `${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`
}
const utcText = (min) => `UTC${min < 0 ? '−' : '+'}${Math.floor(Math.abs(min) / 60)}${Math.abs(min) % 60 ? `:${String(Math.abs(min) % 60).padStart(2, '0')}` : ''}`
// A time of day as typed: { h, mi } or null. 9am, 9:30 pm, 21:30, noon, 9.30am.
export function readTime(s) {
  s = norm(s).replace(/\./g, ':').replace(/\s+/g, ' ')
  if (/^(noon|midday|12 noon)$/.test(s)) return { h: 12, mi: 0 }
  if (/^midnight$/.test(s)) return { h: 0, mi: 0 }
  let m = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))? ?(am|pm|a|p|a m|p m)$/.exec(s)
  if (m) {
    let h = +m[1]
    const mi = +(m[2] || 0)
    if (h < 1 || h > 12 || mi > 59) return null
    if (/^p/.test(m[4])) h = (h % 12) + 12
    else h = h % 12
    return { h, mi }
  }
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (m) { const h = +m[1], mi = +m[2]; return h <= 23 && mi <= 59 ? { h, mi } : h === 24 && mi === 0 ? { h: 0, mi: 0 } : null }
  return null
}
const TIME_RE = '(noon|midday|midnight|\\d{1,2}(?:[:.]\\d{2})?(?::\\d{2})? ?(?:am|pm|a\\.m\\.|p\\.m\\.|a|p)|\\d{1,2}[:.]\\d{2})'
// "9am pt in london", "3:30 pm ist in pt", "now in tokyo", "time in tokyo", "noon et to cet on 15 mar"
export function readZones(line, ctx) {
  const s = norm(line).replace(/a\.m\./g, 'am').replace(/p\.m\./g, 'pm')
  const L = ctx.locale
  let m, at, from, to, on = null
  if ((m = /^(?:(?:what(?:'s| is) the )?(?:current )?time (?:is it )?(?:now )?(?:in|at)|now in|time now in) (.+)$/.exec(s)) || (m = /^(.+?) time(?: now)?$/.exec(s))) {
    to = zoneOf(m[1], ctx)
    if (!to) return null
    const w = wall(ctx.now, to)
    const off = offset(ctx.now, to)
    const here = offset(ctx.now, ctx.zone)
    const diff = (off - here) / 60
    return result({ answer: clock(w.h, w.mi, L), value: w.h + w.mi / 60, line: `Now in ${to.name}: ${clock(w.h, w.mi, L)}, ${dateText(w, L)}`,
      rows: [[tx('Date'), dateText(w, L)], [tx('Time zone'), `${to.zone || to.name} (${utcText(off)})`], [tx('From here'), diff === 0 ? tx('the same time') : `${diff > 0 ? '+' : '−'}${upTo(Math.abs(diff), 2, L)} h`]] })
  }
  m = new RegExp(`^(?:convert )?${TIME_RE}(?: (.+?))?(?: (?:on|for) (.+?))? (?:in|to|into|for|at) (.+?)(?: (?:on|for) (.+))?$`).exec(s)
  if (!m) {
    // 9am PT (no place to put it in: here)
    m = new RegExp(`^(?:convert )?${TIME_RE} (.+?)(?: (?:on|for) (.+))?$`).exec(s)
    if (!m) return null
    at = readTime(m[1]); from = zoneOf(m[2], ctx); to = { zone: ctx.zone, name: tx('here') }; on = m[3] || null
    if (!at || !from) return null
  } else {
    at = readTime(m[1])
    from = m[2] ? zoneOf(m[2], ctx) : { zone: ctx.zone, name: tx('here') }
    to = zoneOf(m[4], ctx)
    on = m[3] || m[5] || null
    if (!at || !from || !to) return null
  }
  // The day: the one given, else today where the time was said.
  const day = on ? readDate(on, ctx, { ahead: true })?.day : today(ctx.now, from.fixed != null ? from : from.zone)
  if (!day) return null
  const it = instant(day, at.h, at.mi, from.fixed != null ? from : from.zone)
  const there = wall(it.ms, to.fixed != null ? to : to.zone)
  const o1 = offset(it.ms, from.fixed != null ? from : from.zone), o2 = offset(it.ms, to.fixed != null ? to : to.zone)
  const dd = dayNo(there) - dayNo(day)
  const when = dd === 0 ? '' : dd === 1 ? ` ${tx('(next day)')}` : dd === -1 ? ` ${tx('(day before)')}` : ` (${dateText(there, L)})`
  const answer = `${clock(there.h, there.mi, L)}${to.name === 'here' ? '' : ` ${to.name}`}${when}`
  const fromText = `${clock(at.h, at.mi, L)} ${from.name}`
  return result({ answer, value: there.h + there.mi / 60, line: `${fromText} = ${answer}`,
    rows: [[from.name === 'here' ? tx('Here') : from.name, `${clock(at.h, at.mi, L)}, ${dateText(day, L)} (${utcText(o1)})`], [to.name === 'here' ? tx('Here') : to.name, `${clock(there.h, there.mi, L)}, ${dateText(there, L)} (${utcText(o2)})`],
      [tx('Difference'), o2 === o1 ? tx('the same time') : `${o2 > o1 ? '+' : '−'}${upTo(Math.abs(o2 - o1) / 60, 2, L)} h`],
      it.gap && [tx('Note'), `${clock(at.h, at.mi, L)} doesn't happen there that day: the clocks go forward.`], it.twice && [tx('Note'), `${clock(at.h, at.mi, L)} comes round twice there that day (the clocks go back): the first is shown.`]], copy: clock(there.h, there.mi, L) })
}
// ---------- Hours and minutes ----------
const hm = (min, locale) => { const sign = min < 0 ? '−' : ''; const a = Math.abs(Math.round(min)); const h = Math.floor(a / 60), m = a % 60; return `${sign}${h ? `${shown(h, locale)} h` : ''}${h && m ? ' ' : ''}${m || !h ? `${m} min` : ''}` }
const colon = (min) => { const sign = min < 0 ? '-' : ''; const a = Math.abs(Math.round(min)); return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}` }
// A length of time as typed: 1:45 (hours and minutes), 1:45:30, 3h 20m, 2 hours 15 minutes, 90 min, 1.5 h. In minutes.
export function readSpan(s) {
  s = norm(s)
  let m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (m) return +m[1] * 60 + +m[2] + (+(m[3] || 0)) / 60
  let total = 0, any = false
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?|d|days?)\b\s*(?:and\s*)?/gy
  let at = 0
  while (at < s.length) {
    re.lastIndex = at
    m = re.exec(s)
    if (!m) return null
    const n = +m[1]
    total += /^h/.test(m[2]) ? n * 60 : /^d/.test(m[2]) ? n * 1440 : /^s/.test(m[2]) ? n / 60 : n
    any = true
    at = re.lastIndex
  }
  return any ? total : null
}
// "9:15 to 17:45", "hours between 9am and 5:30pm", "9am-5pm minus 30 min"
export function readHours(line, ctx) {
  const s = norm(line).replace(/a\.m\./g, 'am').replace(/p\.m\./g, 'pm')
  const m = new RegExp(`^(?:hours?|time|duration)?\\s*(?:between|from)?\\s*${TIME_RE}\\s*(?:to|-|until|till|and)\\s*${TIME_RE}(?:\\s*(?:minus|less|-|with a|break)\\s*(.+?)(?: break)?)?$`).exec(s)
  if (!m) return null
  const a = readTime(m[1]), b = readTime(m[2])
  if (!a || !b) return null
  let min = b.h * 60 + b.mi - (a.h * 60 + a.mi)
  const overnight = min < 0
  if (overnight) min += 1440
  const brk = m[3] ? readSpan(m[3]) : 0
  if (m[3] && brk == null) return null
  min -= brk
  const L = ctx.locale
  return result({ answer: hm(min, L), value: min / 60, unit: 'h', line: `${clock(a.h, a.mi, L)} to ${clock(b.h, b.mi, L)}${brk ? ` less ${hm(brk, L)}` : ''} = ${hm(min, L)}`,
    rows: [[tx('In hours'), `${upTo(min / 60, 2, L)} h`], [tx('In minutes'), shown(min, L)], overnight && [tx('Note'), tx('Past midnight, into the next day.')]], copy: upTo(min / 60, 2, 'en-US') })
}
// "2:30 + 1:45", "3h 20m + 45m", "10:30pm + 3 hours", "1:45:30 - 0:50:15"
export function readTimeSum(line, ctx) {
  const s = norm(line).replace(/a\.m\./g, 'am').replace(/p\.m\./g, 'pm')
  const L = ctx.locale
  // A time of day and a length of time: when it'll be.
  let m = new RegExp(`^(now|${TIME_RE}) (\\+|-|plus|minus) (.+)$`).exec(s)
  if (m && (m[1] === 'now' || /am|pm|a$|p$|noon|midnight/.test(m[1]))) {
    const at = m[1] === 'now' ? (() => { const w = wall(ctx.now, ctx.zone); return { h: w.h, mi: w.mi } })() : readTime(m[1])
    const d = readSpan(m[4])
    if (!at || d == null) return null
    m = [m[0], m[1], m[3]]
    const total = at.h * 60 + at.mi + (/^(-|minus)$/.test(m[2]) ? -d : d)
    const days = Math.floor(total / 1440)
    const t = ((total % 1440) + 1440) % 1440
    const answer = `${clock(Math.floor(t / 60), Math.floor(t % 60), L)}${days === 1 ? ` ${tx('(next day)')}` : days > 1 ? ` (+${days} days)` : days === -1 ? ` ${tx('(day before)')}` : days < -1 ? ` (${days} days)` : ''}`
    return result({ answer, value: t / 60, line: `${m[1] === 'now' ? 'Now' : clock(at.h, at.mi, L)} ${/^(-|minus)$/.test(m[2]) ? '−' : '+'} ${hm(d, L)} = ${answer}`, rows: [] })
  }
  // Lengths of time added up.
  const parts = s.split(/\s*(\+|-(?=\s*\d))\s*/)
  if (parts.length < 3) return null
  let total = 0, sign = 1
  for (let i = 0; i < parts.length; i++) {
    if (i % 2) { sign = parts[i] === '-' ? -1 : 1; continue }
    const v = readSpan(parts[i])
    if (v == null) return null
    total += sign * v
  }
  if (!/[:hm]/.test(s)) return null
  return result({ answer: hm(total, L), value: total / 60, unit: 'h', line: `${s} = ${colon(total)}`, rows: [[tx('As h:mm'), colon(total)], [tx('In hours'), `${upTo(total / 60, 4, L)} h`], [tx('In minutes'), shown(total, L)]], copy: colon(total) })
}
// "time card 9-5, 9-5:30, 8:30am-5pm break 30m at $25/hr"
export function timeCard(days, { rate = null, cur = null, locale } = {}) {
  let total = 0
  const rows = []
  for (const [i, d] of days.entries()) {
    const a = readTime(d.in), b = readTime(d.out)
    if (!a || !b) return why(tx('Day {n}: say when it started and ended, like 9am and 5:30pm.'), { n: i + 1 })
    let min = b.h * 60 + b.mi - (a.h * 60 + a.mi)
    if (min < 0) min += 1440
    min -= d.break || 0
    if (min < 0) return why(tx('Day {n}: the break is longer than the day.'), { n: i + 1 })
    total += min
    rows.push([d.label || `Day ${i + 1}`, `${clock(a.h, a.mi, locale)}–${clock(b.h, b.mi, locale)}${d.break ? ` less ${hm(d.break, locale)}` : ''}: ${hm(min, locale)}`])
  }
  if (rate != null) rows.push([tx('Pay'), money((total / 60) * rate, cur, locale)])
  return result({ answer: hm(total, locale), value: total / 60, unit: 'h', line: `${days.length} days = ${hm(total, locale)} (${upTo(total / 60, 2, locale)} h)`, rows: [[tx('In hours'), `${upTo(total / 60, 2, locale)} h`], ...rows], copy: upTo(total / 60, 2, 'en-US') })
}
// A loose time for a time card: 9 (9am), 5 and 5:30 (pm, after a 9 o'clock start), 17:30, 8:30am.
const loose = (x, after = null) => {
  x = x.trim()
  if (/[ap]\.?m?\.?$|noon|midnight/.test(x)) return readTime(x) ? x : null
  const m = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(x)
  if (!m) return null
  let h = +m[1]
  if (after && h < 12 && h * 60 + +(m[2] || 0) <= after.h * 60 + after.mi) h += 12
  return `${h}:${m[2] || '00'}`
}
// The days of a time card as typed: "9-5, 9-5:30, 8:30am-5pm break 30m" (a start, an end, a break).
export function cardDays(text) {
  const days = []
  for (const part of String(text).split(/\s*[,;]\s*/).filter(Boolean)) {
    const d = /^(.+?)\s*(?:-|to|–)\s*(.+?)(?:\s+(?:break|less|minus|-)\s+(.+))?$/.exec(part)
    if (!d) return why(tx('Give each day as its start and end: 9am-5pm, 8:30-17:00 break 30m.'))
    const a = loose(d[1])
    const ta = a && readTime(a)
    const b = ta && loose(d[2], ta)
    days.push({ in: a || d[1], out: b || d[2], break: d[3] ? readSpan(d[3]) || 0 : 0 })
  }
  if (!days.length) return why(tx('Give each day as its start and end: 9am-5pm, 8:30-17:00 break 30m.'))
  return days
}
export function readTimeCard(line, ctx) {
  const s = norm(line)
  const m = /^(?:time ?card|timesheet|time sheet|hours worked)\s*:?\s*(.+?)(?:\s+(?:at|@)\s+(.+?)\s*(?:\/|per|an|a)\s*(?:h|hr|hour))?$/.exec(s)
  if (!m) return null
  const days = cardDays(m[1])
  if (days.why) return days
  const pay = m[2] ? (() => { const x = /([$€£₹¥])?\s*(\d+(?:\.\d+)?)/.exec(m[2]); return x ? { rate: +x[2], cur: { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', '¥': 'JPY' }[x[1]] || null } : {} })() : {}
  return timeCard(days, { ...pay, locale: ctx.locale })
}
// "1730 in 12 hour", "5:30 pm in 24 hour", "1730 hours", "military time 5:30pm"
export function readMilitary(line, ctx) {
  const s = norm(line).replace(/a\.m\./g, 'am').replace(/p\.m\./g, 'pm')
  let m = /^(?:military(?: time)?\s+)?(\d{2}):?(\d{2})(?: hours| hrs)?(?:\s+(?:in|to|as)\s+(?:12|twelve)[- ]?(?:hour|hr|h)(?: clock| time)?|\s+hours)?$/.exec(s)
  if (m && (/hours|12|twelve|military/.test(s))) {
    const h = +m[1], mi = +m[2]
    if (h > 24 || mi > 59) return why(tx('A 24-hour time goes from 0000 to 2359.'))
    const answer = clock(h % 24, mi, ctx.locale, true)
    return result({ answer, value: h + mi / 60, line: `${m[1]}${m[2]} = ${answer}`, rows: [[tx('Said'), `${m[1]}${m[2]} hours`]] })
  }
  m = new RegExp(`^(?:military(?: time)?(?: of| for)?\\s+)?${TIME_RE}(?:\\s+(?:in|to|as)\\s+(?:24|twenty[- ]four)[- ]?(?:hour|hr|h)(?: clock| time)?|\\s+in military(?: time)?)?$`).exec(s)
  if (m && /24|twenty|military/.test(s)) {
    const t = readTime(m[1])
    if (!t) return null
    const answer = `${String(t.h).padStart(2, '0')}:${String(t.mi).padStart(2, '0')}`
    return result({ answer, value: t.h + t.mi / 60, line: `${m[1]} = ${answer}`, rows: [[tx('Military'), `${String(t.h).padStart(2, '0')}${String(t.mi).padStart(2, '0')} hours`]] })
  }
  return null
}
