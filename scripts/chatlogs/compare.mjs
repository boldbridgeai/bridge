// A folder of logs a CLI wrote (drive.mjs makes one), held against what Chat knows of them (known.js)
// and read by Chat's own readers: what's new in it, and what Chat would miss. Only shapes are said:
// kinds of entry, names and types of fields, counts, where files are. Never what's in them, nor a
// name somebody chose (a folder, a file, a group's own names), so a report can be published.
//
// The folder: home/, the home the CLI ran in, and said.json, what was said to it and what it
// answered ({ kind, version, cwd, runs: [{ startedAt, sessionId, cwd?, sent: [{ step, text, in, reply … }] }],
// untried }; drive.mjs writes it). Without said.json, the shapes alone.
//
// The readers take their folders from the home they're loaded in: compare() sets HOME for its whole
// process, so one process looks at one folder (scripts/chatlogs.mjs check).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { KNOWN } from './known.js'
import { BEFORE } from './conversation.js'

const MOST = 256 * 1024 * 1024 // of one file
const typeOf = (v) => (v == null ? 'none' : Array.isArray(v) ? 'list' : { object: 'group', string: 'text', number: 'number', boolean: 'yesno' }[typeof v] || 'none')
const TYPE = { text: 'text', number: 'a number', yesno: 'yes or no', list: 'a list', group: 'a group', none: 'nothing' }
const types = (s) => String(s).split(' ').map((t) => TYPE[t]).join(' or ')
// A kind's or a field's name as it's said: one that reads as a name, else that there is one.
const HIDDEN = '(a name not shown)'
const nameOf = (s) => (/^[A-Za-z_][\w-]{0,39}$/.test(String(s)) ? String(s) : HIDDEN)
const times = (n) => `${n} time${n === 1 ? '' : 's'}`

// ---------- Kinds and fields ----------
// An entry's kind, in full: "user", "system compact_boundary", "event_msg item_completed FileChange".
export function kindOf(kind, e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'not an entry'
  const words = kind === 'agy' ? [e.type] : kind === 'grok' ? [(e.params || e).update?.sessionUpdate] : kind === 'codex' ? [e.type, ...(['response_item', 'event_msg'].includes(e.type) ? [e.payload?.type, ...(e.payload?.type === 'item_completed' ? [e.payload.item?.type] : [])] : [])]
    : [e.type, ...(e.type === 'system' && e.subtype ? [e.subtype] : e.type === 'attachment' ? [e.attachment?.type] : [])]
  return words.map((w) => (w == null ? '(none)' : nameOf(w))).join(' ')
}
// (What Claude Code's terminal says itself is read alike, whichever it is.)
export const specOf = (K, k) => K.reads[k] || (k.startsWith('system ') ? K.reads.system : null)

const GONE = Symbol('gone')
// Every value at a path (known.js), GONE where it should be and isn't. One inside something that's
// itself listed, and not there, is none at all: what it's in says so.
function valuesAt(o, at, listed) {
  let here = [o]
  let so = ''
  for (const part of at.split('.')) {
    const list = part.endsWith('[]')
    const key = list ? part.slice(0, -2) : part
    so += (so ? '.' : '') + key
    const next = []
    for (const x of here) {
      if (x === GONE) { next.push(GONE); continue }
      if (typeOf(x) !== 'group') continue
      if (key === '*') { next.push(...Object.values(x)); continue }
      if (!(key in x)) { if (so === at || !listed.has(so)) next.push(GONE); continue }
      if (list) { if (Array.isArray(x[key])) next.push(...x[key]) } else next.push(x[key])
    }
    here = next
    if (list) so += '[]'
  }
  return here
}
const covers = (list, field) => list.some((s) => s === field || s.startsWith(`${field}.`) || s.startsWith(`${field}[`) || (s.endsWith('.*') && field.startsWith(s.slice(0, -1))))
const INSIDE = ['', 'message', 'payload', 'payload.item', 'attachment', 'compactMetadata', 'params', 'params.update']

// Tallies one thing (an entry, or a block inside one) against its spec.
function hold(o, label, spec, K, tally, entry) {
  const needs = spec.needs || {}
  const may = spec.may || {}
  const listed = new Set([...Object.keys(needs), ...Object.keys(may)])
  const total = tally.total
  total.set(label, (total.get(label) || 0) + 1)
  const add = (map, key) => map.set(key, (map.get(key) || 0) + 1)
  for (const [fields, needed] of [[needs, true], [may, false]]) {
    for (const [field, want] of Object.entries(fields)) {
      const vs = valuesAt(o, field, listed)
      if (needed && vs.includes(GONE)) add(tally.gone, `${label}\n${field}`)
      const odd = vs.find((v) => v !== GONE && !want.split(' ').includes(typeOf(v)))
      if (odd !== undefined) add(tally.odd, `${label}\n${field}\n${typeOf(odd)}\n${want}`)
    }
  }
  const all = [...listed, ...(spec.own || []), ...(spec.skips || []), ...(entry ? [...Object.keys(K.every), ...K.skips] : ['type'])]
  for (const c of entry ? INSIDE : ['']) {
    const g = c ? valuesAt(o, c, new Set())[0] : o
    if (g === GONE || typeOf(g) !== 'group') continue
    for (const [k, v] of Object.entries(g)) if (!covers(all, c ? `${c}.${k}` : k)) add(tally.fields, `${label}\n${c ? `${c}.` : ''}${nameOf(k)}\n${typeOf(v)}`)
  }
}

export function shapesOf(kind, entries, K = KNOWN[kind]) {
  const tally = { total: new Map(), gone: new Map(), odd: new Map(), fields: new Map(), kinds: new Map(), blocks: new Map() }
  for (const e of entries) {
    const k = kindOf(kind, e)
    const spec = specOf(K, k)
    const how = K.reads[k] || K.passes.includes(k) ? (spec ? 'read' : 'passed over') : 'new'
    if (!tally.kinds.has(k)) tally.kinds.set(k, { n: 0, how })
    tally.kinds.get(k).n++
    if (!spec) continue
    hold(e, k, spec, K, tally, true)
    if (!spec.lists) continue
    const blocks = valuesAt(e, spec.lists.at, new Set())[0]
    for (const b of Array.isArray(blocks) ? blocks : []) {
      const t = spec.lists.as || nameOf(b?.type)
      const of = [spec.lists.types[t] && t, b?.name && spec.lists.types[`${t} ${b.name}`] && `${t} ${b.name}`].filter(Boolean)
      if (!of.length && !spec.lists.passes.includes(t)) tally.blocks.set(`${k}\n${t}`, (tally.blocks.get(`${k}\n${t}`) || 0) + 1)
      // (What a tool was given, by its name: its fields are held once, with every tool's.)
      for (const x of of) hold(b, `${k} › ${x}`, x === t ? spec.lists.types[t] : { ...spec.lists.types[x], skips: Object.keys(b) }, K, tally, false)
    }
  }
  return tally
}

// ---------- Files ----------
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const patterns = new Map()
const fits = (rel, pattern) => {
  if (!patterns.has(pattern)) patterns.set(pattern, new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/<id>/g, ID.source).replace(/<time>/g, '\\d[\\dT:-]*').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.+')}$`))
  return patterns.get(pattern).test(rel)
}
// Where a file is, in words that are the CLI's or ours: ids and times said as such, the names it's
// known to use, the first folder's own, and * for the rest.
function placeOf(K, home, file) {
  const said = new Set([...[...K.named, ...K.also].flatMap((p) => p.split(/[/._*<>-]+/))].filter(Boolean))
  const rel = path.relative(home, file).split(path.sep)
  const own = K.folder.split('/')
  const inside = own.every((x, i) => rel[i] === x) ? rel.slice(own.length) : rel
  const out = inside.map((seg, i) => {
    const last = i === inside.length - 1
    const ext = last ? /\.[a-z0-9]{1,8}(?:\.zst)?$/.exec(seg)?.[0] || '' : ''
    const its = (inside !== rel ? i === 0 : i === 0 && seg.startsWith('.')) && (!last || !!ext) && /^\.?[a-z][a-z_-]{0,23}$/.test(seg.slice(0, seg.length - ext.length))
    if (its) return seg
    if (/%2F/i.test(seg)) return `*${ext}` // (a folder's whole path)
    return seg.slice(0, seg.length - ext.length).replace(ID, '\u0001').replace(/\d{4}-\d{2}-\d{2}(?:T[\d:-]*\d)?|^\d{1,4}$/g, '\u0002').split(/([-_.])/).map((w) => (w === '\u0001' ? '<id>' : w === '\u0002' ? '<time>' : /^[-_.]$/.test(w) || !w || said.has(w) ? w : '*')).join('').replace(/\*(?:[-_.]?\*)+/g, '*') + ext
  })
  return `~/${inside !== rel ? `${K.folder}/` : ''}${out.join('/')}`
}
function filesIn(home) {
  const out = []
  const walk = (dir, depth) => {
    let names = []
    try { names = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const d of names) {
      if (out.length >= 20000) return
      const f = path.join(dir, d.name)
      if (d.isDirectory()) { if (depth < 10 && d.name !== 'node_modules') walk(f, depth + 1) } else if (d.isFile()) out.push(f) // (never through a link)
    }
  }
  walk(home, 0)
  return out
}
function bytesOf(file) {
  try {
    if (fs.statSync(file).size > MOST) return Buffer.alloc(0)
    const b = fs.readFileSync(file)
    return file.endsWith('.zst') && zlib.zstdDecompressSync ? zlib.zstdDecompressSync(b, { maxOutputLength: MOST }) : b
  } catch { return Buffer.alloc(0) }
}
const written = (text) => Buffer.from(JSON.stringify(text).slice(1, -1))

// ---------- As Chat shows it ----------
// Chat's own readers, loaded in that home (and no data folder of anybody's).
let loaded = null
async function readersIn(home) {
  if (loaded) { if (loaded.home !== home) throw new Error('one folder for each process: Chat\'s readers are loaded in the first one\'s home'); return loaded }
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-chatlogs-'))
  process.on('exit', () => { try { fs.rmSync(data, { recursive: true, force: true }) } catch { /* it stays */ } })
  Object.assign(process.env, { HOME: home, USERPROFILE: home, BRIDGE_HOME: data })
  delete process.env.CODEX_HOME
  delete process.env.CLAUDE_CONFIG_DIR
  delete process.env.AGY_HOME
  delete process.env.GROK_HOME
  if (os.homedir() !== home) throw new Error('the home of these logs couldn\'t be set')
  const [t, w, g] = [await import('../../server/transcripts.js'), await import('../../server/whosechat.js'), await import('../../server/agychat.js')]
  return (loaded = { home, ...t, makeWhoseChat: w.makeWhoseChat, makeAgyChat: g.makeAgyChat })
}
// Each conversation of it, gone through as Bridge AI goes through it: which log is the agent's found
// by what was sent to it, how it was started or the id it was given (known.js finds), after each start and each /clear,
// then read.
async function conversations(kind, said, R, K) {
  const all = [{ sent: [], id: null, cwd: said.cwd }]
  for (const run of said.runs) {
    const cwd = run.cwd || said.cwd
    if (cwd !== all.at(-1).cwd) all.push({ sent: [], id: null, cwd })
    const a = { paneId: 'p', kind, cwd, status: 'idle', sessionId: run.sessionId || null }
    const w = { startedAt: run.startedAt, left: null, submittedAt: 0, given: !!run.sessionId }
    const sent = []
    const rt = { fleet: async () => ({ agents: [{ ...a }] }), read: async () => '', whence: () => w, setSession: async (_, id) => { a.sessionId = id; w.given = false } }
    const starts = K.finds === 'starts'
    const whose = K.finds === 'sent' ? R.makeWhoseChat({ rt, sentTo: () => sent }) : null
    const others = () => new Set(all.map((c) => c.id).filter(Boolean))
    const settle = async () => {
      if (sent.length) {
        // (runtime/builtin.js tryDiscover)
        if (starts && !a.sessionId && !w.left) a.sessionId = R.discoverSession(kind, cwd, run.startedAt, others(), { said: sent[0].text })
        if (K.finds === 'named' && !a.sessionId && w.left) a.sessionId = R.discoverSession(kind, cwd, w.left.at, others(), { said: sent.at(-1).text })
        // (A new one each time: it takes no second look within a moment of the first.)
        await (whose || (starts ? R.makeAgyChat({ rt, sentTo: () => sent }) : null))?.look({ ...a }, { now: true })
      }
      all.at(-1).id = a.sessionId
    }
    for (const s of run.sent) {
      if (s.clear) { // (runtime/builtin.js leave)
        await settle()
        w.left = { id: a.sessionId, at: s.in }
        a.sessionId = null
        all.push({ sent: [], id: null, cwd })
      }
      sent.push({ text: s.text, in: s.in, mid: false, opening: !!s.opening })
      w.submittedAt = s.in
      all.at(-1).sent.push(s)
    }
    await settle()
  }
  return all
}
// A conversation as Chat has it once it's been scrolled up to its start: the end of the log first,
// then what's before it, a piece at a time.
function wholeOf(R, a) {
  const got = R.transcript(a)
  let { more } = got
  const messages = [...got.messages]
  for (let i = 0; more && i < 200; i++) { const was = R.earlier(a, more.before, more.after); messages.unshift(...was.messages); more = was.more }
  return { ...got, messages }
}
const same = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim()

export async function compare({ folder, kind = null, known = KNOWN }) {
  let said = null
  try { said = JSON.parse(fs.readFileSync(path.join(folder, 'said.json'), 'utf8')) } catch { /* the shapes alone */ }
  kind = said?.kind || kind
  const K = known[kind]
  if (!K) throw new Error(`Say which CLI wrote these logs: ${Object.keys(known).join(', ')}.`)
  const home = fs.realpathSync(said ? path.join(folder, 'home') : folder)
  const out = { cli: kind, name: K.name, version: /^\d+(\.\d+){1,3}$/.test(said?.version || '') ? said.version : null, scripted: !!said, miss: [], news: [], untried: [], seen: [], kinds: [], files: [] }
  const miss = (s) => { if (!out.miss.includes(s)) out.miss.push(s) }
  const news = (s) => { if (!out.news.includes(s)) out.news.push(s) }

  // ---------- The files ----------
  const base = path.join(home, K.folder)
  const files = filesIn(home).map((f) => {
    const rel = path.relative(base, f).split(path.sep).join('/')
    const own = !rel.startsWith('../')
    const known = own && K.named.find((p) => fits(rel, p))
    return { f, own, log: own && K.where.some((p) => fits(rel, p)), named: !!known, also: own && K.also.some((p) => fits(rel, p)), place: known ? `~/${K.folder}/${known}` : placeOf(K, home, f) }
  })
  for (const x of files) { const fuller = x.log && K.instead?.[path.basename(x.f)]; if (fuller && files.some((y) => y.f === path.join(path.dirname(x.f), fuller))) Object.assign(x, { log: false, also: true }) }
  const logs = files.filter((x) => x.log)
  for (const x of files) if (said || x.log) x.bytes = bytesOf(x.f)
  const entriesOf = (x) => {
    if (x.entries) return x.entries
    const lines = x.bytes.toString('utf8').split('\n')
    x.entries = []
    lines.forEach((l, i) => { if (l) { try { x.entries.push(JSON.parse(l)) } catch { if (i < lines.length - 1) x.broken = (x.broken || 0) + 1 } } })
    return x.entries
  }
  const by = new Map()
  for (const x of logs) by.set(x.place, (by.get(x.place) || 0) + 1)
  out.files = [...by].map(([place, n]) => ({ place, n }))
  for (const x of logs) if (!x.named) news(`A log named another way: \`${x.place}\`.`)
  // (Without a script to go by: what's kept as a log's lines are, somewhere it isn't known to be.)
  if (!said) for (const x of files) if (x.own && !x.log && !x.also && /\.(?:jsonl|ndjson)(?:\.zst)?$/.test(x.f)) news(`A log in a place not known: \`${x.place}\`.`)

  // ---------- What's in them ----------
  const t = shapesOf(kind, logs.flatMap(entriesOf), K)
  const broken = logs.reduce((n, x) => n + (x.broken || 0), 0)
  if (broken) miss(`${broken} line${broken === 1 ? '' : 's'} of its logs can't be read as JSON.`)
  out.kinds = [...t.kinds].map(([k, v]) => ({ kind: k, ...v })).sort((a, b) => b.n - a.n)
  for (const { kind: k, n, how } of out.kinds) if (how === 'new') news(`A kind of entry never seen before: \`${k}\` (${times(n)}).`)
  for (const [key, n] of t.blocks) { const [k, b] = key.split('\n'); news(`A kind of block never seen before in \`${k}\` entries: \`${b}\` (${times(n)}).`) }
  for (const [key, n] of t.gone) { const [k, f] = key.split('\n'); miss(`\`${k}\` entries have no \`${f}\` (${n} of ${t.total.get(k)}). Chat needs it.`) }
  for (const [key, n] of t.odd) { const [k, f, is, was] = key.split('\n'); miss(`\`${f}\` in \`${k}\` entries is ${types(is)} now (${n} of ${t.total.get(k)}). Chat takes ${types(was)}.`) }
  const fields = new Map()
  for (const [key] of t.fields) { const [k, f, is] = key.split('\n'); if (!fields.has(k)) fields.set(k, new Set()); fields.get(k).add(`\`${f}\` (${types(is)})`) }
  for (const [k, fs2] of fields) news(`Fields never seen before in \`${k}\` entries: ${[...fs2].slice(0, 40).join(', ')}${fs2.size > 40 ? ` and ${fs2.size - 40} more` : ''}.`)
  if (!said) return out

  // ---------- What was said, and what Chat shows of it ----------
  for (const u of said.untried || []) out.untried.push(`${u.step[0].toUpperCase()}${u.step.slice(1)}: ${u.why}`)
  if (!logs.length) miss(`No log where Chat looks for one (\`~/${K.folder}/${K.named[0]}\`).`)
  // Which session its process said it was in (Claude Code): told by it when it's there, by the logs else.
  if (K.record && Array.isArray(said.records)) {
    if (!said.records.length) news(`It no longer keeps which conversation it's in (\`~/${K.folder}/${K.record.where}\`): Chat goes by its logs then.`)
    for (const [f, want] of Object.entries(K.record.needs)) {
      const is = said.records.map((r) => typeOf({ string: '', number: 0, boolean: true, object: {} }[r[f]])).find((t) => t !== want)
      if (is) miss(`\`${f}\` in what it keeps of which conversation it's in (\`~/${K.folder}/${K.record.where}\`) is ${types(is)}. Chat takes ${types(want)}.`)
    }
  }
  // What Bridge AI made of its screen meanwhile (drive.mjs seesIt).
  const looked = said.runs.flatMap((r) => r.sent).filter((s) => s.saw)
  const where = (list) => list.map((s) => s.step).join('; ')
  const unseen = looked.filter((s) => s.saw.working === false)
  const restless = looked.filter((s) => s.saw.rests === false)
  if (unseen.length) miss(`Bridge AI wouldn't see on its screen that it's working (${where(unseen)}).`)
  if (restless.length) miss(`Bridge AI would take it for working, or asking you something, when it's done (${where(restless)}).`)
  if (!unseen.length && !restless.length && looked.some((s) => s.saw.working)) out.seen.push('Bridge AI sees on its screen when it\'s working and when it\'s done.')
  for (const s of looked.filter((x) => x.saw.asked != null)) {
    if (!s.saw.asked) news('It doesn\'t ask about a folder with instructions for agents in it.')
    else if (!s.saw.asking) miss('Bridge AI wouldn\'t see on its screen that it asks about the folder.')
    if (s.lost) miss('The message it was started with never goes in when it asks about the folder first.')
    else if (s.saw.asked && s.saw.asking && s.reply) out.seen.push('It asks about a folder with instructions for agents in it, and Bridge AI sees that it does. The message it was started with goes in by itself once that\'s answered.')
  }
  const R = await readersIn(home)
  const convs = await conversations(kind, said, R, K)
  const turns = said.runs.flatMap((r) => r.sent).filter((s) => !s.command && s.reply)
  if (!turns.length) out.untried.push('Nothing was said to it, so there was nothing to look for.')
  // Where a message's words are: in its logs, by the kind of entry, or in some other file.
  const whereIs = (text) => {
    const w = written(text)
    const inLogs = logs.filter((x) => x.bytes.includes(w))
    const kinds = [...new Set(inLogs.flatMap((x) => entriesOf(x).filter((e) => JSON.stringify(e).includes(w.toString('utf8'))).map((e) => kindOf(kind, e))))]
    return { logs: inLogs, kinds, others: files.filter((x) => !x.log && !x.also && x.bytes.includes(w)) }
  }
  for (const c of convs) {
    const sent = c.sent.filter((s) => !s.command && s.reply)
    if (!sent.length) continue
    const got = c.id ? wholeOf(R, { kind, sessionId: c.id, cwd: c.cwd }) : { messages: [], why: 'no-session' }
    const m = got.messages
    // The files this conversation is in, in the order it went through them.
    const held = sent.map((s) => logs.filter((x) => x.bytes.includes(written(s.text))))
    const through = [...new Set(held.flatMap((h) => (h.length ? [h.toSorted((a, b) => entriesOf(a).length - entriesOf(b).length)[0]] : [])))]
    const at = R.locate(kind, c.id || '', c.cwd)
    if (through.length > 1) {
      const last = through.at(-1)
      const first = sent[held.findIndex((h) => h.length && !h.includes(through[0]))]
      const followed = !!at && fs.realpathSync(at) === last.f
      const whole = sent.slice(0, -1).every((s) => last.bytes.includes(written(s.text)))
      const link = !!K.carriesOn && last.bytes.includes(Buffer.from(`"${K.carriesOn}"`))
      news(`A conversation is split over ${through.length} files: it goes on in another one from ${first?.step || 'some message'} on. The new file ${link ? 'says which one it carries on' : 'doesn\'t say that it carries another on'}, and ${whole ? 'has what came before too' : 'doesn\'t have what came before'}. Chat ${followed ? 'follows it there' : 'doesn\'t go on to it'}.`)
    }
    if (!c.id) miss(`Chat doesn't find the conversation that begins with ${sent[0].step}.`)
    else if (got.why) miss(`Chat can't read the conversation that begins with ${sent[0].step} (${got.why === 'unreadable' ? 'nothing in its log is a message it knows' : 'its log isn\'t where its id says'}).`)
    let from = -1
    const lost = { yours: [], its: [] }
    for (const s of sent) {
      const ask = m.findIndex((x, i) => i > from && x.role === 'user' && same(x.text, s.text))
      const asks = m.filter((x) => x.role === 'user' && same(x.text, s.text)).length
      const answer = m.findIndex((x, i) => i > Math.max(from, ask) && x.role === 'assistant' && String(x.text).includes(s.reply))
      const answers = m.filter((x) => x.role === 'assistant' && String(x.text).includes(s.reply)).length
      for (const [who, n, i, text] of [['yours', asks, ask, s.text], ['its', answers, answer, s.reply]]) {
        const what = who === 'yours' ? `your message` : 'its answer'
        if (n > 1) miss(`Chat shows ${what} ${times(n)} (${s.step}).`)
        else if (n && i < 0) miss(`Chat shows ${what} out of its order (${s.step}).`)
        else if (!n) lost[who].push({ s, ...whereIs(text) })
      }
      if (ask >= 0 && answer >= 0 && s.does) {
        const steps = m.slice(ask + 1, answer).filter((x) => x.role === 'tool')
        if (s.does === 'command' && !steps.some((x) => x.hint)) miss('Chat doesn\'t show the command it ran.')
        if (s.does === 'edit') {
          const ed = steps.find((x) => x.changes?.length)
          const [ch] = ed?.changes || []
          if (!ch) miss('Chat doesn\'t show the file it changed.')
          else if (ch.add !== 1 || ch.del !== 1) miss('Chat counts the lines it changed wrong.')
          else {
            const [d] = R.replyDiffs({ kind, sessionId: c.id, cwd: c.cwd }, [ed.call]).files
            if (!d) miss('Chat has no diff for the file it changed.')
            else if (s.from && !(d.lines.includes(`-${s.from}`) && d.lines.includes(`+${s.to}`))) miss('Chat\'s diff of the file it changed doesn\'t have the lines as they are.')
          }
        }
      }
      from = Math.max(from, ask, answer)
    }
    for (const [who, what] of [['yours', ['Your message', 'Your messages']], ['its', ['Its answer', 'Its answers']]]) {
      const byWhy = new Map()
      for (const l of lost[who]) {
        const why = !l.logs.length ? (l.others.length ? `kept in \`${l.others[0].place}\`, where Chat doesn't look` : 'in none of its logs')
          : !at ? 'in a log Chat doesn\'t take for that conversation\'s'
          : !l.logs.some((x) => x.f === fs.realpathSync(at)) ? 'in another file than the one Chat reads'
            : `logged in ${l.kinds.map((k) => `\`${k}\``).join(', ')} entries, which Chat doesn't show it from`
        byWhy.set(why, [...(byWhy.get(why) || []), l.s.step])
      }
      for (const [why, steps] of byWhy) miss(`${what[steps.length > 1 ? 1 : 0]} would be missing from Chat (${steps.join('; ')}): ${why}.`)
    }
    const nobodys = m.filter((x) => x.role === 'user' && !c.sent.some((s) => same(x.text, s.text))).length
    if (nobodys) miss(`Chat shows ${nobodys} message${nobodys === 1 ? '' : 's'} as yours that you didn't send in that conversation.`)
    const failed = m.filter((x) => x.role === 'event' && x.status === 'failed').length
    if (failed) miss(`Chat says something failed (${times(failed)}) in a conversation where nothing did.`)
    if (got.limit || got.signIn?.ended) miss('Chat says it\'s at a limit or signed out, which it isn\'t.')
    // What happened in its terminal between them.
    if (K.shows.includes('model') && c.sent.some((s) => s.before === 'model') && !m.some((x) => x.role === 'event' && /^set model to/i.test(x.text))) miss('Chat doesn\'t say that the model was switched.')
    if (K.shows.includes('compact') && c.sent.some((s) => s.before === 'compact') && !m.some((x) => x.role === 'event' && x.summary)) miss('Chat doesn\'t say that the conversation was summed up (/compact).')
    const on = sent.at(-1).model
    if (c.id && on && !lost.its.some((l) => l.s === sent.at(-1)) && R.modelOf({ kind, sessionId: c.id, cwd: c.cwd })?.reply?.model !== on) miss(`Chat doesn't know the model it was on last (after ${sent.at(-1).step}).`)
    if (c.id && !lost.its.some((l) => l.s === sent.at(-1)) && !R.preview({ kind, sessionId: c.id, cwd: c.cwd })?.text) miss('Its tile has nothing to show for what it said last.')
  }
  // The conversation kept in a place not known, beside the one that is (where it's going, maybe).
  for (const x of files) if (!x.log && !x.also && turns.filter((s) => x.bytes.includes(written(s.reply))).length * 2 >= turns.length && turns.length) news(`The conversation is kept in a place not known: \`${x.place}\`.`)
  return out
}

// ---------- In words ----------
export function report(r) {
  const what = `${r.name}${r.version ? ` ${r.version}` : ''}`
  const ok = !r.miss.length && !r.untried.length
  const lines = [`## ${what} and Chat`, '',
    r.miss.length ? '**Chat would miss something.**' : r.untried.length ? '**Not everything could be tried,** so this doesn\'t say that Chat is right.' : r.scripted ? '**Chat shows everything that was said and done.**' : '**Nothing Chat needs is missing from these logs.** (Shapes only: no conversation to look for.)', '']
  const part = (title, list) => { if (list.length) lines.push(`### ${title}`, '', ...list.map((s) => `- ${s}`), '') }
  part('What Chat would miss', r.miss)
  part('Not tried', r.untried)
  part(ok ? 'New, with nothing missing because of it' : 'New', r.news)
  part('In its terminal', r.seen)
  if (r.files.length) part('Its logs', r.files.map((f) => `\`${f.place}\`${f.n > 1 ? ` (${f.n})` : ''}`))
  if (r.kinds.length) lines.push('### Kinds of entry', '', '| Kind | How many | |', '|---|---|---|', ...r.kinds.map((k) => `| \`${k.kind}\` | ${k.n} | ${k.how} |`), '')
  return lines.join('\n')
}
