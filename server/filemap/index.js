// AI File Map (v1): 100% local, strictly async indexer, entity/meeting linker, and ranked search
// across OneDrive, Dropbox, iCloud Drive, Google Drive, Desktop, Documents, and user-picked folders.
//
// Rules:
// - Never walks any folder without user opt-in (config.fileMap.folders starts empty).
// - Strictly async (fs.promises only): zero sync fs calls on user folders (macOS TCC freeze-safe).
// - Never reads keptOut folders (~/.bridge-ai, ~/.ssh, ~/.gnupg, ~/.aws, Keychains, system dirs),
//   secret files (.env, *.pem, *.key...), symlinks, caches/build dirs, or online-only cloud stubs.
// - Persists index atomically to ~/.bridge-ai/filemap-index.json with mode 0o600.
// - The index stays on this computer. Chief of Staff can search it (the CLI's `bridge files find`), so
//   file names and short passages reach the model Chief of Staff runs on; MCP sees only what's in a Place.
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { DATA, IS_MAC, IS_WIN, dataFile, expand } from '../paths.js'
import { canOpen } from '../files.js'
import { appFolders, cloudOf, guardOf, notFromAfar, skipFor } from '../explorer.js'
import { noteAsked } from '../projects.js'
import { isLockFile } from '../../shared/lockfile.js'
import * as settings from '../settings.js'
import * as meetmemory from '../meetmemory.js'
import * as meetings from '../meetings.js'
import { extractText, isExtractable, kindOfFile, MAIL_FILE } from './extract.js'

const INDEX_VERSION = 1
const INDEX_FILE = dataFile('filemap-index.json')
const MAX_FOLDERS = 30
const MAX_DEPTH = 12
const MAX_FILES_PER_FOLDER = 15000
const WALK_CONCURRENCY = 4
const EXTRACT_MAX_BYTES = 64 * 1024
const EXTRACT_MAX_CHARS = 64 * 1024
// All the words the index keeps, across every file: past it, a file is found by its name only (kept
// in memory, written whole to filemap-index.json and gone through on every search).
const INDEX_MAX_CHARS = 48 * 1024 * 1024

const homeDir = () => os.homedir()
const slash = (p) => String(p || '').split(path.sep).join('/')
const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
export const tilde = (p) => {
  const h = homeDir()
  return under(p, h) ? `~${p.slice(h.length)}` : p
}

// ---------- Exclusions: keptOut, caches, build output, secrets, bundles ----------
const KEPT_OUT_SEGMENTS = new Set(['.ssh', '.gnupg', '.aws'])
const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target',
  '.next', '.nuxt', '.turbo', '.cache', '__pycache__', '.venv', 'venv',
  'Pods', 'DerivedData', '.Trash', '$RECYCLE.BIN', 'System Volume Information',
  '.Spotlight-V100', '.fseventsd', '.TemporaryItems', '.DocumentRevisions-V100',
])
const MAC_SKIP_BUNDLE = /\.(app|bundle|photoslibrary|musiclibrary|tvlibrary|framework|plugin|kext|xcodeproj|xcworkspace|playground|band|logicx|fcpbundle|imovielibrary)$/i
const MAC_DOC_PACKAGE = /\.(key|pages|numbers)$/i
const PARTIAL_EXT = /\.(crdownload|part|download|tmp)$/i
const SECRET_FILE = /^(\.env(\..+)?|id_rsa(\.pub)?|id_ed25519(\.pub)?|id_dsa(\.pub)?|id_ecdsa(\.pub)?|\.netrc|\.npmrc|credentials\.json|secrets\.json)$/i
const SECRET_EXT = /\.(pem|key|p12|pfx|keychain|kdbx)$/i

async function keptOutDirs() {
  const h = homeDir()
  const raw = [
    DATA,
    path.join(h, '.ssh'),
    path.join(h, '.gnupg'),
    path.join(h, '.aws'),
    ...(IS_MAC ? [
      path.join(h, 'Library', 'Keychains'),
      path.join(h, 'Library', 'Cookies'),
      path.join(h, 'Library', 'Containers'),
      path.join(h, 'Library', 'Group Containers'),
      // Your mail and messages: agents get mail only when someone @-mentions it.
      path.join(h, 'Library', 'Mail'),
      path.join(h, 'Library', 'Messages'),
      '/System', '/usr', '/etc', '/private/etc', '/private/var/db', '/dev',
    ] : IS_WIN ? [
      'C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)',
    ] : [
      '/usr', '/etc', '/proc', '/sys', '/dev',
    ]),
  ]
  const resolved = await Promise.all(raw.map((d) => fsp.realpath(d).catch(() => path.resolve(d))))
  return [...new Set([...raw.map((d) => path.resolve(d)), ...resolved])]
}

function hasKeptOutSegment(fullPath) {
  const segs = path.resolve(fullPath).split(path.sep)
  return segs.some((s) => KEPT_OUT_SEGMENTS.has(s))
}

export async function isKeptOut(targetPath) {
  const abs = path.resolve(String(targetPath || ''))
  if (hasKeptOutSegment(abs)) return true
  const real = await fsp.realpath(abs).catch(() => abs)
  if (hasKeptOutSegment(real)) return true
  const dirs = await keptOutDirs()
  return dirs.some((k) => under(abs, k) || under(real, k))
}

function shouldSkipDirName(name) {
  if (!name || name.startsWith('.') || IGNORED_DIRS.has(name)) return true
  if (name.endsWith('.noindex') || MAIL_FILE.test(name)) return true
  if (IS_MAC && MAC_SKIP_BUNDLE.test(name)) return true
  return false
}

function shouldSkipFileName(name) {
  if (!name || name.startsWith('.') || isLockFile(name) || PARTIAL_EXT.test(name)) return true
  if (SECRET_FILE.test(name) || SECRET_EXT.test(name) || MAIL_FILE.test(name)) return true
  if (name === '.DS_Store' || name === 'Thumbs.db' || name === 'desktop.ini') return true
  return false
}

// ---------- Cloud & common folder detection (strictly async, TCC-safe) ----------
const CLOUD_PATTERNS = [
  [/^OneDrive/i, 'OneDrive'],
  [/^(GoogleDrive|Google ?Drive)/i, 'Google Drive'],
  [/^Dropbox/i, 'Dropbox'],
  [/^Box\b/i, 'Box'],
  [/^(iCloud ?Drive|com~apple~CloudDocs)/i, 'iCloud'],
]

export function detectSource(targetPath) {
  const abs = path.resolve(String(targetPath || ''))
  const h = homeDir()
  if (IS_MAC) {
    const icloud = path.join(h, 'Library', 'Mobile Documents')
    if (under(abs, icloud)) return { source: 'iCloud', sourceKind: 'cloud', rootLabel: 'iCloud Drive' }
    const clouds = path.join(h, 'Library', 'CloudStorage')
    if (under(abs, clouds) && abs !== clouds) {
      const top = path.relative(clouds, abs).split(path.sep)[0]
      const hit = CLOUD_PATTERNS.find(([re]) => re.test(top))
      return { source: hit ? hit[1] : top, sourceKind: 'cloud', rootLabel: top }
    }
  }
  for (const v of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
    if (process.env[v] && under(abs, path.resolve(process.env[v]))) {
      return { source: 'OneDrive', sourceKind: 'cloud', rootLabel: path.basename(path.resolve(process.env[v])) }
    }
  }
  if (under(abs, h) && abs !== h) {
    const top = path.relative(h, abs).split(path.sep)[0]
    const hit = CLOUD_PATTERNS.find(([re]) => re.test(top))
    if (hit) return { source: hit[1], sourceKind: 'cloud', rootLabel: top }
    if (['Desktop', 'Documents', 'Downloads'].includes(top)) {
      return { source: top, sourceKind: 'common', rootLabel: top }
    }
  }
  const base = path.basename(abs) || abs
  const hit = CLOUD_PATTERNS.find(([re]) => re.test(base))
  if (hit) return { source: hit[1], sourceKind: 'cloud', rootLabel: base }
  return { source: 'Local', sourceKind: 'local', rootLabel: base }
}

// Suggest existing cloud & common folders WITHOUT opening/listing inside protected folders (TCC-safe).
export async function detectSuggestedFolders(configured = []) {
  const h = homeDir()
  const addedSet = new Set(configured.map((f) => path.resolve(f)))
  const out = []
  const seen = new Set()
  const push = (dir, label, source, kind) => {
    const abs = path.resolve(dir)
    if (seen.has(abs)) return
    seen.add(abs)
    out.push({
      path: abs,
      displayPath: tilde(abs),
      label,
      source,
      kind, // 'cloud' | 'common'
      added: addedSet.has(abs),
      guard: guardOf(abs),
    })
  }

  // Cloud folders on macOS: list ~/Library and ~/Library/CloudStorage names only (never enters them).
  if (IS_MAC) {
    const lib = path.join(h, 'Library')
    const libEnts = await fsp.readdir(lib, { withFileTypes: true }).catch(() => [])
    if (libEnts.some((d) => d.name === 'Mobile Documents')) {
      push(path.join(lib, 'Mobile Documents', 'com~apple~CloudDocs'), 'iCloud Drive', 'iCloud', 'cloud')
    }
    if (libEnts.some((d) => d.name === 'CloudStorage')) {
      const csDir = path.join(lib, 'CloudStorage')
      const csEnts = await fsp.readdir(csDir, { withFileTypes: true }).catch(() => [])
      for (const d of csEnts) {
        if (!d.isDirectory() || d.name.startsWith('.')) continue
        const full = path.join(csDir, d.name)
        const src = detectSource(full)
        push(full, d.name.replace(/-/g, ' – '), src.source, 'cloud')
      }
    }
  }

  // OneDrive env vars (Windows / cross-platform).
  for (const v of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
    if (!process.env[v]) continue
    const full = path.resolve(process.env[v])
    const st = await fsp.stat(full).catch(() => null)
    if (st?.isDirectory()) push(full, path.basename(full) || 'OneDrive', 'OneDrive', 'cloud')
  }

  // Home folder entries (readdir on HOME itself is not TCC-protected; never stats inside Desktop/Documents).
  const homeEnts = await fsp.readdir(h, { withFileTypes: true }).catch(() => [])
  for (const d of homeEnts) {
    if (d.name.startsWith('.')) continue
    const isDir = d.isDirectory()
    if (!isDir) continue
    const full = path.join(h, d.name)
    const cloudHit = CLOUD_PATTERNS.find(([re]) => re.test(d.name))
    if (cloudHit) push(full, d.name, cloudHit[1], 'cloud')
  }
  for (const name of ['Desktop', 'Documents', 'Downloads']) {
    if (homeEnts.some((d) => d.name === name && d.isDirectory())) {
      push(path.join(h, name), name, name, 'common')
    }
  }

  return out
}

// ---------- Atomic async persistence (mode 0o600) ----------
let saveSeq = 0
async function writeIndexAtomic(filePath, data) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 }).catch(() => {})
  const tmp = `${filePath}.${process.pid}-${(saveSeq++).toString(36)}.tmp`
  let fh = null
  try {
    fh = await fsp.open(tmp, 'w', 0o600)
    if (!IS_WIN) await fh.chmod(0o600).catch(() => {})
    await fh.writeFile(data, 'utf8')
    await fh.sync().catch(() => {})
    await fh.close()
    fh = null
    await fsp.rename(tmp, filePath)
    if (!IS_WIN) await fsp.chmod(filePath, 0o600).catch(() => {})
  } catch (e) {
    if (fh) await fh.close().catch(() => {})
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

// ---------- Text & tokenization helpers ----------
const STOP_WORDS = new Set((
  'a an and are as at be by for from has have how i in is it its me my of on or our related show tell that the their them there these this to us was we what where which who with you your '
  + 'find search look file files folder folders document documents meeting meetings call sync review update notes'
).split(' '))

const MEETING_STOP = new Set((
  'meeting meetings call sync with and the for re fw fwd weekly daily monthly quarterly review update chat intro interview round team catch catchup check discussion invite zoom teams meet google microsoft online new from via about our your notes'
).split(' '))

const KIND_HINTS = new Map([
  ['deck', new Set(['deck', 'pdf'])],
  ['decks', new Set(['deck', 'pdf'])],
  ['slide', new Set(['deck', 'pdf'])],
  ['slides', new Set(['deck', 'pdf'])],
  ['presentation', new Set(['deck', 'pdf'])],
  ['pptx', new Set(['deck'])],
  ['sheet', new Set(['sheet'])],
  ['sheets', new Set(['sheet'])],
  ['spreadsheet', new Set(['sheet'])],
  ['spreadsheets', new Set(['sheet'])],
  ['excel', new Set(['sheet'])],
  ['xlsx', new Set(['sheet'])],
  ['csv', new Set(['sheet'])],
  ['doc', new Set(['doc', 'text'])],
  ['docs', new Set(['doc', 'text'])],
  ['document', new Set(['doc', 'text', 'pdf'])],
  ['docx', new Set(['doc'])],
  ['pdf', new Set(['pdf'])],
  ['pdfs', new Set(['pdf'])],
  ['markdown', new Set(['doc', 'text'])],
  ['md', new Set(['doc', 'text'])],
  ['note', new Set(['doc', 'text'])],
  ['notes', new Set(['doc', 'text'])],
  ['image', new Set(['image'])],
  ['picture', new Set(['image'])],
  ['photo', new Set(['image'])],
])

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const normStr = (s) => String(s || '').normalize('NFC').toLowerCase()
const splitWords = (s) => normStr(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2')).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

function buildWordRegex(term) {
  const clean = normStr(term).trim()
  if (clean.length < 2) return null
  const parts = clean.split(/[\s_-]+/).filter(Boolean).map(escRe)
  if (!parts.length) return null
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join('[\\s_.-]+')})(?![\\p{L}\\p{N}])`, 'giu')
}

function countMatches(text, re) {
  if (!text || !re) return 0
  re.lastIndex = 0
  let count = 0
  while (re.exec(text) !== null) {
    count++
    if (count >= 50) break
  }
  return count
}

// ---------- Entity & Meeting Context Snapshot ----------
let lastMemoryMtime = 0

async function loadLinkingContext() {
  // Reload meetmemory cache if memory.json changed on disk outside the process API.
  const memFile = dataFile('meetings', 'memory.json')
  const st = await fsp.stat(memFile).catch(() => null)
  if (st && st.mtimeMs !== lastMemoryMtime) {
    lastMemoryMtime = st.mtimeMs
    meetmemory.reload()
  }

  const memTerms = meetmemory.list()
  const rawMeetings = meetings.list()

  // Map canonical entity name (lowercase) -> entity descriptor
  const entityMap = new Map()
  const addEntity = (name, kind, aliases = [], meetingIds = []) => {
    const clean = String(name || '').trim()
    if (clean.length < 3 || MEETING_STOP.has(normStr(clean))) return
    const key = normStr(clean)
    let cur = entityMap.get(key)
    if (!cur) {
      cur = { name: clean, kind: kind || 'term', aliases: new Set([clean]), meetingIds: new Set() }
      entityMap.set(key, cur)
    }
    if (kind && cur.kind === 'term') cur.kind = kind
    for (const a of aliases) {
      const ca = String(a || '').trim()
      if (ca.length >= 3 && !MEETING_STOP.has(normStr(ca))) cur.aliases.add(ca)
    }
    // For multi-word person names ("Priya Shah"), also allow first name ("Priya", len >= 4) as an alias
    // so files like "Priya_notes.md" match "Priya Shah" when unambiguous.
    if (kind === 'person' && /\s/.test(clean)) {
      const first = clean.split(/\s+/)[0]
      if (first.length >= 4 && !MEETING_STOP.has(normStr(first))) cur.aliases.add(first)
    }
    for (const mid of meetingIds) if (mid) cur.meetingIds.add(mid)
  }

  for (const t of memTerms) {
    addEntity(t.term, t.kind || 'term', t.also || [], t.meetings || [])
  }

  // Extract structured meeting descriptors and register attendees / tags as linkable entities too.
  const meetingList = []
  for (const m of rawMeetings) {
    if (!m?.id || m.archived) continue
    const title = String(m.title || m.event?.title || '').trim()
    const people = [...new Set([...(m.people || []), ...(m.event?.attendees || [])].map((x) => String(x || '').trim()).filter(Boolean))]
    const tags = [...new Set((m.tags || []).map((x) => String(x || '').trim()).filter(Boolean))]
    const emails = [...new Set((m.event?.emails || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean))]
    const domainOrgs = emails.map((e) => {
      const dom = e.split('@')[1]
      return dom ? meetmemory.orgOfDomain(dom) : null
    }).filter(Boolean)

    for (const p of people) addEntity(p, 'person', [], [m.id])
    for (const tg of tags) addEntity(tg, 'org', [], [m.id])
    for (const org of domainOrgs) addEntity(org, 'org', [], [m.id])

    const titleTokens = [...new Set(splitWords(`${title} ${m.event?.title || ''}`).filter((w) => w.length >= 4 && !MEETING_STOP.has(w)))]
    const linkedPaths = new Set((m.links || []).filter((l) => l.kind === 'file' && l.path).map((l) => path.resolve(l.path)))
    const startedMs = Date.parse(m.startedAt || m.event?.start || '') || 0

    meetingList.push({
      id: m.id,
      title: title || 'Meeting',
      startedAt: m.startedAt || null,
      startedMs,
      people,
      tags: [...new Set([...tags, ...domainOrgs])],
      titleTokens,
      linkedPaths,
    })
  }

  // Remove ambiguous first-name aliases shared by 2+ people.
  const firstCounts = new Map()
  for (const e of entityMap.values()) {
    if (e.kind !== 'person') continue
    const first = normStr(e.name.split(/\s+/)[0])
    firstCounts.set(first, (firstCounts.get(first) || 0) + 1)
  }

  const entities = []
  for (const e of entityMap.values()) {
    const regexes = []
    for (const a of e.aliases) {
      const low = normStr(a)
      if (e.kind === 'person' && !/\s/.test(a) && (firstCounts.get(low) || 0) > 1 && low !== normStr(e.name)) continue
      const re = buildWordRegex(a)
      if (re) regexes.push({ alias: a, re, full: normStr(a) === normStr(e.name) })
    }
    if (regexes.length) {
      entities.push({
        name: e.name,
        kind: e.kind,
        meetingIds: [...e.meetingIds],
        regexes,
      })
    }
  }

  return { entities, meetings: meetingList }
}

function linkEntry(entry, ctx) {
  const nameText = entry.name.replace(/[_.-]+/g, ' ')
  const pathText = entry.relPath.replace(/[/\\_.-]+/g, ' ')
  const bodyText = entry.text || ''

  const matchedEntities = []
  for (const ent of ctx.entities) {
    let where = null
    let count = 0
    for (const { re } of ent.regexes) {
      const cn = countMatches(nameText, re)
      const cp = countMatches(pathText, re)
      const cb = bodyText ? countMatches(bodyText, re) : 0
      const total = cn + cp + cb
      if (total > 0) {
        count += total
        if (cn > 0) where = 'name'
        else if (cp > 0 && where !== 'name') where = 'path'
        else if (!where) where = 'text'
      }
    }
    if (count > 0) {
      matchedEntities.push({ name: ent.name, kind: ent.kind, where, count, meetingIds: ent.meetingIds })
    }
  }

  const whereRank = { name: 3, path: 2, text: 1 }
  matchedEntities.sort((a, b) => (whereRank[b.where] - whereRank[a.where]) || (b.count - a.count) || a.name.localeCompare(b.name))
  const topEntities = matchedEntities.slice(0, 12)
  const entityNameSet = new Set(topEntities.map((e) => normStr(e.name)))

  const fileTokens = new Set([...splitWords(nameText), ...splitWords(pathText)])
  const bodyLow = normStr(bodyText)
  const resolvedPath = path.resolve(entry.path)

  const matchedMeetings = []
  for (const m of ctx.meetings) {
    let score = 0
    const reasons = []

    if (m.linkedPaths.has(resolvedPath)) {
      score += 100
      reasons.push(`Linked to "${m.title}"`)
    }

    const hitPeople = m.people.filter((p) => entityNameSet.has(normStr(p)))
    if (hitPeople.length) {
      score += hitPeople.length * 30
      reasons.push(`Mentions ${hitPeople.slice(0, 2).join(', ')}`)
    }

    const hitTags = m.tags.filter((tg) => entityNameSet.has(normStr(tg)))
    if (hitTags.length) {
      score += hitTags.length * 35
      reasons.push(`About ${hitTags.slice(0, 2).join(', ')}`)
    }

    const hitTitle = m.titleTokens.filter((tok) => fileTokens.has(tok) || (bodyLow && bodyLow.includes(tok)))
    if (hitTitle.length) {
      score += hitTitle.length * 18
      if (!reasons.length) reasons.push(`Matches "${hitTitle.slice(0, 2).join(' ')}"`)
    }

    // Memory terms that directly belong to this meeting
    const viaMemory = topEntities.filter((e) => e.meetingIds.includes(m.id))
    if (viaMemory.length) {
      score += viaMemory.length * 22
      if (!reasons.length) reasons.push(`Mentions ${viaMemory[0].name}`)
    }

    // Recency bonus if file was modified near the meeting (±7 days) and already has a topical match
    if (score > 0 && m.startedMs && entry.mtimeMs && Math.abs(entry.mtimeMs - m.startedMs) <= 7 * 86400e3) {
      score += 15
    }

    if (score >= 25) {
      matchedMeetings.push({ id: m.id, title: m.title, startedAt: m.startedAt, reason: reasons[0] || m.title, score })
    }
  }

  matchedMeetings.sort((a, b) => b.score - a.score || String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
  const topMeetings = matchedMeetings.slice(0, 8)

  return {
    entities: topEntities.map((e) => e.name),
    entityDetails: topEntities.map(({ name, kind, where, count }) => ({ name, kind, where, count })),
    meetingIds: topMeetings.map((m) => m.id),
    meetings: topMeetings.map(({ id, title, startedAt, reason }) => ({ id, title, startedAt, reason })),
  }
}

// ---------- Snippet builder ----------
function makeSnippet(text, terms = [], maxLen = 150) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  const low = normStr(s)
  let bestAt = -1
  for (const term of terms) {
    if (!term || term.length < 2) continue
    const idx = low.indexOf(normStr(term))
    if (idx >= 0 && (bestAt < 0 || idx < bestAt)) bestAt = idx
  }
  if (bestAt < 0) return s.length > maxLen ? `${s.slice(0, maxLen - 1).trimEnd()}…` : s
  const start = Math.max(0, bestAt - 45)
  const end = Math.min(s.length, start + maxLen)
  let out = s.slice(start, end).trim()
  if (start > 0) out = `…${out}`
  if (end < s.length) out = `${out}…`
  return out
}

// ---------- Bounded concurrency limiter ----------
function limiter(max) {
  let busy = 0
  const queue = []
  return async (fn) => {
    if (busy >= max) await new Promise((r) => queue.push(r))
    busy++
    try { return await fn() } finally { busy--; queue.shift()?.() }
  }
}

// ---------- Indexer State & Core Engine ----------
let loaded = false
let loadingPromise = null
let folders = [] // canonical resolved folder paths
let entries = new Map() // absPath -> FileEntry
let lastIndexedAt = null
let folderErrors = {} // folderPath -> { code, message }
let folderSkipped = {} // folderPath -> what its walk didn't go into (Library, a cloud drive, Documents…)
let indexing = false
let activeRun = null
let rerunQueued = false
let progress = { totalFolders: 0, doneFolders: 0, scannedFiles: 0, extractedFiles: 0, skippedUnchanged: 0, prunedFiles: 0 }

async function loadState() {
  if (loaded) return
  if (loadingPromise) return loadingPromise
  loadingPromise = (async () => {
    let saved = null
    try {
      const raw = await fsp.readFile(INDEX_FILE, 'utf8')
      saved = JSON.parse(raw)
    } catch { /* fresh index */ }

    const cfgFolders = settings.readUser()?.fileMap?.folders
    const rawFolders = Array.isArray(cfgFolders)
      ? cfgFolders
      : Array.isArray(saved?.folders) ? saved.folders : []

    const cleanFolders = []
    for (const f of rawFolders) {
      if (typeof f !== 'string' || !f.trim()) continue
      const abs = path.resolve(expand(f.trim()))
      if (await isKeptOut(abs)) continue
      if (!cleanFolders.includes(abs)) cleanFolders.push(abs)
    }
    folders = cleanFolders
    lastIndexedAt = saved?.lastIndexedAt || null
    folderErrors = (saved?.errors && typeof saved.errors === 'object') ? saved.errors : {}
    folderSkipped = (saved?.skipped && typeof saved.skipped === 'object') ? saved.skipped : {}
    entries = new Map()

    if (Array.isArray(saved?.entries)) {
      for (const e of saved.entries) {
        if (!e?.path || !e?.rootPath) continue
        if (!folders.includes(e.rootPath)) continue
        if (hasKeptOutSegment(e.path)) continue
        entries.set(e.path, e)
      }
    }
    loaded = true
    loadingPromise = null
  })()
  return loadingPromise
}

async function persistState() {
  const payload = {
    version: INDEX_VERSION,
    folders,
    lastIndexedAt,
    errors: folderErrors,
    skipped: folderSkipped,
    entries: [...entries.values()],
  }
  await writeIndexAtomic(INDEX_FILE, JSON.stringify(payload))
}

function saveConfigFolders() {
  try {
    settings.patch({ fileMap: { folders: [...folders] } })
  } catch { /* config write failed; index file still holds folders */ }
}

// Reset in-memory cache (mainly useful when switching state in tests if needed)
export function hasFolders() {
  if (loaded) return folders.length > 0
  const cfgFolders = settings.readUser()?.fileMap?.folders
  return Array.isArray(cfgFolders) && cfgFolders.length > 0
}

// keep: what this run may still keep ({ budget: words left, skipped: folder -> what it didn't go into }).
async function indexSingleFolder(rootPath, { force = false, seen, ctx, runStats, keep }) {
  const realRoot = await fsp.realpath(rootPath).catch((e) => { throw e })
  if (await isKeptOut(realRoot)) {
    throw Object.assign(new Error('Bridge AI keeps out of this folder: it holds sensitive files'), { code: 'keptOut', status: 403 })
  }
  const stRoot = await fsp.lstat(realRoot)
  if (!stRoot.isDirectory()) throw new Error('Not a folder')

  const srcInfo = detectSource(rootPath)
  const inCloud = !!cloudOf(rootPath) || srcInfo.sourceKind === 'cloud'
  const kept = await keptOutDirs()
  const isKeptFast = (p) => hasKeptOutSegment(p) || kept.some((k) => under(p, k))
  // What a walk from above doesn't go into, as Files' own (explorer.js skipFor): other apps' files
  // (your Library on a Mac, AppData on Windows, snaps, Flatpak apps, caches and the Trash on Linux), a
  // cloud drive (its stand-ins would download), a folder macOS hasn't asked about, other drives. Added
  // on its own, it's walked. Each is named in the folder's status (skipped).
  const skipAbove = skipFor(realRoot)
  const skipped = new Set()

  const discovered = []
  const walk = async (dir, depth) => {
    if (depth > MAX_DEPTH || discovered.length >= MAX_FILES_PER_FOLDER) return
    let dirents
    try {
      dirents = await fsp.readdir(dir, { withFileTypes: true })
    } catch (e) {
      if (dir === realRoot) throw e
      return
    }
    for (const d of dirents) {
      if (discovered.length >= MAX_FILES_PER_FOLDER) break
      if (d.isSymbolicLink()) continue // strictly skip symlinks to avoid traversal loops & escapes
      const full = path.join(dir, d.name)
      if (isKeptFast(full)) continue

      if (d.isDirectory()) {
        const away = skipAbove(full)
        if (away) { skipped.add(away); continue }
        if (IS_MAC && MAC_DOC_PACKAGE.test(d.name)) {
          // Record Keynote/Pages/Numbers packages by name only without walking inside.
          const st = await fsp.lstat(full).catch(() => null)
          if (st && !st.isSymbolicLink()) discovered.push({ full, name: d.name, st, isPackage: true })
          continue
        }
        if (shouldSkipDirName(d.name)) continue
        await walk(full, depth + 1)
      } else if (d.isFile()) {
        if (shouldSkipFileName(d.name)) continue
        const st = await fsp.lstat(full).catch(() => null)
        if (!st || st.isSymbolicLink() || !st.isFile()) continue
        discovered.push({ full, name: d.name, st, isPackage: false })
      }
    }
  }

  await walk(realRoot, 0)
  // (Other apps' folders inside a hidden one, Linux's ~/.var/app and ~/.local/share/Trash, aren't
  // reached to be named: named when they're there.)
  for (const a of appFolders()) {
    if (a.dir !== realRoot && under(a.dir, realRoot) && !skipped.has(a.name) && await fsp.stat(a.dir).then((st) => st.isDirectory(), () => false)) skipped.add(a.name)
  }
  keep.skipped[rootPath] = [...skipped]

  const runOne = limiter(WALK_CONCURRENCY)
  await Promise.all(discovered.map((item) => runOne(async () => {
    runStats.scannedFiles++
    progress.scannedFiles = runStats.scannedFiles
    const { full, name, st, isPackage } = item
    seen.add(full)
    const relPath = slash(path.relative(realRoot, full))
    const ext = path.extname(name).toLowerCase()
    const onlineOnly = Boolean((inCloud || cloudOf(full)) && !IS_WIN && !isPackage && st.size > 0 && st.blocks === 0)

    const prev = entries.get(full)
    const unchanged = !force && prev && prev.rootPath === rootPath && prev.mtimeMs === st.mtimeMs && prev.size === st.size && prev.onlineOnly === onlineOnly

    let text = ''
    if (unchanged) {
      text = prev.text || ''
      runStats.skippedUnchanged++
      progress.skippedUnchanged = runStats.skippedUnchanged
    } else if (!onlineOnly && !isPackage && isExtractable(full)) {
      const res = await extractText(full, { maxBytes: EXTRACT_MAX_BYTES, maxChars: EXTRACT_MAX_CHARS, size: st.size })
      text = res.text || ''
      runStats.extractedFiles++
      progress.extractedFiles = runStats.extractedFiles
    } else {
      runStats.extractedFiles++
      progress.extractedFiles = runStats.extractedFiles
    }

    if (text.length > keep.budget) text = ''
    keep.budget -= text.length
    const dirRel = path.dirname(relPath)
    const folderCrumb = dirRel && dirRel !== '.' ? dirRel.split('/').join(' › ') : ''
    const sourceLabel = folderCrumb ? `${srcInfo.rootLabel} › ${folderCrumb}` : srcInfo.rootLabel

    const draft = {
      path: full,
      relPath,
      rootPath,
      name,
      ext,
      kind: kindOfFile(name),
      source: srcInfo.source,
      sourceKind: srcInfo.sourceKind,
      sourceLabel,
      size: st.size,
      mtimeMs: st.mtimeMs,
      onlineOnly,
      text,
      wordCount: text ? text.split(/\s+/).filter(Boolean).length : 0,
      indexedAt: unchanged && prev?.indexedAt ? prev.indexedAt : new Date().toISOString(),
    }

    const links = linkEntry(draft, ctx)
    entries.set(full, { ...draft, ...links })
  })))
}

export async function reindex({ force = false } = {}) {
  await loadState()
  if (activeRun) {
    rerunQueued = true
    await activeRun
    return status()
  }

  const run = (async () => {
    const t0 = Date.now()
    indexing = true
    const runStats = { scannedFiles: 0, extractedFiles: 0, skippedUnchanged: 0, prunedFiles: 0 }
    const keep = { budget: INDEX_MAX_CHARS, skipped: {} }
    progress = { totalFolders: folders.length, doneFolders: 0, ...runStats }

    try {
      const ctx = await loadLinkingContext()
      const seen = new Set()
      const nextErrors = {}
      const activeFolders = [...folders]

      for (const folderPath of activeFolders) {
        try {
          await indexSingleFolder(folderPath, { force, seen, ctx, runStats, keep })
        } catch (e) {
          nextErrors[folderPath] = {
            code: e.code || 'error',
            message: e.code === 'EPERM' || e.code === 'EACCES'
              ? `Permission denied reading ${tilde(folderPath)}`
              : e.code === 'ENOENT'
                ? `Folder not found: ${tilde(folderPath)}`
                : String(e.message || e),
          }
        }
        progress.doneFolders++
      }

      // Prune entries that were deleted from disk or belong to folders no longer configured.
      // If a folder errored temporarily (e.g. EPERM), keep its existing entries untouched unless removed.
      for (const [p, entry] of entries) {
        if (!folders.includes(entry.rootPath)) {
          entries.delete(p)
          runStats.prunedFiles++
          continue
        }
        if (nextErrors[entry.rootPath]) continue
        if (!seen.has(p)) {
          entries.delete(p)
          runStats.prunedFiles++
        }
      }
      progress.prunedFiles = runStats.prunedFiles
      folderErrors = nextErrors
      folderSkipped = keep.skipped
      lastIndexedAt = new Date().toISOString()
      await persistState()
      return { ...runStats, durationMs: Date.now() - t0 }
    } finally {
      indexing = false
      activeRun = null
      if (rerunQueued) {
        rerunQueued = false
        void reindex({ force: false }).catch(() => {})
      }
    }
  })()

  activeRun = run
  const stats = await run
  return { ...(await status()), lastRun: stats }
}

export function triggerReindex({ force = false } = {}) {
  const p = reindex({ force }).catch(() => null)
  return p
}

// ---------- Folder management ----------
export async function addFolder(rawPath, { wait = false, here = true } = {}) {
  await loadState()
  const input = String(rawPath || '').trim()
  if (!input) throw Object.assign(new Error('Choose a folder to add'), { status: 400 })
  const abs = path.resolve(expand(input))
  if (abs === path.parse(abs).root) throw Object.assign(new Error('Pick a subfolder rather than the whole drive'), { status: 400 })
  if (await isKeptOut(abs)) {
    throw Object.assign(new Error('Bridge AI keeps out of this folder: it holds sensitive keys or system files'), { status: 403, code: 'keptOut' })
  }
  notFromAfar(abs, { here })

  const st = await fsp.lstat(abs).catch((e) => e)
  if (st?.code === 'EPERM' || st?.code === 'EACCES') {
    throw Object.assign(new Error(`Permission denied accessing ${tilde(abs)}`), { status: 403, code: 'EPERM' })
  }
  if (!st?.isDirectory?.()) {
    // Allow symlinked root ONLY if its real target is a non-keptOut directory (e.g. /var -> /private/var on macOS).
    const stFollow = await fsp.stat(abs).catch(() => null)
    if (!stFollow?.isDirectory()) throw Object.assign(new Error(`Folder not found: ${tilde(abs)}`), { status: 404 })
  }
  const real = await fsp.realpath(abs).catch(() => abs)
  if (await isKeptOut(real)) {
    throw Object.assign(new Error('Bridge AI keeps out of this folder: it holds sensitive keys or system files'), { status: 403, code: 'keptOut' })
  }

  // Picked here, where macOS's question about it (Desktop, Documents…) comes up now, with you at it.
  if (here) noteAsked(real)
  if (!folders.includes(real)) {
    if (folders.length >= MAX_FOLDERS) throw Object.assign(new Error(`AI File Map supports up to ${MAX_FOLDERS} folders. Remove one first.`), { status: 400 })
    folders = [...folders, real]
    saveConfigFolders()
    await persistState()
  }

  if (wait) return reindex()
  void triggerReindex()
  return status()
}

export async function removeFolder(rawPath) {
  await loadState()
  const input = String(rawPath || '').trim()
  if (!input) throw Object.assign(new Error('Specify a folder to remove'), { status: 400 })
  const abs = path.resolve(expand(input))
  const real = await fsp.realpath(abs).catch(() => abs)
  const drop = new Set([abs, real])
  if (IS_MAC && (abs.startsWith('/var/') || abs.startsWith('/tmp/'))) drop.add(`/private${abs}`)
  if (IS_MAC && abs.startsWith('/private/')) drop.add(abs.slice('/private'.length))

  folders = folders.filter((f) => !drop.has(f))
  delete folderErrors[abs]
  delete folderErrors[real]

  // Immediately scrub every indexed entry belonging to the removed folder.
  let scrubbed = 0
  for (const [p, e] of entries) {
    if (drop.has(e.rootPath) || under(p, abs) || under(p, real)) {
      entries.delete(p)
      scrubbed++
    }
  }
  saveConfigFolders()
  await persistState()
  return { ...(await status()), scrubbed }
}

export async function setFolders(list = [], { wait = false, here = true } = {}) {
  await loadState()
  if (!Array.isArray(list)) throw Object.assign(new Error('folders must be a list of paths'), { status: 400 })
  const next = []
  for (const raw of list) {
    const input = String(raw || '').trim()
    if (!input) continue
    const abs = path.resolve(expand(input))
    if (await isKeptOut(abs)) {
      throw Object.assign(new Error(`Bridge AI keeps out of ${tilde(abs)}: it holds sensitive keys or system files`), { status: 403, code: 'keptOut' })
    }
    notFromAfar(abs, { here })
    const real = await fsp.realpath(abs).catch(() => abs)
    if (await isKeptOut(real)) {
      throw Object.assign(new Error(`Bridge AI keeps out of ${tilde(abs)}: it holds sensitive keys or system files`), { status: 403, code: 'keptOut' })
    }
    const st = await fsp.stat(real).catch((e) => e)
    if (st?.code === 'EPERM' || st?.code === 'EACCES') {
      throw Object.assign(new Error(`Permission denied accessing ${tilde(abs)}`), { status: 403, code: 'EPERM' })
    }
    if (!st?.isDirectory?.()) throw Object.assign(new Error(`Folder not found: ${tilde(abs)}`), { status: 404 })
    if (here) noteAsked(real)
    if (!next.includes(real)) next.push(real)
  }
  if (next.length > MAX_FOLDERS) throw Object.assign(new Error(`AI File Map supports up to ${MAX_FOLDERS} folders.`), { status: 400 })

  const nextSet = new Set(next)
  for (const [p, e] of entries) {
    if (!nextSet.has(e.rootPath)) entries.delete(p)
  }
  for (const k of Object.keys(folderErrors)) {
    if (!nextSet.has(k)) delete folderErrors[k]
  }
  folders = next
  saveConfigFolders()
  await persistState()

  if (!folders.length) return status()
  if (wait) return reindex()
  void triggerReindex()
  return status()
}

// suggest: the folders it could add, for the computer itself only (a device can't add one: index.js).
export async function status({ suggest = true } = {}) {
  await loadState()
  const countsByFolder = new Map()
  for (const e of entries.values()) {
    countsByFolder.set(e.rootPath, (countsByFolder.get(e.rootPath) || 0) + 1)
  }
  const folderList = folders.map((f) => {
    const src = detectSource(f)
    return {
      path: f,
      displayPath: tilde(f),
      name: path.basename(f) || f,
      source: src.source,
      sourceKind: src.sourceKind,
      fileCount: countsByFolder.get(f) || 0,
      error: folderErrors[f] || null,
      skipped: folderSkipped[f] || [],
    }
  })
  const suggested = suggest ? await detectSuggestedFolders(folders) : []
  return {
    configured: folders.length > 0,
    folders: folderList,
    suggested,
    fileCount: entries.size,
    lastIndexedAt,
    indexing,
    progress: { ...progress },
    errors: folderErrors,
  }
}

// ---------- Ranked Search Engine ----------
// A file's words as search compares them, worked out once per entry (an entry is replaced when its
// file changes), not again for every file on every search.
const lows = new WeakMap()
const lowOf = (e) => { let x = lows.get(e); if (x === undefined) { x = normStr(e.text || ''); lows.set(e, x) } return x }

function parseQuery(rawQuery) {
  const raw = String(rawQuery || '').trim()
  const low = normStr(raw)
  const allTokens = splitWords(low)
  if (!allTokens.length) return { raw, low, tokens: [], kindHints: new Set(), phrase: '' }

  const kindHints = new Set()
  const content = []
  for (const tok of allTokens) {
    const hint = KIND_HINTS.get(tok)
    if (hint) {
      for (const k of hint) kindHints.add(k)
      continue
    }
    if (STOP_WORDS.has(tok)) continue
    content.push(tok)
  }
  // If every word was a stop/kind word (e.g. query "pdf" or "notes"), keep the raw tokens so we still match.
  const tokens = content.length ? [...new Set(content)] : [...new Set(allTokens)]
  const kindTokens = [...new Set(allTokens.filter((t) => KIND_HINTS.has(t)))]
  return { raw, low, tokens, kindHints, kindTokens, phrase: content.length >= 2 ? content.join(' ') : low }
}

// only(path): whether a file may be in the answer at all (MCP's: in a Place, a kind it shares).
export async function search(query = '', { entity = '', meetingId = '', folder = '', limit = 20, only = null } = {}) {
  await loadState()
  const cap = Math.max(1, Math.min(100, Number(limit) || 20))
  const parsed = parseQuery(query)
  const entFilter = normStr(entity).trim()
  const mtgId = String(meetingId || '').trim()
  // Matched against the folders as they're kept (real paths), never looked up on disk: a device's
  // folder= mustn't reach into a folder macOS asks about.
  const folderFilter = folder ? path.resolve(expand(folder)) : ''

  // Load meeting details on demand if searching by meetingId (handles meetings created since last reindex).
  let targetMeeting = null
  let ctx = null
  if (mtgId) {
    ctx = await loadLinkingContext()
    targetMeeting = ctx.meetings.find((m) => m.id === mtgId) || null
  }

  const kept = await keptOutDirs()
  const now = Date.now()
  const hits = []

  for (const e of entries.values()) {
    if (hasKeptOutSegment(e.path) || kept.some((k) => under(e.path, k))) continue
    if (folderFilter && e.rootPath !== folderFilter && !under(e.path, folderFilter)) continue
    if (only && !only(e.path)) continue

    const nameLow = normStr(e.name)
    const stemLow = normStr(path.parse(e.name).name)
    const nameWords = nameLow.replace(/[_.-]+/g, ' ')
    const pathLow = normStr(e.relPath)
    const pathWords = pathLow.replace(/[/\\_.-]+/g, ' ')
    const bodyLow = lowOf(e)
    const entityListLow = (e.entities || []).map(normStr)

    let score = 0
    let matchKind = null
    const reasons = []
    const snippetTerms = []

    // 1. Entity filter (if provided)
    if (entFilter) {
      const exactEnt = (e.entities || []).find((x) => normStr(x) === entFilter || normStr(x).includes(entFilter) || entFilter.includes(normStr(x)))
      const inName = nameWords.includes(entFilter)
      const inPath = pathWords.includes(entFilter)
      const inBody = bodyLow.includes(entFilter)
      if (!exactEnt && !inName && !inPath && !inBody) continue
      if (exactEnt) { score += 260; reasons.push(`Linked to ${exactEnt}`) }
      if (inName) score += 200
      else if (inPath) score += 120
      else if (inBody) score += 80
      matchKind = inName ? 'filename' : exactEnt ? 'entity' : inPath ? 'path' : 'content'
      snippetTerms.push(exactEnt || entity)
    }

    // 2. Meeting filter (if provided)
    if (mtgId) {
      const preLinked = (e.meetings || []).find((m) => m.id === mtgId)
      let mScore = 0
      let mReason = preLinked?.reason || null

      if (targetMeeting) {
        const resolved = path.resolve(e.path)
        if (targetMeeting.linkedPaths.has(resolved)) {
          mScore += 450
          mReason = `Linked to "${targetMeeting.title}"`
        }
        const matchedPeople = targetMeeting.people.filter((p) => {
          const pl = normStr(p)
          const first = pl.split(/\s+/)[0]
          return entityListLow.includes(pl) || nameWords.includes(pl) || pathWords.includes(pl) || bodyLow.includes(pl)
            || (first.length >= 4 && (nameWords.includes(first) || pathWords.includes(first) || bodyLow.includes(first)))
        })
        if (matchedPeople.length) {
          mScore += matchedPeople.length * 140
          if (!mReason) mReason = `Mentions ${matchedPeople.slice(0, 2).join(', ')}`
          snippetTerms.push(...matchedPeople)
        }
        const matchedTags = targetMeeting.tags.filter((tg) => {
          const tl = normStr(tg)
          return entityListLow.includes(tl) || nameWords.includes(tl) || pathWords.includes(tl) || bodyLow.includes(tl)
        })
        if (matchedTags.length) {
          mScore += matchedTags.length * 160
          if (!mReason) mReason = `About ${matchedTags.slice(0, 2).join(', ')}`
          snippetTerms.push(...matchedTags)
        }
        const matchedTitle = targetMeeting.titleTokens.filter((tok) => nameWords.includes(tok) || pathWords.includes(tok) || bodyLow.includes(tok))
        if (matchedTitle.length) {
          mScore += matchedTitle.length * 90
          if (!mReason) mReason = `Matches "${matchedTitle.slice(0, 2).join(' ')}"`
          snippetTerms.push(...matchedTitle)
        }
        // Also check Memory entities associated with this meeting
        if (ctx) {
          const memForMtg = ctx.entities.filter((ent) => ent.meetingIds.includes(mtgId))
          for (const ent of memForMtg) {
            const el = normStr(ent.name)
            if (entityListLow.includes(el) || nameWords.includes(el) || pathWords.includes(el) || bodyLow.includes(el)) {
              mScore += 130
              if (!mReason) mReason = `Mentions ${ent.name}`
              snippetTerms.push(ent.name)
            }
          }
        }
        if (mScore > 0 && targetMeeting.startedMs && e.mtimeMs && Math.abs(e.mtimeMs - targetMeeting.startedMs) <= 7 * 86400e3) {
          mScore += 35
        }
      } else if (preLinked) {
        mScore += 180
      }

      if (mScore <= 0 && !preLinked) continue
      score += Math.max(mScore, preLinked ? 180 : 0)
      if (mReason) reasons.push(mReason)
      matchKind ||= 'meeting'
    }

    // 3. Free-text query scoring: filename > path > entity/meeting > full-text > recency
    if (parsed.raw) {
      let qScore = 0
      let fnHits = 0
      let pathHits = 0
      let entHits = 0
      let bodyHits = 0
      let kindMatched = parsed.kindHints.size > 0 && parsed.kindHints.has(e.kind)

      // Filename matches (highest weight)
      if (nameLow === parsed.low || stemLow === parsed.low) {
        qScore += 1200
        fnHits = parsed.tokens.length
      } else if (nameLow.startsWith(parsed.low) || stemLow.startsWith(parsed.low)) {
        qScore += 900
        fnHits = parsed.tokens.length
      } else if (parsed.phrase.length >= 3 && nameWords.includes(parsed.phrase)) {
        qScore += 750
        fnHits = parsed.tokens.length
      }

      const matchedTokens = new Set()
      for (const tok of parsed.tokens) {
        let matchedHere = false
        if (nameWords.includes(tok)) {
          qScore += 320
          fnHits++
          matchedHere = true
        }
        if (pathWords.includes(tok) && !nameWords.includes(tok)) {
          qScore += 160
          pathHits++
          matchedHere = true
        }
        const entHit = (e.entities || []).find((x) => normStr(x).includes(tok))
        if (entHit) {
          qScore += 130
          entHits++
          matchedHere = true
        }
        const mtgHit = (e.meetings || []).find((m) => normStr(m.title).includes(tok))
        if (mtgHit) {
          qScore += 110
          entHits++
          matchedHere = true
        }
        if (bodyLow && bodyLow.includes(tok)) {
          // Frequency bonus capped so one noisy file doesn't drown filename matches.
          let freq = 0
          let pos = 0
          while (freq < 10) {
            const idx = bodyLow.indexOf(tok, pos)
            if (idx < 0) break
            freq++
            pos = idx + tok.length
          }
          qScore += 55 + Math.min(25, freq * 5)
          bodyHits++
          matchedHere = true
          snippetTerms.push(tok)
        }
        if (matchedHere) matchedTokens.add(tok)
      }

      if (parsed.phrase.length >= 4 && bodyLow.includes(parsed.phrase)) {
        qScore += 110
        snippetTerms.unshift(parsed.phrase)
      }

      // Coverage: require all content tokens to match when 1-2 tokens, or at least half (min 2) for long natural queries.
      const needed = parsed.tokens.length <= 2 ? parsed.tokens.length : Math.max(2, Math.ceil(parsed.tokens.length * 0.6))
      if (matchedTokens.size < needed) {
        // Still allow exact kind-only queries like "pdf" or "deck" when no other tokens exist.
        if (!(kindMatched && parsed.tokens.every((t) => KIND_HINTS.has(t)))) continue
      }

      if (matchedTokens.size === parsed.tokens.length && parsed.tokens.length > 1) {
        qScore += 180 // full query coverage bonus
      }
      if (kindMatched) qScore += 65
      for (const kt of parsed.kindTokens || []) {
        if (nameWords.includes(kt)) qScore += 90
        else if (bodyLow && bodyLow.includes(kt)) qScore += 25
      }

      score += qScore

      if (fnHits > 0) matchKind = 'filename'
      else if (pathHits > 0) matchKind ||= 'path'
      else if (entHits > 0) matchKind ||= 'entity'
      else if (bodyHits > 0) matchKind ||= 'content'
      else if (kindMatched) matchKind ||= 'filename'

      // Human-readable "why" line
      if (!reasons.length) {
        if (e.meetings?.length) reasons.push(`Linked to "${e.meetings[0].title}"`)
        if (e.entities?.length && (entHits > 0 || fnHits > 0)) {
          reasons.push(`Mentions ${e.entities.slice(0, 2).join(', ')}`)
        }
        if (bodyHits > 0) {
          const bestWord = parsed.tokens.find((tok) => bodyLow.includes(tok))
          if (bestWord) reasons.push(`Matches "${bestWord}" in document`)
        } else if (fnHits > 0 && !reasons.length) {
          reasons.push('Matched by filename')
        } else if (pathHits > 0 && !reasons.length) {
          reasons.push('Matched in folder path')
        }
      }
    }

    if (!parsed.raw && !entFilter && !mtgId) {
      // No filters: list most recently modified files.
      score = 10
      matchKind = 'recent'
    }

    if (score <= 0) continue

    // Small recency boost (0..20 points, never outweighs filename/path/entity/content tier)
    const ageDays = Math.max(0, (now - (e.mtimeMs || 0)) / 86400e3)
    const recency = Math.max(0, 20 - Math.min(20, Math.log2(ageDays + 1) * 3))
    score += recency

    const snippet = e.text ? makeSnippet(e.text, snippetTerms.length ? snippetTerms : parsed.tokens) : ''
    hits.push({
      path: e.path,
      displayPath: tilde(e.path),
      relPath: e.relPath,
      rootPath: e.rootPath,
      name: e.name,
      ext: e.ext,
      kind: e.kind,
      source: e.source,
      sourceKind: e.sourceKind,
      sourceLabel: e.sourceLabel,
      size: e.size,
      mtimeMs: e.mtimeMs,
      onlineOnly: !!e.onlineOnly,
      entities: e.entities || [],
      entityDetails: e.entityDetails || [],
      meetingIds: e.meetingIds || [],
      meetings: e.meetings || [],
      why: reasons.filter(Boolean).slice(0, 2).join(' · ') || (e.onlineOnly ? 'Online only (indexed by name)' : ''),
      snippet,
      matchKind: matchKind || 'content',
      score: Math.round(score * 10) / 10,
    })
  }

  hits.sort((a, b) => (b.score - a.score) || ((b.mtimeMs || 0) - (a.mtimeMs || 0)) || a.name.localeCompare(b.name))
  return {
    query: parsed.raw,
    results: hits.slice(0, cap),
    total: hits.length,
    fileCount: entries.size,
    configured: folders.length > 0,
    folders: folders.map((f) => ({ path: f, displayPath: tilde(f), source: detectSource(f).source })),
    indexing,
    lastIndexedAt,
  }
}

// ---------- Safe Open / Reveal ----------
export async function openFile(filePath, { reveal = false } = {}) {
  await loadState()
  const raw = String(filePath || '').trim()
  if (!raw) throw Object.assign(new Error('Which file?'), { status: 400 })
  const abs = path.resolve(expand(raw))
  if (await isKeptOut(abs)) throw Object.assign(new Error('Bridge AI keeps out of this folder'), { status: 403, code: 'keptOut' })
  const real = await fsp.realpath(abs).catch(() => { throw Object.assign(new Error('That file is no longer there'), { status: 404 }) })
  if (await isKeptOut(real)) throw Object.assign(new Error('Bridge AI keeps out of this folder'), { status: 403, code: 'keptOut' })

  // Must be inside one of the user's configured indexed folders.
  const allowed = folders.some((root) => under(real, root) || under(abs, root))
  if (!allowed) throw Object.assign(new Error('That file is outside your indexed File Map folders'), { status: 403 })

  const st = await fsp.stat(real).catch(() => null)
  if (!st) throw Object.assign(new Error('That file is no longer there'), { status: 404 })

  // Never execute scripts or apps directly: reveal in Finder/Explorer instead.
  let shouldReveal = !!reveal
  if (!shouldReveal && (!canOpen(real) || (st.isDirectory() && !(IS_MAC && MAC_DOC_PACKAGE.test(real))))) {
    shouldReveal = true
  }

  const [bin, args] = IS_MAC
    ? ['open', shouldReveal ? ['-R', real] : [real]]
    : IS_WIN
      ? ['explorer.exe', [shouldReveal ? `/select,${real}` : real]]
      : ['xdg-open', [shouldReveal ? path.dirname(real) : real]]

  if (process.env.BRIDGE_FIX_DRYRUN) return { ok: true, revealed: shouldReveal, path: real, dry: [bin, ...args] }
  await new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 10_000, windowsHide: true }, (err) => {
      if (err && !IS_WIN) reject(new Error(err.message))
      else resolve()
    })
  })
  return { ok: true, revealed: shouldReveal, path: real }
}
