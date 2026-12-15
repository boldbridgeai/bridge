// Meetings that look like one series (a workshop over three days, a weekly sync): the same calendar
// series, or the same name once what tells them apart is taken off its end ("Design workshop – day 2",
// "Weekly sync 3", "Planning (2/3)", "Retro 2026-12-08"). The page offers to put them in a folder of
// that name (meetings/bulk.jsx), and an export is named after it (server/meetexport.js). Nothing is
// guessed from names that only start alike ("Design review" and "Design workshop" aren't one series).

// What's taken off a name's end, again and again: a number or a count (2, #2, 2/3, (2 of 3), II,
// two, second), a word for the part before one (day 2, part 3, session 1, week 4, wk 2, ep. 5), a
// date (2026-12-08, 8/12, 8.12.26, 8 Dec), a weekday, and the dashes, colons and brackets before them.
// (Each only as a word of its own: "Q3", "Taxi" and "Salmon" keep their ends.)
const W = '(?<=^|[\\s\\-–—:|,·•(\\[#])'
const COUNT = '(?:\\d+(?:\\s*(?:/|of)\\s*\\d+)?|[ivx]{1,5}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|final|last)'
const LABEL = '(?:day|part|pt\\.?|session|week|wk\\.?|no\\.?|number|episode|ep\\.?|round|module|lesson|class|sprint|block|#)'
const MONTHS = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?'
const TAILS = [
  new RegExp(`[\\s\\-–—:|,·•]*[(\\[]?\\s*(?:(?<=[\\s\\-–—:|,·•(\\[])${LABEL}\\s*)?${W}${COUNT}\\s*[)\\]]?\\s*$`, 'iu'),
  new RegExp(`[\\s\\-–—:|,·•]*[(\\[]?\\s*${W}(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{2,4})?|\\d{1,2}\\s+${MONTHS}(?:\\s+\\d{4})?|${MONTHS}\\s+\\d{1,2}(?:,?\\s+\\d{4})?)\\s*[)\\]]?\\s*$`, 'iu'),
  new RegExp(`[\\s\\-–—:|,·•]*[(\\[]?\\s*${W}(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\\.?\\s*[)\\]]?\\s*$`, 'iu'),
  new RegExp(`[\\s\\-–—:|,·•]+${LABEL}\\s*$`, 'iu'),
]
const squash = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim()

// A name without what tells it apart from the others in its series: "Design workshop – day 2" ->
// "Design workshop".
export function stemOf(title) {
  let s = squash(title)
  for (let i = 0; i < 6; i++) {
    const was = s
    for (const re of TAILS) s = s.replace(re, '')
    s = s.replace(/[\s\-–—:|,·•([]+$/u, '').trim()
    if (!s) return was
    if (s === was) break
  }
  return s
}
const letters = (s) => (String(s).match(/\p{L}/gu) || []).length

// The name a few meetings share, when they look like one series: { name, by: 'series' | 'title' },
// else null. by series: the same calendar series (its id), named after its event's name; by title:
// the same name once its end is taken off (case aside), three letters at least.
export function seriesOf(meetings) {
  const ms = (meetings || []).filter(Boolean)
  if (ms.length < 2) return null
  const series = ms.map((m) => m.event?.series || null)
  if (series[0] && series.every((x) => x === series[0])) {
    const name = stemOf(ms[0].event?.title || ms[0].title) || squash(ms[0].event?.title || ms[0].title)
    if (letters(name) >= 3) return { name: name.slice(0, 60), by: 'series' }
  }
  const stems = ms.map((m) => stemOf(m.title))
  const first = stems[0]
  if (letters(first) >= 3 && stems.every((x) => x.toLowerCase() === first.toLowerCase())) return { name: first.slice(0, 60), by: 'title' }
  return null
}
