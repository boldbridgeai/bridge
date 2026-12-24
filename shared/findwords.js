// The words of a search for a thread, and where they are in a text: every word, in any order,
// whatever the capitals or accents. One set of rules for the server (server/find.js), the app (⌘K,
// History, the phone's Agents: src/finder.js) and what an older Bridge AI on another computer sends.
//
// A person types what they remember ("the thread where we fixed the invoices bug last week"), so:
//   - words that say nothing of which thread it is ("the", "where", "thread") aren't looked for,
//     unless they're all there is;
//   - when it was ("last week", "yesterday") isn't looked for either: threads from then come first;
//   - an English ending is let go ("fixed" finds "fix", "invoices" finds "invoice").

const MARKS = /\p{M}+/gu
const ascii = (s) => !/[^\x00-\x7f]/.test(s) // eslint-disable-line no-control-regex
// As it's compared: no accents, small letters.
export const fold = (s) => (ascii(s) ? s.toLowerCase() : s.normalize('NFD').replace(MARKS, '').toLowerCase().replace(/ς/g, 'σ'))

const FILLER = new Set(('a an the and or of in on at to for from by with about into is are was were be been it its that this these those there which who what where when how '
  + 'i we you they he she me us my our your their do did does have has had thread threads agent agents chat chats conversation conversations one').split(' '))

const DAY = 86400000
const startOfDay = (t) => new Date(t).setHours(0, 0, 0, 0)
const daysBack = (t, n) => { const d = new Date(startOfDay(t)); d.setDate(d.getDate() - n); return d.getTime() }
// When it was, as said: [from, to) in ms.
const WHEN = [
  [/\btoday\b/, (now) => [startOfDay(now), now + DAY]],
  [/\byesterday\b/, (now) => [daysBack(now, 1), startOfDay(now)]],
  [/\bthis week\b/, (now) => [daysBack(now, (new Date(now).getDay() + 6) % 7), now + DAY]],
  [/\blast week\b/, (now) => { const mon = (new Date(now).getDay() + 6) % 7; return [daysBack(now, mon + 7), daysBack(now, mon)] }],
  [/\blast month\b/, (now) => { const d = new Date(now); return [new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), new Date(d.getFullYear(), d.getMonth(), 1).getTime()] }],
]

// A word without its English ending, when what's left is still a word to look for.
function stem(w) {
  if (!/^[a-z]+$/.test(w) || w.length < 5) return w
  const keep = (s) => (s.length >= 3 && /[aeiouy]/.test(s) ? s : w)
  if (w.endsWith('ing')) return keep(w.slice(0, -3))
  if (w.endsWith('ed') && !w.endsWith('eed')) return keep(w.slice(0, -2))
  if (/(?:x|ch|sh|ss)es$/.test(w)) return keep(w.slice(0, -2))
  if (w.endsWith('s') && !/(?:s|u|i)s$/.test(w)) return keep(w.slice(0, -1))
  return w
}

export const MAX_Q = 200
const MAX_WORDS = 10
// What's looked for: { q, words (as they're compared, at most 10), when: [from, to) or null }. No
// words: nothing to look for yet (one letter, or nothing).
export function parse(q, now = Date.now()) {
  const text = String(q || '').slice(0, MAX_Q).replace(/\s+/g, ' ').trim()
  let f = fold(text)
  const split = (s) => s.split(/[\s"“”„«»`]+/).map((w) => w.replace(/^[^\p{L}\p{N}#@./~_$+-]+|[^\p{L}\p{N}#+/_$]+$/gu, '')).filter((w) => /[\p{L}\p{N}]/u.test(w))
  let when = null
  for (const [re, span] of WHEN) {
    const rest = f.replace(re, ' ')
    // ("today" alone is a word like any other.)
    if (rest !== f && split(rest).some((w) => !FILLER.has(w))) { when = span(now); f = rest; break }
  }
  const all = split(f)
  const telling = all.filter((w) => !FILLER.has(w))
  const words = [...new Set((telling.length ? telling : all).map(stem))]
  // (A word inside another one is found with it.)
  const kept = words.filter((w) => !words.some((x) => x !== w && x.includes(w))).slice(0, MAX_WORDS)
  return { q: text, words: kept.join('').length >= 2 ? kept : [], when }
}

export const inWhen = (when, at) => !!when && at >= when[0] && at < when[1]
// Which of the words a folded text has.
export const has = (folded, words) => words.filter((w) => folded.includes(w))
export const hasAll = (text, words) => { const f = fold(String(text || '')); return words.every((w) => f.includes(w)) }

// Where the words are in a text as it's shown: [[start, length]], in order, none over another. The
// letters of a word after the part that matched are marked with it ("invoice" in "invoices").
export function marks(text, words) {
  const s = String(text || '')
  if (!words?.length || !s) return []
  let f = ''
  const at = [] // each folded letter's place in the text
  if (ascii(s)) f = s.toLowerCase()
  else for (let i = 0; i < s.length;) { const c = String.fromCodePoint(s.codePointAt(i)); const x = fold(c); for (let k = 0; k < x.length; k++) at.push(i); f += x; i += c.length }
  const place = (i) => (at.length ? (i < at.length ? at[i] : s.length) : i)
  const found = []
  for (const w of words) {
    for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) {
      let end = i + w.length
      for (let n = 0; n < 4 && /^[a-z]$/.test(f[end] || '') && /[a-z]$/.test(w); n++) end++
      if (/[a-z]/.test(f[end] || '')) end = i + w.length // (in the middle of a longer word: only what matched)
      found.push([place(i), place(end)])
    }
  }
  const out = []
  for (const [a, b] of found.sort((x, y) => x[0] - y[0] || y[1] - x[1])) {
    const last = out.at(-1)
    if (last && a < last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out.slice(0, 40).map(([a, b]) => [a, b - a])
}

// The sentence of a text that says the most of the words, cut to `max` around them: { text, marks,
// words (the ones in it) }, or null when none is there.
export function sentence(text, words, max = 220) {
  const s = String(text || '')
  const parts = s.split(/(?<=[.!?…])\s+|\n+/).filter((x) => x.trim())
  let best = null
  for (let i = 0; i < parts.length; i++) {
    const got = has(fold(parts[i]), words)
    if (got.length && (!best || got.length > best.got.length)) { best = { i, part: parts[i], got }; if (got.length === words.length) break }
  }
  if (!best) return null
  // The sentence before or after it too, where that one says the words this one hasn't.
  for (const j of best.got.length < words.length ? [best.i + 1, best.i - 1] : []) {
    if (!parts[j] || parts[j].length + best.part.length > max) continue
    const both = j > best.i ? `${best.part} ${parts[j]}` : `${parts[j]} ${best.part}`
    const got = has(fold(both), words)
    if (got.length > best.got.length) { best = { ...best, part: both, got }; break }
  }
  let flat = best.part.replace(/\s+/g, ' ').trim()
  const first = marks(flat, best.got)[0]?.[0] || 0
  if (flat.length > max) {
    let from = Math.max(0, first - Math.floor(max / 3))
    if (from > 0) { const sp = flat.indexOf(' ', from); if (sp > 0 && sp < first) from = sp + 1 }
    let to = Math.min(flat.length, from + max)
    if (to < flat.length) { const sp = flat.lastIndexOf(' ', to); if (sp > first + 20) to = sp }
    flat = `${from ? '…' : ''}${flat.slice(from, to)}${to < flat.length ? '…' : ''}`
  }
  const m = marks(flat, words)
  return { text: flat, marks: m, words: has(fold(flat), words) }
}
