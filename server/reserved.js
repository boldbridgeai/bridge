// Names every JavaScript object has already. JSON can hold one as a field ("__proto__"), and merged
// into something that lives on (the settings in memory, a bot, a connection) it would become what that
// falls back on: everything it doesn't say itself would be read from what was sent, past every check
// that looked at what it says. So a request that holds one is refused (index.js), settings that do
// aren't saved (settings.js), and one in a file is left out as the file's read.
export const RESERVED = ['__proto__', 'constructor', 'prototype']
// The first of those names in it, however deep, or null.
export function reservedIn(x, names = RESERVED) {
  const todo = [x]
  while (todo.length) {
    const at = todo.pop()
    if (!at || typeof at !== 'object') continue
    if (!Array.isArray(at)) { const k = Object.keys(at).find((n) => names.includes(n)); if (k) return k }
    for (const v of Object.values(at)) if (v && typeof v === 'object') todo.push(v)
  }
  return null
}
// JSON read without them.
export const parseWithout = (text) => JSON.parse(text, (k, v) => (RESERVED.includes(k) ? undefined : v))
// Every field of one put into another that lives on, but those.
export function takeAll(into, from) {
  for (const k of Object.keys(from || {})) if (!RESERVED.includes(k)) into[k] = from[k]
  return into
}
