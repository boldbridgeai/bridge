// Open Models' list, as one: what's on it, in what order, and what the filters leave (OpenModels.jsx).
// Pure, so test/suites/open-models.mjs asks it too.

// This computer's models and those that need more (GET /api/llm: models, hidden) and the catalogue's
// (GET /api/llm/catalog), a model once: the catalogue's own row goes when it, or another file of the
// same package, is here already. One from Hugging Face stays one Bridge AI hasn't tried, here or not.
export function together(s, others = []) {
  const mine = [...(s?.models || []), ...(s?.hidden || [])].map((m) => (m.custom ? { ...m, untried: true } : m))
  const ids = new Set(mine.map((m) => m.id))
  const repos = new Set(mine.filter((m) => m.custom).map((m) => m.repo))
  return [...mine, ...others.filter((m) => !ids.has(m.id) && !repos.has(m.repo))]
}
export const isMine = (m) => !!(m.have || m.downloading || m.paused || m.custom)
export const runs = (m) => m.level === 'good' || m.level === 'tight'

// ---------- Best first ----------
// Here already; the one recommended; then by how it runs here: well, tight, slowly; then what needs
// more, the least of it first.
const group = (m, mine) => (mine.has(m.id) ? (m.using ? 0 : 1) : m.recommended ? 2 : !runs(m) ? 7 : m.slow ? (m.level === 'good' ? 5 : 6) : m.level === 'good' ? 3 : 4)
const day = (m) => { const at = Date.parse(m.out || ''); return Number.isFinite(at) ? at : 0 }
// Of those that run alike: twice the size is worth a year's age, and one Bridge AI has tried, a year.
// (Its size: between all of it and the part at work for each word, for one made of experts.)
const size = (m) => Math.sqrt((m.billions || 1) * (m.active || m.billions || 1))
const worth = (m) => Math.log2(Math.max(0.5, size(m))) + day(m) / (365 * 86400e3) + (m.untried ? 0 : 1)
const speed = (m) => (m.words ? (m.words.low + m.words.high) / 2 : -1)
const byName = (a, b) => String(a.label).localeCompare(String(b.label), 'en', { numeric: true })
const SORTS = {
  best: (mine) => (a, b) => group(a, mine) - group(b, mine) || (!runs(a) && (a.least || 1e4) - (b.least || 1e4)) || worth(b) - worth(a),
  small: () => (a, b) => a.mb - b.mb,
  fast: () => (a, b) => speed(b) - speed(a),
  new: () => (a, b) => day(b) - day(a),
}
export const SORT_KEYS = Object.keys(SORTS)
// mine: the ids that go on top whatever the sort, which the page keeps as they were when it opened, so
// a row doesn't jump from under you as you press Download.
export function sorted(list, by = 'best', mine = new Set(list.filter(isMine).map((m) => m.id))) {
  const then = (SORTS[by] || SORTS.best)(mine)
  return [...list].sort((a, b) => mine.has(b.id) - mine.has(a.id) || then(a, b) || byName(a, b))
}

// ---------- The filters ----------
const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
// Every word of q in its name, its makers' or its packager's: "qwen 3" finds Qwen3, "gptoss" GPT-OSS.
export function matches(m, q) {
  const words = String(q || '').split(/[\s/]+/).map(plain).filter(Boolean)
  if (!words.length) return true
  const all = plain([m.label, m.by, m.packager, m.repo, m.from].filter(Boolean).join(' '))
  return words.every((w) => all.includes(w))
}
export const isGoodAt = (m, code) => !code || (code === 'agents' ? !!m.agents?.length : (m.good || []).includes(code))
// { rows: what to show, of: how many the search and Good At leave, fit: how many of those run here }.
// One that's downloaded shows whether it runs here or not: it's yours, and takes up room.
export function filtered(list, { q = '', good = '', here = true } = {}) {
  const left = list.filter((m) => matches(m, q) && isGoodAt(m, good))
  return { rows: here ? left.filter((m) => runs(m) || isMine(m)) : left, of: left.length, fit: left.filter(runs).length }
}
