// What stands between a coding agent and the local model (llm.js): one address on this computer that
// stays the same for as long as the agent runs, while llama-server behind it is started when it's
// asked for something, let go when it's idle and started again the next time.
//
// Who can reach it. It listens on 127.0.0.1 and nowhere else, on a port of its own: not Bridge AI's,
// which is what the phone link, Bridge Connect and Tailscale pass on, so nothing they carry gets
// here. And it answers only:
//   · a request to that very address (Host: 127.0.0.1:<port>), so not one a web page was tricked into
//     sending by a name that points here;
//   · not from a web page at all (a browser says so: Origin, Sec-Fetch-Site), and with no CORS;
//   · with a key it gave out: one for each agent, made as the agent starts, handed to that one process
//     in its environment, and no good once that process is over or its pane is closed (asked each
//     time) or it's started again. Only its SHA-256 is kept, in memory;
//   · and only for what that kind of agent asks a model (ROUTES): nothing else of llama-server's (its
//     slots, its settings), and never the key llama-server itself has;
//   · Bridge AI's own chats (chatagent.js) too, each a process of its own, so that the model is never
//     loaded twice. A chat's key is in a file for you alone to read (localhome.js chatFile), not in
//     what it's started with, which the commands it runs would be given, and herdr's command line
//     would show. It's made again each time Bridge AI starts, and goes with the chat.
// Any account on this computer can connect to it, and is told nothing without a key. A key buys an
// answer from a model on this computer, and nothing else of Bridge AI's. Another program of yours could
// read it from the agent's environment, as it could anything else of yours. Nothing shares it: previews
// on your other devices and Share Links refuse the port (ports).
//
// Who could be there in its place. An agent sends what it reads, and does what comes back, so nobody
// else may answer at that address while one runs. So an agent never outlives Bridge AI's server, which
// holds it: on quitting they end first (runtime/builtin.js shutdown), and when the server goes any
// other way the terminal host ends them as its connection drops (runtime/ptyhost.js stopNow). They
// start again in their conversations, at a new address with a new key. A chat goes on meanwhile, so it
// has whoever answers prove it's this, with its own key, before it sends anything (localchat.js, GET
// /proof), on that same connection.
//
// One model at a time (llm.js: two could take more memory than there is). An agent keeps its model
// while its turn goes on, between its requests too, since another in its place would have to be
// loaded, and read everything again after. An agent on another model waits for that turn to end, in
// the order they came, and says who it waits for. Those on the same model share it, an answer at a
// time (llama-server has one place for a conversation), and say so too.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { ensureDir, writeFileAtomic } from './paths.js'
import { DIR, CHATS, chatFile } from './localhome.js'
import { heardOut } from './localfetch.js'
import * as llm from './llm.js'
import * as letGo from './letgo.js'
import * as usagelog from './usagelog.js'
import { NONCE, proof } from './runtime/hostid.js'

const HOST = '127.0.0.1'
// What one key can have it hold at once. A request's body: more than any model here reads, with
// pictures, and all of it soon; a few at a time (an agent's turn, its subagents', counting how long
// something is); and all of them together.
const MOST = 16 * 1024 * 1024
const MANY = 8
const HELD = 32 * 1024 * 1024
// Connections that haven't shown a good key yet: how many at once (the oldest makes way for a new one,
// so a program that has none can't keep every agent out), and how long each may take.
const STRANGERS = 512
const KEY_MS = Number(process.env.BRIDGE_LOCAL_KEY_MS) || 5000
const SOON = Number(process.env.BRIDGE_LOCAL_BODY_MS) || 30_000
// What each kind of agent asks of a model, and how it's answered in its own words.
const ROUTES = {
  claude: { '/v1/messages': 'messages', '/v1/messages/count_tokens': 'count' },
  codex: { '/v1/responses': 'responses' },
  opencode: { '/v1/chat/completions': 'chat' },
  chat: { '/v1/chat/completions': 'chat' },
}
const hashOf = (key) => crypto.createHash('sha256').update(String(key)).digest('hex')

// ---------- Who has a key ----------
let port = null // while it's open: another each time Bridge AI starts
const agents = new Map() // pane -> { pane, kind, model, ctx, hash } and, while it runs, what it's doing
const isChat = (a) => a.kind === 'chat' // (its model is the one it last asked for: null before that)
const coding = () => [...agents.values()].filter((a) => !isChat(a))
// Chats' ways of last time lead nowhere now: each open chat is given another (chats, below).
let cleaned = false
function clean() {
  if (cleaned) return
  cleaned = true
  try { for (const f of fs.readdirSync(CHATS)) if (f.endsWith('.json')) fs.unlinkSync(path.join(CHATS, f)) } catch { /* none */ }
}
const fresh = (a) => ({ ...a, seen: Date.now(), size: 0, open: 0, active: 0, now: 0, holds: false, lastEnd: 0, phase: null, since: 0, read: null, waits: null, problem: null, asked: 0 })
// A key for the agent about to start in this pane, on this model, reading ctx tokens at a time. The
// one it had before, if any, is no good from here on.
export function give({ pane, kind, model, ctx }) {
  if (!ROUTES[kind]) throw new Error(`${kind} can't use a model on this computer`)
  const key = `bridge-local-${crypto.randomBytes(32).toString('base64url')}`
  agents.set(pane, fresh({ pane, kind, model, ctx, hash: hashOf(key) }))
  changed()
  return key
}
export function take(pane) {
  const a = agents.get(pane)
  if (!agents.delete(pane)) return
  if (isChat(a)) unlink(a)
  else if (!coding().length) llm.idleAs()
  changed()
}
const unlink = (a) => { try { fs.unlinkSync(chatFile(a.session)) } catch { /* gone */ } }
// Only these panes still have their agent running (told every time the agents are looked at). Not seen
// for a minute on end: one that's just starting, or that a look missed, isn't gone.
let lookedAt = 0
export function keep(panes) {
  const now = Date.now()
  const missed = now - lookedAt > 30_000 // (nobody was looking: what wasn't seen meanwhile says nothing)
  lookedAt = now
  for (const a of agents.values()) if (missed || panes.has(a.pane)) a.seen = now
  const gone = [...agents.values()].filter((a) => now - a.seen > 60_000)
  if (!gone.length) return
  for (const a of gone) { agents.delete(a.pane); if (isChat(a)) unlink(a) }
  if (!coding().length) llm.idleAs()
}
// The chats that are open, [{ pane, session }], told every time the agents are looked at: each is
// given its way to the model, once there's one here to ask.
export async function chats(list) {
  clean()
  const need = () => list.filter(({ pane, session }) => { const a = agents.get(pane); return chatFile(session) && !(a?.session === session && a.at === port) })
  if (!need().length || !llm.any()) return
  await open()
  for (const { pane, session } of need()) {
    const was = agents.get(pane)
    if (was && isChat(was) && was.session !== session) unlink(was)
    const key = `bridge-local-${crypto.randomBytes(32).toString('base64url')}`
    agents.set(pane, { ...fresh({ pane, kind: 'chat', model: null, ctx: 0, hash: hashOf(key) }), session, at: port })
    ensureDir(CHATS)
    try { fs.chmodSync(DIR, 0o700); fs.chmodSync(CHATS, 0o700) } catch { /* Windows */ }
    writeFileAtomic(chatFile(session), `${JSON.stringify({ url: address(), key })}\n`, { mode: 0o600 })
  }
}
const whose = (req) => {
  const auth = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''))?.[1] || String(req.headers['x-api-key'] || '')
  if (!auth) return null
  const h = hashOf(auth)
  for (const a of agents.values()) if (a.hash === h) return a
  return null
}

// ---------- What each one is doing ----------
// phase: 'waiting' (for another's turn on another model, or its answer from this one), 'loading',
// 'reading', 'writing' or null.
const heard = new Set()
export const onChange = (fn) => { heard.add(fn); return () => heard.delete(fn) }
let due = null
function changed() { if (!due) { due = setTimeout(() => { due = null; for (const fn of heard) { try { fn() } catch { /* a listener's problem */ } } }, 120); due.unref?.() } }
function phase(a, p, more = {}) {
  const was = JSON.stringify([a.phase, a.read?.percent, a.waits])
  if (a.phase !== p) a.since = Date.now()
  a.phase = p
  a.read = more.read || null
  a.waits = more.waits || null
  if (JSON.stringify([a.phase, a.read?.percent, a.waits]) !== was) changed()
}
export function stateOf(pane) {
  const a = agents.get(pane)
  return a ? { phase: a.phase, since: a.since, read: a.read, waits: a.waits, problem: a.problem, model: a.model, ctx: a.ctx, asked: a.asked, size: a.size } : null
}
// Told by index.js: which panes are in the middle of a turn (working(pane)), what one is called, and
// whether it's still open.
let working = () => false
let nameOf = () => null
let isOpen = async () => true
export const configure = (o) => { if (o.working) working = o.working; if (o.nameOf) nameOf = o.nameOf; if (o.open) isOpen = o.open }

// ---------- Whose turn it is with the model ----------
const GRACE = Number(process.env.BRIDGE_LOCAL_GRACE_MS) || 5000 // between two requests of one turn
const LONGEST = 10 * 60_000 // a turn that asks for nothing for this long has let go (a long test run)
const inTurn = (a) => {
  if (!a.holds) return false
  const quiet = Date.now() - a.lastEnd
  return a.active > 0 || quiet < GRACE || (quiet < LONGEST && !!working(a.pane))
}
// Whether one is in its turn or waits for it: the agents are looked at meanwhile, window open or not,
// so it's known when that turn ends (index.js pollFleet).
export const busy = () => line.length > 0 || [...agents.values()].some(inTurn)
// The model an agent's turn has now, for Bridge AI's own jobs to use rather than put another in its place.
export const heldModel = () => { for (const a of agents.values()) if (inTurn(a)) return a.model; return null }
llm.heldBy(heldModel)
// Whether an agent is on this model, in its turn or not.
export const isOn = (id) => coding().some((a) => a.model === id)
// Whoever's turn an agent on this model would wait for now: { name, model }, or null. (Not one that
// has only just finished: it's let go by the time another starts.)
export function inWayOf(id) {
  const x = [...agents.values()].find((a) => a.model !== id && inTurn(a) && (a.active > 0 || !!working(a.pane)))
  return x ? { name: nameOf(x.pane) || null, model: llm.labelOf(x.model) || null } : null
}
let line = [] // the ones waiting, for another model's turn to end or for an answer, first come first
// Waits until it's this one's turn with its model, and holds it. answers: it's for an answer, which
// the model gives one at a time (counting how long a prompt is, it does beside one): a.now is its own.
async function turn(a, gone, answers) {
  const inWay = () => {
    const has = !inTurn(a) && [...agents.values()].find((x) => x !== a && x.model !== a.model && inTurn(x))
    if (has) return has
    if (answers) { const at = [...agents.values()].find((x) => x !== a && x.now); if (at) return at }
    const at = line.findIndex((x) => x.a === a)
    for (const { a: x } of line.slice(0, at < 0 ? line.length : at)) {
      if (x === a) continue
      // (One waiting for this one's own turn to end, or behind one that is, can't be waited for.)
      if (x.model !== a.model) return inTurn(a) ? null : x
      if (answers) return x
    }
    return null
  }
  const mine = () => { a.holds = true; if (answers) a.now++ }
  if (!inWay()) return mine()
  const me = { a }
  line.push(me)
  try {
    for (let x = inWay(); x; x = inWay()) {
      if (gone()) throw Object.assign(new Error('gone'), { code: 'gone' })
      phase(a, 'waiting', { waits: { pane: x.pane, name: nameOf(x.pane) || null, model: llm.labelOf(x.model) || null, ...(x.model === a.model && { same: true }) } })
      await new Promise((r) => setTimeout(r, 250))
    }
    mine()
  } finally { line = line.filter((x) => x !== me) }
}
// An agent's model stays loaded a while longer than for a quick job, so what it has read is still
// there when you answer it: 15 minutes, or your own setting when that's longer (or never).
const AGENT_IDLE = 15 * 60_000
const idleFor = () => { if (process.env.BRIDGE_LLM_IDLE_MS) return undefined; const s = letGo.ms(); return s == null ? null : Math.max(s, AGENT_IDLE) }

// ---------- Answers in each agent's own words ----------
const json = (res, code, o, more = {}) => { if (res.headersSent) return res.destroy(); res.writeHead(code, { 'content-type': 'application/json', ...more }); res.end(JSON.stringify(o)) }
// What went wrong, as each reads it. Not to be tried again by itself (400): the reason won't have
// gone away. (Codex prints a refused request's body as it is, so its is the sentence alone.)
function refuse(res, how, status, message, type = 'invalid_request_error', code = null, more = {}) {
  if (res.headersSent) return res.destroy()
  if (how === 'messages' || how === 'count') return json(res, status, { type: 'error', error: { type, message } }, { 'x-should-retry': status === 400 ? 'false' : 'true' })
  if (how === 'responses' && !code) { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }); return res.end(message) }
  return json(res, status, { error: { message, type, code, bridge: true, ...more } })
}
// More than the model reads at a time: each agent knows its own service's words for that, and makes
// room (Claude Code sums up and goes on; Codex says so, and /compact makes room).
function tooLong(res, how, need, ctx) {
  if (how === 'messages' || how === 'count') return refuse(res, how, 400, need ? `prompt is too long: ${need} tokens > ${ctx} maximum` : 'prompt is too long')
  return refuse(res, how, 400, 'Your input exceeds the context window of this model. Please adjust your input and try again.', 'invalid_request_error', 'context_length_exceeded', { n_ctx: ctx, n_prompt_tokens: need })
}
const overBy = (text) => {
  const m = /request \((\d+) tokens\) exceeds the available context size \((\d+) tokens\)/i.exec(text)
  if (m) return { need: Number(m[1]), ctx: Number(m[2]) }
  return /exceed_context_size|exceeds the available context|context size has been exceeded/i.test(text) ? { need: null, ctx: null } : null
}

// A name for the conversation, which both ask a model for in a request of its own, with a prompt of
// its own: the first words of what you asked do, and the model keeps what it has read of the
// conversation (one slot: another prompt in it puts it out).
const onlyTitle = (schema) => { const p = Object.keys(schema?.properties || {}); return p.length === 1 && p[0] === 'title' }
function titleOf(how, body) {
  const wants = how === 'messages' ? onlyTitle(body.output_config?.format?.schema) : how === 'responses' ? onlyTitle(body.text?.format?.schema) : false
  if (!wants) return null
  const list = (how === 'messages' ? body.messages : body.input) || []
  const last = [...list].reverse().find((m) => m?.role === 'user')?.content
  const said = typeof last === 'string' ? last : Array.isArray(last) ? last.map((c) => c?.text || '').join('\n') : ''
  // (By where the words are, never a pattern over all of it: a long one can hold one up for minutes.)
  const after = (from, w) => { const i = from.indexOf(w); return i < 0 ? null : from.slice(i + w.length) }
  const inside = after(said, '<session>')
  const end = inside == null ? -1 : inside.indexOf('</session>')
  const asked = ((end >= 0 ? inside.slice(0, end) : after(said, 'User prompt:')) ?? said).trimStart().slice(0, 1000)
  const words = asked.replace(/\s+/g, ' ').trim().split(' ')
  let t = ''
  for (const w of words.slice(0, 6)) { if ((t + w).length > 34) break; t += `${t ? ' ' : ''}${w}` }
  t = (t || words[0]?.slice(0, 34) || 'New conversation').replace(/[\s.,;:!?-]+$/, '')
  return JSON.stringify({ title: t.charAt(0).toUpperCase() + t.slice(1) })
}
function say(res, how, model, text, stream) {
  const id = crypto.randomBytes(8).toString('hex')
  if (!stream && how === 'messages') return json(res, 200, { id: `msg_${id}`, type: 'message', role: 'assistant', content: [{ type: 'text', text }], model, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } })
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)
  if (how === 'messages') {
    ev('message_start', { message: { id: `msg_${id}`, type: 'message', role: 'assistant', content: [], model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } })
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } })
    ev('content_block_stop', { index: 0 })
    ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 0 } })
    ev('message_stop', {})
    return res.end()
  }
  const item = { type: 'message', id: `msg_${id}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }
  const response = { id: `resp_${id}`, object: 'response', model }
  ev('response.created', { response: { ...response, status: 'in_progress', output: [] } })
  ev('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', content: [] } })
  ev('response.output_text.delta', { output_index: 0, content_index: 0, item_id: item.id, delta: text })
  ev('response.output_item.done', { output_index: 0, item })
  ev('response.completed', { response: { ...response, status: 'completed', output: [item], usage: { input_tokens: 0, input_tokens_details: { cached_tokens: 0 }, output_tokens: 0, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 0 } } })
  res.end()
}

// ---------- What an answer took ----------
// Read as it goes by, and kept with what Bridge AI's own models took (usagelog.js): tokens, on this
// computer, under no account, at no cost. (Claude Code works out a price for a model it doesn't
// know: that's never read.)
function tap() {
  let left = ''
  const u = { in: null, out: null, cached: 0 }
  const from = (j) => {
    const x = j?.usage || j?.message?.usage || j?.response?.usage
    if (!x) return
    const got = usagelog.usageOf({ usage: x })
    if (!got) return
    if (got.in) u.in = Math.max(u.in || 0, got.in)
    if (got.out) u.out = Math.max(u.out || 0, got.out)
    u.cached = Math.max(u.cached, got.cached || 0, Number(x.input_tokens_details?.cached_tokens) || 0)
  }
  const line = (l) => { const s = l.startsWith('data:') ? l.slice(5) : l; if (s.includes('"usage"')) { try { from(JSON.parse(s)) } catch { /* not a whole one */ } } }
  return {
    see: (b) => { left += b.toString('utf8'); const parts = left.split('\n'); left = parts.pop(); for (const l of parts) line(l) },
    end: () => { if (left) line(left); return u },
  }
}
// How far llama-server is with reading what it was sent: its slot's own count (/slots).
async function progress(url, key, fetch) {
  try {
    const r = await fetch(`${url}/slots`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(1500) })
    const s = (await r.json()).find((x) => x.is_processing)
    const total = Number(s?.n_prompt_tokens)
    const done = Number(s?.n_prompt_tokens_processed ?? 0) + Number(s?.n_prompt_tokens_cache ?? 0)
    if (!(total > 0) || !(done >= 0)) return null
    return { done: Math.min(done, total), total, cached: Number(s.n_prompt_tokens_cache) || 0 }
  } catch { return null }
}

// The first of the answer itself, in each one's own words.
const BEGUN = /"type":\s*"(content_block_(start|delta)|response\.(output_item\.added|[a-z_.]*delta))"|"delta":\s*\{\s*"(?!role)/

// ---------- A request ----------
async function pass(a, req, to, res, how, body, raw) {
  // (How much Claude Code says to think, /effort, is in words of its maker's that llama-server b11960
  // drops, tools/server/server-chat.cpp. GPT-OSS reads its own, and with none thinks for minutes.)
  const effort = how === 'messages' && llm.thinksAs(a.model) && body.output_config?.effort
  if (effort) raw = Buffer.from(JSON.stringify({ ...body, chat_template_kwargs: { ...body.chat_template_kwargs, reasoning_effort: ['low', 'medium'].includes(effort) ? effort : 'high' } }))
  // Codex sums a conversation up in a request with no tools, which come first in what the model reads:
  // all of it would be read again, for minutes. The same tools, not to be used, and it goes on from
  // what it has read.
  if (how === 'responses') {
    if (body.tools?.length) a.tools = { tools: body.tools, parallel_tool_calls: body.parallel_tool_calls }
    else if (a.tools && body.input?.length > 2) raw = Buffer.from(JSON.stringify({ ...body, ...a.tools, tool_choice: 'none' }))
  }
  let over = false
  const upstreams = new Set()
  res.on('close', () => { over = true; for (const u of upstreams) u.destroy() })
  const began = Date.now()
  a.active++
  a.asked++
  a.problem = null
  let looking = null
  let mine = false // the model is answering this one now
  try {
    await turn(a, () => over, how !== 'count')
    mine = how !== 'count'
    const label = llm.labelOf(a.model) || 'The local model'
    phase(a, llm.isUp(a.model, a.ctx) ? 'reading' : 'loading')
    await llm.use(({ url, key, fetch, at }) => new Promise((resolve, reject) => {
      if (over || res.headersSent) return resolve()
      phase(a, 'reading')
      const sent = Date.now()
      const up = http.request({ ...at, method: 'POST', path: to, agent: false, headers: { 'content-type': 'application/json', 'content-length': raw.length, authorization: `Bearer ${key}`, ...(how === 'messages' || how === 'count' ? { 'anthropic-version': String(req.headers['anthropic-version'] || '2023-06-01') } : {}) } })
      upstreams.add(up)
      if (how !== 'count') {
        const look = async () => {
          const p = await progress(url, key, fetch)
          if (!looking || a.phase !== 'reading') return
          if (p && p.total - p.cached > 0) {
            const speed = llm.speedOf(a.model)?.read
            phase(a, 'reading', { read: { percent: Math.min(99, Math.floor(((p.done - p.cached) / (p.total - p.cached)) * 100)), seconds: speed ? Math.ceil((p.total - p.done) / speed) : null } })
          }
          looking = setTimeout(look, 1000)
        }
        looking = setTimeout(look, 700)
      }
      const stopLooking = () => { clearTimeout(looking); looking = null }
      const failed = (e) => { stopLooking(); upstreams.delete(up); if (over) resolve(); else if (res.headersSent) { res.destroy(); reject(Object.assign(e, { sent: true })) } else reject(e) }
      heardOut(up).on('error', failed)
      up.on('response', (r) => {
        r.on('error', failed)
        if (r.statusCode >= 400) {
          const parts = []
          r.on('data', (b) => parts.push(b))
          r.on('end', () => {
            stopLooking(); upstreams.delete(up)
            const text = Buffer.concat(parts).toString('utf8')
            const long = overBy(text)
            if (long) { a.problem = { code: 'long', need: long.need, ctx: a.ctx, at: Date.now() }; tooLong(res, how, long.need, long.ctx || a.ctx); return resolve() }
            let why = ''
            try { const j = JSON.parse(text); why = j.error?.message || j.message || '' } catch { why = text }
            why = String(why || `it answered ${r.statusCode}`).slice(0, 400).replace(/[.\s]+$/, '')
            // (Said once, not as a server's error: each agent would ask ten times more, for the same.)
            const said = /memory/i.test(why) ? `${label} ran out of memory. Close apps you don't need and ask again, or choose a smaller model.` : `${label} couldn't answer: ${why}. Ask again, or choose another model.`
            a.problem = { code: /memory/i.test(why) ? 'memory' : 'refused', why: said, at: Date.now() }
            refuse(res, how, 400, said, r.statusCode >= 500 ? 'api_error' : 'invalid_request_error')
            resolve()
          })
          return
        }
        const t = tap()
        let first = 0
        res.writeHead(r.statusCode, { 'content-type': r.headers['content-type'] || 'application/json', 'cache-control': 'no-store' })
        r.on('data', (b) => {
          // (Comments and the answer's opening come while it's still reading.)
          if (!first && BEGUN.test(b.toString('utf8'))) { first = Date.now(); stopLooking(); phase(a, 'writing') }
          t.see(b)
          if (!res.write(b)) { r.pause(); res.once('drain', () => r.resume()) }
        })
        r.on('end', () => {
          stopLooking(); upstreams.delete(up)
          const u = t.end()
          res.end()
          if (how !== 'count') {
            const now = Date.now()
            if (u.in) a.size = u.in + (u.out || 0)
            if (isChat(a)) return resolve() // (it keeps its own count, as with any model: chatmodels.js)
            usagelog.record({ id: a.model, feature: 'agents', usage: u.in == null && u.out == null ? null : { in: u.in, out: u.out, cached: u.cached }, ms: now - began })
            // How fast it was here, for the times said while it reads (llm.js speedOf).
            const reads = u.in != null ? u.in - u.cached : 0
            if (first) llm.noteSpeed(a.model, { read: reads > 1000 && first - sent > 500 ? reads / ((first - sent) / 1000) : null, write: u.out > 50 && now - first > 500 ? u.out / ((now - first) / 1000) : null }).catch(() => {})
          }
          resolve()
        })
        r.on('close', () => { if (!r.complete) failed(Object.assign(new Error('terminated'), { code: 'ECONNRESET' })) })
      })
      up.end(raw)
    }), a.model, isChat(a) ? {} : { ctx: a.ctx, idleMs: idleFor() })
  } catch (e) {
    if (e.code === 'gone' || over) return
    // (What had begun to come was cut off: the agent asks again by itself.)
    if (!e.sent) {
      a.problem = { code: e.code || 'stopped', why: e.message, at: Date.now() }
      refuse(res, how, 400, e.message, 'api_error')
    }
  } finally {
    clearTimeout(looking)
    looking = null
    a.active--
    if (mine) a.now--
    a.lastEnd = Date.now()
    if (!a.active) phase(a, null)
    changed()
  }
}

// (Asked twice: while Bridge AI opens its terminals again one can be missing for a moment.)
const stillOpen = async (pane) => {
  const look = () => isOpen(pane).catch(() => true)
  return await look() || (await new Promise((r) => setTimeout(r, 1500)), look())
}
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const each = (x) => Array.isArray(x) && x.every(plain)
// Whether a body is the kind of thing its route takes, as far as what's read of it here goes.
const readable = (how, b) => plain(b) && (how === 'responses' ? typeof b.input === 'string' || each(b.input) : each(b.messages)) && (b.tools == null || each(b.tools)) && (b.model == null || typeof b.model === 'string')
let held = 0 // bytes of the requests there are now, until each is answered
// A request's body, whole, or null once it's been turned down (said) or is gone: too much of it, too
// slow, or too much at once from everyone.
function bodyOf(req, res, how) {
  return new Promise((resolve) => {
    const parts = []
    let size = 0
    let over = false
    // (One read whole counts until it's answered: what's made of it takes many times its bytes.)
    const end = (v) => { if (over) return; over = true; clearTimeout(slow); if (v && !res.closed) res.once('close', () => { held -= size }); else held -= size; resolve(v) }
    const stop = (code, type, message) => { if (over) return; end(null); refuse(res, how, code, message, type); setTimeout(() => req.destroy(), 200).unref() }
    const slow = setTimeout(() => stop(408, 'timeout_error', 'That took too long to arrive'), SOON)
    req.on('data', (b) => {
      if (over) return
      size += b.length
      held += b.length
      if (size > MOST) return stop(413, 'request_too_large', 'That\'s too much at once')
      if (held > HELD) return stop(429, 'rate_limit_error', 'Too much at once. Try again in a moment.')
      parts.push(b)
    })
    req.on('end', () => end(Buffer.concat(parts)))
    for (const ev of ['error', 'close']) req.on(ev, () => end(null))
  })
}
// What's sent with a request that's turned down: read and dropped, so the answer gets there, for a
// moment and no longer.
function drop(req) {
  let size = 0
  const t = setTimeout(() => req.destroy(), 5000)
  req.on('data', (b) => { size += b.length; if (size > MOST) req.destroy() })
  for (const ev of ['end', 'error', 'close']) req.on(ev, () => clearTimeout(t))
}
async function answer(req, res) {
  const from = req.socket.remoteAddress
  // (Without a good key the connection ends with the answer.)
  const no = (code, message, type = code === 401 ? 'authentication_error' : 'permission_error') => { drop(req); if (code === 401) { res.setHeader('connection', 'close'); res.once('finish', () => setTimeout(() => req.destroy(), 200).unref()) } json(res, code, { type: 'error', error: { type, message } }) }
  if (from !== HOST && from !== `::ffff:${HOST}`) return req.socket.destroy()
  if (req.headers.host !== `${HOST}:${port}`) return no(403, 'Not here')
  // (Not Sec-Fetch-Mode: Node's own fetch sends it, so an agent that runs on Node does.)
  if (req.headers.origin || req.headers['sec-fetch-site']) return no(403, 'Not for a web page')
  const at = new URL(req.url, `http://${HOST}`)
  // Whether this is Bridge AI, for a chat that's about to send it something: a proof made with the
  // chat's key, which only this and the chat have, of what the chat has just made up, at this port.
  if (req.method === 'GET' && at.pathname === '/proof') {
    const c = [...agents.values()].find((x) => isChat(x) && x.session === req.headers['x-bridge-chat'])
    const asked = String(req.headers['x-bridge-nonce'] || '')
    return c && NONCE.test(asked) ? json(res, 200, { proof: proof(c.hash, 'gate', asked, String(port)) }) : no(404, 'Not here', 'not_found_error')
  }
  const a = whose(req)
  if (a) strangers.delete(req.socket)
  if (a && !(await stillOpen(a.pane))) take(a.pane)
  if (!a || agents.get(a.pane) !== a) return no(401, 'This key isn\'t good any more. Restart the agent in Bridge AI.')
  // (Claude Code asks whether anyone is there as it starts.)
  if (req.method === 'HEAD') { drop(req); res.writeHead(200); return res.end() }
  // What the model is doing for a chat, which draws its own screen: as stateOf, and whether it's
  // loaded with too little memory free.
  if (isChat(a) && req.method === 'GET' && at.pathname === '/state') return json(res, 200, { phase: a.phase, waits: a.waits, short: llm.shortNow() })
  const how = ROUTES[a.kind][at.pathname]
  if (!how) return no(404, 'Not here', 'not_found_error')
  if (req.method !== 'POST') return no(405, 'Not here')
  if (a.open >= MANY) return no(429, 'Too many questions at once. Try again in a moment.', 'rate_limit_error')
  a.open++
  res.once('close', () => { a.open-- })
  const raw = await bodyOf(req, res, how)
  if (!raw) return
  // (Whatever it is, only this request can go wrong with it.)
  try {
    let body
    try { body = JSON.parse(raw) } catch { return refuse(res, how, 400, 'That request isn\'t JSON') }
    if (!readable(how, body)) return refuse(res, how, 400, 'That isn\'t a request a model can answer')
    // (A chat says which model with each message: you can change it in the chat.)
    if (isChat(a)) {
      const id = llm.isOurs(body.model) && llm.findModel(body.model) ? llm.idOf(llm.findModel(body.model).id) : null
      if (!id || !llm.have(id)) return refuse(res, how, 400, 'That model isn\'t on this computer any more. Choose another.')
      if (a.model !== id) { a.model = id; a.holds = false }
    }
    const title = titleOf(how, body)
    if (title) return say(res, how, a.model, title, body.stream === true)
    await pass(a, req, at.pathname + at.search, res, how, body, raw)
  } catch (e) {
    console.log(`A local agent's request failed: ${e.code || e.message}`)
    refuse(res, how, 400, 'That request couldn\'t be read')
  }
}

// ---------- The address ----------
let server = null
let opening = null
const strangers = new Set() // connections that haven't shown a good key, the oldest first
function arrives(socket) {
  strangers.add(socket)
  if (strangers.size > STRANGERS) { const [oldest] = strangers; strangers.delete(oldest); oldest.destroy() }
  // (Looked at once more a moment later: what came while this was busy is read first.)
  const late = () => { if (strangers.has(socket)) socket.destroy() }
  const t = setTimeout(() => setTimeout(late, 250).unref(), KEY_MS)
  t.unref()
  socket.once('close', () => { clearTimeout(t); strangers.delete(socket) })
}
export const address = () => (server ? `http://${HOST}:${port}` : null)
// Its port, for whatever shows or shares ports of yours to leave out (index.js isDevPort, shares.js).
export const ports = () => (port == null ? [] : [port])
// Listening, on whichever port the system gives it.
export function open() {
  if (server) return Promise.resolve(port)
  clean()
  opening ||= new Promise((resolve, reject) => {
    const s = http.createServer((q, r) => answer(q, r).catch(() => r.destroy()))
    s.requestTimeout = 0
    s.headersTimeout = 10_000
    s.keepAliveTimeout = 65_000
    s.on('connection', arrives)
    s.once('error', reject)
    s.listen({ port: 0, host: HOST, exclusive: true }, () => { s.removeListener('error', reject); s.on('error', () => {}); port = s.address().port; server = s; resolve(port) })
  }).finally(() => { opening = null })
  return opening
}
export async function close() {
  const s = server
  server = null
  if (s) await new Promise((r) => { s.close(() => r()); s.closeAllConnections?.() })
}
