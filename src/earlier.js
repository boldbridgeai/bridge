// Which agents a list shows and which go under Earlier (server/settled.js says which are settled or
// snoozed; settled.jsx draws it).
export const tucked = (a) => !!(a?.settled || a?.snoozed)
// When something last happened on it (another computer's from before this says it as doing.at).
export const activityOf = (a) => a?.activity || a?.doing?.at || null

// What's shown and what's under Earlier: those last touched first, snoozed ones by when they're back.
// A line to open takes as much room as an agent, so in a list where only one or two went there by
// themselves they stay in sight, at the end. (What you put there yourself is folded, however few.)
const WORTH = 3
export function split(list, of = (x) => x) {
  const shown = [], auto = [], earlier = []
  for (const x of list) { const a = of(x); (!tucked(a) ? shown : a.settled && a.settled.by !== 'you' ? auto : earlier).push(x) }
  if (auto.length < WORTH && !earlier.length) shown.push(...auto)
  else earlier.push(...auto)
  const key = (x) => { const a = of(x); return a.snoozed ? Date.parse(a.snoozed.until) : -Date.parse(activityOf(a) || 0) }
  earlier.sort((x, y) => !!of(y).snoozed - !!of(x).snoozed || key(x) - key(y))
  return { shown, earlier }
}
