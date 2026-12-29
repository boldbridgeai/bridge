// Agents you closed, kept so you can find them and pick up where they left off. Closing a tab
// ends its terminal, but Claude Code and Codex keep the conversation on disk, so it can be
// resumed with its full history. Stored in <data>/archive.json, newest first.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { dataFile, ensureDir, DATA, writeFileAtomic } from './paths.js'
import { paneOfKey } from './scope.js'
import { undoable } from './undoonce.js'

const FILE = dataFile('archive.json')
const MAX = 400

function load() { try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(d) ? d : [] } catch { return [] } }
function save(list) { ensureDir(DATA); writeFileAtomic(FILE, JSON.stringify(list.slice(0, MAX), null, 2) + '\n', { mode: 0o600 }) }

export const all = () => load()
export const find = (id) => load().find((x) => x.id === id) || null

// An agent that's closing: { kind, sessionId, paneId, cwd, label, workspace, branch (its own, when it had one), preview }. One entry per
// session (closing it again moves it back to the top). Its pane is kept as oldPaneId, so what was
// typed in its message box (kept in the browser by pane) can follow it when it's resumed in a new
// one; paneId in the list is the pane it's running in now, if it is.
export function add(a) {
  if (!a?.sessionId || !a.kind) return null
  const list = load().filter((x) => x.sessionId !== a.sessionId)
  const item = {
    id: crypto.randomBytes(5).toString('hex'), kind: a.kind, sessionId: a.sessionId, cwd: a.cwd,
    label: String(a.label || '').slice(0, 120), workspace: String(a.workspace || '').slice(0, 120),
    ...(a.branch ? { branch: String(a.branch).slice(0, 200) } : {}),
    preview: String(a.preview || '').slice(0, 300), closedAt: new Date().toISOString(),
    oldPaneId: a.paneId ? String(a.paneId).slice(0, 120) : null,
  }
  save([item, ...list])
  return item
}

// Taken off the list by you: its conversation stays on disk, and History's latest threads leave it
// out from then on (hidden(), find.js), until it's resumed. Searching still finds it.
const GONE = dataFile('archive-removed.json')
const gone = () => { try { const d = JSON.parse(fs.readFileSync(GONE, 'utf8')); return Array.isArray(d) ? d : [] } catch { return [] } }
const saveGone = (list) => { ensureDir(DATA); writeFileAtomic(GONE, JSON.stringify(list.slice(0, MAX)) + '\n', { mode: 0o600 }) }
export const hidden = () => new Set(gone())
export function hide(sessionId) { saveGone([sessionId, ...gone().filter((x) => x !== sessionId)]) }

export function remove(id) {
  const n = load().findIndex((y) => y.id === id)
  const x = load()[n]
  if (!x) return { ok: true }
  hide(x.sessionId)
  save(load().filter((y) => y.id !== id))
  // (Resumed or closed again meanwhile, it's on the list as it is now.)
  return undoable({ ok: true }, () => {
    saveGone(gone().filter((y) => y !== x.sessionId))
    const now = load()
    if (!now.some((y) => y.sessionId === x.sessionId)) { now.splice(Math.min(n, now.length), 0, x); save(now) }
  })
}
// A bot's conversations, forgotten (frontdesk.js forgetRunsOf): only as they closed in the bot's own
// terminal. One you went on with in an agent of yours is yours. runs: [{ pane (its paneKey), sessionId }];
// ids: others of the bot's, by their own id here.
export function forget(runs, ids = []) {
  const list = load()
  const next = list.filter((x) => !ids.includes(x.id) && !runs.some((r) => r.sessionId && r.sessionId === x.sessionId && paneOfKey(r.pane) === x.oldPaneId))
  if (next.length !== list.length) save(next)
}
export function removeSession(sessionId) {
  const off = gone()
  if (off.includes(sessionId)) saveGone(off.filter((x) => x !== sessionId))
  const list = load()
  const next = list.filter((x) => x.sessionId !== sessionId)
  if (next.length !== list.length) save(next)
}
