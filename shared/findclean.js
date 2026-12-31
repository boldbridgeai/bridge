// What another of your computers says it found (GET /api/find there, or an older one's /api/search and
// /api/archive), before this one shows or acts on any of it: only the fields that are used, each of its
// type and length, ids of the shape Bridge AI gives them. Anything else is left out. Used by the app
// for every computer's answer (src/finder.js), its own too.

// A conversation's id, as an agent's command line is given it: never one it would take for an option.
export const SESSION_ID = /^[A-Za-z0-9][\w-]{7,63}$/
export const PANE_ID = /^[A-Za-z0-9][\w:.@+-]{0,119}$/
export const ARCHIVE_ID = /^[0-9a-f]{10}$/
const KIND = /^[a-z][\w-]{0,39}$/i
export const MAX_ROWS = 100
export const MAX_MARKS = 40

// Signs that aren't words (a new line, a terminal's codes, ones that turn the reading order round): a
// space each, so what's marked stays where it is.
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g // eslint-disable-line no-control-regex
export const cleanText = (v, max) => (typeof v === 'string' ? v.slice(0, max).replace(UNSEEN, ' ') || null : null)
const id = (v, re) => (typeof v === 'string' && re.test(v) ? v : null)
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0)
const time = (v) => { const t = typeof v === 'string' ? Date.parse(v) : v; return typeof t === 'number' && t > 0 && Number.isFinite(t) ? Math.min(Math.round(t), Date.now()) : null }
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : [])

export function cleanMarks(v, text) {
  const out = []
  let at = 0
  for (const m of list(v, MAX_MARKS)) {
    const [a, n] = Array.isArray(m) ? m : []
    if (!Number.isInteger(a) || !Number.isInteger(n) || a < at || n < 1 || a + n > text.length) continue
    out.push([a, n]); at = a + n
  }
  return out
}
function cleanSaid(v) {
  const text = cleanText(v?.text, 600) || ''
  return { role: v?.role === 'user' ? 'user' : 'assistant', ts: time(v?.ts), text, marks: cleanMarks(v?.marks, text) }
}
function cleanWhy(v) {
  if (!v || !['name', 'place', 'first', 'said'].includes(v.where)) return null
  return { where: v.where, ...cleanSaid(v), ...(v.more && typeof v.more === 'object' ? { more: cleanSaid(v.more) } : {}) }
}
export function cleanRow(r) {
  if (!r || typeof r !== 'object') return null
  const kind = id(r.kind, KIND), sessionId = id(r.sessionId, SESSION_ID), paneId = id(r.paneId, PANE_ID)
  if (!kind || !(sessionId || paneId)) return null
  return {
    kind, kindLabel: cleanText(r.kindLabel, 60), sessionId, paneId, oldPaneId: id(r.oldPaneId, PANE_ID), archiveId: id(r.archiveId, ARCHIVE_ID),
    state: ['open', 'closed', 'settled'].includes(r.state) ? r.state : paneId ? 'open' : 'closed', status: cleanText(r.status, 20), chief: r.chief === true,
    name: cleanText(r.name, 160), named: r.named === true, first: cleanText(r.first, 300), workspace: cleanText(r.workspace, 120), project: cleanText(r.project, 200), branch: cleanText(r.branch, 200),
    cwd: cleanText(r.cwd, 4096), fullCwd: cleanText(r.fullCwd, 4096), last: time(r.last), closedAt: cleanText(r.closedAt, 40), said: cleanText(r.said, 300), why: cleanWhy(r.why),
    ...(r.never === true ? { never: true } : {}), ...(['kind', 'folder'].includes(r.cant) ? { cant: r.cant } : {}), ...(count(r.notSent) ? { notSent: count(r.notSent) } : {}),
  }
}
const CODES = ['time', 'unread', 'cut', 'namesOnly', 'agyOnly', 'stopped', 'older', 'olderRecent']
const cleanPartial = (p) => (p && CODES.includes(p.code) ? { code: p.code, n: count(p.n), looked: count(p.looked), of: count(p.of), kinds: list(p.kinds, 12).map((k) => cleanText(k, 40)).filter(Boolean), ...(p.all === true ? { all: true } : {}) } : null)
// { results, partial, total }
export function cleanAnswer(d) {
  const results = list(d?.results, MAX_ROWS).map(cleanRow).filter(Boolean)
  return { results, partial: list(d?.partial, 12).map(cleanPartial).filter(Boolean), total: Math.max(results.length, count(d?.total)) }
}
