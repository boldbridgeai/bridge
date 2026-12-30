// Bridge AI on this computer, as the plugin reaches it. Bridge AI Sync turned on in Bridge AI
// (Settings › Meetings & Voice › Meetings › Bridge AI Sync for Obsidian) writes obsidian-sync.json in
// its data folder (~/.bridge-ai, readable by you only): its address on this computer and a key that
// reads your meetings' notes and, with Memory in your vault on, your kept memory, and sends your
// changes to that memory back as proposals. It's read again for every sync and kept nowhere else, not in
// your vault (which you may sync or push to git). Only 127.0.0.1 is ever asked: an address anywhere
// else is refused before anything is sent.
//
// Through Node's http, as Obsidian's desktop app has it: a page's fetch() carries Obsidian's origin,
// which Bridge AI turns away. Each failure says why, in words for you (fail: { kind, message }).
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'

export const DATA = path.join(os.homedir(), '.bridge-ai')
export const FILE = 'obsidian-sync.json'
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const PLACE = 'Settings › Meetings & Voice › Meetings › Bridge AI Sync for Obsidian'

export const fail = (kind, message) => Object.assign(new Error(message), { kind })
const home = (p) => (p && p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p)

// Where Bridge AI is and the key, from its data folder (dataFolder: another one, set in the
// plugin's settings, when Bridge AI keeps its data elsewhere).
export function access(dataFolder = '') {
  const file = path.join(home(dataFolder.trim()) || DATA, FILE)
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (e) {
    if (e.code === 'ENOENT') throw fail('off', `Bridge AI Sync isn't turned on in Bridge AI, or Bridge AI isn't on this computer. In Bridge AI, turn on ${PLACE}.`)
    throw fail('read', `Couldn't read ${file}: ${e.message}`)
  }
  let j = null
  try { j = JSON.parse(text) } catch { /* said below */ }
  if (!j || typeof j.key !== 'string' || typeof j.url !== 'string') throw fail('read', `${file} isn't as Bridge AI writes it. In Bridge AI, turn Bridge AI Sync off and on again.`)
  let url
  try { url = new URL(j.url) } catch { throw fail('address', `Bridge AI's address in ${file} isn't one, so nothing was sent.`) }
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) throw fail('address', `Bridge AI's address in ${file} isn't on this computer (${j.url}), so nothing was sent.`)
  return { port: Number(url.port) || 80, key: j.key, file }
}

// One request to Bridge AI: JSON back, or a picture's bytes (raw).
function ask(a, method, p, { body = null, raw = false, ms = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null
    const req = http.request({ host: '127.0.0.1', port: a.port, path: p, method, timeout: ms, headers: { authorization: `Bearer ${a.key}`, accept: raw ? '*/*' : 'application/json', ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}) } }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        let j = null
        if (!raw || res.statusCode >= 400) { try { j = JSON.parse(buf.toString('utf8')) } catch { /* not JSON */ } }
        if (res.statusCode === 401) return reject(fail('key', `Bridge AI didn't take the plugin's key. In Bridge AI, turn ${PLACE} off and on again.`))
        if (res.statusCode === 404 && /^\/api\/sync\/meetings$/.test(p)) return reject(fail('old', 'This Bridge AI doesn\'t have Bridge AI Sync yet. Update Bridge AI, then sync again.'))
        if (res.statusCode >= 400) return reject(fail(res.statusCode === 404 ? 'gone' : 'bridge', j?.error || `Bridge AI answered ${res.statusCode}.`))
        if (raw) return resolve(buf)
        if (!j) return reject(fail('bridge', 'Bridge AI sent back something that isn\'t JSON.'))
        resolve(j)
      })
      res.on('error', (e) => reject(fail('down', `The answer from Bridge AI broke off: ${e.message}`)))
    })
    req.on('timeout', () => req.destroy(fail('slow', 'Bridge AI didn\'t answer within 30 seconds. Try again in a moment.')))
    req.on('error', (e) => reject(e.kind ? e : ['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH'].includes(e.code) ? fail('down', 'Bridge AI isn\'t running on this computer. Open it, and your notes sync again by themselves.') : fail('down', `Couldn't reach Bridge AI: ${e.message}`)))
    if (data) req.write(data)
    req.end()
  })
}

// Where one memory note or page is read: memory:<scope>:<note id>, memory:<scope>:page,
// memory:people:<term>, memory:orgs:<term>.
export function memoryPath(key) {
  const enc = encodeURIComponent
  const [, a, b] = String(key).split(':')
  if (a === 'people' || a === 'orgs') return `/api/sync/memory/${a}/${enc(b)}`
  if (b === 'page') return `/api/sync/memory/projects/${enc(a.replace(/^p\./, ''))}/page`
  return `/api/sync/memory/${enc(a)}/${enc(b)}`
}

// What the engine (engine.js) asks of Bridge AI, the access read once for the sync.
export function client(dataFolder = '') {
  const a = access(dataFolder)
  const enc = encodeURIComponent
  return {
    list: () => ask(a, 'GET', '/api/sync/meetings'),
    meeting: (id) => ask(a, 'GET', `/api/sync/meetings/${enc(id)}`),
    picture: (id, file) => ask(a, 'GET', `/api/sync/meetings/${enc(id)}/pictures/${enc(file)}`, { raw: true }),
    day: (date) => ask(a, 'GET', `/api/sync/dictations/${enc(date)}`),
    report: (status) => ask(a, 'POST', '/api/sync/status', { body: status, ms: 5000 }),
    // Project memory (Memory in your vault): the list, one note or page by its key, and your changes
    // back as proposals. An older Bridge AI has none of it (memory: null): it turns the key away here
    // (3.29's opens only the meetings, just listed with the same key), or says there's no such page.
    memory: () => ask(a, 'GET', '/api/sync/memory').catch((e) => { if (e.kind === 'gone' || e.kind === 'key') return null; throw e }),
    memoryNote: (key) => ask(a, 'GET', memoryPath(key)),
    propose: (body) => ask(a, 'POST', '/api/sync/proposals', { body }),
  }
}
