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

// (t: how many of was's last items follow add, from diffObj's lists; none from the others.)
export const apply = (was, { d, k, add, t = 0 }) => [...was.slice(d, d + k), ...add, ...(t > 0 ? was.slice(-t) : [])]

// An object sent again and again as it changes (the fleet: your agents, tabs and spaces, pushed on
// each change to any of them): only the fields that changed, and of a field that's a list, what
// changed in it, so one agent going from working to done is that agent, not every one of them.
//   seen(obj): what diffObj compares with (each field as JSON; a list's items each as JSON, and
//   what tells them apart when each has one of its own: KEYS)
//   diffObj(was, now, at = seen(now)): was from seen(); null when nothing changed, else { s, l, x }:
//   s the fields set anew, x the fields gone, and l a list's change by its field: by its items' own
//   ids, { by, u, o }: u the items new or changed, o the ids in their order when that changed (the
//   agents move in the list as their state does); else { d: 0, k, add, t }: its first k items as
//   they were, then add, the items themselves, then its last t as they were
//   applyObj(was, c): now, from the object was (not seen()'s)
const KEYS = ['paneId', 'tabId', 'id']
const idOf = (x, by) => (x && typeof x === 'object' && (typeof x[by] === 'string' || typeof x[by] === 'number') ? x[by] : undefined)
const keyOf = (list) => KEYS.find((by) => list.length > 0 && list.every((x) => idOf(x, by) !== undefined) && new Set(list.map((x) => x[by])).size === list.length) || null
export function seen(obj) {
  const out = {}
  for (const [key, v] of Object.entries(obj || {})) {
    if (v === undefined) continue // (not sent as JSON, so a field that isn't there)
    if (!Array.isArray(v)) { out[key] = JSON.stringify(v); continue }
    const by = keyOf(v)
    out[key] = { items: v.map((x) => JSON.stringify(x)), by, ids: by ? v.map((x) => x[by]) : null }
  }
  return out
}
export function diffObj(was, now, at = seen(now)) {
  const s = {}, l = {}, x = []
  for (const [key, v] of Object.entries(at)) {
    const w = was[key]
    if (typeof v !== 'object' || typeof w !== 'object' || !w) { if (v !== w) s[key] = now[key]; continue }
    if (v.by && v.by === w.by) {
      const had = new Map(w.ids.map((id, i) => [id, w.items[i]]))
      const u = []
      v.ids.forEach((id, i) => { if (had.get(id) !== v.items[i]) u.push(now[key][i]) })
      const moved = v.ids.length !== w.ids.length || v.ids.some((id, i) => id !== w.ids[i])
      if (u.length || moved) l[key] = { by: v.by, u, ...(moved ? { o: v.ids } : {}) }
      continue
    }
    const k = match(w.items, v.items, 0)
    if (k === v.items.length && k === w.items.length) continue
    let t = 0
    while (t < v.items.length - k && t < w.items.length - k && v.items[v.items.length - 1 - t] === w.items[w.items.length - 1 - t]) t++
    l[key] = { d: 0, k, add: now[key].slice(k, now[key].length - t), t }
  }
  for (const key of Object.keys(was)) if (!(key in at)) x.push(key)
  return Object.keys(s).length || Object.keys(l).length || x.length ? { s, l, x } : null
}
export function applyObj(was, { s = {}, l = {}, x = [] }) {
  const out = { ...was, ...s }
  for (const [key, c] of Object.entries(l)) {
    const list = Array.isArray(was[key]) ? was[key] : []
    if (!c.by) { out[key] = apply(list, c); continue }
    const m = new Map(list.map((it) => [idOf(it, c.by), it]))
    for (const it of c.u || []) m.set(idOf(it, c.by), it)
    out[key] = (c.o || list.map((it) => idOf(it, c.by))).map((id) => m.get(id)).filter((it) => it !== undefined)
  }
  for (const key of x) delete out[key]
  return out
}
