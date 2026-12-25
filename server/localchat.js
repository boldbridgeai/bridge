// How one of Bridge AI's own chats (chatagent.js, a process of its own) reaches the open model on
// this computer: through the server's (localgate.js), never a llama-server of its own, so the model
// an agent is on is shared and two are never loaded. Which model it asks goes with each message.
//
// The way there, an address on 127.0.0.1 and a key, is in a file only you can read, which the server
// writes once the chat is open and again each time it starts: read before each try, so a chat goes on
// after Bridge AI has been closed and opened again.
//
// While Bridge AI is closed any program on this computer could be at that address. So before anything
// is sent, what you've written or the key itself, whoever answers there has to show it has the key
// too (proof), and what's sent goes on that same connection (proven).
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { chatFile } from './localhome.js'
import { localFetch } from './localfetch.js'
import { nonce, proof, sameProof } from './runtime/hostid.js'

const AWAY = Number(process.env.BRIDGE_LOCAL_AWAY_MS) || 30_000 // how long Bridge AI may be away before that's said
const pause = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r() }, { once: true }) })

// Bridge AI closed, or not up yet, or it has given out a new key since.
const away = (e) => e.status === 401 || /ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|terminated/i.test(`${e.code || ''} ${e.message}`)

// fetch, to a gate that has shown it's Bridge AI's: { url, key } as in the file.
async function proven(w, session, signal) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  let on = null
  const off = () => agent.destroy()
  try {
    const mine = nonce()
    const r = await localFetch(`${w.url}/proof`, { agent, signal: AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]), headers: { 'x-bridge-chat': session, 'x-bridge-nonce': mine }, onSocket: (s) => { on = s } })
    const said = r.ok ? (await r.json().catch(() => null))?.proof : null
    if (!sameProof(said, proof(crypto.createHash('sha256').update(w.key).digest('hex'), 'gate', mine, new URL(w.url).port))) throw Object.assign(new Error('Something else answers at Bridge AI\'s address'), { code: 'ECONNREFUSED' })
  } catch (e) { off(); throw signal?.aborted ? e : Object.assign(new Error('Bridge AI isn\'t at its address'), { code: 'ECONNREFUSED' }) }
  return async (url, o) => {
    try {
      const r = await localFetch(url, { ...o, agent, onSocket: (s) => s === on && !s.destroyed })
      if (r.body.readableEnded || r.body.destroyed) off(); else r.body.once('close', off)
      return r
    } catch (e) { off(); throw e }
  }
}

export function wayTo(session) {
  const file = chatFile(session)
  const where = () => { try { const w = JSON.parse(fs.readFileSync(file, 'utf8')); return /^http:\/\/127\.0\.0\.1:\d+$/.test(w.url) && w.key ? w : null } catch { return null } }
  return {
    // As llm.js use: fn({ url, key, name, fetch, waits }), name being the model's, asked again while Bridge
    // AI is away (one cut off in the middle, twice at most).
    async use(fn, name, { signal } = {}) {
      let since = 0
      for (let cut = 0; ;) {
        const w = where()
        const began = Date.now()
        try {
          if (w) return await fn({ url: w.url, key: w.key, name, fetch: async (url, o) => (await proven(w, session, signal))(url, o), waits: true })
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
      const r = await proven(w, session).then((ask) => ask(`${w.url}/state`, { headers: { authorization: `Bearer ${w.key}` }, signal: AbortSignal.timeout(2000) })).catch(() => null)
      return r?.ok ? r.json().catch(() => null) : null
    },
  }
}
