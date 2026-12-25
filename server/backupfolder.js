// Back Up to a Folder (Settings › Back Up & Move): your meetings, their recordings and your
// dictations, copied to a folder you pick (an external drive, iCloud Drive, Dropbox, OneDrive, Google
// Drive or a folder on your network), every day, every week or when you ask; and brought back from
// one, onto this computer or another. Back Up & Move's file and Move (backup.js) carry your setup;
// this carries what was said.
//
// In the folder you pick: Bridge AI Backups/<this computer> (<its id>)/
//   README.txt   what it is, that it isn't encrypted, and how to bring it back
//   backup.json  { kind, v, computer, id, app }: whose backups these are
//   backups/<when>.json  one per backup, written last: each file in it (its path in the data folder,
//                size, when it was last changed, and the name of its contents), what's in it, and
//                what waited (a meeting still recording)
//   files/ab/<SHA-256>   each file's contents, named by their SHA-256: written once (as .tmp, then
//                renamed) and never changed, so a sync folder never sees a file change under it and
//                makes no conflicted copies
// Incremental: a file the same size and last changed at the same time as in the backup before is
// taken as it was, without reading it; anything else is read, and its contents copied only when
// they aren't there yet. So a recording is copied once, not every time. What's new is added up
// before anything is written, and checked against the space free there. The last N backups are
// kept (you set N); contents no kept backup names are taken out.
//
// What's in it (paths in the data folder):
//   Meetings: each meeting's folder (meeting.json, the transcript, your notes, the summary, who
//     spoke, the cleanup, AI Assist's suggestions, pictures, the files sent with it), meeting memory
//     (meetings/memory.json) and the people you merged or kept apart (meetings/people.json); and,
//     once Bridge AI has them, your meeting templates and notes started before a meeting
//     (meeting-templates.json, meeting-early/: TEMPLATES below).
//   Recordings: each meeting's audio (audio-*), screen video (video-*, videos.json) and stretches
//     not transcribed yet (pending/), and the dictations' recordings kept (dictations/audio/).
//   Dictations: what you said and what became of it (dictations/<month>.jsonl).
// Left out: what's made again (a meeting's for-agents/, the apps' icons), the voices Bridge AI
// remembers and each meeting's voice prints (meetings/voices.json, voices.jsonl: biometric, and the
// folder isn't encrypted; Who spoke tells voices apart again from the recording), and a meeting
// still recording or being transcribed, which waits for the next backup.
//
// Not encrypted: anyone who can open the folder can read and play what's in it, and Settings says so
// where you pick it. Nothing goes anywhere but that folder; a cloud's own app may copy it on.
//
// Restore: from a folder of backups (this computer's or another's), a backup, and the parts to bring
// back. Nothing newer here is replaced unless you tick it: a meeting changed here since keeps what
// it has (what the backup has that it hasn't is added), and anything replaced is moved to
// restore-kept/<when>/ in the data folder first. Dictations are added by their id, never over one
// here; meeting memory, the people and templates are added to, never replaced.
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DATA, HOME, ROOT, IS_MAC, IS_WIN, dataFile, writeFileAtomic } from './paths.js'
import { placeEn } from '../shared/places.js'
import { available as accountsOn } from './account.js'
import * as counts from './counts.js'
import * as failures from './failures.js'

const STATE = dataFile('backup-folder.json')
export const TOP = 'Bridge AI Backups'
const KIND = 'bridge-ai-folder-backup'
const V = 1
const MARK = 'backup.json'
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version } catch { return '0' } })()
const DAY = 864e5
export const EVERY = { off: 0, day: DAY, week: 7 * DAY }
export const KEEP = { start: 7, most: 100 }
export const PARTS = ['meetings', 'recordings', 'dictations']
// How often it looks whether a backup is due, and how long after one that failed it tries again.
// (A test's few seconds: BRIDGE_BACKUP_TICK_MS, BRIDGE_BACKUP_RETRY_MS.)
const TICK_MS = Number(process.env.BRIDGE_BACKUP_TICK_MS) || 10 * 60e3
const RETRY_MS = Number(process.env.BRIDGE_BACKUP_RETRY_MS) || 60 * 60e3
const MARGIN = 20e6 // left free there, beyond what it needs
const MEET = path.join(DATA, 'meetings')
const DICT = path.join(DATA, 'dictations')
const KEPT = dataFile('restore-kept')
const LIVE = ['recording', 'paused', 'transcribing']
const MEETING_FILES = ['memory.json', 'people.json']
// Your meeting templates and notes started before a meeting (meetnotes.js, once it's merged): in it
// when they're there, brought back added to what's here.
const TEMPLATES = { files: ['meeting-templates.json'], dirs: ['meeting-early'] }
// In a meeting's folder: left out, and what's a recording.
const LEFT_OUT = /^for-agents\/|(^|\/)voices\.jsonl$|\.(tmp|part)$/
const RECORDING = /(^|\/)(audio-[\w-]+\.(ogg|opus|wav|pcm|m4a|mp3|webm)|video-[\w-]+\.(mp4|webm|mov|mkv)|videos\.json)$|(^|\/)pending\//
const MONTH = /^\d{4}-\d{2}\.jsonl$/
// A recording counted as one: its sound or video, not the list of them (videos.json).
const media = (p) => !/\.json$/.test(p)
const DICT_AUDIO = /^[a-z0-9]{8,40}\.wav$/
const NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z(-\d+)?\.json$/
const HASH = /^[0-9a-f]{64}$/
// Backups oldest first: by when, then by the number one made in the same second has after it.
const order = (a, b) => { const x = /^(.*Z)(?:-(\d+))?\.json$/.exec(a); const y = /^(.*Z)(?:-(\d+))?\.json$/.exec(b); return x[1] === y[1] ? Number(x[2] || 1) - Number(y[2] || 1) : x[1] < y[1] ? -1 : 1 }

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
const readJsonA = async (f) => { try { return JSON.parse(await fs.promises.readFile(f, 'utf8')) } catch { return null } }
const fail = (message, code, fix = null, status = 400) => Object.assign(new Error(message), { code, fix, status })
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const expand = (p) => path.resolve(String(p || '').trim().replace(/^~(?=$|[\\/])/, HOME))
const tilde = (p) => (p && (p === HOME || p.startsWith(HOME + path.sep)) ? `~${p.slice(HOME.length)}` : p)
const exists = (p) => fs.promises.access(p).then(() => true, () => false)
const isDir = async (p) => { try { return (await fs.promises.stat(p)).isDirectory() } catch { return false } }
const ls = async (d) => { try { return await fs.promises.readdir(d, { withFileTypes: true }) } catch { return [] } }
const rand = () => crypto.randomBytes(4).toString('hex')
const real = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
// A size as people read it: 412 MB, 1.2 GB.
export function sizeOf(n) {
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB']
  let x = Math.max(0, Number(n) || 0)
  let i = 0
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++ }
  return i === 0 ? `${x} bytes` : `${x < 10 ? x.toFixed(1) : Math.round(x)} ${u[i]}`
}

// ---------- What's set, and what happened ----------
// { folder, every, keep, parts, id, last: run, lastOk: run, runs: [run] }. A run: { at, how, ok,
// ms, name, files, bytes, copied, copiedBytes, meetings, dictations, recordings, recordingBytes,
// waited, removed, problems, error, code, fix }.
let state = readJson(STATE) || {}
const save = () => { try { writeFileAtomic(STATE, JSON.stringify(state, null, 2), { mode: 0o600 }) } catch (e) { console.log(`Back Up to a Folder couldn't keep its settings: ${e.message}`) } }
const parts = () => Object.fromEntries(PARTS.map((k) => [k, state.parts?.[k] !== false]))
const every = () => (EVERY[state.every] !== undefined ? state.every : 'off')
const keep = () => Math.max(1, Math.min(KEEP.most, Math.round(Number(state.keep) || KEEP.start)))
// This computer's backups' id: made once, so its folder there is found again when it's renamed.
const idOf = () => { if (!/^[a-f0-9]{6}$/.test(String(state.id || ''))) { state.id = crypto.randomBytes(3).toString('hex'); save() } return state.id }

// h: what index.js gives: computer() (its name), busy() (a meeting recording, or its words or notes
// still being written), reloaded()
// (what's read once and kept, read again after a restore), notify(note).
let h = {}
export function use(o) { h = { ...h, ...o } }

// ---------- Where it goes ----------
const topOf = (folder) => (path.basename(folder) === TOP ? folder : path.join(folder, TOP))
const nameFor = (computer) => clean(String(computer || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-'), 60).replace(/^\.+/, '') || 'This computer'
// This computer's folder there: the one it made before (by its id), else one named for it.
async function mineIn(folder) {
  const top = topOf(folder)
  const id = idOf()
  const had = (await ls(top)).find((e) => e.isDirectory() && e.name.endsWith(`(${id})`))
  return path.join(top, had ? had.name : `${nameFor(h.computer?.())} (${id})`)
}
// What kind of place a folder is: a cloud's folder (it syncs elsewhere), a drive that can be
// unplugged or a network share (mounted), or a folder on this computer.
const user = () => { try { return os.userInfo().username } catch { return '' } }
const volumeRoots = () => (process.env.BRIDGE_VOLUMES ? [process.env.BRIDGE_VOLUMES] : IS_MAC ? ['/Volumes'] : IS_WIN ? [] : [`/media/${user()}`, `/run/media/${user()}`, '/mnt'])
const SYSTEM_VOLUMES = ['Recovery', 'Preboot', 'VM', 'Update', 'xarts', 'iSCPreboot', 'Hardware', 'Macintosh HD', 'Macintosh HD - Data']
// The disks macOS keeps out of Finder (nobrowse in what mount prints), such as its own system parts,
// which can have any name: never a place to back up to. None known when it can't be asked.
export const hiddenDisks = (said) => new Set([...String(said).matchAll(/^.+? on (\/Volumes\/.+) \(([^()]*)\)$/gm)].filter((m) => m[2].split(', ').includes('nobrowse')).map((m) => m[1]))
const hiddenHere = () => (IS_MAC && !process.env.BRIDGE_VOLUMES ? new Promise((done) => { execFile('/sbin/mount', { timeout: 5000 }, (e, out) => done(hiddenDisks(e ? '' : out))) }) : Promise.resolve(new Set()))
const CLOUD = /(^|[\\/])(Library[\\/]Mobile Documents|Library[\\/]CloudStorage|iCloudDrive|Dropbox|OneDrive|Google Drive|My Drive)([\\/]|$)/i
function kindOf(folder) {
  if (!folder) return null
  if (CLOUD.test(folder)) return 'cloud'
  if (volumeRoots().some((r) => folder.startsWith(r + path.sep))) return 'drive'
  if (IS_WIN && /^[a-z]:/i.test(folder) && folder.slice(0, 2).toUpperCase() !== (process.env.SystemDrive || 'C:').toUpperCase()) return 'drive'
  if (IS_WIN && folder.startsWith('\\\\')) return 'drive'
  return 'folder'
}
// The places to offer: the clouds' folders and the drives that are here now (only those that are).
// Looked at without blocking (a network drive that's gone can take seconds to answer), and kept
// half a minute.
let placesKept = null
export async function places() {
  if (placesKept && Date.now() - placesKept.at < 30e3) return placesKept.v
  const found = []
  const add = (label, p, kind) => found.push(isDir(p).then((ok) => (ok ? { label, path: p, kind } : null)))
  const names = async (d) => { try { return await fs.promises.readdir(d) } catch { return [] } }
  if (IS_MAC) {
    add('iCloud Drive', path.join(HOME, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'), 'cloud')
    const cs = path.join(HOME, 'Library', 'CloudStorage')
    for (const n of await names(cs)) {
      const p = path.join(cs, n)
      if (/^Dropbox/i.test(n)) add('Dropbox', p, 'cloud')
      else if (/^OneDrive/i.test(n)) add(/^OneDrive(-Personal)?$/i.test(n) ? 'OneDrive' : `OneDrive (${n.replace(/^OneDrive-/i, '')})`, p, 'cloud')
      else if (/^GoogleDrive/i.test(n)) add('Google Drive', (await isDir(path.join(p, 'My Drive'))) ? path.join(p, 'My Drive') : p, 'cloud')
      else if (/^Box/i.test(n)) add('Box', p, 'cloud')
    }
  }
  if (IS_WIN) {
    add('iCloud Drive', path.join(HOME, 'iCloudDrive'), 'cloud')
    for (const n of await names(HOME)) if (/^OneDrive( - .+)?$/i.test(n)) add(n === 'OneDrive' ? 'OneDrive' : `OneDrive (${n.slice(11)})`, path.join(HOME, n), 'cloud')
  }
  add('Dropbox', path.join(HOME, 'Dropbox'), 'cloud')
  add('OneDrive', path.join(HOME, 'OneDrive'), 'cloud')
  add('Google Drive', path.join(HOME, 'Google Drive'), 'cloud')
  // Drives plugged in and network shares mounted: a Mac's in /Volumes (not the disk it starts from),
  // Linux's in /media, /run/media and /mnt, Windows' by their letter (not the system's).
  if (IS_WIN && !process.env.BRIDGE_VOLUMES) {
    const sys = (process.env.SystemDrive || 'C:').toUpperCase()
    for (const l of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
      if (`${l}:` === sys) continue
      const root = `${l}:\\`
      found.push(isDir(root).then(async (ok) => (!ok ? null : (await isDir(path.join(root, 'My Drive'))) ? { label: 'Google Drive', path: path.join(root, 'My Drive'), kind: 'cloud' } : { label: `Drive ${l}:`, path: root, kind: 'drive' })))
    }
  } else {
    // (Not the Mac's own: the disk it starts from, its Recovery and the like; nor one that can't be
    // written to, such as an installer's disk image.)
    const hidden = await hiddenHere()
    for (const r of volumeRoots()) {
      for (const n of await names(r)) {
        if (n.startsWith('.') || /^com\.apple\./.test(n) || (IS_MAC && SYSTEM_VOLUMES.includes(n))) continue
        const p = path.join(r, n)
        if (hidden.has(p) || (IS_MAC && real(p) === '/')) continue
        found.push(fs.promises.access(p, fs.constants.W_OK).then(() => isDir(p), () => false).then((ok) => (ok ? { label: n, path: p, kind: 'drive' } : null)))
      }
    }
  }
  const v = []
  for (const x of await Promise.all(found)) if (x && !v.some((y) => y.path === x.path)) v.push(x)
  placesKept = { at: Date.now(), v }
  return v
}
// The folder on the same disk as Bridge AI's own folder, and not a cloud's (which copies it
// elsewhere): it won't help if this disk fails.
async function sameDisk(folder) {
  if (!folder || kindOf(folder) === 'cloud') return false
  try { return (await fs.promises.stat(folder)).dev === (await fs.promises.stat(DATA)).dev } catch { return false }
}

// Free bytes where it goes (the nearest folder there that's there yet), or null when that can't be
// read. A test says what's free there with BRIDGE_TEST_BACKUP_FREE: a file holding megabytes, read
// each time, so a disk fills and empties as the test goes.
async function freeAt(dir, { test = true } = {}) {
  const f = test ? process.env.BRIDGE_TEST_BACKUP_FREE : null
  if (f) { try { const mb = Number(fs.readFileSync(f, 'utf8')); if (Number.isFinite(mb)) return mb * 1e6 } catch { /* as it is */ } }
  for (let d = path.resolve(dir), up; d !== up; up = d, d = path.dirname(d)) {
    try { const s = await fs.promises.statfs(d); return s.bavail * s.bsize } catch (e) { if (e.code !== 'ENOENT') return null }
  }
  return null
}

// ---------- Why it couldn't, and what to do ----------
function gone(folder) {
  const k = kindOf(folder)
  return fail(`The folder isn't there: ${tilde(folder)}.`, 'gone',
    k === 'drive' ? 'Plug in the drive it\'s on (or connect to the network share), then Back Up Now. Or pick another folder.'
      : k === 'cloud' ? 'Open the cloud\'s own app and check it\'s signed in, then Back Up Now. Or pick another folder.'
        : 'Pick the folder again, or another one.')
}
const fixSpace = (folder) => (kindOf(folder) === 'cloud'
  ? 'Free up space on this computer (a cloud\'s folder keeps a copy here until it\'s uploaded), keep fewer backups, or untick Recordings.'
  : 'Free up space there, keep fewer backups, untick Recordings, or pick a bigger drive.')
const fixWrite = () => (IS_MAC ? 'Choose the folder again with Choose… (macOS asks once to let Bridge AI in), or pick another one.' : 'Check you can make files in that folder, or pick another one.')
function writeFail(e, folder, so = null) {
  if (['ENOSPC', 'EDQUOT'].includes(e?.code)) return fail(so ? `The disk filled up as it backed up: ${sizeOf(so.copied)} of ${sizeOf(so.of)} was copied.` : 'There\'s no space left there.', 'space', fixSpace(folder))
  if (e?.code === 'EROFS') return fail('That folder is read-only.', 'write', fixWrite())
  if (['EACCES', 'EPERM'].includes(e?.code)) return fail('Bridge AI isn\'t allowed to make files in that folder.', 'write', fixWrite())
  if (['ENOENT', 'ENOTDIR', 'ENXIO', 'ENODEV'].includes(e?.code)) return gone(folder)
  if (e?.code === 'EIO') return fail('The drive couldn\'t be written to: it may have been unplugged, or be failing.', 'io', 'Check the drive is plugged in, then Back Up Now. If it fails again, try another drive.')
  if (e?.fix) return e
  return fail(`It couldn't write there (${e?.code || clean(e?.message, 120) || 'unknown'}).`, 'other', 'Back Up Now again. If it fails again, pick another folder, or report a problem in About & Updates.')
}
const said = (e) => ({ error: e.message, code: e.code || 'other', fix: e.fix || null })

// ---------- What goes ----------
// Every file under dir, as paths relative to it (with /): files only, never a link.
async function filesUnder(dir, rel = '') {
  const out = []
  for (const e of await ls(rel ? path.join(dir, ...rel.split('/')) : dir)) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out.push(...await filesUnder(dir, r))
    else if (e.isFile()) out.push(r)
  }
  return out
}
const absOf = (rel) => path.join(DATA, ...rel.split('/'))
// The dictations in a month's file: each line that is one (not a change to one).
const dictationsIn = (text) => String(text || '').split('\n').filter(Boolean).reduce((n, l) => { try { const j = JSON.parse(l); return n + (j && !j.set && typeof j.text === 'string' ? 1 : 0) } catch { return n } }, 0)
// What a backup would hold now: each file ({ p: its path in the data folder, abs, s: size, m: when
// changed, part }), the meetings in it, the dictations, and the meetings still recording (waited).
async function gather(want = parts()) {
  const files = []
  const meetings = []
  const waited = []
  let dictations = 0
  const add = async (rel, part) => {
    try { const st = await fs.promises.stat(absOf(rel)); if (st.isFile()) files.push({ p: rel, abs: absOf(rel), s: st.size, m: Math.round(st.mtimeMs), part }) } catch { /* gone since */ }
  }
  if (want.meetings) {
    for (const e of await ls(MEET)) {
      if (e.isFile()) { if (MEETING_FILES.includes(e.name)) await add(`meetings/${e.name}`, 'meetings'); continue }
      if (!e.isDirectory() || !/^[\w-]+$/.test(e.name)) continue
      const m = await readJsonA(path.join(MEET, e.name, 'meeting.json'))
      if (!m) continue
      // (Never one being written: it waits for the next backup.)
      if (LIVE.includes(m.status)) { waited.push({ id: e.name, title: clean(m.title, 120) }); continue }
      meetings.push({ id: e.name, title: clean(m.title, 200), at: m.startedAt || null, seconds: Math.round(m.seconds || 0) })
      for (const r of await filesUnder(path.join(MEET, e.name))) {
        if (LEFT_OUT.test(r)) continue
        const rec = RECORDING.test(r)
        if (rec && !want.recordings) continue
        await add(`meetings/${e.name}/${r}`, rec ? 'recordings' : 'meetings')
      }
    }
    for (const f of TEMPLATES.files) await add(f, 'meetings')
    for (const d of TEMPLATES.dirs) for (const r of await filesUnder(dataFile(d))) if (!LEFT_OUT.test(r)) await add(`${d}/${r}`, 'meetings')
  }
  if (want.dictations) {
    for (const e of await ls(DICT)) {
      if (!e.isFile() || !MONTH.test(e.name)) continue
      await add(`dictations/${e.name}`, 'dictations')
      dictations += dictationsIn(await fs.promises.readFile(path.join(DICT, e.name), 'utf8').catch(() => ''))
    }
    if (want.recordings) for (const e of await ls(path.join(DICT, 'audio'))) if (e.isFile() && DICT_AUDIO.test(e.name)) await add(`dictations/audio/${e.name}`, 'recordings')
  }
  return { files, meetings, waited, dictations }
}
// What's in it now, by part, for Settings (kept a minute: it looks at every file).
let sized = null
async function sizes() {
  if (sized && Date.now() - sized.at < 60e3) return sized.v
  const g = await gather({ meetings: true, recordings: true, dictations: true })
  const of = (part) => g.files.filter((f) => f.part === part).reduce((a, f) => ({ files: a.files + (part !== 'recordings' || media(f.p) ? 1 : 0), bytes: a.bytes + f.s }), { files: 0, bytes: 0 })
  const v = { meetings: { n: g.meetings.length, ...of('meetings') }, recordings: of('recordings'), dictations: { n: g.dictations, ...of('dictations') }, waiting: g.waited.length }
  sized = { at: Date.now(), v }
  return v
}

// ---------- Contents, copied ----------
const objOf = (mine, h) => path.join(mine, 'files', h.slice(0, 2), h)
async function hashOf(abs) {
  const hash = crypto.createHash('sha256')
  for await (const c of fs.createReadStream(abs, { highWaterMark: 1 << 20 })) hash.update(c)
  return hash.digest('hex')
}
// The contents' names there now (only listed, never read: in a cloud's folder, reading a file can
// download it).
async function objectsIn(mine) {
  const have = new Set()
  for (const d of await ls(path.join(mine, 'files'))) {
    if (!d.isDirectory() || !/^[0-9a-f]{2}$/.test(d.name)) continue
    for (const f of await ls(path.join(mine, 'files', d.name))) if (HASH.test(f.name)) have.add(f.name)
  }
  return have
}
// A rename, tried again for a moment where Windows refuses one (an antivirus scan, a sync client).
async function renameSoon(from, to) {
  for (const wait of [15, 40, 100, 250, null]) {
    try { await fs.promises.rename(from, to); return } catch (e) {
      if (!wait || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e
      await pause(wait)
    }
  }
}
// A file's bytes to `to`, written next to it and renamed into place once all of them are on the disk;
// its SHA-256 worked out as it goes. { h, s }. Nothing half-written is ever left under its name.
async function copyTo(from, to, { mode = 0o600, on = null, expect = null } = {}) {
  await fs.promises.mkdir(path.dirname(to), { recursive: true })
  const tmp = `${to}.${process.pid}-${rand()}.tmp`
  const hash = crypto.createHash('sha256')
  let s = 0
  const fh = await fs.promises.open(tmp, 'w', mode)
  try {
    for await (const c of fs.createReadStream(from, { highWaterMark: 1 << 20 })) {
      hash.update(c)
      for (let off = 0; off < c.length;) off += (await fh.write(c, off, c.length - off)).bytesWritten
      s += c.length
      on?.(c.length)
    }
    await fh.sync()
  } catch (e) { await fh.close().catch(() => {}); await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw e }
  await fh.close()
  const got = hash.digest('hex')
  if (expect && got !== expect) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw fail('A file in the backup doesn\'t match what the backup says it holds.', 'damaged') }
  try { await renameSoon(tmp, to) } catch (e) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw e }
  return { h: got, s }
}
// Into the backup: under its contents' name, unless something has put them there since.
async function copyIn(abs, mine, on) {
  const tmpTo = path.join(mine, 'files', `incoming-${rand()}`)
  const got = await copyTo(abs, tmpTo, { on })
  const to = objOf(mine, got.h)
  if (await exists(to)) await fs.promises.rm(tmpTo, { force: true })
  else { await fs.promises.mkdir(path.dirname(to), { recursive: true }); await renameSoon(tmpTo, to) }
  return got
}
async function writeWhole(file, text) {
  const tmp = `${file}.${process.pid}-${rand()}.tmp`
  const fh = await fs.promises.open(tmp, 'w', 0o600)
  try { await fh.writeFile(text); await fh.sync() } finally { await fh.close() }
  try { await renameSoon(tmp, file) } catch (e) { await fs.promises.rm(tmp, { force: true }).catch(() => {}); throw e }
}
// The newest backup there: each file by its path, as it said it was.
async function lastIndex(mine) {
  const names = (await ls(path.join(mine, 'backups'))).filter((e) => e.isFile() && NAME.test(e.name)).map((e) => e.name).sort(order)
  const j = names.length ? await readJsonA(path.join(mine, 'backups', names.at(-1))) : null
  return new Map((Array.isArray(j?.files) ? j.files : []).filter((f) => f && HASH.test(f.h)).map((f) => [f.p, f]))
}
const stamp = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-')
const readme = (computer) => `Bridge AI backups of ${computer}

Backups of the meetings, recordings and dictations in Bridge AI on ${computer}, made by Back Up to a Folder (${placeEn('backup', { accounts: accountsOn() })}).

This folder isn't encrypted: anyone who can open it can read the meetings' notes and transcripts and play their recordings. Keep it somewhere only you can open.

To bring them back, on this computer or another: in Bridge AI, ${placeEn('backup', { accounts: accountsOn() })} › Restore From a Folder, then pick this folder. Nothing newer there is replaced unless you say so.

What's in it:
  backups/  one file for each backup, naming the files it holds
  files/    each file's contents, named by their SHA-256, written once and never changed

Change nothing in here by hand: Bridge AI keeps the last backups and takes out what none of them needs.
`

// ---------- Backing up ----------
let running = null // { at, how, phase: 'looking' | 'reading' | 'copying' | 'tidying' | 'restoring', done, total, bytes, of, promise }
const runningView = () => (running ? { at: running.at, how: running.how, phase: running.phase, done: running.done, total: running.total, bytes: running.bytes, of: running.of } : null)
// One at a time: asked again while one runs, it's that one.
export function run({ how = 'now' } = {}) {
  if (running?.phase === 'restoring') return Promise.reject(fail('A restore is running: back up once it\'s done.', 'busy', null, 409))
  if (!running) {
    running = { at: new Date().toISOString(), how, phase: 'looking', done: 0, total: 0, bytes: 0, of: 0 }
    running.promise = backUp(how).finally(() => { running = null })
  }
  return running.promise
}
async function backUp(how) {
  const t0 = Date.now()
  const rec = { at: running.at, how }
  const before = state.last
  try {
    Object.assign(rec, await backUpNow(), { ok: true })
    counts.add('backups.ran')
    counts.add(rec.bytes < 1e9 ? 'backups.size.under1gb' : rec.bytes < 1e10 ? 'backups.size.1to10gb' : rec.bytes < 1e11 ? 'backups.size.10to100gb' : 'backups.size.over100gb')
  } catch (e) {
    Object.assign(rec, { ok: false, ...said(e) })
    const full = e.code === 'space'
    const away = ['gone', 'write', 'io'].includes(e.code)
    counts.add(full ? 'backups.failed.space' : away ? 'backups.failed.folder' : 'backups.failed.other')
    console.log(`Back Up to a Folder didn't back up (${[/^[a-z]{2,20}$/.test(e.code || '') ? e.code : null, failures.codesLine(failures.codes(e))].filter(Boolean).join(', ') || 'no code'})`)
    // Told, when it went by itself (once for each reason, not every hour it tries again).
    if (how === 'scheduled' && !(before && !before.ok && before.code === rec.code)) h.notify?.({ kind: 'backup', title: 'Bridge AI couldn\'t back up your meetings', body: [rec.error, rec.fix].filter(Boolean).join(' '), url: '/#settings/backup-folder', tag: 'backup-folder' })
  }
  rec.ms = Date.now() - t0
  state.last = rec
  if (rec.ok) state.lastOk = rec
  state.runs = [rec, ...(Array.isArray(state.runs) ? state.runs : [])].slice(0, 10)
  sized = null
  save()
  return rec
}
async function backUpNow() {
  const folder = state.folder
  if (!folder) throw fail('Pick a folder to back up to first.', 'no-folder')
  if (!(await isDir(folder))) throw gone(folder)
  const want = parts()
  if (!PARTS.some((k) => want[k])) throw fail('Nothing is ticked to back up.', 'nothing', 'Tick Meetings, Recordings or Dictations.')
  const mine = await mineIn(folder)
  try {
    for (const d of ['files', 'backups']) await fs.promises.mkdir(path.join(mine, d), { recursive: true })
    const probe = path.join(mine, `.check-${rand()}.tmp`)
    await fs.promises.writeFile(probe, '')
    await fs.promises.rm(probe, { force: true })
  } catch (e) { throw writeFail(e, folder) }
  const g = await gather(want)
  const was = await lastIndex(mine)
  const have = await objectsIn(mine)
  // What each file's contents are: as the backup before had them when it's the same size, changed
  // at the same time and its contents still there; else read.
  running.phase = 'reading'
  running.total = g.files.length
  const todo = []
  const seen = new Set()
  for (const f of g.files) {
    const b = was.get(f.p)
    if (b && b.s === f.s && b.m === f.m && have.has(b.h)) f.h = b.h
    else {
      try { f.h = await hashOf(f.abs) } catch (e) {
        if (e.code === 'ENOENT') { f.gone = true; running.done++; continue }
        throw fail(`A file here couldn't be read: ${f.p} (${e.code || e.message}).`, 'read', 'Back Up Now again in a moment.')
      }
      if (!have.has(f.h) && !seen.has(f.h)) { seen.add(f.h); todo.push(f) }
    }
    running.done++
  }
  const files = g.files.filter((f) => !f.gone)
  // How much it takes there, before anything is written.
  const need = todo.reduce((n, f) => n + f.s, 0)
  const free = await freeAt(mine)
  if (free != null && need + MARGIN > free) throw fail(`This backup needs ${sizeOf(need)} more there, and ${sizeOf(free)} is free.`, 'space', fixSpace(folder))
  running.phase = 'copying'
  Object.assign(running, { done: 0, total: todo.length, bytes: 0, of: need })
  for (const f of todo) {
    try {
      const got = await copyIn(f.abs, mine, (n) => { running.bytes += n })
      // (Changed since it was read, a month of dictations added to: the backup names what was copied.)
      if (got.h !== f.h) for (const x of files) if (x.h === f.h && x.abs === f.abs) Object.assign(x, { h: got.h, s: got.s })
    } catch (e) {
      if (e.code === 'ENOENT' && !(await exists(f.abs))) { for (const x of files) if (x.abs === f.abs) x.gone = true; continue }
      throw writeFail(e, folder, { copied: running.bytes, of: need })
    }
    running.done++
  }
  const kept = files.filter((f) => !f.gone)
  const at = new Date()
  // (One made in the same second as another gets the next number after it, so the newest is last.)
  const same = (await ls(path.join(mine, 'backups'))).map((e) => e.name).filter((n) => n === `${stamp(at)}.json` || n.startsWith(`${stamp(at)}-`))
  const nth = same.length ? Math.max(...same.map((n) => Number(/-(\d+)\.json$/.exec(n)?.[1] || 1))) + 1 : 1
  const name = nth > 1 ? `${stamp(at)}-${nth}.json` : `${stamp(at)}.json`
  const rec = (part) => kept.filter((f) => f.part === part)
  const body = {
    kind: KIND, v: V, at: at.toISOString(), computer: clean(h.computer?.(), 80) || null, id: idOf(), app: VERSION, parts: want,
    bytes: kept.reduce((n, f) => n + f.s, 0), meetings: g.meetings, dictations: g.dictations, recordings: rec('recordings').filter((f) => media(f.p)).length, recordingBytes: rec('recordings').reduce((n, f) => n + f.s, 0), waited: g.waited,
    files: kept.map(({ p, s, m, h: x }) => ({ p, s, m, h: x })),
  }
  running.phase = 'tidying'
  try {
    // (Written last: a backup names only what's there.)
    await writeWhole(path.join(mine, 'backups', name), JSON.stringify(body))
    const mark = await readJsonA(path.join(mine, MARK))
    if (mark?.kind !== KIND || mark.computer !== body.computer || mark.id !== body.id) await writeWhole(path.join(mine, MARK), JSON.stringify({ kind: KIND, v: V, computer: body.computer, id: body.id, app: VERSION }, null, 2))
    if (!(await exists(path.join(mine, 'README.txt'))) || mark?.computer !== body.computer) await writeWhole(path.join(mine, 'README.txt'), readme(body.computer || 'this computer'))
  } catch (e) { throw writeFail(e, folder) }
  const pruned = await prune(mine, keep())
  return {
    name, folder: tilde(folder), files: kept.length, bytes: body.bytes, copied: todo.length, copiedBytes: need,
    meetings: g.meetings.length, dictations: g.dictations, recordings: body.recordings, recordingBytes: body.recordingBytes,
    waited: g.waited, removed: pruned.removed, problems: pruned.problems,
  }
}
// The last n backups kept; the ones before them taken out, and the contents only they named. A
// backup kept that can't be read (a cloud's not downloaded it yet) leaves every file there this time.
async function prune(mine, n) {
  const problems = []
  const names = (await ls(path.join(mine, 'backups'))).filter((e) => e.isFile() && NAME.test(e.name)).map((e) => e.name).sort(order)
  const drop = names.slice(0, Math.max(0, names.length - n))
  const kept = names.slice(drop.length)
  for (const f of drop) await fs.promises.rm(path.join(mine, 'backups', f), { force: true }).catch((e) => problems.push(`${f} couldn't be taken out (${e.code || e.message}).`))
  const named = new Set()
  for (const f of kept) {
    const j = await readJsonA(path.join(mine, 'backups', f))
    if (!Array.isArray(j?.files)) { problems.push(`The backup ${f} couldn't be read, so nothing else was taken out this time.`); return { removed: drop.length, problems } }
    for (const x of j.files) named.add(x.h)
  }
  let gone = 0
  for (const d of await ls(path.join(mine, 'files'))) {
    const dir = path.join(mine, 'files', d.name)
    if (d.isFile() && /\.tmp$|^incoming-/.test(d.name)) { await fs.promises.rm(dir, { force: true }).catch(() => {}); continue }
    if (!d.isDirectory() || !/^[0-9a-f]{2}$/.test(d.name)) continue
    for (const f of await ls(dir)) {
      if ((HASH.test(f.name) && !named.has(f.name)) || /\.tmp$/.test(f.name)) { await fs.promises.rm(path.join(dir, f.name), { force: true }).then(() => { gone++ }, () => {}) }
    }
  }
  return { removed: drop.length, files: gone, problems }
}

// ---------- On a schedule ----------
// Due: every day or week since the last one that worked, not while a meeting records or is being
// transcribed (after it, rather than during), and an hour after one that failed.
// (The last one that worked to the folder picked now: a folder just picked gets one soon.)
const okAt = () => (state.lastOk && state.lastOk.folder === tilde(state.folder) ? Date.parse(state.lastOk.at) || 0 : 0)
export function due(now = Date.now()) {
  if (every() === 'off' || !state.folder || running || h.busy?.()) return false
  if (now - okAt() < EVERY[every()]) return false
  if (state.last && !state.last.ok && now - (Date.parse(state.last.at) || 0) < RETRY_MS) return false
  return true
}
const nextAt = () => (every() === 'off' || !state.folder ? null : new Date(Math.max(Date.now(), okAt() + EVERY[every()], state.last && !state.last.ok ? (Date.parse(state.last.at) || 0) + RETRY_MS : 0)).toISOString())
let timer = null
export function start() {
  if (timer) return
  const tick = () => { if (due()) run({ how: 'scheduled' }).catch(() => {}) }
  timer = setInterval(tick, TICK_MS)
  timer.unref?.()
  setTimeout(tick, Math.min(TICK_MS, 60e3)).unref?.()
}

// ---------- Settings ----------
const view = (r) => (r ? { at: r.at, how: r.how, ok: !!r.ok, ms: r.ms, name: r.name || null, folder: r.folder || null, files: r.files || 0, bytes: r.bytes || 0, copied: r.copied || 0, copiedBytes: r.copiedBytes || 0, meetings: r.meetings || 0, dictations: r.dictations || 0, recordings: r.recordings || 0, recordingBytes: r.recordingBytes || 0, waited: r.waited || [], removed: r.removed || 0, problems: r.problems || [], error: r.error || null, code: r.code || null, fix: r.fix || null } : null)
export async function status() {
  const folder = state.folder || null
  return {
    folder, shown: folder ? tilde(folder) : null, kind: kindOf(folder), present: folder ? await isDir(folder) : false, sameDisk: await sameDisk(folder),
    every: every(), keep: keep(), keepMost: KEEP.most, parts: parts(),
    // (Never encrypted: said where it's picked.)
    encrypted: false,
    last: view(state.last), lastOk: view(state.lastOk), next: nextAt(), running: runningView(),
    places: await places(), sizes: await sizes(), top: TOP,
  }
}
export async function set(body = {}) {
  if ('folder' in body) {
    if (body.folder == null || String(body.folder).trim() === '') state.folder = null
    else {
      const p = expand(body.folder)
      if (!(await isDir(p))) throw fail(`${tilde(p)} isn't a folder on this computer.`, 'not-folder')
      const d = real(DATA)
      const r = real(p)
      if (r === d || r.startsWith(d + path.sep)) throw fail('Pick a folder outside Bridge AI\'s own folder.', 'inside')
      // (Checked as it's picked: a folder it can't write in says so now, not at the first backup.)
      try { const probe = path.join(p, `.bridge-ai-check-${rand()}.tmp`); await fs.promises.writeFile(probe, ''); await fs.promises.rm(probe, { force: true }) } catch (e) { throw writeFail(e, p) }
      state.folder = p
    }
  }
  if ('every' in body) {
    if (EVERY[body.every] === undefined) throw fail('Pick Off, Every Day or Every Week.', 'every')
    state.every = body.every
  }
  if ('keep' in body) {
    const n = Math.round(Number(body.keep))
    if (!(n >= 1 && n <= KEEP.most)) throw fail(`Keep from 1 to ${KEEP.most} backups.`, 'keep')
    state.keep = n
  }
  if (body.parts && typeof body.parts === 'object') state.parts = { ...parts(), ...Object.fromEntries(PARTS.filter((k) => typeof body.parts[k] === 'boolean').map((k) => [k, body.parts[k]])) }
  idOf()
  save()
  return status()
}
// What Back Up Now would take, before it's asked: everything in it, what may be new (a file changed
// since the last backup, read only when it runs), and what's free there.
export async function estimate() {
  const folder = state.folder
  if (!folder) throw fail('Pick a folder to back up to first.', 'no-folder')
  if (!(await isDir(folder))) throw gone(folder)
  const mine = await mineIn(folder)
  const g = await gather(parts())
  const was = await lastIndex(mine)
  const have = await objectsIn(mine)
  let total = 0
  let upTo = 0
  for (const f of g.files) {
    total += f.s
    const b = was.get(f.p)
    if (!(b && b.s === f.s && b.m === f.m && have.has(b.h))) upTo += f.s
  }
  const free = await freeAt(mine)
  return { total, upTo, free, fits: free == null || upTo + MARGIN <= free, files: g.files.length, first: !was.size, waiting: g.waited.length, fix: free != null && upTo + MARGIN > free ? fixSpace(folder) : null }
}

// ---------- Restore ----------
// The backups in a folder: picked as one computer's, as Bridge AI Backups, or as the folder that's in.
export async function look(folder) {
  const p = expand(folder)
  if (!folder || !(await isDir(p))) throw fail(`${tilde(p)} isn't a folder on this computer.`, 'not-folder')
  const ours = async (d) => (await readJsonA(path.join(d, MARK)))?.kind === KIND
  const dirs = []
  if (await ours(p)) dirs.push(p)
  else for (const top of [p, path.join(p, TOP)]) for (const e of await ls(top)) if (e.isDirectory() && await ours(path.join(top, e.name))) dirs.push(path.join(top, e.name))
  const out = []
  for (const d of [...new Set(dirs)]) {
    const mark = await readJsonA(path.join(d, MARK))
    const list = []
    for (const n of (await ls(path.join(d, 'backups'))).filter((e) => e.isFile() && NAME.test(e.name)).map((e) => e.name).sort(order).reverse()) {
      const j = await readJsonA(path.join(d, 'backups', n))
      if (!j || j.kind !== KIND || !Array.isArray(j.files)) { list.push({ name: n, damaged: true }); continue }
      if (j.v > V) { list.push({ name: n, at: j.at, newer: true }); continue }
      list.push({ name: n, at: j.at, bytes: j.bytes || 0, meetings: Array.isArray(j.meetings) ? j.meetings.length : 0, dictations: j.dictations || 0, recordings: j.recordings || 0, recordingBytes: j.recordingBytes || 0, parts: j.parts || {} })
    }
    out.push({ dir: d, shown: tilde(d), computer: clean(mark?.computer, 80) || path.basename(d), mine: mark?.id === state.id, list })
  }
  if (!out.length) throw fail('There are no Bridge AI backups in that folder. Pick the folder you backed up to, or the Bridge AI Backups folder in it.', 'no-backups', null, 404)
  return { backups: out }
}
// A path a backup may bring back: inside the data folder, in one of its parts, never out of it.
const MAY = /^(meetings\/(memory|people)\.json|meetings\/[\w-]+\/.+|dictations\/\d{4}-\d{2}\.jsonl|dictations\/audio\/[a-z0-9]{8,40}\.wav|meeting-templates\.json|meeting-early\/[^/]+)$/
const mayBring = (p) => typeof p === 'string' && MAY.test(p) && !p.split('/').some((x) => x === '..' || x === '.' || !x) && !p.includes('\\') && !(IS_WIN && /[:*?"<>|]/.test(p))
async function opened(dir, name) {
  if (!NAME.test(String(name || ''))) throw fail('Pick a backup.', 'no-backup')
  const d = expand(dir)
  if ((await readJsonA(path.join(d, MARK)))?.kind !== KIND) throw fail('That isn\'t a folder of Bridge AI backups.', 'not-backup')
  const j = await readJsonA(path.join(d, 'backups', name))
  if (!j || j.kind !== KIND || !Array.isArray(j.files)) throw fail('That backup is damaged: pick another one.', 'damaged')
  if (j.v > V) throw fail('That backup was made by a newer Bridge AI: update this one first.', 'newer')
  const meetings = new Map((Array.isArray(j.meetings) ? j.meetings : []).filter((m) => /^[\w-]+$/.test(String(m?.id || ''))).map((m) => [m.id, m]))
  // (Only what it may bring back, each named by its contents; a meeting only when the backup lists it.)
  const files = j.files.filter((f) => f && mayBring(f.p) && HASH.test(String(f.h)) && Number.isFinite(f.s) && Number.isFinite(f.m)).filter((f) => { const id = /^meetings\/([\w-]+)\//.exec(f.p)?.[1]; return !id || meetings.has(id) })
  return { dir: d, j, files, meetings }
}
// A file here beside the backup's: missing, the same, or changed here later (newer) or before (older).
async function hereOf(f) {
  const abs = absOf(f.p)
  let st
  try { st = await fs.promises.stat(abs) } catch { return { abs, state: 'missing' } }
  if (!st.isFile()) return { abs, state: 'newer' }
  if (st.size === f.s && Math.round(st.mtimeMs) === f.m) return { abs, state: 'same' }
  if (st.size === f.s && (await hashOf(abs).catch(() => null)) === f.h) return { abs, state: 'same' }
  return { abs, state: Math.round(st.mtimeMs) > f.m ? 'newer' : 'older' }
}
// The ids of the dictations in a month's text.
const dictationIds = (text) => new Set(String(text || '').split('\n').map((l) => { try { const j = JSON.parse(l); return j && !j.set && typeof j.text === 'string' ? String(j.id) : null } catch { return null } }).filter(Boolean))
async function dictationsHere() {
  const ids = new Set()
  for (const e of await ls(DICT)) if (e.isFile() && MONTH.test(e.name)) for (const id of dictationIds(await fs.promises.readFile(path.join(DICT, e.name), 'utf8').catch(() => ''))) ids.add(id)
  return ids
}
// What it would do here: each meeting (new; adds what it hasn't; the same; older here, so updated;
// newer here, so kept unless you tick it; recording here, so left), the dictations to add, the lists
// added to, and how much it copies.
async function planOf(o, want, replace = new Set()) {
  const live = new Set()
  const byMeeting = new Map()
  const others = []
  for (const f of o.files) {
    const id = /^meetings\/([\w-]+)\//.exec(f.p)?.[1]
    if (id) { if (!byMeeting.has(id)) byMeeting.set(id, []); byMeeting.get(id).push(f) } else others.push(f)
  }
  const meetings = []
  let bytes = 0
  const writes = []
  for (const [id, fs0] of byMeeting) {
    if (!want.meetings && !want.recordings) break
    const info = o.meetings.get(id)
    const hereMeta = readJson(path.join(MEET, id, 'meeting.json'))
    const isHere = !!hereMeta
    if (hereMeta && LIVE.includes(hereMeta.status)) { live.add(id); meetings.push({ id, title: clean(info?.title || hereMeta.title, 200), at: info?.at || null, state: 'recording-here', files: 0, bytes: 0 }); continue }
    // (Recordings only with their meeting: here already, or brought back now.)
    if (!isHere && !want.meetings) continue
    const mine = fs0.filter((f) => (RECORDING.test(f.p.slice(`meetings/${id}/`.length)) ? want.recordings : want.meetings))
    const states = []
    for (const f of mine) states.push({ f, ...(await hereOf(f)) })
    const newer = states.filter((x) => x.state === 'newer')
    const older = states.filter((x) => x.state === 'older')
    const missing = states.filter((x) => x.state === 'missing')
    const state = !isHere ? 'new' : newer.length ? 'newer-here' : older.length ? 'older-here' : missing.length ? 'adds' : 'same'
    const go = [...missing, ...older, ...(replace.has(id) ? newer : [])]
    const b = go.reduce((n, x) => n + x.f.s, 0)
    bytes += b
    writes.push(...go.map((x) => ({ ...x, unit: id })))
    meetings.push({ id, title: clean(info?.title, 200) || id, at: info?.at || null, state, files: go.length, bytes: b, newer: newer.length, replace: replace.has(id) })
  }
  // Meeting memory, the people, templates: added to; notes before a meeting: as a meeting's files.
  const lists = []
  for (const f of others.filter((x) => /^(meetings\/(memory|people)\.json|meeting-templates\.json|meeting-early\/)/.test(x.p))) {
    if (!want.meetings) continue
    const x = await hereOf(f)
    if (/^meeting-early\//.test(f.p)) { if (x.state === 'missing' || x.state === 'older') { bytes += f.s; writes.push({ f, ...x, unit: 'early' }) } lists.push({ p: f.p, state: x.state }); continue }
    // (Added to: only when the backup has something this hasn't.)
    let st = x.state === 'missing' ? 'new' : x.state === 'same' ? 'same' : 'adds'
    if (st === 'adds') {
      const theirs = await readJsonA(objOf(o.dir, f.h))
      const here = readJson(x.abs)
      if (!theirs || JSON.stringify(merged(f.p, here, theirs)) === JSON.stringify(here)) st = 'same'
    }
    lists.push({ p: f.p, state: st })
    if (st !== 'same') { bytes += f.s; writes.push({ f, ...x, unit: 'list', merge: st === 'adds' }) }
  }
  // Dictations: added by their id.
  const months = others.filter((f) => /^dictations\/\d{4}-\d{2}\.jsonl$/.test(f.p))
  const audio = others.filter((f) => /^dictations\/audio\//.test(f.p))
  const dict = { inBackup: 0, add: 0, here: 0, recordings: 0, months: [] }
  if (want.dictations) {
    const here = await dictationsHere()
    for (const f of months) {
      const text = await fs.promises.readFile(objOf(o.dir, f.h), 'utf8').catch(() => null)
      if (text == null) { dict.months.push({ f, missing: true }); continue }
      const ids = dictationIds(text)
      const add = [...ids].filter((id) => !here.has(id))
      dict.inBackup += ids.size
      dict.here += ids.size - add.length
      dict.add += add.length
      if (add.length) dict.months.push({ f, text, add: new Set(add) })
    }
    if (want.recordings) {
      const will = new Set([...here, ...dict.months.flatMap((m) => [...(m.add || [])])])
      for (const f of audio) {
        const id = path.basename(f.p, '.wav')
        if (!will.has(id)) continue
        const x = await hereOf(f)
        if (x.state === 'missing') { dict.recordings++; bytes += f.s; writes.push({ f, ...x, unit: 'dictation-audio' }) }
      }
    }
  }
  const n = (s) => meetings.filter((m) => m.state === s).length
  return {
    view: {
      from: { computer: clean(o.j.computer, 80) || null, at: o.j.at, mine: o.j.id === state.id, app: o.j.app || null },
      parts: { meetings: o.meetings.size, recordings: o.j.recordings || 0, recordingBytes: o.j.recordingBytes || 0, dictations: o.j.dictations || 0 },
      meetings: meetings.sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))),
      counts: { new: n('new'), adds: n('adds'), same: n('same'), older: n('older-here'), newer: n('newer-here'), recording: n('recording-here') },
      dictations: { inBackup: dict.inBackup, add: dict.add, here: dict.here, recordings: dict.recordings },
      lists,
      bytes, free: await freeAt(DATA, { test: false }),
    },
    writes, dict, live,
  }
}
const wantOf = (p = {}) => Object.fromEntries(PARTS.map((k) => [k, p?.[k] !== false]))
export async function plan({ dir, name, parts: p, replace = [] } = {}) {
  const o = await opened(dir, name)
  return (await planOf(o, wantOf(p), new Set([].concat(replace || []).map(String)))).view
}
// Meeting memory, the people, templates: what the backup has that isn't here, added to what is.
const low = (s) => String(s || '').toLowerCase().replace(/[\s-]+/g, ' ').trim()
function merged(p, here, theirs) {
  if (!here) return theirs
  if (p === 'meetings/memory.json') {
    const terms = Array.isArray(here.terms) ? [...here.terms] : []
    const known = new Set(terms.map((t) => low(t.term)))
    for (const t of Array.isArray(theirs?.terms) ? theirs.terms : []) if (t?.term && !known.has(low(t.term))) { terms.push(t); known.add(low(t.term)) }
    const apart = [...(Array.isArray(here.apart) ? here.apart : [])]
    for (const a of Array.isArray(theirs?.apart) ? theirs.apart : []) if (!apart.some((x) => JSON.stringify(x) === JSON.stringify(a))) apart.push(a)
    return { ...theirs, ...here, terms, apart, aboutYou: here.aboutYou || theirs?.aboutYou || null }
  }
  if (p === 'meetings/people.json') {
    const out = { ...theirs, ...here }
    for (const k of ['merge', 'apart']) {
      const l = [...(Array.isArray(here[k]) ? here[k] : [])]
      for (const a of Array.isArray(theirs?.[k]) ? theirs[k] : []) if (!l.some((x) => JSON.stringify(x) === JSON.stringify(a))) l.push(a)
      out[k] = l
    }
    return out
  }
  if (p === 'meeting-templates.json') {
    const list = Array.isArray(here.templates) ? [...here.templates] : []
    for (const t of Array.isArray(theirs?.templates) ? theirs.templates : []) if (t?.id && !list.some((x) => x?.id === t.id)) list.push(t)
    return { ...here, templates: list }
  }
  return here
}
export async function restore({ dir, name, parts: p, replace = [] } = {}) {
  if (running) throw fail(running.phase === 'restoring' ? 'A restore is running already.' : 'A backup is running: restore once it\'s done.', 'busy', null, 409)
  running = { at: new Date().toISOString(), how: 'restore', phase: 'restoring', done: 0, total: 0, bytes: 0, of: 0 }
  try {
    const o = await opened(dir, name)
    const { view: v, writes, dict } = await planOf(o, wantOf(p), new Set([].concat(replace || []).map(String)))
    const free = v.free
    if (free != null && v.bytes + MARGIN > free) throw fail(`Restoring this needs ${sizeOf(v.bytes)} here, and ${sizeOf(free)} is free.`, 'space-here', 'Free up space on this computer, or untick Recordings.')
    Object.assign(running, { total: writes.length, of: v.bytes })
    const when = stamp(new Date())
    const out = { meetings: [], replaced: [], kept: [], dictations: 0, recordings: 0, files: 0, bytes: 0, keptIn: null, problems: [] }
    const units = new Set()
    for (const w of writes) {
      const obj = objOf(o.dir, w.f.h)
      try {
        if (!(await exists(obj))) throw fail('not there', 'missing')
        if (w.merge) {
          const theirs = JSON.parse(await fs.promises.readFile(obj, 'utf8'))
          const here = readJson(w.abs)
          writeFileAtomic(w.abs, JSON.stringify(merged(w.f.p, here, theirs), null, 2))
        } else {
          // (Copied beside it and checked first; then what's here and replaced is moved aside, kept,
          // and the copy put in its place. A copy that fails leaves what's here as it was.)
          const tmp = `${w.abs}.${rand()}.restore.tmp`
          try {
            await copyTo(obj, tmp, { mode: 0o600, expect: w.f.h, on: (n) => { running.bytes += n } })
            if (w.state !== 'missing') {
              const aside = path.join(KEPT, when, ...w.f.p.split('/'))
              await fs.promises.mkdir(path.dirname(aside), { recursive: true })
              await renameSoon(w.abs, aside)
              out.keptIn = tilde(path.join(KEPT, when))
              if (w.unit !== 'list') out.replaced.push(w.f.p)
            }
            await renameSoon(tmp, w.abs)
          } finally { await fs.promises.rm(tmp, { force: true }).catch(() => {}) }
          await fs.promises.utimes(w.abs, new Date(), new Date(w.f.m)).catch(() => {})
        }
        out.files++
        out.bytes += w.f.s
        if (w.unit === 'dictation-audio' || (RECORDING.test(w.f.p.replace(/^meetings\/[\w-]+\//, '')) && media(w.f.p))) out.recordings++
        if (!['list', 'early', 'dictation-audio'].includes(w.unit)) units.add(w.unit)
      } catch (e) {
        out.problems.push(e.code === 'missing' ? `${w.f.p} isn't in the backup folder (a cloud's folder may still be downloading it).` : e.code === 'damaged' ? `${w.f.p} in the backup doesn't match what it should be, so it was left out.` : `${w.f.p} couldn't be written here (${e.code || e.message}).`)
      }
      running.done++
    }
    // Dictations: each one not here, its lines added to its month (never one here changed).
    for (const m of dict.months) {
      if (m.missing) { out.problems.push(`${m.f.p} isn't in the backup folder (a cloud's folder may still be downloading it).`); continue }
      const lines = m.text.split('\n').filter((l) => { try { return m.add.has(String(JSON.parse(l)?.id)) } catch { return false } })
      if (!lines.length) continue
      const to = absOf(m.f.p)
      try {
        await fs.promises.mkdir(path.dirname(to), { recursive: true })
        const had = await fs.promises.readFile(to, 'utf8').catch(() => '')
        await fs.promises.appendFile(to, `${had && !had.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`, { mode: 0o600 })
        out.dictations += m.add.size
      } catch (e) { out.problems.push(`${m.f.p} couldn't be added to (${e.code || e.message}).`) }
    }
    const v2 = v.meetings.filter((x) => units.has(x.id))
    out.meetings = v2.map((x) => ({ id: x.id, title: x.title, state: x.state }))
    out.kept = v.meetings.filter((x) => x.state === 'newer-here' && !x.replace).map((x) => ({ id: x.id, title: x.title }))
    out.left = v.meetings.filter((x) => x.state === 'recording-here').map((x) => ({ id: x.id, title: x.title }))
    try { h.reloaded?.() } catch { /* read again when next asked */ }
    sized = null
    counts.add('backups.restored')
    return out
  } finally { running = null }
}

// ---------- Routes ----------
// x: { here(req): asked from this computer; viaMachine(req), kept(req), deviceOf(req) }. Backing up
// from this computer or a phone kept here; restoring on the computer itself (it writes into its own
// folder from a folder there). Never through another computer's link.
const wrap = (fn) => async (req, res) => {
  try { res.json(await fn(req, res)) } catch (e) { res.status(e.status >= 400 && e.status < 600 ? e.status : 502).json({ error: e.message, ...(typeof e.code === 'string' ? { code: e.code } : {}), ...(e.fix ? { fix: e.fix } : {}) }) }
}
export function routes(app, x) {
  const mine = (req) => {
    if (x.viaMachine(req)) throw fail('Another computer can\'t do that here.', 'machine', null, 403)
    if (!x.kept(req)) throw fail(`Keep ${x.deviceOf?.(req) || 'that device'} in Bridge AI on ${h.computer?.() || 'this computer'} first.`, 'not-kept', null, 403)
  }
  const hereOnly = (req) => { mine(req); if (!x.here(req)) throw fail('Restore from a folder on the computer itself.', 'here', null, 403) }
  app.get('/api/backup-folder', wrap(async (req) => { mine(req); return { ...(await status()), onComputer: !!x.here(req) } }))
  app.put('/api/backup-folder', wrap(async (req) => { mine(req); return { ...(await set(req.body || {})), onComputer: !!x.here(req) } }))
  app.get('/api/backup-folder/estimate', wrap(async (req) => { mine(req); return estimate() }))
  // Back Up Now: started, and said as it goes (GET above); wait: answered once it's done.
  app.post('/api/backup-folder/run', wrap(async (req) => {
    mine(req)
    const p = run({ how: 'now' })
    if (req.body?.wait === true) return { last: view(await p) }
    p.catch(() => {})
    return { running: runningView() }
  }))
  app.post('/api/backup-folder/look', wrap(async (req) => { hereOnly(req); return look(req.body?.folder) }))
  app.post('/api/backup-folder/plan', wrap(async (req) => { hereOnly(req); return plan(req.body || {}) }))
  app.post('/api/backup-folder/restore', wrap(async (req) => { hereOnly(req); return restore(req.body || {}) }))
}
