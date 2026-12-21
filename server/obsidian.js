// Bridge AI Sync, the Obsidian plugin (obsidian-plugin/): what it may read here, and how its syncs
// went. Off until you turn it on (Settings › Meetings & Voice › Meetings › Bridge AI Sync for
// Obsidian), at this computer. On, Bridge AI makes the plugin a key of its own, good only for
// reading your meetings' notes (and your dictations, if you say so) and saying how a sync went, and
// keeps it with this server's address in obsidian-sync.json in the data folder, readable by you
// only. The plugin reads that file each time it syncs and keeps nothing of it in your vault, and it
// talks only to 127.0.0.1: nothing leaves this computer. Off, the file and the key go; on again,
// it's a new key. The plugin never writes to Bridge AI: what you change in your vault stays there.
//
// Its routes (index.js), with that key or Bridge AI's own, and with that key nothing else (apiauth.js):
//   GET  /api/sync/meetings                      each meeting and a mark of what its notes are made
//                                                from (rev), the ones deleted or merged away, and
//                                                the days with dictations
//   GET  /api/sync/meetings/:id                  its notes (meetings.js markdown)
//   GET  /api/sync/meetings/:id/pictures/:file   a picture of it
//   GET  /api/sync/dictations/:date              a day's dictations as a note (dictnotes.js)
//   POST /api/sync/status                        how a sync went: when, what it wrote, why it
//                                                failed, and the vault
// What it said last is kept (obsidian-sync-status.json) for Settings to show, and while it writes
// meetings into a vault, Bridge AI's own saving steps aside for that vault (notesSynced).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataFile, writeFileAtomic, IS_MAC, IS_WIN, HOME } from './paths.js'
import { same } from './apitoken.js'
import * as counts from './counts.js'

export const FILE = dataFile('obsidian-sync.json')
const STATUS = dataFile('obsidian-sync-status.json')
const ABOUT = 'Bridge AI Sync for Obsidian reads this file to reach Bridge AI on this computer. The key in it only reads your meetings\' notes. Turn Bridge AI Sync off in Bridge AI\'s Settings and this file goes.'
let cfg = {}
let key = null
export const on = () => cfg.obsidianSync?.on === true
export const withDictations = () => on() && cfg.obsidianSync?.dictations === true

const readFile = () => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && typeof j.key === 'string' && /^[\w-]{32,100}$/.test(j.key) ? j : null } catch { return null } }
// Settings as they are now (index.js applyConfig): on, the file with a key and this server's address
// (the key kept while there's one, a new one when there isn't); off, no file and no key.
export function apply(c, { port }) {
  cfg = c || {}
  if (!on()) {
    key = null
    try { fs.rmSync(FILE, { force: true }) } catch { /* said in Settings: the file is still there */ }
    return
  }
  const had = readFile()
  const url = `http://127.0.0.1:${port || 7420}`
  key = had?.key || crypto.randomBytes(32).toString('base64url')
  if (had?.key === key && had.url === url) return
  try { writeFileAtomic(FILE, `${JSON.stringify({ about: ABOUT, url, key }, null, 2)}\n`, { mode: 0o600 }) } catch { /* Settings says the plugin can't reach it */ }
}
// The plugin's key, as a request sends it.
export const keyOk = (bearer) => !!key && on() && same(bearer, key)

// ---------- How its syncs went ----------
const num = (v) => Math.max(0, Math.min(1e6, Math.round(Number(v) || 0)))
const str = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
export function status() { try { return JSON.parse(fs.readFileSync(STATUS, 'utf8')) } catch { return null } }
// What the plugin says after each sync. It counts (synced or failed, and how many notes it wrote,
// as a range), and what it hears back says whether Bridge AI's own saving writes into its vault too.
export function report(body = {}, { folder } = {}) {
  const r = {
    at: new Date().toISOString(), ok: body.ok === true, error: body.ok === true ? null : str(body.error, 300) || 'It didn\'t say why.',
    wrote: num(body.wrote), updated: num(body.updated), held: num(body.held), marked: num(body.marked),
    vault: str(body.vault, 1000), folder: str(body.folder, 300), version: str(body.version, 20),
  }
  try { writeFileAtomic(STATUS, JSON.stringify(r), { mode: 0o600 }) } catch { /* shown as it was */ }
  if (r.ok) counts.add('obsidian.synced'); else counts.add('obsidian.failed')
  if (r.wrote + r.updated) counts.add('obsidian.notes', r.wrote + r.updated)
  return { ok: true, sameVault: folder ? !!notesSynced(folder) : false }
}
const fold = (p) => (IS_MAC || IS_WIN ? p.toLowerCase() : p)
// The vault Bridge AI Sync writes meetings in, when the folder given is in it: while it's on and it
// last synced there in the last three days. Bridge AI's own saving steps aside for that folder.
export function notesSynced(dir) {
  if (!on() || !dir) return null
  const s = status()
  if (!s?.vault || !(Date.now() - Date.parse(s.at) < 3 * 864e5)) return null
  const v = fold(path.resolve(s.vault)), d = fold(path.resolve(dir))
  return d === v || d.startsWith(v.endsWith(path.sep) ? v : `${v}${path.sep}`) ? s.vault : null
}
// For Settings: on or off, dictations too, whether the plugin can find its key, and its last sync;
// and the vault setup was pointed at (My notes are in Obsidian), if it was.
export function view({ folder } = {}) {
  return { on: on(), dictations: withDictations(), ready: on() && !!readFile(), file: FILE, last: status(), sameVault: folder ? notesSynced(folder) : null, vault: linked() }
}
export const linked = () => (typeof cfg.obsidianSync?.vault === 'string' && cfg.obsidianSync.vault ? cfg.obsidianSync.vault : null)

// The vaults Obsidian knows on this computer, for setup's My notes are in Obsidian: read from
// Obsidian's own list (obsidian.json in its settings folder), only each vault's folder and whether
// it's the one open, newest first. Nothing inside a vault is looked at (a vault in Documents would
// have macOS ask first), and nothing is written.
export const vaultsFile = (home = HOME) => (IS_MAC ? path.join(home, 'Library', 'Application Support', 'obsidian', 'obsidian.json')
  : IS_WIN ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'obsidian', 'obsidian.json')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'obsidian', 'obsidian.json'))
export function vaults(file = vaultsFile()) {
  let j = null
  try { j = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] }
  const list = j?.vaults && typeof j.vaults === 'object' ? Object.values(j.vaults) : []
  return list.filter((v) => v && typeof v.path === 'string' && path.isAbsolute(v.path))
    .map((v) => ({ path: v.path.slice(0, 1000), name: path.basename(v.path), open: v.open === true, ts: Number(v.ts) || 0 }))
    .sort((a, b) => b.open - a.open || b.ts - a.ts).slice(0, 20).map(({ ts, ...v }) => v)
}
