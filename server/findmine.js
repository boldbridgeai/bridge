// ⌘K's Meetings, To-dos and Dictations (src/mine.js; GET /api/find/mine): what you've made on this
// computer, by its name first, then by what was said or written in it. Every word typed, in any
// order, as threads are found (shared/findwords.js). Read from the same lists their own pages show
// (archived meetings left out, dictations only as long as they're kept), so nothing is found here
// that isn't there. Looked through a moment at a time, so a search never holds up anything else, and
// left where it is once the page has asked for something else (signal).
import { parse, fold, hasAll } from '../shared/findwords.js'

const TURN = 12 // ms at work before anything else waiting gets its turn
const clip = (s, n = 160) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1).trimEnd()}…` : x }

// meetings: { list, hitIn } (meetings.js); todos: { mine } (todos.js); dictations: { all } (dictations.js).
export function make({ meetings, todos, dictations }) {
  return async function findMine(q, { limit = 5, signal } = {}) {
    const { q: asked, words } = parse(q)
    const n = Math.max(1, Math.min(20, Number(limit) || 5))
    const out = { q: asked, words, meetings: [], todos: [], dictations: [], failed: [] }
    if (!words.length) return out
    let from = performance.now()
    const turn = async () => {
      if (performance.now() - from > TURN) { await new Promise((r) => setImmediate(r)); from = performance.now() }
      signal?.throwIfAborted()
    }
    // One of the three that can't be read is said, and the others are found all the same.
    const part = async (name, fn) => { try { out[name] = await fn() } catch (e) { signal?.throwIfAborted(); out.failed.push({ what: name, why: e.message }) } }
    await part('meetings', async () => {
      const list = meetings.list().filter((m) => !m.archived)
      const row = (m, hit) => ({ id: m.id, title: m.title, startedAt: m.startedAt, ...hit })
      const named = list.filter((m) => hasAll(m.title, words))
      const found = named.slice(0, n).map((m) => row(m, { where: 'title' }))
      const has = new Set(named)
      let said = 0
      for (const m of list) {
        if (said >= n) break
        if (has.has(m)) continue
        await turn()
        const hit = meetings.hitIn(m, words, fold)
        if (hit && hit.where !== 'title') { found.push(row(m, hit)); said++ }
      }
      return found
    })
    await turn()
    // Yours, open ones first, as the To-dos tab has them.
    await part('todos', async () => todos.mine().filter((x) => hasAll(x.text, words)).sort((a, b) => a.done - b.done).slice(0, n)
      .map((x) => ({ key: x.key, text: clip(x.text), done: x.done, meeting: x.meeting })))
    await turn()
    await part('dictations', async () => {
      const found = []
      for (const r of (await dictations.all()).reverse()) {
        if (found.length >= n) break
        await turn()
        if (hasAll(`${r.text}\n${r.raw || ''}`, words)) found.push({ id: r.id, at: r.at, text: r.text, app: r.app?.name || null, agent: r.agent?.name || null })
      }
      return found.map((r) => ({ ...r, text: near(r.text, words) }))
    })
    return out
  }
}
// The words around the first of them found in a long text, about 160 letters.
function near(text, words) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (s.length <= 160) return s
  const f = fold(s)
  const at = Math.min(...words.map((w) => f.indexOf(w)).filter((i) => i >= 0), s.length)
  if (at < 120 || at === s.length) return clip(s)
  const sp = s.indexOf(' ', at - 40)
  return `…${clip(s.slice(sp >= 0 && sp < at ? sp + 1 : at))}`
}
