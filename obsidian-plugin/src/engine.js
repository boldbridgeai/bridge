// What a sync does, apart from Obsidian itself (main.js gives it the vault, client.js Bridge AI), so
// it's tested as it is (the bridge repo's test/suites/obsidian-sync.mjs, on a folder standing in for
// a vault).
//
// One list from Bridge AI (each meeting with a mark of what its notes are made from, the meetings
// deleted or merged away, the days with dictations), then only what changed since the last sync is
// fetched and written. A note is found by its properties (meeting_id and type, or a dictations day),
// never by its path, so a note you moved or renamed is updated where it is, and a note Bridge AI's
// own Save wrote is taken over, never written twice. What Bridge AI wrote into the vault while
// Obsidian was closed comes with the list (adopt) and is taken as the plugin's own (BR-309). A note the plugin wrote that's still where it
// put it moves with the meeting's new name or date, links to it kept (Obsidian's renameFile).
//
// Each note is settled as Bridge AI's Save settles it (shared/notesync.js): Bridge AI's part between
// %% bridge-ai %% markers is replaced, what you write outside it is never touched, a ticked item
// stays ticked, and a note whose Bridge AI part you changed is left as you made it, marked
// bridge_update: waiting, until you take Bridge AI's version (take), which keeps yours as a copy
// beside it first. A meeting deleted or merged away in Bridge AI leaves its notes, marked. Nothing
// is ever deleted, and nothing goes back to Bridge AI.
import * as notesync from '../../shared/notesync.js'

export const DEFAULTS = { folder: 'Bridge AI', minutes: 5, onStart: true, onFocus: true, pictures: true, dictations: true, dataFolder: '' }

const TOKEN = /\[\[bridge-ai:(note|transcript|meeting\/[\w-]+)\]\]( ?)/g
const PICTURE = /!\[([^\]]*)\]\(<?bridge-ai:picture\/([^)>]+)>?\)/g
const clean = (p) => String(p || '').split(/[\\/]+/).filter((x) => x && x !== '.' && x !== '..').join('/')
const join = (...parts) => clean(parts.filter(Boolean).join('/'))
// Links from the vault's root, as wikilinks: the same text whichever notes are in the vault, and
// what Obsidian's properties take as links.
const linkTo = (p) => `[[${String(p).replace(/\.md$/i, '')}]]`
const embed = (p, alt) => `![[${p}${alt ? `|${String(alt).replace(/[|[\]]/g, '').trim()}` : ''}]]`
const dayOf = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Which note it is, by its properties: meeting:<id>:note, meeting:<id>:transcript, dictations:<day>.
// A copy of yours kept beside one (bridge_kept) is none of them.
export function keyOf(front) {
  if (!front || String(front.source) !== 'bridge-ai' || front.bridge_kept) return null
  if (String(front.type) === 'dictations' && front.date) return `dictations:${String(front.date).slice(0, 10)}`
  if (front.meeting_id) return `meeting:${front.meeting_id}:${String(front.type) === 'transcript' ? 'transcript' : 'note'}`
  return null
}
// The properties a note needs to be found again, with Bridge AI's front matter off.
const needed = (front, add) => {
  const have = new Set((front || []).map(([k]) => k))
  return [...(front || []), ...add.filter(([k]) => !have.has(k))]
}

// vault: list() [{ path, front }], read(path) text or null, write(path, text), exists(path),
// rename(from, to), writeBinary(path, bytes), attachment(name, notePath) a path for a new picture,
// busy(path) open where you're typing (left for the next sync).
// client: list(), meeting(id), picture(id, file), day(date).
// state: kept between syncs (data.json): seen (what was last written of each, by its mark), at (where
// each note was put), pictures (where each picture was put), gone (deleted meetings already marked).
// full: every meeting and day looked at again, whatever its mark says.
export async function sync({ client, vault, state, settings = DEFAULTS, full = false }) {
  const s = { ...DEFAULTS, ...settings }
  state.seen ||= {}; state.at ||= {}; state.pictures ||= {}; state.gone ||= {}
  const out = { wrote: 0, updated: 0, same: 0, held: [], marked: 0, later: 0, failed: [], dictations: null }
  const list = await client.list()
  const index = new Map()
  for (const n of await vault.list()) { const k = keyOf(n.front); if (k && !index.has(k)) index.set(k, n.path) }
  // What Bridge AI wrote into this vault while Obsidian was closed (adopt: { key, path, rev, seen }):
  // taken as the plugin's own, where it is, not written again. One not where it was said to be (moved
  // since, or gone) is left to be found by its properties, as any note is, so none is written twice.
  out.adopted = 0
  for (const a of Array.isArray(list.adopt) ? list.adopt : []) {
    if (!a || typeof a.key !== 'string' || typeof a.path !== 'string' || index.get(a.key) !== a.path) continue
    state.at[a.key] = a.path
    if (typeof a.seen === 'string' && typeof a.rev === 'string') state.seen[a.seen] = a.rev
    out.adopted++
  }

  // A note, settled and written: new, updated, the same, or held (you changed Bridge AI's part).
  const put = async (key, file, next) => {
    if (vault.busy?.(file)) { out.later++; return 'later' }
    const cur = await vault.read(file)
    const r = notesync.settle(cur, next, { marked: true })
    if (r.state === 'held') { out.held.push(file); if (r.text !== cur) await vault.write(file, r.text); return 'held' }
    if (r.text !== cur) await vault.write(file, r.text)
    if (r.state === 'new') out.wrote++; else if (r.state === 'updated') out.updated++; else out.same++
    index.set(key, file)
    return r.state
  }
  // Where a note goes: where it is, or where it's said to go; moved with the meeting's new name or
  // date when it's still where the plugin put it, in the folder picked now (and nothing's in the
  // way). state.at: where the plugin put each note, so one you moved stays where you put it, and one
  // in a folder picked before stays there.
  const root = `${join(s.folder)}/`
  const placeOf = async (key, want) => {
    const have = index.get(key)
    if (!have) { state.at[key] = want; return want }
    if (have !== want && state.at[key] === have && have.startsWith(root) && !(await vault.exists(want))) {
      await vault.rename(have, want)
      index.set(key, want)
      state.at[key] = want
      return want
    }
    return have
  }

  for (const m of list.meetings || []) {
    if (!m.ready) continue
    const seenKey = `meeting:${m.id}`
    if (!full && state.seen[seenKey] === m.rev && (index.has(`meeting:${m.id}:note`) || index.has(`meeting:${m.id}:transcript`))) continue
    try {
      const md = await client.meeting(m.id)
      if (!md.notes?.length) { state.seen[seenKey] = m.rev; continue }
      const where = {}
      for (const n of md.notes) {
        const key = `meeting:${m.id}:${n.type}`
        where[n.type] = await placeOf(key, `${join(s.folder, n.sub, n.name)}.md`)
      }
      let later = false
      for (const n of md.notes) {
        const key = `meeting:${m.id}:${n.type}`
        const file = where[n.type]
        const linked = (text) => String(text).replace(TOKEN, (all, k, sp) => {
          const to = k === 'note' || k === 'transcript' ? where[k] : index.get(`meeting:${k.slice(8)}:note`)
          return to ? `${linkTo(to)}${sp}` : ''
        })
        let block = linked(n.block)
        // Pictures from the screen: each fetched once, where Obsidian puts attachments, and shown.
        const pics = [...block.matchAll(PICTURE)]
        for (const [, , name] of pics) {
          const pk = `${m.id}/${name}`
          if (!s.pictures || (state.pictures[pk] && await vault.exists(state.pictures[pk]))) continue
          try {
            const bytes = await client.picture(m.id, name)
            const p = await vault.attachment(name, file)
            await vault.writeBinary(p, bytes)
            state.pictures[pk] = p
          } catch { delete state.pictures[pk] }
        }
        block = block.replace(PICTURE, (all, alt, name) => (s.pictures && state.pictures[`${m.id}/${name}`] ? embed(state.pictures[`${m.id}/${name}`], alt) : ''))
        const front = needed(n.front && n.front.map(([k, v]) => [k, linked(v)]), [['meeting_id', ` ${m.id}`], ['type', ` ${n.type}`], ['source', ' bridge-ai']])
        const r = await put(key, file, { front, block })
        if (r === 'later') later = true
      }
      if (!later) state.seen[seenKey] = m.rev
    } catch (e) { out.failed.push({ id: m.id, title: m.title, why: e.message }) }
  }

  // Meetings deleted or merged away in Bridge AI: their notes marked, once, never deleted.
  for (const g of list.gone || []) {
    if (state.gone[g.id]) continue
    for (const type of ['note', 'transcript']) {
      const file = index.get(`meeting:${g.id}:${type}`)
      if (!file || vault.busy?.(file)) continue
      const text = await vault.read(file)
      const key = g.merged ? 'bridge_merged' : 'bridge_deleted'
      const marked = text != null && notesync.mark(text, [[key, dayOf(g.at)], ['bridge_update', null]])
      if (marked && marked !== text) { await vault.write(file, marked); out.marked++ }
    }
    state.gone[g.id] = true
  }

  // A note a day of your dictations, when Bridge AI shares them and you want them.
  out.dictations = Array.isArray(list.dictations)
  if (out.dictations && s.dictations) {
    const days = new Set()
    for (const d of list.dictations) {
      days.add(d.date)
      const key = `dictations:${d.date}`
      if (!full && state.seen[key] === d.rev && index.has(key)) continue
      try {
        const note = await client.day(d.date)
        const file = await placeOf(key, `${join(s.folder, note.sub, note.name)}.md`)
        const r = await put(key, file, { front: needed(note.front, [['type', ' dictations'], ['date', ` ${d.date}`], ['source', ' bridge-ai']]), block: note.block })
        if (r !== 'later') state.seen[key] = d.rev
      } catch (e) { out.failed.push({ id: key, title: `Dictations, ${d.date}`, why: e.message }) }
    }
    // A day whose dictations are all gone now: its note kept, marked.
    for (const key of Object.keys(state.seen).filter((k) => k.startsWith('dictations:') && !days.has(k.slice(11)))) {
      const file = index.get(key)
      const text = file && !vault.busy?.(file) ? await vault.read(file) : null
      const marked = text != null && notesync.mark(text, [['bridge_deleted', dayOf(Date.now())], ['bridge_update', null]])
      if (marked && marked !== text) { await vault.write(file, marked); out.marked++ }
      delete state.seen[key]
    }
  }
  return out
}

// Take Bridge AI's version of a note you changed (the plugin's command and its Settings): yours kept
// beside it first ("… (your edits).md", marked bridge_kept), then Bridge AI's part written, what
// you wrote outside it kept. The path of the copy, or null when there was nothing of yours to keep.
export async function take({ client, vault, state, settings = DEFAULTS, file }) {
  const s = { ...DEFAULTS, ...settings }
  const cur = await vault.read(file)
  if (cur == null) throw new Error('That note isn\'t there any more.')
  const { front } = notesync.split(cur)
  const f = Object.fromEntries(notesync.entries(front).filter(([k]) => k).map(([k]) => [k, notesync.valueOf(front, k)]))
  const key = keyOf(f)
  if (!key) throw new Error('This isn\'t a note Bridge AI keeps up to date.')
  let next
  if (key.startsWith('dictations:')) {
    const note = await client.day(key.slice(11))
    next = { front: needed(note.front, [['type', ' dictations'], ['date', ` ${note.date}`], ['source', ' bridge-ai']]), block: note.block }
  } else {
    const [, id, type] = key.split(':')
    const md = await client.meeting(id)
    const n = (md.notes || []).find((x) => x.type === type)
    if (!n) throw new Error('Bridge AI doesn\'t save this note any more (Settings › Meetings & Voice › Meetings › Save notes as Markdown).')
    const index = new Map()
    for (const x of await vault.list()) { const k = keyOf(x.front); if (k && !index.has(k)) index.set(k, x.path) }
    const linked = (text) => String(text).replace(TOKEN, (all, k, sp) => {
      const to = k === 'note' || k === 'transcript' ? index.get(`meeting:${id}:${k}`) : index.get(`meeting:${k.slice(8)}:note`)
      return to ? `${linkTo(to)}${sp}` : ''
    })
    const block = linked(n.block).replace(PICTURE, (all, alt, name) => (s.pictures && state.pictures?.[`${id}/${name}`] ? embed(state.pictures[`${id}/${name}`], alt) : ''))
    next = { front: needed(n.front && n.front.map(([k, v]) => [k, linked(v)]), [['meeting_id', ` ${id}`], ['type', ` ${type}`], ['source', ' bridge-ai']]), block }
  }
  const r = notesync.settle(cur, next, { marked: true, force: true })
  let copy = null
  if (r.copy != null) {
    copy = await notesync.keptName(file, (p) => vault.exists(p))
    await vault.write(copy, notesync.asKept(r.copy, dayOf(Date.now())))
  }
  if (r.text !== cur) await vault.write(file, r.text)
  return copy
}
