// Folder facts for the UI: git branch and how many files changed in each agent's folder,
// directory completion for the "new agent" folder picker, installed agent CLIs, and the folders you
// picked for Files (Places).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { gitReady } from './gitready.js'
import { git, withFiles } from './gitsafe.js'
import { tally, peak } from './perf.js'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { holding, KEPT_OUT } from './holding.js'
import { undoable } from './undoonce.js'

// Each agent's folder: its branch and how many files changed, as its Changes lists them (each new
// file; under that folder), through gitsafe.js (nothing the repository's settings name is run).
// skipped: the changes weren't read, and why ('elsewhere': its settings keep its files in another
// folder; 'gitfile', 'common', 'linked', 'borrows': its git folder, branches or objects aren't its
// own, gitsafe.js; 'unreadable': git couldn't read them), never a count that looks clean.
//
// It's asked for all day, so it costs little however many agents there are:
//   - one look for each repository, whatever folders in it agents are in; a folder in none is known
//     from its .git not being there, with no git at all;
//   - AT_ONCE looks at a time in all, and never two at one repository;
//   - the next one waits SHARE times as long as the last took, so a repository of 100,000 files is
//     looked at every minute or so, not every PACE, and ALL times as long as all those asked for
//     take together, so twenty at work cost no more than five; and twice as long each time nothing
//     had changed, up to RARELY, while no agent is at work there. An agent that stopped working is
//     looked at soon.
//   - only what a window has on screen is asked for (src/folders.js), and nothing while it's hidden.
// None takes git's locks (GIT_OPTIONAL_LOCKS=0, gitsafe.js), so an agent's own git never waits for it.
const AT_ONCE = 2
const PACE = 14_000 // (a window asks every 15 s)
const SHARE = 80
const ALL = 10
const RARELY = 2 * 60_000
const LONGEST = 10 * 60_000
const FILES = 20_000 // changed files kept by name, to count the ones under a folder of the repository
const repos = new Map() // its top -> { at, took, same, moved, v, own, pending, states }
let going = 0
const line = []
const turn = () => (going < AT_ONCE ? (going++, Promise.resolve()) : new Promise((resolve) => line.push(resolve)))
const over = () => { const next = line.shift(); if (next) next(); else going-- }

// The repository a folder is in, as git finds it: the nearest folder up with a .git (a git folder,
// or a file naming one). { dir (its realpath), top (null: in none) }, or null when it isn't there.
async function repoOf(cwd) {
  const dir = await fs.promises.realpath(cwd).catch(() => null)
  if (!dir) return null
  for (let d = dir; ; d = path.dirname(d)) {
    const st = await fs.promises.lstat(path.join(d, '.git')).catch(() => null)
    if (st && (!st.isDirectory() || await fs.promises.lstat(path.join(d, '.git', 'HEAD')).catch(() => null))) return { dir, top: d }
    if (path.dirname(d) === d) return { dir, top: null }
  }
}
// What git says of it: { branch, files (each changed one, from its top), n }, or { branch, skipped }, or
// null (not a repository after all, or no git yet). A renamed one is both its names.
async function lookAt(top) {
  const r = await withFiles(top, async (run, at) => ({ at, st: await run(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { timeout: 60_000 }) }))
  if (r.skipped) return { branch: (await git(top, ['rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 5000 })).out.trim() || null, skipped: r.skipped }
  if (r.notRepo || r.noGit) return null
  if (!r.at) return { branch: null, skipped: 'unreadable' }
  const branch = r.at.branch || 'HEAD'
  if (!r.st.ok) return { branch, skipped: r.st.skipped || 'unreadable' }
  const files = []
  let n = 0
  const said = r.st.out.split('\0')
  for (let i = 0; i < said.length; i++) {
    if (!said[i]) continue
    n++
    const f = [said[i].slice(3)]
    if (/^(R|C|.R|.C)/.test(said[i])) f.push(said[++i]) // (then what it was called before)
    if (files.length < FILES) files.push(f)
  }
  return { branch, files, n }
}
function look(top, r) {
  r.pending ||= (async () => {
    await turn()
    const from = performance.now()
    const at = Date.now()
    tally('gitLooks')
    peak('gitAtOnce', going)
    r.moved = false
    try {
      const was = r.v && JSON.stringify(r.v)
      r.v = await lookAt(top)
      r.same = JSON.stringify(r.v) === was ? r.same + 1 : 0
    } catch { r.v = null } finally {
      r.took = performance.now() - from
      r.at = Date.now()
      for (const [dir, x] of r.own) if (x.at < at) r.own.delete(dir) // (read while it looked: newer than it)
      r.pending = null
      over()
    }
  })()
  return r.pending
}
// How long after its last look the next one is due. all: how long the last looks at all those asked
// for took together.
export const waitOf = (r, { working = false, back = false, all = 0 } = {}) => {
  const pace = Math.min(LONGEST, Math.max(PACE, r.took * SHARE, all * ALL))
  if (r.moved) return Math.min(pace, r.took * 5)
  return working || back ? pace : Math.max(pace, Math.min(RARELY, pace * 2 ** r.same))
}
const inside = (top, dir) => path.relative(top, dir).split(path.sep).join('/')
const factsIn = (top, dir, r) => {
  const seen = r.own.get(dir) // (its Changes was read since)
  if (seen) return { branch: seen.branch, dirty: seen.dirty, root: top }
  if (!r.v) return null
  const rel = inside(top, dir)
  const dirty = r.v.skipped ? null : !rel ? r.v.n : r.v.files.filter((f) => f.some((p) => p.startsWith(`${rel}/`))).length
  return { branch: r.v.branch, dirty, root: top, ...(r.v.skipped ? { skipped: r.v.skipped } : {}) }
}

// The folders of the agents (and terminals) asked for: [{ id, cwd, working }] -> { folders: { [id]:
// facts, or null (not a repository) }, later }. Known ones are said at once; a look that's due is
// waited for a moment (wait), and later: some are still being looked at, so ask again soon.
// back: you came back to the window, so what hadn't been changing is looked at too. now: whatever
// was known, a look now (tests).
export async function folders(list, { wait = 1200, back = false, now = false } = {}) {
  const at = await Promise.all(list.map((x) => (x.cwd ? repoOf(x.cwd) : null)))
  if (!(await gitReady())) return { folders: Object.fromEntries(list.map((x) => [x.id, null])), later: false }
  const asked = new Map() // top -> whether an agent works there
  list.forEach((x, i) => {
    const top = at[i]?.top
    if (!top) return
    const r = repos.get(top) || { at: 0, took: 0, same: 0, moved: false, v: null, own: new Map(), pending: null, states: new Map() }
    repos.delete(top)
    repos.set(top, r) // (the last asked for last)
    if (r.states.get(x.id) && !x.working) r.moved = true
    r.states.set(x.id, !!x.working)
    asked.set(top, asked.get(top) || !!x.working)
  })
  for (const [top, r] of repos) { if (repos.size <= 300) break; if (!r.pending && !asked.has(top)) repos.delete(top) }
  const looks = []
  const all = [...asked.keys()].reduce((n, top) => n + repos.get(top).took, 0)
  for (const [top, working] of asked) {
    const r = repos.get(top)
    if (r.pending || now || !r.at || Date.now() - r.at >= waitOf(r, { working, back, all })) looks.push(look(top, r))
  }
  let timer
  if (looks.length) await Promise.race([Promise.all(looks), new Promise((resolve) => { timer = setTimeout(resolve, wait) })])
  clearTimeout(timer)
  const out = {}
  list.forEach((x, i) => {
    const r = at[i]?.top && repos.get(at[i].top)
    if (!r) out[x.id] = null
    else if (r.at) out[x.id] = factsIn(at[i].top, at[i].dir, r)
  })
  return { folders: out, later: [...asked.keys()].some((top) => repos.get(top).pending) }
}
// An agent's Changes were read (files.js gitStatus): its folder's facts from there, for every window,
// until the next look.
export async function sawChanges(cwd, st) {
  if (!st?.repo) return
  const f = await repoOf(cwd)
  const r = f?.top && repos.get(f.top)
  if (r?.v && !r.v.skipped) r.own.set(f.dir, { branch: st.detached ? r.v.branch : st.branch, dirty: st.files.length, at: Date.now() })
}

const HOME = os.homedir()
const expand = (p) => (p?.startsWith('~') ? path.join(HOME, p.slice(1)) : p)
// Never a blocking call on your folders (fs.promises below): macOS can hold the first look into
// Desktop or Documents until you answer its permission prompt, and only the request that asked
// should wait for that.

// Directory completion inside the home folder: "~/Desk" -> ~/Desktop, "~/Desktop/" -> its folders.
export async function completeDir(input) {
  const raw = String(input || '~/').trim() || '~/'
  // A whole path as typed (C:\Users\… on Windows too), or one from your home folder. Only "/" counted
  // as whole, so on Windows a typed path became one inside home, and New said it didn't exist.
  const full = path.resolve(expand(path.isAbsolute(raw) || raw.startsWith('~') ? raw : `~/${raw}`))
  if (full !== HOME && !full.startsWith(HOME + path.sep)) return { dirs: [] }
  const endsSlash = /[\\/]$/.test(raw)
  const dir = endsSlash ? full : path.dirname(full)
  const prefix = endsSlash ? '' : path.basename(full).toLowerCase()
  const [ents, st] = await Promise.all([fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []), fs.promises.stat(full).catch((e) => e)]) // [] when not a folder
  const exists = !!st?.isDirectory?.()
  // denied: macOS said no to the folder it's in (Desktop, Documents...); the app offers to allow it.
  const denied = st?.code === 'EPERM'
  const names = ents
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && d.name.toLowerCase().startsWith(prefix))
    .map((d) => d.name).sort().slice(0, 30)
  const tilde = (p) => (p.startsWith(HOME) ? `~${p.slice(HOME.length)}` : p)
  return { exists, denied, path: tilde(full), dirs: names.map((n) => tilde(path.join(dir, n)) + '/') }
}

export const resolveDir = async (p) => {
  const full = path.resolve(expand(String(p || '~')))
  if (full !== HOME && !full.startsWith(HOME + path.sep)) throw new Error('Pick a folder inside your home folder')
  const st = await fs.promises.stat(full).catch((e) => e)
  // macOS said no to Desktop, Documents or Downloads (EPERM): the app offers to allow it.
  if (st?.code === 'EPERM') throw Object.assign(new Error(`macOS hasn't let Bridge AI into ${p}`), { code: 'EPERM' })
  if (!st?.isDirectory?.()) throw new Error(`Folder not found: ${p}`)
  return full
}

// ---------- Places: folders you picked, in Files ----------
// Folders outside any agent's that you added to Files, with the system's folder picker in the
// desktop app (or, in a browser on this computer, from its folders as you type them). On a Mac,
// picking a folder there is your say-so, so macOS usually asks nothing more. Nothing in your folders
// is read until you add one, and then only that one, when you open it. Kept in
// ~/.bridge-ai/places.json: each one's path and name, and nothing about what's in it.
const PICKED = dataFile('places.json')
let picked = null
const loadPicked = () => (picked ||= (() => {
  try { const d = JSON.parse(fs.readFileSync(PICKED, 'utf8')); return Array.isArray(d.places) ? d.places.filter((x) => x?.id && x.path) : [] } catch { return [] }
})())
const savePicked = () => { ensureDir(path.dirname(PICKED)); writeFileAtomic(PICKED, JSON.stringify({ places: picked }, null, 2), { mode: 0o600 }) }
const tilde = (p) => (p === HOME || p.startsWith(HOME + path.sep) ? `~${p.slice(HOME.length)}` : p)
const shown = (x) => ({ id: x.id, name: x.name, path: tilde(x.path), addedAt: x.addedAt })
export const pickedPlaces = () => loadPicked().map(shown)
export const placeOf = (id) => loadPicked().find((x) => x.id === id) || null
// Never Bridge AI's own folder, your keys' folders or one in them, however it's spelled (holding.js): it
// holds your keys, your meetings and what you deleted. Asked again each time one is opened: one added before this, or made a
// link to it since, stops working and says why. (Files' other roots keep out of it in files.js.)
const keptIn = async (p) => (await holding(p, KEPT_OUT))[0] || null
const OWN = KEPT_OUT[0]
export async function openPlace(x) {
  const kept = await keptIn(x.path)
  if (kept) throw Object.assign(new Error(`${x.name} can't be opened as a place: it's in ${kept === OWN ? 'Bridge AI\'s own folder, which holds your keys, your meetings and what you deleted' : 'a folder that holds your keys'}. Take it out of Files.`), { status: 403, code: 'keptOut' })
  return x.path
}
// A folder you picked, or one inside it: Bridge AI may look there without macOS asking again.
export const inPicked = (p) => { const r = path.resolve(p); return loadPicked().some((x) => r === x.path || r.startsWith(x.path + path.sep)) }

// A folder you picked: its full path (as the picker gave it), looked at once to see it's a folder.
export async function addPlace(p) {
  const full = path.resolve(expand(String(p || '').trim()))
  if (!String(p || '').trim() || full === path.parse(full).root) throw new Error('Pick a folder')
  const st = await fs.promises.stat(full).catch((e) => e)
  if (st?.code === 'EPERM' || st?.code === 'EACCES') throw Object.assign(new Error(`macOS hasn't let Bridge AI into ${tilde(full)}`), { code: 'EPERM' })
  if (!st?.isDirectory?.()) throw new Error(`Folder not found: ${tilde(full)}`)
  const kept = await keptIn(full)
  if (kept) throw new Error(`${kept === OWN ? 'That\'s Bridge AI\'s own folder, or in it: it holds your keys, your meetings and what you deleted' : 'That folder holds your keys'}, so it can't be a place. Pick another.`)
  const list = loadPicked()
  const had = list.find((x) => x.path === full)
  if (had) return { place: shown(had), places: pickedPlaces() }
  if (list.length >= 30) throw new Error('Files keeps 30 places at most. Take one out first.')
  const place = { id: randomBytes(4).toString('hex'), path: full, name: path.basename(full) || full, addedAt: new Date().toISOString() }
  picked = [...list, place]
  savePicked()
  return { place: shown(place), places: pickedPlaces() }
}
// Taken out of Files: forgotten here, the folder itself untouched.
export function removePlace(id) {
  const n = loadPicked().findIndex((x) => x.id === id)
  const x = picked[n]
  picked = picked.filter((y) => y.id !== id)
  savePicked()
  const out = { places: pickedPlaces() }
  return x ? undoable(out, () => { if (!loadPicked().some((y) => y.path === x.path)) { picked = [...picked]; picked.splice(Math.min(n, picked.length), 0, x); savePicked() } }) : out
}
