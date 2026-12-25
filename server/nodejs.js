// Node.js for what needs it on a computer that has none: signing in to Cloudflare (Cloudflare's own
// tool runs with npx) and agents that only come through npm. The official build from nodejs.org,
// checked against the checksums it publishes there, unpacked into Bridge AI's own folder
// (~/.bridge-ai/tools/node). No password, no Homebrew, nothing outside that folder. Bridge AI puts it
// at the end of the PATH it gives agents and tools (paths.js), so a Node of your own always wins.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { OWN_NODE, dataFile, ensureDir } from './paths.js'
import { freeBytes } from './machine.js'
import * as failures from './failures.js'
import { rawIn, plainError } from '../shared/failures.js'

const DIST = process.env.BRIDGE_NODE_DIST || 'https://nodejs.org/dist' // the tests point it at a stand-in
const OS = { darwin: 'darwin', linux: 'linux', win32: 'win' }[process.platform]
const CPU = { arm64: 'arm64', x64: 'x64' }[process.arch]
// Anything else (32-bit Windows, say): the app links to nodejs.org instead.
export const canInstall = !!(OS && CPU)
// What it takes on the disk: the download (about 50 MB), what it unpacks to (about 200 MB), and a
// little over.
const ROOM = 350e6

let job = null // { step: 'download' | 'check' | 'unpack', got, total, error, stop: its AbortController }

// The version installed here, if any.
export function ours() {
  try { return JSON.parse(fs.readFileSync(path.join(OWN_NODE, 'bridge-ai.json'), 'utf8')).version || null } catch { return null }
}

export const progress = () => job && { step: job.step, percent: job.total ? Math.floor((job.got / job.total) * 100) : 0, error: job.error, ...(job.cause ? { cause: job.cause } : {}) }

// (A full disk is told apart by its code: tar says so on one line and only "exiting" on its last.)
const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 120_000, windowsHide: true }, (err, out, errOut) => {
    if (!err) return resolve(String(out).trim())
    const said = String(errOut || err.message).trim()
    reject(Object.assign(new Error(said.split('\n').pop()), /no space left/i.test(said) ? { code: 'ENOSPC' } : {}))
  })
})
const get = async (url, signal, ms = 30_000) => {
  const res = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(ms), signal]) })
  if (!res.ok) throw new Error(`nodejs.org answered ${res.status}`)
  return res
}

// The folder one was unpacked in, left behind when Bridge AI stopped half way: taken away as Bridge AI
// starts (index.js), and before the next one. Never while one is going: it works in its own.
export function clearOld() {
  if (job && !job.error) return
  const tools = dataFile('tools')
  let names = []
  try { names = fs.readdirSync(tools) } catch { return } // nothing installed here yet
  for (const n of names) if (/^node-[A-Za-z0-9]{6}$/.test(n)) try { fs.rmSync(path.join(tools, n), { recursive: true, force: true }) } catch { /* in use: next time */ }
}

// Stops one that's downloading; what it had is thrown away. Nothing once it's in place.
export function cancel() {
  if (!job || job.error || job.step === 'unpack') return
  job.stop.abort()
  job = null
}

// Starts it and returns; progress() says how it's going. onDone runs once it's there.
export function install(onDone) {
  if (!canInstall) throw new Error('Install Node.js from nodejs.org on this computer, then try again.')
  if (job && !job.error) return
  clearOld()
  const j = job = { step: 'download', got: 0, total: 0, error: null, stop: new AbortController() }
  const { signal } = j.stop
  let tmp = null
  ;(async () => {
    try {
      const tools = ensureDir(dataFile('tools'))
      const free = await freeBytes(tools)
      if (free != null && free < ROOM) throw Object.assign(new Error('not enough room'), { code: 'ENOSPC' })
      if (signal.aborted) return
      tmp = fs.mkdtempSync(path.join(tools, 'node-'))
      // The newest long-term-support release with a build for this computer.
      const list = await (await get(`${DIST}/index.json`, signal)).json()
      const want = OS === 'darwin' ? `osx-${CPU}-tar` : OS === 'win' ? `win-${CPU}-zip` : `linux-${CPU}`
      const rel = list.find((r) => r.lts && r.files?.includes(want))
      if (!rel) throw new Error('nodejs.org has no build for this computer')
      const name = `node-${rel.version}-${OS}-${CPU}.${OS === 'win' ? 'zip' : 'tar.gz'}`
      const sums = await (await get(`${DIST}/${rel.version}/SHASUMS256.txt`, signal)).text()
      const sum = sums.split('\n').map((l) => l.trim().split(/\s+/)).find(([, f]) => f === name)?.[0]
      if (!sum) throw new Error('nodejs.org lists no checksum for it')

      const res = await get(`${DIST}/${rel.version}/${name}`, signal, 30 * 60_000)
      j.total = Number(res.headers.get('content-length')) || 0
      const file = path.join(tmp, name)
      const out = fs.createWriteStream(file)
      const hash = crypto.createHash('sha256')
      // (Heard from the start: a file that can't be written to, on a full disk say, fails this
      // install. With nobody listening it would end the whole server.)
      let failed = null
      out.on('error', (e) => { failed ||= e })
      try {
        for await (const chunk of res.body) {
          if (failed) throw failed
          j.got += chunk.length
          hash.update(chunk)
          if (!out.write(chunk)) await new Promise((r) => { const go = () => { out.off('drain', go); out.off('error', go); r() }; out.once('drain', go); out.once('error', go) })
        }
      } finally { await new Promise((r) => { if (out.destroyed || failed) r(); else out.end((e) => { failed ||= e; r() }) }) }
      if (failed ||= out.errored) throw failed
      if (signal.aborted) throw new Error('cancelled')
      j.step = 'check'
      if (hash.digest('hex') !== sum) throw new Error('The download doesn\'t match the checksum nodejs.org publishes. Try again.')

      j.step = 'unpack'
      const dir = ensureDir(path.join(tmp, 'node'))
      // Windows' zip has node.exe, npm and npx at its top: they go in bin/, where the others have
      // theirs, so it's found the same way (paths.js). Windows' own tar unpacks a zip.
      if (OS === 'win') await run('tar', ['-xf', file, '-C', ensureDir(path.join(dir, 'bin')), '--strip-components=1'])
      else await run('tar', ['-xzf', file, '-C', dir, '--strip-components=1'])
      if (await run(path.join(dir, 'bin', OS === 'win' ? 'node.exe' : 'node'), ['--version']) !== rel.version) throw new Error('The Node.js it unpacked doesn\'t run')
      fs.writeFileSync(path.join(dir, 'bridge-ai.json'), JSON.stringify({ version: rel.version, from: `${DIST}/${rel.version}/${name}`, sha256: sum, at: Date.now() }))
      fs.rmSync(OWN_NODE, { recursive: true, force: true })
      fs.renameSync(dir, OWN_NODE)
      job = null
      onDone?.()
    } catch (e) {
      if (signal.aborted) return
      j.error = e.code === 'ENOSPC' ? `Couldn't install Node.js: the disk is full, or nearly. It needs about ${Math.round(ROOM / 1e6)} MB. Free up some space and try again.`
        : e.name === 'TimeoutError' ? 'nodejs.org didn\'t answer in time. Try again.' : /fetch failed|ENOTFOUND|ECONNREFUSED/.test(e.message) ? 'Can\'t reach nodejs.org. Check your internet connection and try again.' : `Couldn't install Node.js${e.message && !rawIn(e.message) ? `: ${e.message}` : `: ${plainError(e.message).replace(/^./, (c) => c.toLowerCase())}`}`
      j.cause = failures.failed('fail.agent.node', e)
    } finally {
      if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
    }
  })()
}
