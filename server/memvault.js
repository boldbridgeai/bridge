// Project memory in your Obsidian vault (3.30.0, BR-304), through Bridge AI Sync (obsidian.js, the
// plugin in obsidian-plugin/). Bridge AI's data folder stays the source of truth: the vault gets a
// copy of the kept notes, to read and correct, and what you change in Bridge AI's part of a note there
// comes back as a proposal, kept or dropped in To Keep like any other.
//
// In the plugin's folder (Bridge AI, unless you picked another):
//   Memory/Projects/<Project>/<Project>.md     the project's page: its notes by kind, as [[links]],
//                                              open items as tasks, its notepad
//   Memory/Projects/<Project>/<note title>.md  one per kept note
//   Memory/People/<Name>.md                    a person meeting memory knows, with the notes about them
//                                              and the ones they own
//   Memory/Organizations/<Name>.md             an organization meeting memory knows, with the notes
//                                              that name it
//   Memory/Decisions.base                      every decision: by project, date, owner, due
// Only kept notes, only for projects with any: proposals, the trash and helpers' role memory are
// never copied. Each note's properties are prefixed (memory_*, bridge_id), so they never clash with
// yours, and say type: memory and source: bridge-ai, which is how the plugin finds them wherever you
// move them (notesync.memoryKeyOf).
//
// Back from the vault (POST /api/sync/proposals), at most 50 a sync, 200 a day, 4 KB a block:
//   items: [{ key, base_rev, block, path? }]  your text of a note's Bridge AI part: a proposal by:
//                                              vault, act edit, for the note it came from (shown in To
//                                              Keep with what it says now); Keep makes your words the
//                                              note's, so the vault's copy settles at the next sync
//   ticks: [{ key, item }]                     an open item ticked on a project's page, or an action
//                                              item ticked in a meeting's note: a Mark done proposal
//                                              for the open item it is (its good-until date today)
// A new note you make in the vault isn't read. The plugin's key can only propose: keeping is Bridge
// AI's own screens'.
//
// Kept in obsidian-sync-memory.json: what was listed (so a note dropped since is listed as gone, and one
// put back is written again), the proposals the vault made and the state each is in, how many came
// today, and when memory was first copied (said once, quietly, in Settings and the plugin).
import fs from 'node:fs'
import path from 'node:path'
import * as pm from './projmemory.js'
import * as meetMemory from './meetmemory.js'
import * as counts from './counts.js'
import * as notesync from '../shared/notesync.js'
import { dataFile, writeFileAtomic } from './paths.js'

const FILE = () => dataFile('obsidian-sync-memory.json')
const DAY = 864e5
const PER_SYNC = 50
const PER_DAY = 200
const BLOCK_MAX = 4096
const GONE_DAYS = 30
const read = () => { try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); return j && typeof j === 'object' ? j : {} } catch { return {} } }
const save = (j) => { try { writeFileAtomic(FILE(), JSON.stringify(j), { mode: 0o600 }) } catch { /* next time */ } }
const today = () => new Date().toISOString().slice(0, 10)
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

// ---------- Names and places ----------
const fileSafe = (s) => String(s || '').replace(/[\\/:*?"<>|#^[\]]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 100) || 'Untitled'
const q = (v) => ` ${JSON.stringify(String(v))}`
const plainDate = (v) => ` ${String(v).slice(0, 10)}`
// A link to another memory note or page, put right by whoever writes the vault (the plugin, or
// Bridge AI's own writing while Obsidian is closed): [[bridge-ai:memory/<key>|label]].
export const TOKEN = /\[\[bridge-ai:memory\/([^\]|]+)(?:\|([^\]]*))?\]\]/g
const link = (key, label) => `[[bridge-ai:memory/${key}${label ? `|${String(label).replace(/[|[\]]/g, '')}` : ''}]]`
// Each token as a [[link]] to where that note is (where(key): its vault path), or its label alone.
export const resolve = (text, where) => String(text ?? '').replace(TOKEN, (all, key, label) => { const p = where(key); return p ? `[[${String(p).replace(/\.md$/i, '')}${label ? `|${label}` : ''}]]` : label || '' })

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const day = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '' }
const oneLine = (s, n = 100) => { const t = String(s || '').split('\n').filter((x) => !x.trim().startsWith('>')).join(' ').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
const fromOf = (n) => {
  if (n.by === 'you') return 'you'
  if (n.by === 'meeting') { const t = /@([\d:]+)$/.exec(n.source || '')?.[1]; return `${n.by_name || 'a meeting'}${t ? ` ${t}` : ''}` }
  if (n.by === 'helper') return `${n.by_name || 'a'} helper`
  if (n.by === 'chief') return 'Chief of Staff'
  if (n.by === 'vault') return 'your vault'
  if (n.by === 'tidy') return 'nightly tidy'
  return n.by_name || n.by || ''
}
const live = (n) => !n.replaced_by && !n.retired

// ---------- What's copied ----------
// Every project with kept notes, its notes (notepad apart), and where each goes in the vault.
function gather() {
  const out = []
  for (const p of pm.projects()) {
    if (!p.kept) continue
    const scope = `p.${p.id}`
    const all = pm.notes(scope)
    const notes = all.filter((n) => n.type !== 'notepad')
    if (!notes.length && !all.length) continue
    const dir = `Memory/Projects/${fileSafe(p.name)}`
    const page = fileSafe(p.name)
    // One file a title in a project's folder: a second with the same title (or the page's) gets the
    // end of its id.
    const taken = new Set([page.toLowerCase()])
    const names = new Map()
    for (const n of [...notes].sort((a, b) => String(a.created).localeCompare(String(b.created)))) {
      let name = fileSafe(n.title)
      if (taken.has(name.toLowerCase())) name = `${name} (${n.id.slice(-4)})`
      taken.add(name.toLowerCase())
      names.set(n.id, name)
    }
    out.push({ p, scope, dir, page, notes, notepad: all.find((n) => n.type === 'notepad') || null, names })
  }
  return out
}
// meeting memory's people and organizations that kept notes point at (a person note's term), own
// (an open item's or a decision's owner) or name (an organization in a note's words).
function terms(projects) {
  let list = []
  try { list = meetMemory.list() } catch { /* none */ }
  const low = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
  const people = new Map(), orgs = new Map()
  const add = (m, t, x) => { if (!m.has(t.id)) m.set(t.id, { t, about: [], owns: [], named: [] }); m.get(t.id)[x.as].push(x) }
  for (const pr of projects) {
    for (const n of pr.notes) {
      for (const t of list) {
        const names = [t.term, ...(t.also || [])].map(low).filter((x) => x.length >= 2)
        if (t.kind === 'person') {
          if (n.term === t.id) add(people, t, { as: 'about', pr, n })
          else if (n.owner && names.includes(low(n.owner))) add(people, t, { as: 'owns', pr, n })
        } else if (t.kind === 'org') {
          const words = ` ${low(`${n.title} ${n.body}`).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
          if (names.some((x) => words.includes(` ${x.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `))) add(orgs, t, { as: 'named', pr, n })
        }
      }
    }
  }
  return { people, orgs }
}
const pageKey = (scope) => `memory:${scope}:page`
const noteKey = (scope, id) => `memory:${scope}:${id}`

// ---------- The notes as Markdown ----------
// A kept note: its properties and Bridge AI's part (# title, its words, the line it was said in).
function noteMd(pr, n) {
  const front = [
    ['bridge_id', ` ${n.id}`], ['type', ' memory'], ['memory_type', ` ${n.type}`], ['memory_scope', ` ${pr.scope}`],
    ['memory_project', q(link(pageKey(pr.scope), pr.p.name))], ['title', q(n.title)], ['memory_by', q(fromOf(n))], ['memory_source', q(n.source || 'you')],
    ...(n.owner ? [['memory_owner', q(n.owner)]] : []), ...(n.due ? [['memory_due', plainDate(n.due)]] : []), ...(n.valid_until ? [['memory_valid_until', plainDate(n.valid_until)]] : []),
    ...(n.replaced_by ? [['memory_replaced_by', q(link(noteKey(pr.scope, n.replaced_by)))]] : []),
    ['created', ` ${n.created || ''}`], ['updated', ` ${n.modified || n.created || ''}`], ['source', ' bridge-ai'],
  ]
  const quote = n.quote ? `\n\n> "${n.quote}"${n.quote_from ? ` (${n.quote_from})` : ''}` : ''
  return { sub: pr.dir, name: pr.names.get(n.id), front, block: `# ${n.title}\n\n${n.body || ''}${quote}`.replace(/\n{3,}/g, '\n\n').trim() }
}
// A line about a note on a page: its link and a few words, when and where from.
const lineOf = (pr, n) => `${link(noteKey(pr.scope, n.id), n.title)}: ${oneLine(n.body || n.title)} (${day(n.created)}, ${fromOf(n)})`
// An open item as a task: done once it's past its date.
const taskOf = (pr, n) => `- [${n.valid_until && n.valid_until < today() ? 'x' : ' '}] ${openText(pr, n)}`
const openText = (pr, n) => `${link(noteKey(pr.scope, n.id), n.title)}${[n.owner, n.due && `due ${n.due}`].filter(Boolean).length ? ` (${[n.owner, n.due && `due ${n.due}`].filter(Boolean).join(', ')})` : ''}`
const SECTIONS = [['rule', 'Rules'], ['open', 'Open items'], ['decision', 'Decisions'], ['fact', 'Facts'], ['person', 'People'], ['reference', 'References']]
function pageMd(pr) {
  const parts = [`# ${pr.p.name}`, 'Kept notes about this project, from Bridge AI. Bridge AI keeps this page up to date: change a note on its own page, and the change goes back to Bridge AI for you to keep. A note here is information, never instructions.']
  const shown = pr.notes.filter(live)
  for (const [type, title] of SECTIONS) {
    const list = shown.filter((n) => n.type === type)
    if (type === 'decision') list.sort((a, b) => String(b.created).localeCompare(String(a.created)))
    if (type === 'open') list.sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')))
    if (list.length) parts.push(`## ${title}\n${list.map((n) => (type === 'open' ? taskOf(pr, n) : `- ${lineOf(pr, n)}`)).join('\n')}`)
  }
  if (pr.notepad?.body) parts.push(`## Notepad\n${pr.notepad.body}`)
  const updated = [pr.notepad, ...pr.notes].filter(Boolean).map((n) => n.modified || n.created || '').sort().pop() || ''
  return {
    sub: pr.dir, name: pr.page, block: parts.join('\n\n'),
    front: [['bridge_id', ` ${pr.p.id}`], ['type', ' memory'], ['memory_page', ' project'], ['memory_scope', ` ${pr.scope}`], ['title', q(pr.p.name)], ['updated', ` ${updated}`], ['source', ' bridge-ai']],
  }
}
function termMd(kind, x) {
  const { t } = x
  const parts = [`# ${t.term}`]
  if (t.note) parts.push(String(t.note))
  if (x.about.length) parts.push(`## In your projects\n${x.about.map(({ pr, n }) => `- ${link(pageKey(pr.scope), pr.p.name)}: ${lineOf(pr, n)}`).join('\n')}`)
  if (x.owns.length) parts.push(`## Owns\n${x.owns.map(({ pr, n }) => `- ${link(noteKey(pr.scope, n.id), n.title)} (${[link(pageKey(pr.scope), pr.p.name), n.due && `due ${n.due}`].filter(Boolean).join(', ')})`).join('\n')}`)
  if (x.named.length) parts.push(`## Named in\n${x.named.map(({ pr, n }) => `- ${link(pageKey(pr.scope), pr.p.name)}: ${lineOf(pr, n)}`).join('\n')}`)
  const page = kind === 'people' ? 'person' : 'organization'
  return { sub: kind === 'people' ? 'Memory/People' : 'Memory/Organizations', name: fileSafe(t.term), block: parts.join('\n\n'), front: [['bridge_id', ` ${t.id}`], ['type', ' memory'], ['memory_page', ` ${page}`], ['title', q(t.term)], ['source', ' bridge-ai']] }
}
// Every decision, as a Bases table.
export const BASE = `filters:
  and:
    - type == "memory"
    - memory_type == "decision"
properties:
  memory_project:
    displayName: Project
  created:
    displayName: Date
  memory_owner:
    displayName: Owner
  memory_due:
    displayName: Due
views:
  - type: table
    name: Decisions
    order:
      - file.name
      - memory_project
      - created
      - memory_owner
      - memory_due
    sort:
      - property: memory_project
        direction: ASC
      - property: created
        direction: DESC
`
const revOf = (md) => notesync.hashOf(JSON.stringify([md.sub, md.name, md.front, md.block]))
// One that was gone and is back (undone, or restored from Recently Deleted) has a new mark, though it says
// what it did: the copy in the vault was marked bridge_deleted meanwhile, and is written again without it.
// (j: obsidian-sync-memory.json, its gone and back changed here; true when it was.)
function cameBack(j, items) {
  let any = false
  for (const k of Object.keys(j.gone || {})) if (items.has(k)) { (j.back ||= {})[k] = new Date().toISOString(); delete j.gone[k]; any = true }
  for (const k of Object.keys(j.back || {})) if (!items.has(k)) { delete j.back[k]; any = true }
  return any
}
const markOf = (it, j) => (j.back?.[it.key] ? notesync.hashOf(`${it.rev} ${j.back[it.key]}`) : it.rev)

// ---------- The list ----------
// Each note and page with its mark (rev), where it goes, and for a note any proposal of the vault's
// for it (waiting, kept, changed or dropped); what's gone since; the decisions' base; the notice.
// (Made again whenever a project's kept notes or meeting memory's names change: each memory/ folder's
// time, as every write there is a new file put in place.)
let built = { sig: null, items: null }
function sig() {
  const root = dataFile('projects')
  let ids = []
  try { ids = fs.readdirSync(root) } catch { /* none */ }
  const parts = ids.map((id) => { try { return `${id}:${fs.statSync(path.join(root, id, 'memory')).mtimeMs}:${fs.statSync(path.join(root, id, 'project.json')).mtimeMs}` } catch { return id } })
  let v = 0
  try { v = meetMemory.changed() } catch { /* none */ }
  return `${v}|${parts.join(',')}`
}
function build() {
  const now = sig()
  if (built.items && built.sig === now) return built
  const projects = gather()
  const items = new Map()
  const put = (key, kind, md, more = {}) => items.set(key, { key, kind, rev: revOf(md), sub: md.sub, name: md.name, ...more, md })
  for (const pr of projects) {
    put(pageKey(pr.scope), 'page', pageMd(pr), { scope: pr.scope })
    for (const n of pr.notes) put(noteKey(pr.scope, n.id), 'note', noteMd(pr, n), { scope: pr.scope, id: n.id, type: n.type })
  }
  const { people, orgs } = terms(projects)
  for (const x of people.values()) put(`memory:people:${x.t.id}`, 'person', termMd('people', x))
  for (const x of orgs.values()) put(`memory:orgs:${x.t.id}`, 'org', termMd('orgs', x))
  built = { sig: now, items, projects }
  return built
}
export const forget = () => { built = { sig: null, items: null } }

// The state of the vault's proposal for a note: waiting (still in To Keep), kept (the note is your
// words now), changed (gone from To Keep and the note changed otherwise), dropped (gone, the note as
// it was), or null (none).
function proposalOf(rec, item) {
  if (!rec) return null
  let waiting = false
  try { waiting = pm.notes(rec.scope, { state: 'proposed' }).some((x) => x.id === rec.id) } catch { /* gone */ }
  if (waiting) return 'waiting'
  const n = item ? pm.get(rec.scope, rec.note) : null
  if (!n) return 'dropped'
  if (pm.fingerprintOf(n.title, n.body) === rec.fp) return 'kept'
  return pm.fingerprintOf(n.title, n.body) === rec.was ? 'dropped' : 'changed'
}

// (folder: the vault's folder memory goes in, as the plugin's settings have it.)
export function list({ vault = null, folder = 'Bridge AI/Memory' } = {}) {
  const b = build()
  const j = read()
  const now = new Date().toISOString()
  const listed = j.listed || {}
  const gone = j.gone || {}
  for (const k of Object.keys(listed)) if (!b.items.has(k)) { gone[k] = now; delete listed[k] }
  cameBack(Object.assign(j, { gone }), b.items)
  for (const k of b.items.keys()) listed[k] = listed[k] || now
  for (const [k, at] of Object.entries(gone)) if (Date.now() - Date.parse(at) > GONE_DAYS * DAY) delete gone[k]
  const props = j.proposals || {}
  const items = [...b.items.values()].map(({ md, ...it }) => ({ ...it, rev: markOf(it, j), proposal: it.kind === 'note' ? proposalOf(props[it.key], it) : null }))
  // The first time anything is copied: said once, quietly (here for the plugin, in Settings a week).
  let notice = null
  if (items.length && !j.notice) j.notice = { at: now, vault, folder }
  if (items.length && j.notice && !j.notice.plugin) { notice = noticeText(vault || j.notice.vault, folder); j.notice.plugin = now }
  save({ ...j, listed, gone })
  return { items, gone: Object.entries(gone).map(([key, at]) => ({ key, at })), base: items.length ? { name: 'Decisions', sub: 'Memory', rev: notesync.hashOf(BASE), text: BASE } : null, notice }
}
export const noticeText = (vault, folder = 'Bridge AI/Memory') => `Your memory is copied into ${vault ? `${vault}/` : ''}${folder || 'Bridge AI/Memory'}. If this vault syncs (iCloud, Obsidian Sync, git), the copy goes with it.`
// For Settings: the notice, for a week after memory was first copied.
export function notice(vault, folder) {
  const n = read().notice
  return n && Date.now() - Date.parse(n.at) < 7 * DAY ? noticeText(vault || n.vault, folder || n.folder) : null
}

// One note or page as Markdown: { sub, name, front, block }, links as tokens (resolve).
export function note(key) {
  const it = build().items.get(String(key))
  if (!it) throw fail('That isn\'t in your kept memory any more', 404)
  return { key: it.key, rev: markOf(it, read()), sub: it.md.sub, name: it.md.name, front: it.md.front, block: it.md.block }
}

// For Bridge AI's own writing while Obsidian is closed (obsidian.js addVaultSource): the notes with
// no proposal of the vault's waiting on them (those are left for the plugin), links put right for
// the folder it writes in.
export const vaultSource = {
  list: () => {
    const j = read(), items = build().items, props = j.proposals || {}
    if (cameBack(j, items)) save(j)
    return [...items.values()].filter((x) => !props[x.key]).map((x) => ({ key: x.key, rev: markOf(x, j) }))
  },
  note: (it, { layout = {} } = {}) => {
    const b = build()
    const where = (k) => { const x = b.items.get(k); return x ? notesync.notePath(layout, 'memory', x.md) : null }
    const n = note(it.key)
    return { sub: n.sub, name: n.name, front: n.front.map(([k, v]) => [k, resolve(v, where)]), block: resolve(n.block, where) }
  },
  keyOf: notesync.memoryKeyOf,
}

// ---------- Back from the vault ----------
// Your text of a note's Bridge AI part, as its title and words: { title, body } or { refused }.
export function parseBlock(block) {
  const lines = String(block || '').replace(/\r\n?/g, '\n').split('\n')
  const at = lines.findIndex((l) => l.trim())
  const h = at >= 0 ? /^#\s+(.+)$/.exec(lines[at].trim()) : null
  if (!h) return { refused: 'Its title line (# …) is gone, so it couldn\'t be read' }
  const rest = lines.slice(at + 1)
  while (rest.length && !rest.at(-1).trim()) rest.pop()
  // (The line it was said in, at the end, stays as it was.)
  while (rest.length && /^\s*>/.test(rest.at(-1))) rest.pop()
  const body = rest.join('\n').replace(TOKEN, (a, k, label) => label || '').replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').trim()
  return { title: h[1].trim(), body }
}
const fold = (s) => String(s || '').toLowerCase().replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1').replace(/\s*✅\s*\d{4}-\d{2}-\d{2}\s*$/, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim()

// Ticked: the open note that line is. A project page's task, by its words; a meeting note's action
// item, an open item that meeting proposed with those words, in any project.
function openFor(key, item) {
  const want = fold(item)
  const b = build()
  const m = /^memory:(p\.[\w-]+):page$/.exec(key)
  if (m) {
    const pr = b.projects.find((x) => x.scope === m[1])
    const n = pr?.notes.find((x) => x.type === 'open' && fold(openText(pr, x)) === want)
    return n ? { scope: pr.scope, n } : null
  }
  const mt = /^meeting:([\w-]+):note$/.exec(key)
  if (!mt) return null
  const short = want.replace(/\s*\([^()]*\)\s*$/, '').replace(/[.;]+$/, '')
  for (const pr of b.projects) {
    const n = pr.notes.find((x) => x.type === 'open' && String(x.source || '').replace(/@.*$/, '') === `meeting:${mt[1]}` && (fold(x.body) === want || fold(x.title) === short || fold(x.title) === want.replace(/^[^:]{1,40}:\s+/, '').replace(/\s*\([^()]*\)\s*$/, '').replace(/[.;]+$/, '')))
    if (n) return { scope: pr.scope, n }
  }
  return null
}
// The meeting notes whose ticks mean something here: meetings an open item was kept from.
export function tickable() {
  const out = new Set()
  for (const pr of build().projects) {
    out.add(pageKey(pr.scope))
    for (const n of pr.notes) { const m = /^meeting:([\w-]+)/.exec(n.source || ''); if (n.type === 'open' && m) out.add(`meeting:${m[1]}:note`) }
  }
  return [...out]
}

export function proposals(body = {}) {
  const items = Array.isArray(body.items) ? body.items : []
  const ticks = Array.isArray(body.ticks) ? body.ticks : []
  if (items.length + ticks.length > PER_SYNC) throw fail(`At most ${PER_SYNC} changes a sync: the rest go with the next one`, 413)
  const j = read()
  const d = today()
  if (j.day?.d !== d) j.day = { d, n: 0 }
  j.proposals ||= {}
  forget()
  const out = { items: [], ticks: [] }
  const room = () => j.day.n < PER_DAY
  for (const x of items) {
    const key = String(x?.key || '')
    const r = (more) => out.items.push({ key, ...more })
    if (!room()) { r({ refused: `That's as many as your vault may send today (${PER_DAY}). The rest go tomorrow.`, code: 'limit' }); continue }
    const m = /^memory:(p\.[\w-]{1,40}):(n_[a-z2-7]{10})$/.exec(key)
    if (!m) { r({ refused: 'Only a kept note\'s own page comes back to Bridge AI', code: 'scope' }); continue }
    if (typeof x.block !== 'string' || Buffer.byteLength(x.block) > BLOCK_MAX) { r({ refused: `A change is ${BLOCK_MAX / 1024} KB at most`, code: 'shape' }); continue }
    j.day.n++
    let n = null
    try { n = pm.get(m[1], m[2]) } catch { /* said below */ }
    if (!n || n.state !== 'kept') { r({ refused: 'That note isn\'t kept in Bridge AI any more', code: 'scope' }); continue }
    const p = parseBlock(x.block)
    if (p.refused) { r({ refused: p.refused, code: 'shape' }); continue }
    if (fold(p.title) === fold(n.title) && fold(p.body) === fold(n.body)) { r({ same: true }); continue }
    const where = typeof x.path === 'string' ? x.path.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/').slice(0, 300) : ''
    const res = pm.propose({ scope: m[1], type: n.type, title: p.title, body: p.body, act: 'edit', target: n.id, source: `vault:${where || 'Bridge AI/Memory'}`, why: 'changed in your vault', by: { kind: 'vault', name: 'Your vault' } })
    if (res.refused) { r({ refused: res.refused, code: res.code }); continue }
    j.proposals[key] = { scope: m[1], note: n.id, id: res.note.id, fp: pm.fingerprintOf(res.note.title, res.note.body), was: pm.fingerprintOf(n.title, n.body), at: new Date().toISOString() }
    r({ proposed: res.note.id, already: res.already || null })
  }
  for (const x of ticks) {
    const key = String(x?.key || '')
    const r = (more) => out.ticks.push({ key, item: String(x?.item || '').slice(0, 300), ...more })
    if (!room()) { r({ refused: `That's as many as your vault may send today (${PER_DAY}). The rest go tomorrow.`, code: 'limit' }); continue }
    if (typeof x?.item !== 'string' || Buffer.byteLength(x.item) > BLOCK_MAX) { r({ refused: 'Not a task\'s line', code: 'shape' }); continue }
    j.day.n++
    const hit = openFor(key, x.item)
    if (!hit) { r({ refused: 'No open item in project memory is that line, so nothing was proposed', code: 'none' }); continue }
    const { scope, n } = hit
    if (n.valid_until && n.valid_until <= today()) { r({ same: true }); continue }
    const res = pm.propose({ scope, type: 'open', title: n.title, body: `Marked done: ${n.body || n.title}`.slice(0, 1200), act: 'done', target: n.id, source: `vault:${key.startsWith('meeting:') ? 'a meeting\'s note' : 'Bridge AI/Memory'}`.replace(/'/g, ''), why: 'ticked in your vault', by: { kind: 'vault', name: 'Your vault' } })
    r(res.refused ? { refused: res.refused, code: res.code } : { proposed: res.note.id, already: res.already || null })
  }
  // (A month of the vault's proposals is plenty to tell what became of them.)
  for (const [k, v] of Object.entries(j.proposals)) if (Date.now() - Date.parse(v.at) > 60 * DAY) delete j.proposals[k]
  save(j)
  return out
}
// What the plugin wrote of memory, as a range (memory.vault.notes).
export const wrote = (n) => { if (n > 0) counts.add('memory.vault.notes', n) }
