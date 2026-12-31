// The natural voice's own program (phonon-tts, WebAssembly) in an app just built, for the smoke test (smoke.js): its
// process (server/tts-worker.js) started as the server starts it, on the app's own Node, held to the copy's list, reading
// a word with a made-up voice (tinyvoice.mjs), as the real one is a 72 MB download. So it's there, it's the one the list
// says, this computer lets it be compiled and run (a Mac's hardened runtime does only with what the app is signed with),
// and a sound comes out, in pieces. And with a list that says otherwise of its program, it's refused.
//   node, flags: what the server runs on, and the flags it's started with. env: its environment. root: the app's copy.
//   listText: that copy's list, or null (from source: nothing is held to one). dir: a folder to write in.
import { fork } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { writeTinyVoice } from './tinyvoice.mjs'

const PROGRAM = 'node_modules/phonon-tts/wasm/phonon_tts_bg.wasm'
const WAIT_MS = 60_000

// (Talked to in JSON, not as the server does: this Node and the app's may not know each other's own format.)
function read({ node, flags, env, root, listText, dir }) {
  const list = path.join(dir, `app-root-${crypto.randomUUID()}.list`)
  if (listText) fs.writeFileSync(list, listText, { mode: 0o600 })
  const proc = fork(path.join(root, 'server', 'tts-worker.js'), [], {
    cwd: root, execPath: node, execArgv: flags, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
    env: { ...env, ...(listText ? { BRIDGE_ROOT_LIST: list, BRIDGE_ROOT_LIST_SHA256: crypto.createHash('sha256').update(listText).digest('hex') } : {}) },
  })
  let err = ''
  proc.stderr.on('data', (b) => { err = (err + b).slice(-2000) })
  return new Promise((resolve) => {
    const got = { pieces: 0, seconds: 0, loudest: 0 }
    const end = (o) => { clearTimeout(timer); resolve({ ...got, ...o }); try { proc.kill() } catch { /* gone */ } }
    const timer = setTimeout(() => end({ error: `nothing in ${WAIT_MS / 1000} s` }), WAIT_MS)
    proc.on('error', (e) => end({ error: e.message }))
    proc.on('exit', (code, signal) => end({ error: `its process ended (${signal || code}): ${err.trim().split('\n').filter(Boolean).slice(-6).join(' | ') || 'it wrote nothing'}` }))
    proc.on('message', (m) => {
      if (!m.pcm) { end(m.error ? { error: m.error } : { ms: m.ms, loadMs: m.loadMs }); return }
      const pcm = Object.values(m.pcm)
      got.pieces++
      got.seconds += pcm.length / m.rate
      for (const v of pcm) if (Math.abs(v) > got.loudest) got.loudest = Math.abs(v)
    })
    proc.send({ id: 1, model: { key: 'tiny', engine: 'phonon', dir }, text: 'Hello.', lang: 'en', sid: 'tiny', speed: 1, threads: 2 })
  })
}

export async function voiceRuns({ node, flags, env, root, listText = null, dir }) {
  if (!fs.existsSync(path.join(root, PROGRAM))) throw new Error(`its program isn't in the app (${PROGRAM})`)
  writeTinyVoice(dir)
  const it = { node, flags, env, root, dir }
  const a = await read({ ...it, listText })
  if (a.error) throw new Error(a.error)
  if (a.pieces < 3 || a.seconds < 0.5 || a.loudest < 300) throw new Error(`no sound to speak of: ${JSON.stringify(a)}`)
  const said = `${a.seconds.toFixed(1)} s of sound in ${a.pieces} pieces (${a.loadMs + a.ms} ms)`
  if (!listText) return said
  let there = false
  const other = listText.split('\n').map((l) => { const x = l.split('\t'); if (x[2] !== PROGRAM) return l; there = true; return ['0'.repeat(64), ...x.slice(1)].join('\t') }).join('\n')
  if (!there) throw new Error(`${PROGRAM} isn't on the copy's list`)
  const b = await read({ ...it, listText: other })
  if (!/isn't the one Bridge AI came with/.test(b.error || '') || b.pieces) throw new Error(`a program that isn't the one on the list wasn't refused: ${JSON.stringify(b)}`)
  return `${said}; refused when it isn't the one on the list`
}
