// When a reminder is for, from the words that say it: "in 20 minutes", "in an hour", "at 3pm",
// "at 9:30", "at noon", "tomorrow", "tomorrow morning", "this evening", "tonight", "on Friday",
// "next Tuesday at 10". In this computer's time, English words only. Plain functions, for the server
// (server/remindme.js, from an ask) and the page (the ask panel says when, and offers times).
//
// whenOf(words, now): { at, rest }. at: a Date, or null when no time is said (a reminder with no time
// waits for you to give it one, or to tick it off). rest: what to be reminded of, without those words.
// A day with no time is at 9 in the morning (the morning, afternoon, evening or night, when said: 9,
// 2, 6 or 8); a time with no day is the next time it comes; a time said without am or pm is the next
// that comes of the two on the day it's for (on a day still to come, 7 to 11 is the morning and 1 to
// 6 the afternoon).
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90, couple: 2, few: 3 }
const HOURS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve'
const UNIT = { minute: 60e3, min: 60e3, hour: 3600e3, hr: 3600e3, day: 864e5, week: 7 * 864e5 }
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_RE = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?'
const dayIndex = (w) => DAYS.findIndex((d) => d.startsWith(w.toLowerCase().slice(0, 3)))
const PART = { morning: 9, afternoon: 14, evening: 18, night: 20, tonight: 20 }
const num = (w) => (/^\d+(\.\d+)?$/.test(w) ? Number(w) : NUM[String(w).toLowerCase()] ?? null)

export function whenOf(words, now = new Date()) {
  let s = ` ${String(words || '').replace(/\s+/g, ' ').trim()} `
  const cut = (m) => { s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length) }
  // In a while: "in 20 minutes", "in half an hour", "in an hour and a half", "in a couple of hours".
  let m = /\s(?:in|after)\s+(half an? hour|an? hour and a half|(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty(?:-five)?|fifty|sixty|ninety|a couple of|a few)\s+(minutes?|mins?|hours?|hrs?|days?|weeks?))(?=[\s,.!?])/i.exec(s)
  if (m) {
    cut(m)
    let ms
    if (/^half/i.test(m[1])) ms = 30 * 60e3
    else if (/and a half/i.test(m[1])) ms = 90 * 60e3
    else ms = (num(m[2].replace(/^a (couple|few)( of)?$/i, '$1')) || 1) * UNIT[m[3].toLowerCase().replace(/s$/, '')]
    return { at: new Date(+now + ms), rest: tidy(s) }
  }
  // The day: today, tonight, tomorrow, a day of the week; and a part of it.
  let day = null // days from today
  let part = null
  let named = false // a day said in words, so a time on it with no am or pm is read as a day ahead's
  m = /\s(tomorrow|today|tonight)(?:\s+(morning|afternoon|evening|night))?(?=[\s,.!?])/i.exec(s)
  if (m) {
    cut(m)
    const w = m[1].toLowerCase()
    day = w === 'tomorrow' ? 1 : 0
    part = w === 'tonight' ? 'tonight' : m[2]?.toLowerCase() || null
    named = day > 0
  }
  if (day === null) {
    m = new RegExp(`\\s(?:(on|next|this|by)\\s+)?(${DAY_RE})(?:\\s+(morning|afternoon|evening|night))?(?=[\\s,.!?])`, 'i').exec(s)
    if (m && dayIndex(m[2]) >= 0) {
      cut(m)
      // The next one to come ("Friday" said on a Friday is a week away).
      const n = (dayIndex(m[2]) - now.getDay() + 7) % 7
      day = n === 0 ? 7 : n
      part = m[3]?.toLowerCase() || null
      named = true
    }
  }
  if (day === null) {
    m = /\s(?:this|in the)\s+(morning|afternoon|evening)(?=[\s,.!?])/i.exec(s)
    if (m) { cut(m); day = 0; part = m[1].toLowerCase() }
  }
  // The time: "at 3pm", "at 9:30", "3 p.m.", "at noon", "at three thirty", "half past four".
  let h = null
  let min = 0
  let ampm = null
  m = /\s(?:at\s+)?(noon|midday|midnight)(?=[\s,.!?])/i.exec(s)
  if (m) { cut(m); h = /midnight/i.test(m[1]) ? 0 : 12; ampm = 'set' }
  if (h === null) {
    m = new RegExp(`\\s(?:at|by|around)\\s+(?:half past\\s+)?(\\d{1,2}|${HOURS})(?:[:.](\\d{2})|\\s+(thirty|fifteen|forty-five|o'clock))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?)?(?=[\\s,.!?]|$)`, 'i').exec(s)
      || new RegExp(`\\s(?:half past\\s+)?(\\d{1,2}|${HOURS})(?:[:.](\\d{2}))?()\\s*(am|pm|a\\.m\\.?|p\\.m\\.?)(?=[\\s,.!?]|$)`, 'i').exec(s)
      || /\s()(\d{1,2}):(\d{2})()(?=[\s,.!?]|$)/.exec(s)
    if (m) {
      const hh = m[1] === '' ? Number(m[2]) : num(m[1])
      const mm = m[1] === '' ? Number(m[3]) : m[2] ? Number(m[2]) : m[3] ? (/thirty/i.test(m[3]) ? 30 : /fifteen/i.test(m[3]) ? 15 : /forty/i.test(m[3]) ? 45 : 0) : /half past/i.test(m[0]) ? 30 : 0
      const ap = m[1] === '' ? null : m[4]
      if (hh != null && hh <= 23 && mm <= 59) {
        cut(m)
        h = hh
        min = mm
        if (ap) { ampm = 'set'; const pm = /^p/i.test(ap); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12 }
        else if (h > 12 || h === 0) ampm = 'set'
      }
    }
  }
  if (day === null && h === null) return { at: null, rest: tidy(s) }
  const at = new Date(now)
  at.setSeconds(0, 0)
  if (day) at.setDate(at.getDate() + day)
  if (h === null) {
    at.setHours(PART[part] ?? 9, 0)
    // Today's part of the day already gone ("tonight", said at eleven): in an hour.
    if (at <= now) return { at: new Date(+now + 3600e3), rest: tidy(s) }
    return { at, rest: tidy(s) }
  }
  if (ampm !== 'set') {
    // No am or pm: the part of the day says; on a day ahead, 7 to 11 is the morning and 1 to 6 the
    // afternoon; today, the next that comes of the two.
    if (part) { if (PART[part] >= 12 && h < 12) h += 12 }
    else if (named) { if (h >= 1 && h <= 6) h += 12 }
    else {
      at.setHours(h, min)
      if (at <= now && h < 12) { at.setHours(h + 12, min); if (at > now) return { at, rest: tidy(s) } }
    }
  }
  at.setHours(h, min)
  // A time with no day that's gone today: tomorrow's.
  if (at <= now && day === null) at.setDate(at.getDate() + 1)
  return { at, rest: tidy(s) }
}

// What's left once the time is out of it: no dangling "at" or "on", no "to" in front, no comma or
// full stop at either end.
function tidy(s) {
  return s.replace(/\s+/g, ' ').replace(/\s+(at|on|by|in|for)\s*(?=[,.!?]|$)/gi, '').trim()
    .replace(/^(?:to|that|about|for)\s+/i, '').replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '').replace(/\s+([,.!?])/g, '$1').replace(/[.!]+$/, '').trim()
}

// When, said back: "in 20 minutes", "today at 3:00 PM", "tomorrow at 9:00 AM", "Friday at 10:00 AM",
// "on 12 Dec at 9:00 AM". locale: the language its times and days are written in (the page's).
// say(phrase, values): each phrase in the page's language (src/ask/when.js passes the app's t(),
// with these phrases listed for the packs); English as written here when not given.
export const WHEN_PHRASES = ['in a minute', 'in {n} minutes', 'today at {time}', 'tomorrow at {time}', '{day} at {time}', 'on {date} at {time}']
const english = (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m))
export function sayWhen(at, now = new Date(), locale = undefined, say = english) {
  const d = at instanceof Date ? at : new Date(at)
  if (!Number.isFinite(+d)) return ''
  const mins = Math.round((d - now) / 60e3)
  if (mins > 0 && mins < 60) return mins === 1 ? say('in a minute', {}) : say('in {n} minutes', { n: mins })
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
  if (days === 0) return say('today at {time}', { time })
  if (days === 1) return say('tomorrow at {time}', { time })
  if (days > 1 && days < 7) return say('{day} at {time}', { day: d.toLocaleDateString(locale, { weekday: 'long' }), time })
  return say('on {date} at {time}', { date: d.toLocaleDateString(locale, { day: 'numeric', month: 'short' }), time })
}
