// A list sent again and again as it changes (a chat's messages, pushed on every write the agent
// makes; a terminal's lines, read again after each key): what changed since the last time, so only
// that goes, which over a phone's slow link is the difference between a line and all of it each time.
//   diff(was, now): was and now are lists of strings (a chat's items as JSON, a screen's lines); null
//   when nothing changed, else { d, k, add }: now is was from d on, k of them, then add
//   apply(was, { d, k, add }): now
// Whatever matches is checked item by item, so it's right whichever way the list changed: the oldest
// fallen off its front (the 3 MB a chat is read from moved on, a terminal's lines scrolled up), one
// changed in place, ones added. Where now begins in was is looked for among the first few places its
// first item is (a terminal has many lines alike), keeping the one that matches longest.
export function diff(was, now) {
  let d = 0
  let k = match(was, now, 0)
  if (now.length && was.length && k < now.length) {
    for (let i = was.indexOf(now[0], 1), n = 0; i >= 0 && n < 64; i = was.indexOf(now[0], i + 1), n++) {
      const m = match(was, now, i)
      if (m > k) { d = i; k = m }
    }
  }
  if (d === 0 && k === now.length && k === was.length) return null
  return { d, k, add: now.slice(k) }
}
const match = (was, now, d) => { let k = 0; while (k < now.length && d + k < was.length && now[k] === was[d + k]) k++; return k }

export const apply = (was, { d, k, add }) => [...was.slice(d, d + k), ...add]
