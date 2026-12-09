// A meeting's sound as one file, for Share on a phone (server/meetsound.js), and what keeps it in
// bounds, checked on the computer with no browser: a Bridge AI with ffmpeg stood in for (it writes
// down what it was given, and when it starts and ends; told to answer, to take a while or never to
// answer) and the disk's free room stood in for (BRIDGE_TEST_DISK_FREE).
//   It goes with its meeting: deleted, merged into another, or deleted while its sound is being made,
//   nothing of the meeting's sound stays in Bridge AI's cache.
//   Time: a converter that never answers is stopped at its limit and the asker told why, and asked
//   again it's made; ffmpeg is told how long the sound is (-t), so it never makes more.
//   One at a time: four meetings asked for at once are made one after another, each answered.
//   Room: with too little room on the disk (a gigabyte is kept for recordings) it isn't made, and
//   says so; with room, it is.
//   Its name: a title with a right-to-left mark or hidden characters downloads under a name without
//   them, and one with a slash keeps no folder.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, rawFetch } from '../lib/harness.mjs'

const { ok, done } = checks('meet-sound')
const RATE = 16000
const wav = (s) => { const n = Math.round(s * RATE); const w = Buffer.alloc(44 + n * 2); w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(RATE, 24); w.writeUInt32LE(RATE * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(n * 2, 40); return w }
// ffmpeg stood in for: its mode in ff.mode beside it ('ok': a small M4A at its last argument; 'slow':
// the same after 3 s; 'hang': never, until it gives up after 60 s), each start and end a line of
// ff.log.
const FFMPEG = `const fs = require('node:fs'); const path = require('node:path')
const log = (o) => fs.appendFileSync(path.join(__dirname, 'ff.log'), JSON.stringify({ pid: process.pid, at: Date.now(), ...o }) + '\\n')
const mode = (() => { try { return fs.readFileSync(path.join(__dirname, 'ff.mode'), 'utf8').trim() } catch { return 'ok' } })()
const args = process.argv.slice(2)
log({ start: true, mode, args })
const make = () => { fs.writeFileSync(args[args.length - 1], Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypM4A '), Buffer.alloc(4000)])); log({ end: true }); process.exit(0) }
if (mode === 'hang') setTimeout(() => { log({ gaveUp: true }); process.exit(1) }, 60000)
else setTimeout(make, mode === 'slow' ? 3000 : 300)
`

let kit = null
try {
  let bin = null
  kit = await startKit('meet-sound', {
    window: true, // (a meeting is deleted from the app's own window: server/index.js deletePerson)
    env: ({ bin: b }) => {
      bin = b
      fs.writeFileSync(path.join(b, 'ffmpeg-standin.cjs'), FFMPEG)
      fs.writeFileSync(path.join(b, 'ffmpeg-standin'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(b, 'ffmpeg-standin.cjs')}" "$@"\n`, { mode: 0o755 })
      fs.writeFileSync(path.join(b, 'disk-free'), String(100 * 1024 ** 3))
      return { BRIDGE_FFMPEG: path.join(b, 'ffmpeg-standin'), BRIDGE_TEST_DISK_FREE: path.join(b, 'disk-free'), BRIDGE_TEST_SOUND_MS: '4000' }
    },
  })
  const api = kit.api
  await api('/setup', { name: 'Tester' })
  const mode = (m) => fs.writeFileSync(path.join(bin, 'ff.mode'), m)
  const runs = () => { try { return fs.readFileSync(path.join(bin, 'ff.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  const meeting = async (title, seconds = 3) => {
    const m = await api('/meetings', { title, call: false })
    await api(`/meetings/${m.id}/stop`, {})
    const dir = path.join(kit.data, 'meetings', m.id)
    fs.writeFileSync(path.join(dir, 'audio-you.wav'), wav(seconds))
    fs.writeFileSync(path.join(dir, 'audio-them.wav'), wav(seconds))
    return m
  }
  const sound = async (id) => {
    const r = await rawFetch(`${kit.url}/api/meetings/${encodeURIComponent(id)}/sound/file`, { headers: { authorization: `Bearer ${kit.key}` } })
    const body = Buffer.from(await r.arrayBuffer())
    let json = null
    try { json = JSON.parse(body.toString('utf8')) } catch { /* the sound */ }
    return { status: r.status, name: r.headers.get('content-disposition') || '', json, size: body.length }
  }
  const cacheDir = path.join(kit.data, 'cache', 'meetsound')
  const cachedOf = (id) => (fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir).filter((f) => f.startsWith(`${id}.`)) : [])
  mode('ok')

  // ---------- It goes with its meeting ----------
  const A = await meeting('Deleted later')
  const a = await sound(A.id)
  ok(a.status === 200 && cachedOf(A.id).some((f) => f.endsWith('.m4a')), 'a meeting\'s sound is made into the cache', { a, cached: cachedOf(A.id) })
  await kit.app(`/meetings/${A.id}`, null, 'DELETE')
  ok(!cachedOf(A.id).length, 'the meeting deleted: nothing of its sound stays in the cache', cachedOf(A.id))

  const B = await meeting('Earlier part')
  await sleep(20)
  const C = await meeting('Later part')
  const c = await sound(C.id)
  ok(c.status === 200 && cachedOf(C.id).length > 0, 'the later part\'s sound made')
  const merged = await api(`/meetings/${B.id}/merge`, { id: C.id }).then(() => true, (e) => e.message)
  ok(merged === true && !fs.existsSync(path.join(kit.data, 'meetings', C.id)) && !cachedOf(C.id).length, 'merged into the earlier one: nothing of the later one\'s sound stays in the cache', { merged, cached: cachedOf(C.id) })

  const D = await meeting('Deleted while made')
  mode('slow')
  const before = runs().length
  const asked = sound(D.id)
  ok(!!(await until(() => runs().slice(before).some((x) => x.start), 10000, 50)), 'its sound is being made')
  await kit.app(`/meetings/${D.id}`, null, 'DELETE')
  const d = await asked
  await sleep(200)
  ok(!cachedOf(D.id).length, 'deleted while its sound was being made: nothing of it is kept once it\'s made', { d: d.status, cached: cachedOf(D.id) })

  // ---------- Time ----------
  mode('hang')
  const E = await meeting('Hangs', 5)
  const t0 = Date.now()
  const hung = await Promise.race([sound(E.id), sleep(15000).then(() => null)])
  const hungRun = runs().filter((x) => x.start && x.mode === 'hang').at(-1)
  ok(hung?.status === 500 && /took longer than/.test(hung.json?.error || '') && Date.now() - t0 < 12000, 'a converter that never answers is stopped at its limit, and the asker is told why', { hung, ms: Date.now() - t0 })
  let alive = true
  try { process.kill(hungRun?.pid, 0) } catch { alive = false }
  ok(!!hungRun && !alive, 'and that converter has been stopped', hungRun?.pid)
  mode('ok')
  const e2 = await Promise.race([sound(E.id), sleep(10000).then(() => null)])
  ok(e2?.status === 200 && e2.size > 0, 'asked again, it\'s made', e2)
  const okRun = runs().filter((x) => x.start && x.mode === 'ok').at(-1)
  const t = okRun?.args.indexOf('-t')
  ok(t > 0 && Number(okRun.args[t + 1]) >= 5 && Number(okRun.args[t + 1]) <= 7, 'ffmpeg is told how long the sound is (-t), so it never makes more', okRun?.args)

  // ---------- One at a time ----------
  const many = []
  for (let i = 0; i < 4; i++) many.push(await meeting(`Many ${i}`))
  const from = runs().length
  const all = await Promise.all(many.map((m) => sound(m.id)))
  let most = 0
  let now = 0
  for (const x of runs().slice(from).filter((y) => y.start || y.end)) { now += x.start ? 1 : -1; most = Math.max(most, now) }
  ok(all.every((x) => x.status === 200) && most === 1, 'four meetings asked for at once: made one after another, each answered', { statuses: all.map((x) => x.status), most })

  // ---------- Room ----------
  fs.writeFileSync(path.join(bin, 'disk-free'), String(600 * 1024 ** 2))
  const F = await meeting('No room')
  const startsBefore = runs().filter((x) => x.start).length
  const f = await sound(F.id)
  ok(f.status === 507 && f.json?.code === 'room' && /^There isn't room on this computer to make it one file: 600 MB free\./.test(f.json?.error || '') && !cachedOf(F.id).length && runs().filter((x) => x.start).length === startsBefore,
    'too little room on the disk: it isn\'t made, and says how much is free', f)
  fs.writeFileSync(path.join(bin, 'disk-free'), String(100 * 1024 ** 3))
  ok((await sound(F.id)).status === 200, 'with room, it is')

  // ---------- Its name ----------
  const G = await meeting('invoice‮fdp.exe')
  const g = await sound(G.id)
  ok(g.status === 200 && !/%E2%80%AE|‮/i.test(g.name) && /filename="?invoicefdp\.exe\.m4a"?$/.test(g.name), 'a title with a right-to-left mark downloads under a name without it', g.name)
  const H = await meeting('Q1/Q2 ​review⁦')
  const h = await sound(H.id)
  ok(h.status === 200 && /filename="Q1-Q2 review\.m4a"/.test(h.name) && !/%E2%80%8B|%E2%81%A6/i.test(h.name), 'and one with a slash and hidden characters keeps no folder and none of them', h.name)
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  if (kit) console.log(kit.log().slice(-2000))
} finally {
  kit?.stop()
  await sleep(100)
}
process.exit(done().fail ? 1 : 0)
