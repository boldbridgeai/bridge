// Which space a folder, or an agent's pane, was last in, once it's closed: so AI Assist about its files
// (a document opened from an agent since restarted), and the nightly tidy of a project that isn't open
// that night, still go by that space's account (index.js tiedTo, projectOwn). Paths, ids and names of
// spaces only, no accounts: those are the space's, looked up when asked.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { DATA, dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { paneKey } from './scope.js'

const FILE = dataFile('space-memory.json')
const MAX = 500
let kept = null // { dirs: { [key]: { spaces: [{ id, label }], open } }, panes: { [key]: { id, label } } }, last closed last
let sign = null
const real = new Map()
const realOf = (d) => { if (!real.has(d)) { if (real.size > 2000) real.clear(); try { real.set(d, fs.realpathSync(d)) } catch { return path.resolve(d) } } return real.get(d) }
function load() {
  if (kept) return kept
  let d = null
  try { d = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { /* none yet */ }
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {})
  kept = { dirs: obj(d?.dirs), panes: obj(d?.panes) }
  return kept
}
const newest = (o) => Object.fromEntries(Object.entries(o).slice(-MAX))
function save() {
  kept = { dirs: newest(kept.dirs), panes: newest(kept.panes) }
  // (Never in the way of what's being looked at: remembered again at the next change.)
  try { ensureDir(DATA); writeFileAtomic(FILE, JSON.stringify(kept) + '\n', { mode: 0o600 }) } catch (e) { console.log(`Spaces' folders couldn't be kept (${e.code || 'no code'})`) }
}

// The spaces as they are now. repoOf(cwd): the repository of an agent's own branch, or null.
export function see(f, repoOf = () => null) {
  if (!f || f.down || !Array.isArray(f.panes)) return
  const label = new Map((f.workspaces || []).map((w) => [w.id, w.label]))
  const panes = f.panes.filter((p) => p.cwd && p.workspaceId && p.workspaceId !== 'cloud' && label.has(p.workspaceId))
  const now = JSON.stringify([paneKey(''), panes.map((p) => [p.paneId, p.workspaceId, label.get(p.workspaceId), p.cwd])])
  if (now === sign) return
  sign = now
  load()
  const was = JSON.stringify(kept)
  const dirs = new Map()
  for (const p of panes) {
    const w = { id: p.workspaceId, label: label.get(p.workspaceId) }
    kept.panes[paneKey(p.paneId)] = w
    for (const d of [p.cwd, repoOf(p.cwd)].filter(Boolean).map(realOf)) {
      if (d === realOf(os.homedir()) || d === path.parse(d).root) continue
      const k = paneKey(d)
      const at = dirs.get(k) || dirs.set(k, []).get(k)
      if (!at.some((x) => x.id === w.id)) at.push(w)
    }
  }
  for (const [k, e] of Object.entries(kept.dirs)) {
    if (!e.open || dirs.has(k) || !k.startsWith(paneKey(''))) continue
    delete kept.dirs[k]
    kept.dirs[k] = { ...e, open: false }
  }
  for (const [k, spaces] of dirs) { if (!kept.dirs[k]?.open) delete kept.dirs[k]; kept.dirs[k] = { spaces, open: true } }
  if (JSON.stringify(kept) !== was) save()
}
// A space renamed (is(w): whether that's it): what closed in it goes by its new name, as the space does.
export function renamed(is, label) {
  load()
  let hit = false
  const mine = (k) => k.startsWith(paneKey(''))
  for (const [k, w] of Object.entries(kept.panes)) if (mine(k) && is(w)) { w.label = label; hit = true }
  for (const [k, e] of Object.entries(kept.dirs)) if (mine(k)) for (const w of e.spaces) if (is(w)) { w.label = label; hit = true }
  if (hit) save()
}
// The space a pane that's gone was in, or null when it isn't known.
export const ofPane = (pane) => load().panes[paneKey(String(pane))] || null
// The spaces a project's folder was last open in: it or one below it, the last to close; else the
// nearest over it. null: not known.
export function lastOf(dir) {
  const at = realOf(path.resolve(dir))
  const inside = (x, d) => x === d || x.startsWith(d.endsWith(path.sep) ? d : d + path.sep)
  const pre = paneKey('')
  const all = Object.entries(load().dirs).filter(([k]) => k.startsWith(pre) && (pre || !k.startsWith('@'))).map(([k, e]) => ({ dir: k.slice(pre.length), spaces: e.spaces }))
  const below = all.findLast((x) => inside(x.dir, at))
  const over = all.filter((x) => inside(at, x.dir)).sort((a, b) => b.dir.length - a.dir.length)[0]
  return (below || over)?.spaces || null
}
