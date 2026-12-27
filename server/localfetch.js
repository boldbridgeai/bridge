// fetch, as chatmodels.js and localgate.js use it, for the model on this computer (llm.js): to a
// socket in a private folder as well as to a port, which Node's own fetch can't, and for as long as
// it takes: a turn to wait for, or a long read, can be more than the five minutes Node's gives an
// answer to begin.
import http from 'node:http'

// A request of http's, with its connection's own errors heard. One that's answered before all of it was
// sent (an upload that's turned down) has its answer, and Node tells the break that follows to the
// connection alone: with nobody listening there, it would stop the server.
const heard = new WeakSet()
export const heardOut = (req) => req.on('socket', (s) => { if (!heard.has(s)) { heard.add(s); s.on('error', () => {}) } })

// An answer that's sent as it's written (text/event-stream) is there from its first line (body, to
// read as it comes); any other once it's whole, so one cut off in the middle is an error, never half
// of one. o.socketPath: that socket, whatever the address says. o.agent, o.onSocket: which connection
// (localchat.js): onSocket(socket) returning false sends nothing.
export function localFetch(url, { method = 'GET', headers = {}, body = null, signal, socketPath, agent = false, onSocket = null } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { method, headers: body == null ? headers : { ...headers, 'content-length': Buffer.byteLength(body) }, signal, agent, ...(socketPath ? { socketPath } : {}) }, (x) => {
      const o = { ok: x.statusCode >= 200 && x.statusCode < 300, status: x.statusCode, headers: { get: (k) => x.headers[String(k).toLowerCase()] ?? null }, body: x }
      const cut = () => Object.assign(new Error('terminated'), { code: 'ECONNRESET' })
      const whole = async () => { const parts = []; try { for await (const b of x) parts.push(b) } catch (e) { throw signal?.aborted ? e : cut() } if (!x.complete) throw cut(); return Buffer.concat(parts).toString('utf8') }
      if (o.ok && /event-stream/.test(x.headers['content-type'] || '')) return resolve({ ...o, text: whole, json: async () => JSON.parse(await whole()) })
      whole().then((s) => resolve({ ...o, text: async () => s, json: async () => JSON.parse(s) }), reject)
    })
    heardOut(r).on('error', reject)
    if (!onSocket) return r.end(body ?? undefined)
    r.once('socket', (s) => { if (onSocket(s) === false) r.destroy(Object.assign(new Error('another connection'), { code: 'ECONNRESET' })); else r.end(body ?? undefined) })
  })
}
