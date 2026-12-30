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
// beside it first. A meeting deleted or merged away in Bridge AI leaves its notes, marked. No note
// is ever deleted, and only project memory goes back to Bridge AI (below).
//
// Where notes go is picked in the plugin's settings (shared/notesync.js notePath): a folder each for
// meeting notes, transcripts, dictations and memory, and the subfolders and file names, here or as
// Bridge AI has them. Picking others is for new notes: the ones here stay where they are (state.stay)
// until you move them (moveNotes, the button in Settings).
import * as notesync from '../../shared/notesync.js'

export const { layoutOf, folderFor, notePath, vaultPath, onlyOurs } = notesync
export const DEFAULTS = { ...notesync.LAYOUT, minutes: 5, onStart: true, onFocus: true, pictures: true, dictations: true, dataFolder: '' }

const TOKEN = /\[\[bridge-ai:(note|transcript|meeting\/[\w-]+)\]\]( ?)/g
const PICTURE = /!\[([^\]]*)\]\(<?bridge-ai:picture\/([^)>]+)>?\)/g
// Links from the vault's root, as wikilinks: the same text whichever notes are in the vault, and
// what Obsidian's properties take as links.
const linkTo = (p) => `[[${String(p).replace(/\.md$/i, '')}]]`
const embed = (p, alt) => `![[${p}${alt ? `|${String(alt).replace(/[|[\]]/g, '').trim()}` : ''}]]`
const dayOf = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Which note it is, by its properties: meeting:<id>:note, meeting:<id>:transcript, dictations:<day>,
// and project memory's (notesync.memoryKeyOf): memory:<scope>:<note id>, memory:<scope>:page,
// memory:people:<term>, memory:orgs:<term>.
// A copy of yours kept beside one (bridge_kept) is none of them.
export function keyOf(front) {
  if (!front || String(front.source) !== 'bridge-ai' || front.bridge_kept) return null
  if (String(front.type) === 'memory') return notesync.memoryKeyOf(front)
  if (String(front.type) === 'dictations' && front.date) return `dictations:${String(front.date).slice(0, 10)}`
  if (front.meeting_id) return `meeting:${front.meeting_id}:${String(front.type) === 'transcript' ? 'transcript' : 'note'}`
  return null
}
const frontObj = (text) => { const { front } = notesync.split(text); return front == null ? null : Object.fromEntries(notesync.entries(front).filter(([k]) => k).map(([k]) => [k, notesync.valueOf(front, k)])) }
// What kind of note it is, for the folder it goes in.
const kindOf = (key) => (key.startsWith('dictations:') ? 'dictations' : key.startsWith('memory:') ? 'memory' : key.endsWith(':transcript') ? 'transcript' : 'note')
// The properties a note needs to be found again, with Bridge AI's front matter off.
const needed = (front, add) => {
  const have = new Set((front || []).map(([k]) => k))
  return [...(front || []), ...add.filter(([k]) => !have.has(k))]
}

// vault: list() [{ path, front }], read(path) text or null, write(path, text), exists(path),
// rename(from, to, { quiet }) with the links to it kept (quiet: Bridge AI's own needn't be, a sync
// writes them all again after), writeBinary(path, bytes), attachment(name, notePath) a path for a new picture,
// busy(path) open where you're typing (left for the next sync).
// client: list(), meeting(id), picture(id, file), day(date).
// state: kept between syncs (data.json): seen (what was last written of each, by its mark), at (where
// each note was put), pictures (where each picture was put), gone (deleted meetings already marked),
// layout (the folders and names it last wrote with), stay (notes from before those were changed).
// full: every meeting and day looked at again, whatever its mark says.
// move: the notes still where the plugin put them go where Settings says now (moveNotes).
export async function sync({ client, vault, state, settings = DEFAULTS, full = false, move = false }) {
  const s = { ...DEFAULTS, ...settings }
  const layout = notesync.layoutOf(s)
  state.seen ||= {}; state.at ||= {}; state.pictures ||= {}; state.gone ||= {}; state.stay ||= {}
  const out = { wrote: 0, updated: 0, same: 0, moved: 0, held: [], marked: 0, later: 0, failed: [], dictations: null }
  // Other folders or names picked since the last sync: the notes of that kind here stay where they
  // are. Other notes wanted (what): every meeting is looked at again.
  const picked = { what: layout.what }
  for (const kind of ['note', 'transcript']) picked[kind] = JSON.stringify([notesync.folderFor(layout, kind), layout.own && [layout[`${kind}Sub`], layout[`${kind}Name`]]])
  for (const kind of ['dictations', 'memory']) picked[kind] = notesync.folderFor(layout, kind)
  if (state.layout) {
    for (const k of Object.keys(state.at)) if (state.layout[kindOf(k)] !== picked[kindOf(k)]) state.stay[k] = true
    if (state.layout.what !== picked.what) full = true
  }
  state.layout = picked
  const list = await client.list()
  const index = new Map()
  for (const n of await vault.list()) { const k = keyOf(n.front); if (k && !index.has(k)) index.set(k, n.path) }
  // What Bridge AI wrote into this vault while Obsidian was closed (adopt: { key, path, rev, seen }):
  // taken as the plugin's own, where it is, not written again. One not where it was said to be (moved
  // since, or gone) is left to be found by its properties, as any note is, so none is written twice.
  // (An older Bridge AI writes them in the plugin's one folder, under its own names: looked at again
  // below, so a new one goes where Settings says.)
  out.adopted = 0
  const fresh = new Set()
  const plain = JSON.stringify(layout) === JSON.stringify(notesync.layoutOf({ folder: layout.folder }))
  const adopt = (a) => {
    if (!a || typeof a.key !== 'string' || typeof a.path !== 'string' || index.get(a.key) !== a.path) return
    // (New, in a folder of the plugin's: its own now. One you'd moved is updated where you put it.)
    if (!state.at[a.key] && [layout.folder, notesync.folderFor(layout, kindOf(a.key))].some((d) => a.path.startsWith(`${d}/`))) { state.at[a.key] = a.path; if (!plain) fresh.add(a.key) }
    if (typeof a.rev === 'string' && !fresh.has(a.key)) { if (typeof a.seen === 'string') state.seen[a.seen] = a.rev; else if (a.key.startsWith('memory:')) state.seen[a.key] = a.rev }
    out.adopted++
  }
  for (const a of Array.isArray(list.adopt) ? list.adopt : []) adopt(a)

  // Obsidian keeps the links to a note it moves: it changes them in the other notes, Bridge AI's
  // among them. So before the first move of a sync, which notes are as Bridge AI left them, and after
  // it those are still taken for that, not for notes you changed.
  let left = null
  const moving = async () => {
    if (left) return
    left = new Set()
    for (const [k, p] of index) { const t = await vault.read(p); if (t != null && notesync.asWritten(t)) left.add(k) }
  }
  const relink = async () => {
    for (const k of left || []) {
      const p = index.get(k)
      const t = p ? await vault.read(p) : null
      const now = t != null && notesync.relinked(t)
      if (now && now !== t) await vault.write(p, now)
    }
  }

  // A note, settled and written: new, updated, the same, or held (you changed Bridge AI's part).
  const put = async (key, file, next) => {
    if (vault.busy?.(file)) { out.later++; return 'later' }
    const cur = await vault.read(file)
    const r = notesync.settle(cur != null && left?.has(key) ? notesync.relinked(cur) : cur, next, { marked: true })
    if (r.state === 'held') { out.held.push(file); if (r.text !== cur) await vault.write(file, r.text); return 'held' }
    if (r.text !== cur) await vault.write(file, r.text)
    if (r.state === 'new') out.wrote++; else if (r.state === 'updated') out.updated++; else out.same++
    index.set(key, file)
    return r.state
  }
  // Where a note goes: where it is, or where it's said to go; moved with the meeting's new name or
  // date when it's still where the plugin put it, in the folder picked now. state.at: where the
  // plugin put each note, so one you moved stays where you put it; one from before the folders or
  // names were changed stays too, until you move them all. A name that's taken (another meeting's, or
  // a file of yours) is never written over: a new note gets the next one free.
  const claimed = new Map()
  const taken = (key) => async (p) => {
    const by = claimed.get(p.toLowerCase())
    if (by) return by !== key
    if (!(await vault.exists(p))) return false
    const f = frontObj((await vault.read(p)) ?? '')
    return !f || keyOf(f) !== key
  }
  const claim = (key, p) => { claimed.set(p.toLowerCase(), key); return p }
  const placeOf = async (key, want) => {
    const have = index.get(key)
    if (!have) { delete state.stay[key]; state.at[key] = await notesync.freePath(want, taken(key)); return claim(key, state.at[key]) }
    if (have === want) { delete state.stay[key]; return claim(key, have) }
    const mine = state.at[key] === have && (move || (!state.stay[key] && (fresh.has(key) || have.startsWith(`${notesync.folderFor(layout, kindOf(key))}/`))))
    if (!mine) return claim(key, have)
    const to = move || fresh.has(key) ? await notesync.freePath(want, taken(key)) : (await taken(key)(want)) ? have : want
    delete state.stay[key]
    if (to === have) return claim(key, have)
    await moving()
    await vault.rename(have, to, { quiet: move })
    index.set(key, to)
    state.at[key] = to
    out.moved++
    ;(out.from ||= new Set()).add(have.split('/').slice(0, -1).join('/'))
    return claim(key, to)
  }

  for (const m of list.meetings || []) {
    if (!m.ready) continue
    const seenKey = `meeting:${m.id}`
    if (!full && state.seen[seenKey] === m.rev && (index.has(`meeting:${m.id}:note`) || index.has(`meeting:${m.id}:transcript`))) continue
    try {
      const md = await client.meeting(m.id)
      const notes = notesync.wanted(md.notes || [], layout)
      if (!notes.length) { state.seen[seenKey] = m.rev; continue }
      const where = {}
      // (One not wanted any more, still here: moved with the rest, not written.)
      if (move) for (const n of md.notes) if (!notes.includes(n) && index.has(`meeting:${m.id}:${n.type}`)) await placeOf(`meeting:${m.id}:${n.type}`, notesync.notePath({ ...layout, what: 'both' }, n.type, { title: md.title ?? m.title, startedAt: m.startedAt, sub: n.sub, name: n.name }))
      for (const n of notes) where[n.type] = await placeOf(`meeting:${m.id}:${n.type}`, notesync.notePath(layout, n.type, { title: md.title ?? m.title, startedAt: m.startedAt, sub: n.sub, name: n.name }))
      let later = false
      for (const n of notes) {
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

  // Meetings deleted or merged away in Bridge AI: their notes marked, once, never deleted. (One put back
  // from Recently Deleted has its notes written again above, unmarked, and may be deleted again.)
  for (const m of list.meetings || []) delete state.gone[m.id]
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
        const file = await placeOf(key, notesync.notePath(layout, 'dictations', note))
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

  // (Links Obsidian changed so far, before memory's notes are looked at for changes of yours.)
  await relink()
  // Project memory (Memory in your vault), after the meetings: their action items may be ticked.
  try { await memoryPass({ client, vault, state, layout, out, index, placeOf, put, full, move, adopt }) } catch (e) { out.failed.push({ id: 'memory', title: 'Project memory', why: e.message }) }
  await relink()
  return out
}

// Move the notes already here to the folders and names picked in Settings (its button): each one
// still where the plugin put it, links to it kept. One you moved yourself stays where you put it.
// Then a sync, so every link in them is right, and the folders left empty go (vault.tidy).
export async function moveNotes(args) {
  const a = await sync({ ...args, full: true, move: true })
  if (a.from && args.vault.tidy) await args.vault.tidy([...a.from])
  const b = await sync({ ...args, full: true })
  const again = new Set(b.failed.map((f) => f.id))
  return { ...b, failed: [...b.failed, ...a.failed.filter((f) => !again.has(f.id))], wrote: a.wrote + b.wrote, updated: Math.max(a.updated, b.updated), moved: a.moved + b.moved, marked: a.marked + b.marked, memory: b.memory && a.memory ? { ...b.memory, wrote: a.memory.wrote + b.memory.wrote, proposed: a.memory.proposed + b.memory.proposed, ticked: a.memory.ticked + b.memory.ticked, refused: [...a.memory.refused, ...b.memory.refused], notice: a.memory.notice || b.memory.notice } : b.memory }
}

// ---------- Project memory (BR-304) ----------
// Bridge AI's kept notes, each project's page, People, Organizations and Decisions.base, under
// the Memory folder, written and moved as meeting notes are. Your changes come back, once each:
//   - Bridge AI's part of a note changed: posted as a proposal, the note marked bridge_update:
//     proposed (not posted again) and left as you made it. Kept in Bridge AI, it settles as Bridge
//     AI's again; dropped, it's marked waiting, as a meeting note you changed is (Take Bridge AI's
//     version keeps yours beside it).
//   - An open item ticked on a project's page, or an action item ticked in a meeting's note: posted
//     as a tick, which proposes marking it done. A tick already there when a note is first looked
//     at, or one Bridge AI wrote, isn't posted.
// A new note you make in the vault isn't read. state.mem: ticks (each note's ticked items, as
// last seen).
const MEMTOKEN = /\[\[bridge-ai:memory\/([^\]|]+)(?:\|([^\]]*))?\]\]/g
const TICKED = /^\s*[-*+]\s+\[[xX]\]\s+(.+)$/
const tickKey = (s) => String(s).replace(/\s+✅\s*\d{4}-\d{2}-\d{2}\s*$/, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
const tickedIn = (text) => {
  const out = new Map()
  for (const line of notesync.parts(notesync.split(text).body).block.split('\n')) { const m = TICKED.exec(line); if (m) out.set(tickKey(m[1]), m[1].trim()) }
  return out
}
const frontOf = (text) => { const { front } = notesync.split(text); return front == null ? null : front }
async function memoryPass({ client, vault, state, layout, out, index, placeOf, put, full, move, adopt }) {
  out.memory = null
  if (!client.memory) return
  const ml = await client.memory()
  if (!ml || ml.off) { out.memory = ml?.off ? { off: true } : null; return }
  state.mem ||= {}
  state.mem.ticks ||= {}
  const memoryIn = notesync.folderFor(layout, 'memory')
  // (Bridge AI names the folder it knows of: an older one, always Memory in the plugin's.)
  const m = { wrote: 0, proposed: 0, ticked: 0, refused: [], notice: ml.notice ? String(ml.notice).replace(`${layout.folder}/Memory`, () => memoryIn) : null }
  out.memory = m
  for (const a of Array.isArray(ml.adopt) ? ml.adopt : []) adopt(a)
  const items = (ml.items || []).filter((x) => x && typeof x.key === 'string' && typeof x.rev === 'string')
  const want = (x) => notesync.notePath(layout, 'memory', x)
  const where = (k) => index.get(k) || (items.find((x) => x.key === k) ? want(items.find((x) => x.key === k)) : null)
  const linked = (text) => String(text ?? '').replace(MEMTOKEN, (all, k, label) => { const p = where(k); return p ? `[[${p.replace(/\.md$/i, '')}${label ? `|${label}` : ''}]]` : label || '' })

  // What you changed and ticked, posted once (50 a sync; the rest the next time).
  const posts = { items: [], ticks: [] }
  for (const x of items.filter((i) => i.kind === 'note')) {
    const file = index.get(x.key)
    if (!file || vault.busy?.(file)) continue
    const text = await vault.read(file)
    const front = text != null && frontOf(text)
    if (!front || notesync.valueOf(front, 'bridge_update')) continue
    const known = notesync.valueOf(front, 'bridge_rev')
    const block = notesync.parts(notesync.split(text).body).block
    if (known && notesync.revOf(block) !== known) posts.items.push({ key: x.key, base_rev: known, block, path: file, file })
  }
  const tickable = new Set(Array.isArray(ml.tickable) ? ml.tickable : [])
  for (const key of tickable) {
    const file = index.get(key)
    if (!file || vault.busy?.(file)) continue
    const text = await vault.read(file)
    if (text == null) continue
    const now = tickedIn(text)
    const seen = state.mem.ticks[key]
    if (!seen) { state.mem.ticks[key] = [...now.keys()]; continue }
    for (const [k, line] of now) if (!seen.includes(k)) posts.ticks.push({ key, item: line, k })
  }
  const sent = [...posts.items.slice(0, 50), ...posts.ticks.slice(0, Math.max(0, 50 - posts.items.length))]
  const waiting = new Set()
  if (sent.length) {
    const its = sent.filter((x) => x.block != null), tks = sent.filter((x) => x.block == null)
    const r = await client.propose({ items: its.map(({ key, base_rev, block, path }) => ({ key, base_rev, block, path })), ticks: tks.map(({ key, item }) => ({ key, item })) })
    for (const a of r.items || []) {
      const x = its.find((i) => i.key === a.key)
      if (!x) continue
      const text = await vault.read(x.file)
      if (a.proposed) { m.proposed++; waiting.add(x.key) } else if (a.refused) m.refused.push({ file: x.file, why: a.refused })
      if (a.same) continue
      const marked = text != null && notesync.mark(text, [['bridge_update', a.proposed ? 'proposed' : 'waiting']])
      if (marked && marked !== text) await vault.write(x.file, marked)
    }
    for (const a of r.ticks || []) {
      const x = tks.find((i) => i.key === a.key && i.item === a.item) || tks.find((i) => i.key === a.key)
      if (!x) continue
      state.mem.ticks[x.key] = [...new Set([...(state.mem.ticks[x.key] || []), x.k])]
      if (a.proposed) m.ticked++; else if (a.refused) m.refused.push({ file: index.get(x.key), why: `"${x.item}": ${a.refused}` })
    }
  }

  // Bridge AI's notes and pages, written or updated.
  for (const x of items) {
    const has = index.get(x.key)
    const state_ = waiting.has(x.key) ? 'waiting' : x.proposal
    if (state_ === 'waiting') continue
    if (!full && state.seen[x.key] === x.rev && has && !state_) continue
    try {
      const file = await placeOf(x.key, want(x))
      if (vault.busy?.(file)) { out.later++; continue }
      const cur = await vault.read(file)
      const front = cur != null ? frontOf(cur) : null
      const md = await client.memoryNote(x.key)
      const next = { front: (md.front || []).map(([k, v]) => [k, linked(v)]), block: linked(md.block) }
      // Your change kept in Bridge AI: its version is yours now, written in. Changed there since in
      // another way: written in, yours kept beside it. Dropped: left waiting (settle marks it).
      const proposed = front && notesync.valueOf(front, 'bridge_update') === 'proposed'
      if (proposed && (state_ === 'kept' || state_ === 'changed')) {
        const r = notesync.settle(cur, next, { marked: true, force: true })
        if (state_ === 'changed' && r.copy != null) { const copy = await notesync.keptName(file, (p) => vault.exists(p)); await vault.write(copy, notesync.asKept(r.copy, dayOf(Date.now()))) }
        if (r.text !== cur) { await vault.write(file, r.text); out.updated++; m.wrote++ }
        index.set(x.key, file)
      } else {
        const r = await put(x.key, file, next)
        if (r === 'later') continue
        if (r === 'new' || r === 'updated') m.wrote++
      }
      state.seen[x.key] = x.rev
      // (The ticks now in it, Bridge AI's own among them, are the ones already seen.)
      if (tickable.has(x.key)) { const t = await vault.read(file); if (t != null) state.mem.ticks[x.key] = [...tickedIn(t).keys()] }
    } catch (e) { out.failed.push({ id: x.key, title: x.name || 'A memory note', why: e.message }) }
  }
  // A meeting's note just written: its ticks as they are now are seen.
  for (const key of tickable) if (key.startsWith('meeting:') && !state.mem.ticks[key] && index.get(key)) { const t = await vault.read(index.get(key)); if (t != null) state.mem.ticks[key] = [...tickedIn(t).keys()] }

  // Gone from Bridge AI's memory (dropped, or the project has none kept now): marked, never deleted.
  for (const g of ml.gone || []) {
    if (!g || typeof g.key !== 'string' || state.gone[g.key]) continue
    const file = index.get(g.key)
    if (file && !vault.busy?.(file)) {
      const text = await vault.read(file)
      const marked = text != null && notesync.mark(text, [['bridge_deleted', dayOf(g.at || Date.now())], ['bridge_update', null]])
      if (marked && marked !== text) { await vault.write(file, marked); out.marked++ }
    }
    state.gone[g.key] = true
  }
  for (const x of items) delete state.gone[x.key]

  // Decisions.base: written when it isn't there, and kept up to date while it's as written.
  if (ml.base && typeof ml.base.text === 'string') {
    // (Where it was put, till you move the notes; there's none of yours to keep in it.)
    const to = `${notesync.vaultPath(memoryIn, ml.base.name || 'Decisions')}.base`
    let file = state.at['memory:decisions'] || `${notesync.vaultPath(layout.folder, 'Memory', ml.base.name || 'Decisions')}.base`
    if (file !== to && (await vault.read(file)) == null) file = to
    if (file !== to && move && !(await vault.exists(to))) { await vault.rename(file, to); (out.from ||= new Set()).add(file.split('/').slice(0, -1).join('/')); file = to }
    state.at['memory:decisions'] = file
    const cur = await vault.read(file)
    const mine = cur != null && notesync.hashOf(cur) !== state.seen['memory:decisions']
    if (cur == null || (!mine && cur !== ml.base.text)) { await vault.write(file, ml.base.text); m.wrote++ }
    if (cur == null || !mine) state.seen['memory:decisions'] = notesync.hashOf(ml.base.text)
  }
}

// Take Bridge AI's version of a note you changed (the plugin's command and its Settings): yours kept
// beside it first ("… (your edits).md", marked bridge_kept), then Bridge AI's part written, what
// you wrote outside it kept. A memory note's too (one whose change Bridge AI didn't keep). The path of the copy, or null when there was nothing of yours to keep.
export async function take({ client, vault, state, settings = DEFAULTS, file }) {
  const s = { ...DEFAULTS, ...settings }
  const cur = await vault.read(file)
  if (cur == null) throw new Error('That note isn\'t there any more.')
  const { front } = notesync.split(cur)
  const f = Object.fromEntries(notesync.entries(front).filter(([k]) => k).map(([k]) => [k, notesync.valueOf(front, k)]))
  const key = keyOf(f)
  if (!key) throw new Error('This isn\'t a note Bridge AI keeps up to date.')
  let next
  if (key.startsWith('memory:')) {
    const index = new Map()
    for (const x of await vault.list()) { const k = keyOf(x.front); if (k && !index.has(k)) index.set(k, x.path) }
    const md = await client.memoryNote(key)
    const linked = (text) => String(text ?? '').replace(MEMTOKEN, (all, k, label) => { const p = index.get(k); return p ? `[[${p.replace(/\.md$/i, '')}${label ? `|${label}` : ''}]]` : label || '' })
    next = { front: (md.front || []).map(([k, v]) => [k, linked(v)]), block: linked(md.block) }
  } else if (key.startsWith('dictations:')) {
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
