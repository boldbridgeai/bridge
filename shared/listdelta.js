// A list sent again and again as it changes (a chat's messages, pushed on every write the agent
// makes): what changed since the last time, so only that goes, which over a phone's slow link is
// the difference between a line and the whole conversation each time.
//   diff(was, now): was and now are lists of strings (each item as JSON); null when nothing changed,
//   else { d, k, add }: now is was from d on, k of them, then add (the items, as JSON)
//   apply(was, { d, k, add }): now, from the items as they were (parsed)
// Whatever matches is checked item by item, so it's right whichever way the list changed: the oldest
// fallen off its front (the 3 MB a chat is read from moved on), one changed in place, ones added.
export function diff(was, now) {
  let d = 0
  if (now.length && was.length && now[0] !== was[0]) { d = was.indexOf(now[0]); if (d < 0) d = was.length }
  let k = 0
  while (k < now.length && d + k < was.length && now[k] === was[d + k]) k++
  if (d === 0 && k === now.length && k === was.length) return null
  return { d, k, add: now.slice(k) }
}

export const apply = (was, { d, k, add }) => [...was.slice(d, d + k), ...add]
