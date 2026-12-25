// How one of Bridge AI's own chats (chatagent.js, a process of its own) reaches the open model on
// this computer: through the server's (localgate.js), never a llama-server of its own, so the model
// an agent is on is shared and two are never loaded. Which model it asks goes with each message.
//
// The way there, an address on 127.0.0.1 and a key, is in a file only you can read, which the server
// writes once the chat is open and again each time it starts: read before each try, so a chat goes on
// after Bridge AI has been closed and opened again.
import fs from 'node:fs'
import http from 'node:http'
import { chatFile } from './localhome.js'

const AWAY = Number(process.env.BRIDGE_LOCAL_AWAY_MS) || 30_000 // how long Bridge AI may be away before that's said
const pause = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true }) })

// fetch, as chatmodels.js uses it, but waiting as long as it takes: another agent's turn, or a long
// read, can be more than the five minutes Node's own gives an answer to begin.
function ask(url, { method = 'GET', headers = {}, body = '', signal } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { method, headers: { ...headers, 'content-length': Buffer.byteLength(body) }, signal, agent: false }, (x) => {
      const parts = []
      x.on('data', (b) => parts.push(b))
      x.on('error', reject)
      x.on('close', () => {
        if (!x.complete) return reject(Object.assign(new Error('terminated'), { code: 'ECONNRESET' }))
        resolve({ ok: x.statusCode >= 200 && x.statusCode < 300, status: x.statusCode, json: async () => JSON.parse(Buffer.concat(parts).toString('utf8')) })
      })
    })
    r.on('error', reject)
    r.end(body)
  })
}
// Bridge AI closed, or not up yet, or it has given out a new key since.
const away = (e) => e.status === 401 || /ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|terminated/i.test(`${e.code || ''} ${e.message}`)

export function wayTo(session) {
  const file = chatFile(session)
  const where = () => { try { const w = JSON.parse(fs.readFileSync(file, 'utf8')); return /^http:\/\/127\.0\.0\.1:\d+$/.test(w.url) && w.key ? w : null } catch { return null } }
  return {
    // As llm.js use: fn({ url, key, name, fetch }), name being the model's, asked again while Bridge
    // AI is away (one cut off in the middle, twice at most).
    async use(fn, name, { signal } = {}) {
      let since = 0
      for (let cut = 0; ;) {
        const w = where()
        const began = Date.now()
        try {
          if (w) return await fn({ url: w.url, key: w.key, name, fetch: ask })
        } catch (e) {
          if (signal?.aborted || !away(e)) throw e
          if (Date.now() - began > 5000) { since = 0; if (++cut > 2) throw e }
        }
        since ||= Date.now()
        if (Date.now() - since > AWAY) throw Object.assign(new Error('Bridge AI isn\'t running, and the models on this computer run in it. Open it and send your message again.'), { said: true })
        await pause(400, signal)
        if (signal?.aborted) throw Object.assign(new Error('stopped'), { name: 'AbortError' })
      }
    },
    // What the model is doing for it: { phase, waits, short }, or null.
    async state() {
      const w = where()
      if (!w) return null
      const r = await ask(`${w.url}/state`, { headers: { authorization: `Bearer ${w.key}` }, signal: AbortSignal.timeout(2000) }).catch(() => null)
      return r?.ok ? r.json().catch(() => null) : null
    },
  }
}
