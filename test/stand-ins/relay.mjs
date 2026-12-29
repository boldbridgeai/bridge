// A relay for tests: relay/worker.js itself (its Hub, the phone page), run in Node on this
// computer instead of on Cloudflare, so devices pair and link for real, end to end, with nothing
// leaving the machine. Cloudflare's WebSocket hibernation is stood in for by a few lines over `ws`.
//   node relay.mjs <port> <token> [share port]
// With a share port, the Worker beside it that Share Links open at (SHARE_HOST, the same Hub) is
// there too, at 127.0.0.1:<share port>, as <script>-share.<subdomain>.workers.dev is beside a relay of
// your own. X-Test-Country on a request stands in for the country Cloudflare says it's from.
// And, for tests, what a real network does to a connection:
//   POST /_test/freeze   connections stay open but nothing gets through (a Mac that slept)
//   POST /_test/thaw     as before
//   POST /_test/drop     every connection closes at once (a network that changed)
//                        ?who=phones (freeze, drop): only the phones' and linked devices' connections,
//                        and those opened while it's frozen (the computer isn't told of them either);
//                        the computer's own as before
//   POST /_test/net?ms=60&host=15&kbps=8000   a phone on a mobile network: each message to or from
//                        a phone (and each of the page's files) takes ms to get there, the computer's
//                        host ms, and none goes faster than kbps; /_test/net alone: as fast as it goes.
//                        &loss=1: and 1 in 100 of the phone's is lost on the way and sent again, as
//                        TCP does once it notices (2 trips later, 200 ms at least), what follows it on
//                        that connection waiting behind it (the same ones each time: a seeded draw)
//   POST /_test/silence  the phones' connections go dead without a word (a phone that slept, a
//                        network that dropped them): nothing more gets through them, new ones work.
//                        ?who=host: the computer's
//   POST /_test/away     the computer drops off the network without a word (Wi-Fi off, a lid closed
//                        mid-move): its connection goes dead and stays open here (the relay never
//                        hears it end, even when the computer gives up on it), and it can't connect
//                        again until POST /_test/back. Then, as a real network does, a connection the
//                        computer still has carries on, and one it closed meanwhile is heard closing
//   POST /_test/hush     each phone and device connected now is told the computer isn't there, though
//                        it is (a relay that got it wrong, or its word that the computer came back
//                        that never arrived): their connections stay open, and nothing else is said
//   POST /_test/tamper?name=…&kind=…&relay=…   a relay that rewrites what a hello says in the clear
//                        (a phone's or a device's, every one from now on)
//   POST /_test/forge?as=refuse&why=not-paired   a relay that answers every hello itself, in the
//                        clear: a refusal, or (as=welcome) a welcome with keys of its own; the
//                        computer never hears the hello
//   POST /_test/honest   neither, as before
//   POST /_test/count    start counting again
//   PUT  /_test/shared/<id>/<n>?type=…   a file the phone app holds of what was shared from another
//                        app (mobile/: SharedFiles), which the app itself answers at
//                        /_relay/shared/<id>/<n> (with Range), never the relay: stood in for here, for
//                        the page in a browser (the relay of your own and Bridge AI's answer 404 there)
//   POST /_test/watch?for=<base64url>&as=<label>   every message through the relay from now on, either
//                        way, the computer's and the devices' alike, and everything it keeps, is
//                        looked through for those bytes (as they are, and in base64, base64url and
//                        hex); GET /_test/state's watched says how many messages and bytes were
//                        looked through and how many had each label's. /_test/watch alone: none
//   GET  /_test/state?by=<ms>   by: the bytes that had gone to the phones by then, since counting began
//   GET  /_test/state    how many computers and phones are connected, the phones' messages each way
//                        (up, down and their bytes) and the bytes of the page's files (page), and
//                        each of the phone page's own files asked for (asked: its path, when, and
//                        how it was answered)
// BRIDGE_TEST_NO_COOP=1: the phone page without its Cross-Origin-Opener-Policy (startRelay's coop:
// false), for a browser whose test driver can't follow a page sent with it from one site to another.
import http from 'node:http'
import { createECDH } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { bundle } from '../../relay/build.js'

const [port, token, sharePort] = process.argv.slice(2)
const { build, version, code } = bundle()
// The bundle starts with its files and build; the worker after them is a module of its own.
globalThis.FILES = JSON.parse(code.slice('const FILES = '.length, code.indexOf('\nconst RELAY_BUILD')))
globalThis.RELAY_BUILD = build
globalThis.RELAY_VERSION = version

// ---------- what Cloudflare gives a Worker ----------
globalThis.WebSocketRequestResponsePair = class { constructor(req, res) { this.req = req; this.res = res } }
const OrigResponse = globalThis.Response
globalThis.Response = class extends OrigResponse {
  constructor(body, init = {}) {
    // A WebSocket's 101 isn't a status Node's Response allows.
    super(body, { ...init, status: init.status === 101 ? 200 : init.status })
    if (init.status === 101) { this.upgrade = true; this.webSocket = init.webSocket }
  }
}
// The relay's end of a WebSocket: what the Hub sends goes out once the real socket is there.
class End {
  constructor() { this.readyState = 1; this.out = []; this.real = null; this.att = null; this.tags = [] }
  send(m) {
    if (this.readyState !== 1) throw new Error('closed')
    if (held(this) || this.dead) return
    // (Phones frozen: the computer isn't told of one connecting either, its OPEN lost on the way too.)
    if (phonesFrozen && typeof m !== 'string' && this.tags.includes('host') && (ArrayBuffer.isView(m) ? new Uint8Array(m.buffer, m.byteOffset, m.byteLength) : new Uint8Array(m))[0] === 2) return
    look(m)
    if (!this.real) return this.out.push(m)
    count(this, 'down', m)
    const real = this.real
    this.wire ||= pipe(this)
    this.wire(size(m), () => { if (real.readyState === 1) real.send(m) })
  }
  close(code, why) {
    if (this.readyState === 3) return
    this.readyState = 3
    const c = code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000
    if (this.real) try { this.real.close(c, why) } catch { /* gone */ } else this.pendingClose = [c, why]
  }
  accept() { /* refuse() uses it */ }
  serializeAttachment(a) { this.att = a }
  deserializeAttachment() { return this.att }
}
globalThis.WebSocketPair = class { constructor() { const server = new End(); return { 0: { server }, 1: server } } }

// What a test looks for in everything that passes through (POST /_test/watch).
let needles = []
const watched = { messages: 0, bytes: 0, hits: {} }
const store = new Map()
const storage = {
  async get(k) { return Array.isArray(k) ? new Map(k.map((x) => [x, store.get(x)])) : store.get(k) },
  async put(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) { look(JSON.stringify(b ?? null)); store.set(a, b) } else { look(JSON.stringify(v ?? null)); store.set(k, v) } },
  async delete(k) { for (const x of [].concat(k)) store.delete(x) },
  async list({ prefix = '', limit } = {}) { const all = [...store].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)); return new Map(limit ? all.slice(0, limit) : all) },
  async getAlarm() { return null },
  async setAlarm() {},
  async deleteAlarm() {},
  async deleteAll() { store.clear() },
}
const sockets = new Set()
const ctx = {
  storage,
  setWebSocketAutoResponse(pair) { this.auto = pair },
  getWebSocketAutoResponseTimestamp(ws) { return ws.autoAt ? new Date(ws.autoAt) : null },
  blockConcurrencyWhile: (fn) => fn(),
  acceptWebSocket(ws, tags) { ws.tags = tags; sockets.add(ws) },
  getWebSockets(tag) { return [...sockets].filter((w) => w.readyState === 1 && (!tag || w.tags.includes(tag))) },
  getTags(ws) { return ws.tags },
}
const worker = await import('../../relay/worker.js')
const noCoop = process.env.BRIDGE_TEST_NO_COOP === '1'
const hub = new worker.Hub(ctx, {})
const env = { HOST_TOKEN: token, HUB: { idFromName: () => 'hub', get: () => hub } }
const shareEnv = { ...env, HOST_TOKEN: undefined, SHARE_HOST: '1' }

let frozen = false
let phonesFrozen = false // only the phones' and linked devices' (POST /_test/freeze?who=phones)
// Nothing gets through this connection just now.
const held = (end) => frozen || (phonesFrozen && !end.tags.includes('host'))
let away = false // the computer has no network (POST /_test/away)
let tamper = null // fields a hello is rewritten with (POST /_test/tamper)
let forge = null // what the relay answers a hello with itself (POST /_test/forge)
const frame = (obj) => Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(obj))])
const helloIn = (data) => { const b = Buffer.from(data); if (b[0] !== 0) return null; try { const m = JSON.parse(b.subarray(1).toString()); return m?.t === 'hello' ? m : null } catch { return null } }
const someKey = () => createECDH('prime256v1').generateKeys().toString('base64url')
// The network between the relay and each end (POST /_test/net), and what went over it.
const net = { ms: 0, host: 0, kbps: 0, loss: 0 }
const sent = { up: 0, down: 0, upBytes: 0, downBytes: 0, page: 0, lost: 0 }
const size = (m) => (typeof m === 'string' ? Buffer.byteLength(m) : m.byteLength)
const isHost = (end) => end.tags.includes('host')
const legMs = (end) => (isHost(end) ? net.host : net.ms)
// A phone's message lost and sent again: how much later it gets there (0: it wasn't).
let draw = 1
const resent = (host) => {
  if (host || !net.loss) return 0
  draw = (draw * 1103515245 + 12345) >>> 0
  if ((draw / 2 ** 32) * 100 >= net.loss) return 0
  sent.lost++
  return Math.max(200, 4 * net.ms)
}
// Phones' messages only: to the phone (down) and from it (up).
const went = [] // { at, bytes }: to the phones, since counting began
function count(end, way, m) { if (isHost(end)) return; sent[way]++; sent[`${way}Bytes`] += size(m); if (way === 'down') went.push({ at: Date.now(), bytes: size(m) }) }
function look(m) {
  if (!needles.length) return
  const b = typeof m === 'string' ? Buffer.from(m) : Buffer.from(ArrayBuffer.isView(m) ? new Uint8Array(m.buffer, m.byteOffset, m.byteLength) : new Uint8Array(m))
  watched.messages++
  watched.bytes += b.length
  for (const n of needles) if (n.forms.some((f) => b.includes(f))) watched.hits[n.as] = (watched.hits[n.as] || 0) + 1
}
// One way of one connection: each message arrives legMs later, no faster than kbps allows, in order.
function pipe(end) {
  const q = []
  let timer = null
  let free = 0
  let last = 0
  const run = () => {
    timer = null
    const now = Date.now()
    while (q.length && q[0].at <= now) q.shift().fn()
    if (q.length) timer = setTimeout(run, q[0].at - now)
  }
  return (bytes, fn) => {
    const ms = legMs(end)
    const kbps = isHost(end) ? 0 : net.kbps
    if (!ms && !kbps && !net.loss && !q.length) return fn()
    const now = Date.now()
    free = Math.max(now, free) + (kbps ? (bytes * 8) / kbps : 0)
    last = Math.max(last, free + ms + resent(isHost(end)))
    q.push({ at: last, fn })
    if (!timer) timer = setTimeout(run, Math.max(0, q[0].at - now))
  }
}
const later = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : null)
const wss = new WebSocketServer({ noServer: true })
const request = (req, at = port) => {
  const r = new Request(`http://127.0.0.1:${at}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([k, v]) => typeof v === 'string' && k !== 'x-test-country') })
  const c = req.headers['x-test-country']
  if (c) Object.defineProperty(r, 'cf', { value: { country: String(c) } })
  return r
}

// What the phone app holds of what was shared (PUT /_test/shared/…), served as the app serves it.
const shared = new Map() // `${id}/${n}` -> { body, type }
const ranges = [] // the parts asked for, for a test to see they came a part at a time
const SHARED = /^\/_relay\/shared\/([\w-]+)\/(\d+)$/
const server = http.createServer(async (req, res) => {
  const sh = SHARED.exec(new URL(req.url, 'http://x').pathname)
  if (sh && req.method === 'GET') {
    const f = shared.get(`${sh[1]}/${sh[2]}`)
    if (!f) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end() }
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
    if (m && Number(m[1]) < f.body.length) {
      const a = Number(m[1])
      const z = m[2] ? Math.min(Number(m[2]), f.body.length - 1) : f.body.length - 1
      ranges.push(`${sh[1]}/${sh[2]} ${req.headers.range}`)
      res.writeHead(206, { 'content-type': f.type, 'content-range': `bytes ${a}-${z}/${f.body.length}`, 'content-length': z - a + 1, 'cache-control': 'no-store' })
      return res.end(f.body.subarray(a, z + 1))
    }
    res.writeHead(200, { 'content-type': f.type, 'content-length': f.body.length, 'cache-control': 'no-store' })
    return res.end(f.body)
  }
  if (req.url.startsWith('/_test/shared/') && req.method === 'PUT') {
    const u = new URL(req.url, 'http://x')
    const chunks = []
    for await (const c of req) chunks.push(c)
    shared.set(u.pathname.slice('/_test/shared/'.length), { body: Buffer.concat(chunks), type: u.searchParams.get('type') || 'application/octet-stream' })
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ ok: true }))
  }
  if (req.url === '/_test/ranges') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(ranges)) }
  if (req.url.startsWith('/_test/')) {
    const what = req.url.slice(7)
    if (what === 'freeze') frozen = true
    else if (what === 'freeze?who=phones') phonesFrozen = true
    else if (what === 'thaw') { frozen = false; phonesFrozen = false }
    else if (what.startsWith('net')) {
      const q = new URL(req.url, 'http://x').searchParams
      Object.assign(net, { ms: Number(q.get('ms')) || 0, host: Number(q.get('host')) || 0, kbps: Number(q.get('kbps')) || 0, loss: Number(q.get('loss')) || 0 })
      draw = 1
    } else if (what.startsWith('silence')) {
      const host = new URL(req.url, 'http://x').searchParams.get('who') === 'host'
      for (const w of sockets) if (isHost(w) === host) w.dead = true
    }
    else if (what === 'away') { away = true; for (const w of sockets) if (isHost(w)) w.dead = w.vanished = true }
    else if (what === 'back') {
      away = false
      for (const w of [...sockets]) {
        if (!w.vanished) continue
        w.dead = w.vanished = false
        if (w.closedAs === undefined) continue
        const was = w.readyState
        w.readyState = 3
        if (was !== 3 || sockets.has(w)) hub.webSocketClose(w, w.closedAs).catch(() => {}).finally(() => sockets.delete(w))
      }
    }
    else if (what === 'hush') for (const w of ctx.getWebSockets('phone')) try { w.send(JSON.stringify({ host: false, seen: Date.now() })) } catch { /* gone */ }
    else if (what.startsWith('tamper')) tamper = Object.fromEntries(new URL(req.url, 'http://x').searchParams)
    else if (what.startsWith('forge')) { const q = new URL(req.url, 'http://x').searchParams; forge = { as: q.get('as') || 'refuse', why: q.get('why') || 'not-paired' } }
    else if (what === 'honest') { tamper = null; forge = null }
    else if (what === 'count') { went.length = 0; Object.assign(sent, { up: 0, down: 0, upBytes: 0, downBytes: 0, page: 0, lost: 0 }) }
    else if (what.startsWith('watch')) {
      const q = new URL(req.url, 'http://x').searchParams
      const raw = q.get('for') ? Buffer.from(q.get('for'), 'base64url') : null
      if (raw) needles.push({ as: q.get('as') || 'it', forms: [raw, Buffer.from(raw.toString('base64')), Buffer.from(raw.toString('base64url')), Buffer.from(raw.toString('hex'))] })
      else { needles = []; Object.assign(watched, { messages: 0, bytes: 0, hits: {} }) }
    }
    else if (what.startsWith('drop')) { const phones = what === 'drop?who=phones'; for (const w of sockets) if (!phones || !isHost(w)) try { w.real?.terminate() } catch { /* gone */ } }
    res.setHeader('content-type', 'application/json')
    const by = Number(new URL(req.url, 'http://x').searchParams.get('by')) || 0
    return res.end(JSON.stringify({ ...(by ? { by: went.reduce((n, x) => n + (x.at <= by ? x.bytes : 0), 0) } : {}), frozen, net, sent, watched, computers: ctx.getWebSockets('host').length, phones: ctx.getWebSockets('phone').length, asked }))
  }
  await serve(req, res, env, port)
})
// The phone page's own files as they're asked for and answered (GET /_test/state's asked), for a
// test to say how far a phone page got that never opened Bridge AI: whether its service worker's
// script (and the one it imports) was ever asked for.
const OWN = new Set(['/', '/index.html', '/shell.js', '/sw.js', '/link-sw.js', '/link.js', '/offline.js'])
const asked = []
async function serve(req, res, e, at) {
  const own = OWN.has(new URL(req.url, 'http://x').pathname) ? { p: req.url.slice(0, 40), at: Date.now(), status: null } : null
  if (own) { asked.push(own); if (asked.length > 60) asked.shift(); res.on('finish', () => { own.status = res.statusCode; own.ms = Date.now() - own.at }) }
  const r = await worker.default.fetch(request(req, at), e)
  const body = Buffer.from(await r.arrayBuffer())
  sent.page += body.byteLength
  // A file of the page, over the phone's network: there and back, and its bytes.
  await later(net.ms * 2 + (net.kbps ? (body.byteLength * 8) / net.kbps : 0) + resent(false))
  const headers = Object.fromEntries(r.headers)
  if (noCoop) delete headers['cross-origin-opener-policy']
  res.writeHead(r.status, headers)
  res.end(body)
}

server.on('upgrade', (req, socket, head) => upgrade(req, socket, head, env, port))
async function upgrade(req, socket, head, e, at) {
  // A computer with no network doesn't get here.
  if (away && req.url.startsWith('/_relay/host')) return socket.destroy()
  // Connecting takes a trip there and back.
  await later((req.url.startsWith('/_relay/host') ? net.host : net.ms) * 2)
  const r = await worker.default.fetch(request(req, at), e)
  if (!r.upgrade) { socket.end(`HTTP/1.1 ${r.status} ${http.STATUS_CODES[r.status] || ''}\r\n\r\n`); return }
  const end = r.webSocket.server
  wss.handleUpgrade(req, socket, head, (real) => {
    end.real = real
    for (const m of end.out.splice(0)) real.send(m)
    if (end.pendingClose) return real.close(...end.pendingClose)
    const wire = pipe(end)
    real.on('message', (data, isBinary) => {
      if (held(end) || end.dead) return
      // What a relay in between could do to a hello: answer it itself, or change it on the way.
      const hello = isBinary && !isHost(end) && (tamper || forge) ? helloIn(data) : null
      if (hello && forge) return real.send(forge.as === 'welcome' ? frame({ t: 'welcome', e: someKey(), h: someKey(), ping: 1 }) : frame({ t: 'refuse', why: forge.why }))
      if (hello && tamper) data = frame({ ...hello, ...tamper })
      const text = isBinary ? null : String(data)
      const msg = isBinary ? new Uint8Array(data).buffer : text
      wire(size(msg), () => {
        if (held(end) || end.dead || end.readyState !== 1) return
        if (text != null && ctx.auto && text === ctx.auto.req) { end.autoAt = Date.now(); return end.send(ctx.auto.res) } // a keepalive, answered here
        count(end, 'up', msg)
        look(msg)
        hub.webSocketMessage(end, msg).catch((e) => console.error('relay stand-in:', e.message))
      })
    })
    real.on('close', (c) => {
      if (end.vanished) { end.closedAs = c; return } // the computer let go of it, but nothing reached the relay to say so
      const was = end.readyState
      end.readyState = 3
      if (was !== 3 || sockets.has(end)) hub.webSocketClose(end, c).catch(() => {}).finally(() => sockets.delete(end))
    })
    real.on('error', () => {})
  })
}

server.listen(Number(port), '127.0.0.1', () => console.log(`relay stand-in on ${port}`))
if (sharePort) {
  const share = http.createServer((req, res) => serve(req, res, shareEnv, sharePort))
  share.on('upgrade', (req, socket, head) => upgrade(req, socket, head, shareEnv, sharePort))
  share.listen(Number(sharePort), '127.0.0.1', () => console.log(`its share address on ${sharePort}`))
}
