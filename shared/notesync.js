// Notes Bridge AI writes for you and keeps up to date without losing what you write in them. The
// meetings and dictations saved as Markdown (server/meetings.js, server/dictnotes.js) and Bridge AI
// Sync, the Obsidian plugin (obsidian-plugin/), settle each note with this, so both treat your edits
// the same way. Plain code with no Node or browser APIs: the plugin bundles it as it is.
//
// A note in an Obsidian vault:
//   ---
//   Bridge AI's properties (OWN), and any you add, which stay where you put them
//   ---
//   %% bridge-ai %%
//   what Bridge AI keeps up to date
//   %% /bridge-ai %%
//   what you write after it (or before it), never touched
// Outside a vault, where %% … %% would show as text, a note has no markers and is Bridge AI's whole.
//
// bridge_rev, a property, is a hash of Bridge AI's part as it was last written, so any writer can
// tell whether you've changed it since, whichever computer or plugin wrote it. Ticking a box
// ("- [x]") isn't a change: a ticked item stays ticked in the next version, matched by its words.
// A note you changed is left as it is and marked bridge_update: waiting; taking Bridge AI's version
// anyway (Save, or the plugin's command) first keeps yours as a copy beside it, so neither is lost.

export const START = '%% bridge-ai %%'
export const END = '%% /bridge-ai %%'
// The properties Bridge AI writes and keeps up to date. Others are yours and never touched; tags
// are both: Bridge AI's are added to yours.
export const OWN = new Set(['meeting_id', 'title', 'type', 'created', 'updated', 'date', 'duration', 'kind', 'attendees', 'people', 'projects', 'source', 'transcript', 'note', 'count', 'bridge_rev', 'bridge_update', 'bridge_deleted', 'bridge_merged', 'bridge_kept',
  // Project memory's notes and pages (3.30.0, BR-304), prefixed so they never clash with yours.
  'bridge_id', 'memory_type', 'memory_page', 'memory_scope', 'memory_project', 'memory_by', 'memory_source', 'memory_owner', 'memory_due', 'memory_valid_until', 'memory_replaced_by'])

// Which memory note or page it is, by its properties (type: memory): memory:<scope>:<note id> a kept
// note, memory:<scope>:page a project's page, memory:people:<term> and memory:orgs:<term> a person's
// and an organization's page. null for anything else.
export function memoryKeyOf(f) {
  if (!f || String(f.source) !== 'bridge-ai' || f.bridge_kept || String(f.type) !== 'memory') return null
  const id = String(f.bridge_id || ''), scope = String(f.memory_scope || ''), page = String(f.memory_page || '')
  if (page === 'person' && /^[\w-]{1,80}$/.test(id)) return `memory:people:${id}`
  if (page === 'organization' && /^[\w-]{1,80}$/.test(id)) return `memory:orgs:${id}`
  if (!/^p\.[\w-]{1,40}$/.test(scope)) return null
  if (page === 'project') return `memory:${scope}:page`
  return /^n_[a-z2-7]{10}$/.test(id) ? `memory:${scope}:${id}` : null
}

// A short hash of a text (cyrb53), as letters and digits starting with a letter, so YAML and
// Obsidian's properties keep it as text.
export function hashOf(text) {
  const s = String(text ?? '')
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `r${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`
}

// A task's line as Obsidian's Tasks plugin leaves it once ticked (" ✅ 2026-12-01"): the same item.
const DONE_STAMP = /\s+✅\s*\d{4}-\d{2}-\d{2}\s*$/
// Bridge AI's part as it's compared: line ends, spaces at line ends and ticks don't count.
export const plain = (s) => String(s ?? '').replace(/\r\n?/g, '\n').split('\n')
  .map((l) => l.replace(/^(\s*[-*+]\s+\[)[xX](\])/, '$1 $2').replace(DONE_STAMP, '').replace(/\s+$/, '')).join('\n').trim()
export const revOf = (block) => hashOf(plain(block))

// ---------- Front matter ----------
// The note's front matter (between its first two --- lines, without them; null when it has none)
// and what comes after it.
export function split(text) {
  const t = String(text ?? '').replace(/\r\n?/g, '\n')
  if (!t.startsWith('---\n')) return { front: null, body: t }
  for (let end = t.indexOf('\n---', 3); end >= 0; end = t.indexOf('\n---', end + 1)) {
    const after = t.indexOf('\n', end + 4)
    if (t.slice(end + 4, after < 0 ? t.length : after).trim()) continue
    return { front: t.slice(4, end), body: after < 0 ? '' : t.slice(after + 1) }
  }
  return { front: null, body: t }
}
// Its properties in order: [key, rest] with rest all of it after "key:" (the lines under it too, a
// list written one item a line, as Obsidian writes them). Lines before the first are kept as [null, …].
const KEY = /^([^\s#'"\-[{][^:]*?):(?=\s|$)/
export function entries(front) {
  const out = []
  for (const line of String(front ?? '').split('\n')) {
    const k = KEY.exec(line)
    if (k) out.push([k[1], line.slice(k[0].length)])
    else if (out.length) out[out.length - 1][1] += `\n${line}`
    else out.push([null, line])
  }
  return front == null || front === '' ? [] : out
}
export const frontText = (list) => list.map(([k, rest]) => (k == null ? rest : `${k}:${rest}`)).join('\n')
// A property's value as written on its line, without quotes: for bridge_rev and the like.
export function valueOf(front, key) {
  const e = entries(front).find(([k]) => k === key)
  if (!e) return null
  const v = e[1].split('\n')[0].trim()
  return v.replace(/^(["'])(.*)\1$/, '$2') || null
}
// A list property's items, however it's written ([a, b], one a line, or a, b).
export function listOf(rest) {
  const s = String(rest ?? '')
  const items = /^\s*\[/.test(s)
    ? s.trim().replace(/^\[|\]$/g, '').split(',')
    : /\n\s*-\s/.test(s) ? s.split('\n').filter((l) => /^\s*-\s/.test(l)).map((l) => l.replace(/^\s*-\s*/, '')) : s.split(',')
  return items.map((x) => x.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/^#/, '')).filter(Boolean)
}
const asList = (a) => ` [${a.map((x) => JSON.stringify(String(x))).join(', ')}]`
// Bridge AI's properties (ours: [key, rest]) into the note's own: each of ours in its place, or at
// the end when new; one of Bridge AI's it no longer writes, gone; yours as they are; tags, Bridge
// AI's added to yours.
export function mergeFront(theirs, ours) {
  const mine = new Map(ours)
  const out = []
  for (const [k, rest] of entries(theirs)) {
    if (k === 'tags' && mine.has('tags')) { out.push([k, asList([...new Set([...listOf(rest), ...listOf(mine.get('tags'))])])]); mine.delete('tags'); continue }
    if (k != null && mine.has(k)) { out.push([k, mine.get(k)]); mine.delete(k); continue }
    if (k != null && OWN.has(k)) continue
    out.push([k, rest])
  }
  for (const [k, rest] of mine) out.push([k, rest])
  return frontText(out)
}
// Only these properties set (null: taken out), the rest as they are.
export function setKeys(front, pairs) {
  const list = entries(front)
  for (const [k, v] of pairs) {
    const i = list.findIndex(([x]) => x === k)
    if (v == null) { if (i >= 0) list.splice(i, 1); continue }
    if (i >= 0) list[i] = [k, ` ${v}`]; else list.push([k, ` ${v}`])
  }
  return frontText(list)
}
// A note with these properties set, or null when it has no front matter to set them in.
export function mark(text, pairs) {
  const { front, body } = split(text)
  return front == null ? null : `---\n${setKeys(front, pairs)}\n---\n${body}`
}

// ---------- Bridge AI's part ----------
// The note after its front matter: what's before the markers, between them, and after them. A note
// without both is Bridge AI's whole (block).
export function parts(body) {
  const lines = String(body ?? '').split('\n')
  const a = lines.findIndex((l) => l.trim() === START)
  const b = a < 0 ? -1 : lines.findIndex((l, i) => i > a && l.trim() === END)
  if (a < 0 || b < 0) return { marked: false, pre: '', block: String(body ?? '').replace(/\n+$/, ''), post: '' }
  return { marked: true, pre: lines.slice(0, a).join('\n'), block: lines.slice(a + 1, b).join('\n'), post: lines.slice(b + 1).join('\n') }
}
// A ticked item in the note stays ticked in Bridge AI's next version: the line as you have it (a
// date Obsidian's Tasks plugin added too), matched by its words.
const ITEM = /^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/
const itemKey = (s) => s.replace(DONE_STAMP, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
export function carryTicks(from, to) {
  const ticked = new Map()
  for (const line of String(from ?? '').split('\n')) { const m = ITEM.exec(line); if (m && m[1] !== ' ') ticked.set(itemKey(m[2]), line) }
  if (!ticked.size) return to
  return String(to).split('\n').map((line) => { const m = ITEM.exec(line); return m && m[1] === ' ' && ticked.has(itemKey(m[2])) ? ticked.get(itemKey(m[2])) : line }).join('\n')
}
export function compose({ front = null, pre = '', block = '', post = '', marked = false }) {
  const head = front != null ? `---\n${front}\n---\n` : ''
  if (!marked) return `${head}${block.replace(/\n+$/, '')}\n`
  return `${head}${pre ? `${pre}\n` : ''}${START}\n${block.replace(/\n+$/, '')}\n${END}\n${post}`
}

// The note to write, from the note as it is (current, null when there's none) and Bridge AI's
// version (next: { front: [[key, rest]] of its properties, or null to write none; block: its part }).
//   marked: a new note (or one of Bridge AI's being rewritten whole) gets the markers (a vault).
//   was: the hash of Bridge AI's part as last written, for a note without bridge_rev (no front matter).
//   untouched(text): for a note written before bridge_rev, whether it's as Bridge AI left it.
//   force: write Bridge AI's version even over your changes (copy: the note as it was, to keep).
// state: new, same, updated, or held (you changed Bridge AI's part: text marks it waiting, if it can).
export function settle(current, next, { marked = false, was = null, untouched = null, force = false } = {}) {
  const rev = revOf(next.block)
  const ours = next.front ? [...next.front, ['bridge_rev', ` ${rev}`]] : null
  if (current == null) return { text: compose({ front: ours && frontText(ours), block: next.block, marked }), state: 'new', rev }
  const { front, body } = split(current)
  const p = parts(body)
  const known = valueOf(front, 'bridge_rev') || was || null
  const mine = revOf(p.block)
  // (Your part as Bridge AI's new version has it already, a change of yours it took: settled.)
  const edited = known ? mine !== known && mine !== rev : !(mine === rev || untouched?.(current))
  if (edited && !force) {
    const waiting = front != null && valueOf(front, 'bridge_update') !== 'waiting' ? mark(current, [['bridge_update', 'waiting']]) : null
    return { text: waiting || current, state: 'held', rev: known }
  }
  const text = compose({
    front: ours ? mergeFront(front, ours) : front,
    pre: p.marked ? p.pre : '', block: carryTicks(p.block, next.block), post: p.marked ? p.post : '', marked: p.marked || marked,
  })
  return { text, state: text === current ? 'same' : 'updated', rev, copy: edited ? current : null }
}

// The name for a copy of your version kept beside a note ("Weekly sync-summary (your edits).md"),
// the first not taken (taken(path) says whether one is).
export async function keptName(file, taken) {
  const stem = String(file).replace(/\.md$/i, '')
  for (let n = 1; n < 100; n++) {
    const p = `${stem} (your edits${n > 1 ? ` ${n}` : ''}).md`
    if (!(await taken(p))) return p
  }
  return `${stem} (your edits ${Date.now()}).md`
}
// Your version, as the copy kept: marked bridge_kept, so it's never taken for the meeting's note.
export const asKept = (text, day) => mark(text, [['bridge_kept', day], ['bridge_update', null]]) || text

// ---------- Where a note goes ----------
// In your vault (Bridge AI Sync, and Bridge AI's own writing while Obsidian is closed): a folder for
// the meeting notes, one for the transcripts, one for dictations and one for project memory, with
// subfolders and file names either as Bridge AI's Save notes settings have them or picked in the
// plugin (own). Paths have / between folders and none that's hidden (a dot first): Obsidian doesn't
// see those, so a note in one would be written again at each sync.
export const LAYOUT = {
  folder: 'Bridge AI', transcriptFolder: '', dictationsFolder: '', memoryFolder: '',
  own: false, noteSub: '{year}/{month}/{day}', noteName: '{title}-summary', transcriptSub: '{year}/{month}/{day}', transcriptName: '{title}-transcript',
  what: 'both',
}
export const vaultPath = (...parts) => parts.flatMap((p) => String(p ?? '').split(/[\\/]+/)).map((x) => x.trim().replace(/^[.\s]+/, '')).filter(Boolean).join('/')
// Settings as they're used: every part there, folders cleaned, what isn't known as it starts out.
export function layoutOf(s = {}) {
  const str = (k) => (typeof s?.[k] === 'string' ? s[k].slice(0, 300) : LAYOUT[k])
  return {
    folder: vaultPath(str('folder')) || LAYOUT.folder, transcriptFolder: vaultPath(str('transcriptFolder')), dictationsFolder: vaultPath(str('dictationsFolder')), memoryFolder: vaultPath(str('memoryFolder')),
    own: s?.own === true, noteSub: str('noteSub'), noteName: str('noteName').trim() || LAYOUT.noteName, transcriptSub: str('transcriptSub'), transcriptName: str('transcriptName').trim() || LAYOUT.transcriptName,
    what: ['both', 'note', 'transcript'].includes(s?.what) ? s.what : 'both',
  }
}
// The folder a kind of note goes in: note, transcript, dictations or memory.
export function folderFor(layout, kind) {
  const l = layoutOf(layout)
  if (kind === 'transcript') return l.transcriptFolder || l.folder
  if (kind === 'dictations') return l.dictationsFolder || `${l.folder}/Dictations`
  if (kind === 'memory') return l.memoryFolder || `${l.folder}/Memory`
  return l.folder
}
// A pattern filled in for a meeting, by its date here: {title} {date} {time} {year} {month} {day}
// {quarter}. One it doesn't know stays as written, so a typo shows. A name loses what a file name
// can't have and what breaks a link in Obsidian (# ^ [ ] |).
const nameSafe = (s) => String(s ?? '').replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, '_').replace(/\s+/g, ' ').trim().slice(0, 120).trim()
function filled(pattern, { title, startedAt }, dir) {
  const at = new Date(startedAt)
  const p2 = (n) => String(n).padStart(2, '0')
  const [y, m, d] = [String(at.getFullYear()), p2(at.getMonth() + 1), p2(at.getDate())]
  const v = { title: nameSafe(title) || 'Untitled', date: `${y}-${m}-${d}`, time: `${p2(at.getHours())}-${p2(at.getMinutes())}`, year: y, month: m, day: d, quarter: `Q${Math.floor(at.getMonth() / 3) + 1}` }
  const out = String(pattern ?? '').replace(/\{(\w+)\}/g, (x, k) => (Object.hasOwn(v, k) ? v[k] : x))
  return dir ? out.split(/[\\/]+/).map(nameSafe).filter(Boolean).join('/') : nameSafe(out)
}
// The path of a new note. x: the meeting's { title, startedAt } and the { sub, name } Bridge AI
// gives it; for dictations and memory, sub starts with the folder Bridge AI calls it (Dictations,
// Memory/People). A transcript that would have its note's own name gets -transcript after it.
export function notePath(layout, kind, x) {
  const l = layoutOf(layout)
  const root = folderFor(l, kind)
  if (kind === 'dictations' || kind === 'memory') return `${vaultPath(root, ...String(x.sub || '').split('/').slice(1), x.name)}.md`
  if (!l.own) return `${vaultPath(root, x.sub, x.name)}.md`
  const at = (k) => vaultPath(folderFor(l, k), filled(l[`${k}Sub`], x, true), filled(l[`${k}Name`], x, false) || 'Untitled')
  const p = at(kind)
  return `${kind === 'transcript' && l.what === 'both' && p.toLowerCase() === at('note').toLowerCase() ? `${p}-transcript` : p}.md`
}
// The first name not taken: "Weekly sync-summary.md", then "Weekly sync-summary 2.md" (two meetings
// with one name on one day, or a file of yours there already).
export async function freePath(want, taken) {
  if (!(await taken(want))) return want
  const stem = want.replace(/\.md$/i, '')
  for (let n = 2; n < 1000; n++) if (!(await taken(`${stem} ${n}.md`))) return `${stem} ${n}.md`
  return `${stem} ${Date.now()}.md`
}
// Only the notes wanted (what), each without its link to the one that isn't written.
export function wanted(notes, layout) {
  const { what } = layoutOf(layout)
  if (what === 'both') return notes
  const other = what === 'note' ? 'transcript' : 'note'
  return notes.filter((n) => n.type === what).map((n) => ({
    ...n, front: n.front && n.front.filter(([k, v]) => !(k === other && String(v).includes(`[[bridge-ai:${other}]]`))),
    block: String(n.block).split('\n').filter((line) => line.trim() !== `Transcript: [[bridge-ai:${other}]]`).join('\n').replace(/\n{3,}/g, '\n\n').trim(),
  }))
}
// Obsidian moved a note and put right the links to it in this one, which was as Bridge AI left it:
// it still is, so its mark (bridge_rev) follows.
export function relinked(text) {
  const { front, body } = split(text)
  const known = front == null ? null : valueOf(front, 'bridge_rev')
  const rev = revOf(parts(body).block)
  return known && known !== rev ? mark(text, [['bridge_rev', rev]]) : text
}
// Nothing of yours links from it: as Bridge AI left it, with no link in your text or properties, so
// every link in it is Bridge AI's to write again.
export function onlyOurs(text) {
  const { front, body } = split(text)
  const p = parts(body)
  return asWritten(text) && ![p.pre, p.post, ...entries(front).filter(([k]) => k == null || !OWN.has(k)).map(([, rest]) => rest)].some((x) => /\[\[|\]\(/.test(x))
}
export function asWritten(text) {
  const { front, body } = split(text)
  const known = front == null ? null : valueOf(front, 'bridge_rev')
  return !!known && known === revOf(parts(body).block)
}
