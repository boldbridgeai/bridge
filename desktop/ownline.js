// The app's own requests to its server (main.js fetch: its feed, the menu bar, notifications, health
// words, crash notes, everything but /api/health), each on a connection of its own that the server has
// proved itself on first (windowauth.js proof: it answers with this start's secret, naming both ends of
// that very connection). Only then are the key, the window's MAC and what's sent made and written, on
// that connection and no other. So it isn't a matter of when the app hears that its server went: the
// connection goes with it, and a program that takes the port next is on another one, where it gets the
// proof's question and nothing else.
//   create({ port, launch, proof })   launch(): this start's secret, thrown when it can't be had (the
//                                     app's own copy not as built: nothing is sent then)
//   ask(url, { method, headers, body, signal }, own)   as fetch, answered with a Response; own(): the
//                                     headers that go only to the app's server, asked for once it's proved.
//                                     Refused (code NOT_PROVED), with nothing sent, when it isn't.
const http = require('node:http')
const { Readable } = require('node:stream')

const WAIT = 30_000 // how long a busy server may take to prove itself
const NO_BODY = new Set([101, 204, 205, 304])

// One connection: the first asked for, kept for the next request, never followed by another.
class Line extends http.Agent {
  constructor() { super({ keepAlive: true, maxSockets: 1, maxFreeSockets: 1 }) }

  createConnection(o, cb) {
    if (this.made) return void process.nextTick(cb, Object.assign(new Error('the server went'), { code: 'NOT_PROVED' }))
    this.made = true
    return super.createConnection(o, cb)
  }
}

const bytes = (b) => {
  if (b == null || b === '') return null
  if (typeof b === 'string') return Buffer.from(b, 'utf8')
  if (Buffer.isBuffer(b)) return b
  if (ArrayBuffer.isView(b)) return Buffer.from(b.buffer, b.byteOffset, b.byteLength)
  if (b instanceof ArrayBuffer) return Buffer.from(b)
  throw new TypeError('A request to the app\'s server takes text or bytes')
}

function create({ host = '127.0.0.1', port, launch, proof, wait = WAIT }) {
  async function ask(url, { method = 'GET', headers = {}, body = null, signal = null } = {}, own = () => ({})) {
    signal?.throwIfAborted()
    const u = new URL(String(url))
    const data = bytes(body)
    const secret = launch()
    if (!secret) throw Object.assign(new Error('No server started here yet'), { code: 'NOT_PROVED' })
    const line = new Line()
    try {
      const is = await proof({ host, port, launch: secret, agent: line, timeout: wait, signal })
      signal?.throwIfAborted()
      if (is !== 'ok') throw Object.assign(new Error(`Bridge AI's server didn't prove itself (${is})`), { code: 'NOT_PROVED' })
      return await new Promise((resolve, reject) => {
        const q = http.request({ host, port, path: `${u.pathname}${u.search}`, method, agent: line, ...(signal ? { signal } : {}), headers: { ...headers, ...own(), ...(data || !/^(GET|HEAD)$/i.test(method) ? { 'content-length': data ? data.length : 0 } : {}) } }, (r) => {
          r.once('close', () => line.destroy())
          const h = new Headers()
          for (let i = 0; i < r.rawHeaders.length; i += 2) h.append(r.rawHeaders[i], r.rawHeaders[i + 1])
          const none = NO_BODY.has(r.statusCode) || method === 'HEAD'
          if (none) r.resume()
          resolve(new Response(none ? null : Readable.toWeb(r), { status: r.statusCode, statusText: r.statusMessage, headers: h }))
        })
        q.once('error', reject)
        q.end(data || undefined)
      })
    } catch (e) { line.destroy(); throw e }
  }
  return { ask }
}

module.exports = { create, Line }
