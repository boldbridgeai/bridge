// A meeting never lost (server/meetings.js: A meeting never lost), to a crash, sleep or a full disk,
// with a stand-in speech service and model (stand-ins/model.mjs), in the browser named by
// BRIDGE_TEST_BROWSER.
//   Written as it records: the sound on disk as it comes (a WAV here, with no ffmpeg on the kit's
//   PATH; and as Opus, each page flushed, in a kit of its own where this computer has ffmpeg),
//   whatever happens next.
//   A crash: Bridge AI killed mid-meeting (SIGKILL to the kit's own server, nothing else), what was
//   being said still unheard: opened again, the meeting is stopped where it had got to, its WAV's
//   header made right, cut short and said; Recover transcribes what was recorded after its last line
//   (only that), then writes its notes; once, and only for a meeting cut short. Killed while a page
//   still records (the app starts its server again): the page's next piece carries the meeting on in
//   a new part, nothing lost.
//   Sleep: the desktop app (desktop/meetpower.js, with Electron's powerMonitor and powerSaveBlocker
//   stood in for) keeps the computer awake while one records and says so; as it sleeps, the
//   recording pauses (what's sent meanwhile isn't recorded), and carries on as it wakes; after a long
//   sleep it stays paused; a word that arrives late is placed when it happened. Without the app, a
//   gap in time (the server's clock moved on: stand-ins/clock.mjs) is noticed and said.
//   A full disk (a stand-in for the room left: BRIDGE_TEST_DISK_FREE): under a gigabyte it's said; under
//   250 MB the recording stops by itself, keeping everything, and says so; none starts, nor resumes.
//   The page: the cut-short notice at the top (A meeting was cut short, Recover first) and Recover
//   from it, the meeting's page while it recovers and after; a meeting recording elsewhere with the
//   disk nearly full and after a sleep; the recording bar kept awake and warning of the disk
//   (Chromium's fake mic); stopped by a full disk; and on a 390 px phone, dark, each a whole target.
import fs from 'node:fs'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { startKit, startModel, checks, until, sleep, browser, page, shot, phoneFaults, noServiceWorker, ROOT, TEST, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meeting-safe')
const RATE = 16000
const GB = 1024 ** 3
const MB = 1024 ** 2
const model = await startModel('meeting-safe')
let freeFile = null
let clockFile = null
const kit = await startKit('meeting-safe', {
  env: ({ data }) => {
    freeFile = path.join(path.dirname(data), 'disk-free')
    clockFile = path.join(path.dirname(data), 'clock-ahead')
    fs.writeFileSync(freeFile, String(50 * GB))
    fs.writeFileSync(clockFile, '0')
    return { BRIDGE_TEST_DISK_FREE: freeFile, BRIDGE_DISK_CHECK_MS: '400', BRIDGE_SLEEP_CHECK_MS: '300', BRIDGE_TEST_CLOCK_FILE: clockFile, NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'clock.mjs')).href}` }
  },
})
const setFree = (n) => fs.writeFileSync(freeFile, String(n))
const api = kit.api
const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const dirOf = (id) => path.join(kit.data, 'meetings', id)
// Seconds of sound: a tone where say is true (loud enough to count as speech), else silence.
const pcm = (seconds, say) => {
  const b = Buffer.alloc(Math.round(seconds * RATE) * 2)
  if (say) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 8000), i * 2)
  return b
}
let seq = 0
// As the page sends it: a second at a time, each numbered. What the server said back, last.
const send = async (id, buf, src = 'you') => {
  let last = null
  for (let o = 0; o < buf.length; o += RATE * 2) last = await fetch(`${kit.url}/api/meetings/${id}/audio?src=${src}&seq=${seq++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf.subarray(o, o + RATE * 2) }).then((r) => r.json())
  return last
}
const meeting = (id) => api(`/meetings/${id}`)
const settled = (id, test = () => true, ms = 30000) => until(async () => { const x = await meeting(id); return x.status === 'done' && test(x) ? x : null }, ms, 200)
const wavOf = (id, part = '') => path.join(dirOf(id), `audio-you${part}.wav`)
const header = (f) => { const b = fs.readFileSync(f); return { size: b.length, riff: b.readUInt32LE(4), data: b.readUInt32LE(40) } }

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: true, cleanup: false, autoSave: false } }, 'PATCH')

  // ---------- A crash ----------
  let CUT = null
  await part('a crash, and Recover', async () => {
    const A = await api('/meetings', { title: 'Pricing call', call: false })
    await send(A.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    ok(!!(await until(async () => (await meeting(A.id)).transcript.length >= 1, 15000)), 'a meeting records, its first line heard')
    // Still being said as it's killed: in the recording, never heard.
    await send(A.id, pcm(2, true))
    const live = fs.statSync(wavOf(A.id)).size
    ok(live >= 44 + 6 * RATE * 2, 'its sound is on disk as it records, not only once it stops', live)
    await kit.crash()
    let x = await meeting(A.id)
    const h = header(wavOf(A.id))
    ok(x.status === 'done' && !!x.interrupted?.at && !x.interrupted.seen && x.transcript.length === 1 && x.seconds >= 6, 'killed mid-meeting: opened again, it\'s stopped where it had got to, with its one line, and said to be cut short', x && { status: x.status, interrupted: x.interrupted, lines: x.transcript.length, seconds: x.seconds })
    ok(h.data === h.size - 44 && h.riff === h.size - 8 && h.size >= 44 + 6 * RATE * 2, 'all of its sound is kept, its WAV header made right for it', h)
    ok(!!(await api('/meetings')).meetings.find((m) => m.id === A.id)?.interrupted, 'the list says so, for the notice')
    const r = await api(`/meetings/${A.id}/recover`, {})
    ok(r.status === 'transcribing' && !!r.interrupted.recovering && r.interrupted.seen, 'Recover: what was recorded after its last line is transcribed', r && { status: r.status, interrupted: r.interrupted })
    x = await settled(A.id, (m) => m.interrupted?.recovered && m.summary && !m.summarizing)
    ok(!!x && x.transcript.length === 2 && x.transcript[1].t0 >= x.transcript[0].t1 && x.interrupted.recovered.lines === 1, 'only what was after its last line: one more line, after the first', x && { lines: x.transcript.map((l) => [l.t0, l.t1, l.text]), recovered: x.interrupted.recovered })
    ok(!!x?.summary, 'then its notes are written, as when a meeting is stopped', x?.summary)
    const again = await err(`/meetings/${A.id}/recover`, {})
    ok(!!again && /recovered already/.test(again.message), 'Recover again: it was recovered already', again?.message)
    const B = await api('/meetings', { title: 'Not cut', call: false })
    await api(`/meetings/${B.id}/stop`, {})
    const nope = await err(`/meetings/${B.id}/recover`, {})
    ok(!!nope && /wasn't cut short/.test(nope.message), 'a meeting that wasn\'t cut short has nothing to recover', nope?.message)
    CUT = A.id
  })

  await part('killed while a page still records', async () => {
    const C = await api('/meetings', { title: 'Design review', call: false })
    await send(C.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    await until(async () => (await meeting(C.id)).transcript.length >= 1, 15000)
    await kit.crash()
    ok(!!(await meeting(C.id)).interrupted, 'cut short as the server started again')
    // The page, still recording, sends what it kept and goes on.
    const said = await send(C.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    let x = await meeting(C.id)
    ok(said?.status === 'recording' && x.status === 'recording' && !x.interrupted && !!x.carriedOn?.cut, 'its next piece carries the meeting on, rather than the rest being lost', { said, status: x.status, carriedOn: x.carriedOn })
    ok(fs.existsSync(wavOf(C.id, '-2')) && x.audioFrom?.['audio-you-2'] >= 4, 'in a new part of its sound, from where it had got to', x.audioFrom)
    await api(`/meetings/${C.id}/stop`, {})
    x = await settled(C.id, (m) => m.transcript.length >= 2)
    ok(!!x && x.transcript[1].t0 >= x.transcript[0].t1 && (await api('/meetings')).meetings.filter((m) => m.title === 'Design review').length === 1, 'one meeting, its lines in order', x && x.transcript.map((l) => [l.t0, l.text]))
  })

  // Its sound made whole only where it's a WAV this app wrote, in a file of its own: a link put where
  // its sound was isn't written through (nor a recording left as samples read through one), and a
  // file that isn't such a WAV is left as it is.
  await part('a link where its sound was', async () => {
    if (IS_WIN) { skip('a link where its sound was', 'links need more than a test has on Windows'); return }
    const L = await api('/meetings', { title: 'Linked', call: false })
    await send(L.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    const outside = path.join(kit.dir, 'outside.bin')
    const theirs = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(24), Buffer.from('data'), Buffer.alloc(4), Buffer.alloc(1000, 7)])
    const notWav = Buffer.alloc(100, 1)
    await kit.crash(() => {
      fs.writeFileSync(outside, theirs)
      fs.rmSync(wavOf(L.id))
      fs.symlinkSync(outside, wavOf(L.id))
      fs.symlinkSync(outside, path.join(dirOf(L.id), 'audio-them.pcm'))
      fs.writeFileSync(wavOf(L.id, '-2'), notWav)
    })
    const x = await meeting(L.id)
    ok(!!x.interrupted && fs.readFileSync(outside).equals(theirs) && !fs.existsSync(path.join(dirOf(L.id), 'audio-them.wav')) && fs.readFileSync(wavOf(L.id, '-2')).equals(notWav), 'nothing written through a link, nothing made from one, and a file that isn\'t its WAV left as it was', { outside: fs.readFileSync(outside).subarray(0, 12).toString('latin1') })
    await api(`/meetings/${L.id}/interrupted`, {}) // (its notice read, so the page's below is another's)
  })

  // ---------- Opus, with ffmpeg ----------
  // (Where this computer has ffmpeg: a kit of its own with it on its PATH, so its meetings record as
  // Opus, each page flushed as it's made; killed, the file has what was said, and Recover reads it.)
  await part('a crash with ffmpeg (Opus)', async () => {
    const FF = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find((f) => fs.existsSync(f))
    if (!FF) { skip('a crash while it records as Opus, and Recover reading it', 'no ffmpeg on this computer'); return }
    const k2 = await startKit('meeting-safe-opus', { env: ({ bin }) => { fs.symlinkSync(FF, path.join(bin, 'ffmpeg')); return {} } })
    try {
      await k2.api('/setup', { name: 'Tester' })
      await k2.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
      await k2.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, autoSave: false } }, 'PATCH')
      const O = await k2.api('/meetings', { title: 'Opus call', call: false })
      const put = async (buf) => { for (let o = 0; o < buf.length; o += RATE * 2) await fetch(`${k2.url}/api/meetings/${O.id}/audio?src=you&seq=${seq++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf.subarray(o, o + RATE * 2) }) }
      await put(Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
      await until(async () => (await k2.api(`/meetings/${O.id}`)).transcript.length >= 1, 15000)
      await put(pcm(3, true))
      const ogg = path.join(k2.data, 'meetings', O.id, 'audio-you.ogg')
      const grown = await until(() => (fs.existsSync(ogg) && fs.statSync(ogg).size > 2000 ? fs.statSync(ogg).size : null), 5000, 100)
      ok(!!grown, 'recording as Opus, its pages are on disk as they\'re made', grown)
      await k2.crash()
      const x = await k2.api(`/meetings/${O.id}`)
      ok(x.interrupted && x.transcript.length === 1 && fs.statSync(ogg).size >= grown, 'killed: cut short, with all of its Opus kept', { size: fs.statSync(ogg).size, lines: x.transcript.length })
      await k2.api(`/meetings/${O.id}/recover`, {})
      const y = await until(async () => { const m = await k2.api(`/meetings/${O.id}`); return m.status === 'done' && m.interrupted?.recovered ? m : null }, 30000, 200)
      ok(!!y && y.transcript.length === 2 && y.interrupted.recovered.lines === 1, 'Recover reads the Opus file kept, and hears what was after its last line', y && y.transcript.map((l) => [l.t0, l.text]))
    } finally { k2.stop() }
  })

  // ---------- Sleep ----------
  await part('sleep, with the desktop app', async () => {
    const S = await api('/meetings', { title: 'Standup', call: false })
    // The desktop app, Electron's power monitor and blocker stood in for.
    const pm = new EventEmitter()
    const started = []
    const blocking = new Set()
    let n = 0
    const blocker = { start: (type) => { started.push(type); blocking.add(++n); return n }, stop: (id) => blocking.delete(id), isStarted: (id) => blocking.has(id) }
    const desk = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'meetpower.js')).create({ powerMonitor: pm, powerSaveBlocker: blocker, fetch, URL_BASE: kit.url })
    desk.recording(true)
    ok(started.join() === 'prevent-app-suspension' && blocking.size === 1, 'while a meeting records, the app keeps the computer from sleeping by itself', started)
    ok(!!(await until(async () => (await meeting(S.id)).keptAwake, 5000, 100)) && (await api('/calls')).recording?.keptAwake === true, 'and says so, on the meeting and to the floating card')
    await send(S.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    pm.emit('suspend')
    let x = await until(async () => { const m = await meeting(S.id); return m.status === 'paused' && m.slept ? m : null }, 5000, 100)
    ok(!!x && !!x.slept.from && !x.slept.to, 'the computer going to sleep: the recording pauses', x?.slept)
    const size = fs.statSync(wavOf(S.id)).size
    const asleep = await send(S.id, pcm(2, true))
    ok(asleep?.status === 'paused' && fs.statSync(wavOf(S.id)).size === size, 'what comes meanwhile isn\'t recorded', asleep)
    pm.emit('resume')
    x = await until(async () => { const m = await meeting(S.id); return m.status === 'recording' && m.slept?.to ? m : null }, 5000, 100)
    ok(!!x && x.slept.resumed === true && x.sleeps.length === 1 && Date.parse(x.slept.to) >= Date.parse(x.slept.from), 'as it wakes, it carries on by itself, and says when it slept', x && { slept: x.slept, sleeps: x.sleeps })
    // A long sleep (the lid closed overnight): it stays paused, for Resume or Stop.
    await api('/meetings/power', { state: 'sleep', at: Date.now() - 3 * 3600e3 })
    await api('/meetings/power', { state: 'wake', at: Date.now() })
    x = await meeting(S.id)
    ok(x.status === 'paused' && x.slept.resumed === false && x.sleeps.length === 2 && Date.now() - Date.parse(x.slept.from) > 2.9 * 3600e3, 'after a long sleep it stays paused, from when it went to sleep (a word that came late is placed when it happened)', x && { status: x.status, slept: x.slept })
    await api(`/meetings/${S.id}/resume`, {})
    ok((await meeting(S.id)).status === 'recording', 'Resume carries on')
    desk.recording(false)
    ok(blocking.size === 0 && !!(await until(async () => (await api('/meetings/power', {})).awake === false, 5000, 100)), 'once nothing records, the computer may sleep again', [...blocking])
    desk.stop()
    // Without the app: a gap in time the server notices (its clock moved on five minutes).
    fs.writeFileSync(clockFile, String(5 * 60e3))
    x = await until(async () => { const m = await meeting(S.id); return m.slept?.by === 'gap' ? m : null }, 8000, 200)
    ok(!!x && x.slept.resumed === true && x.status === 'recording' && Date.parse(x.slept.to) - Date.parse(x.slept.from) >= 4.5 * 60e3 && x.sleeps.length === 3, 'without the app, a gap in time is noticed and said: asleep since the look before, carried on as it woke', x?.slept)
    await api(`/meetings/${S.id}/stop`, {})
    x = await settled(S.id)
    ok(!!x && x.sleeps.length === 3 && !x.keptAwake, 'kept on the meeting once it ends', x?.sleeps)
  })

  // ---------- A full disk ----------
  let FULL = null
  await part('a disk filling up', async () => {
    const D = await api('/meetings', { title: 'Board meeting', call: false })
    ok(!D.disk && !D.diskStop, 'room enough: nothing said', D.disk)
    await send(D.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    setFree(800 * MB)
    let x = await until(async () => { const m = await meeting(D.id); return m.disk?.low ? m : null }, 8000, 200)
    ok(!!x && x.disk.free === 800 * MB && x.status === 'recording', 'under a gigabyte left: said, still recording', x?.disk)
    ok((await api('/calls')).recording?.disk?.low === true, 'to the floating card too')
    await until(async () => (await meeting(D.id)).transcript.length >= 1, 15000)
    setFree(100 * MB)
    x = await until(async () => { const m = await meeting(D.id); return m.status !== 'recording' && m.diskStop ? m : null }, 8000, 200)
    ok(!!x && x.diskStop.free === 100 * MB && !!x.diskStop.at, 'under 250 MB: it stops by itself, and says so', x && { status: x.status, diskStop: x.diskStop })
    x = await settled(D.id)
    ok(!!x && x.transcript.length >= 1 && header(wavOf(D.id)).data === header(wavOf(D.id)).size - 44 && header(wavOf(D.id)).size >= 44 + 4 * RATE * 2, 'everything recorded until then is kept: its sound, whole, and its lines', x && { lines: x.transcript.length, wav: header(wavOf(D.id)) })
    const no = await err('/meetings', { title: 'Another', call: false })
    ok(!!no && no.status >= 400 && /no room left on this computer's disk to record: 100 MB free/.test(no.message) && !(await api('/meetings')).meetings.some((m) => m.title === 'Another'), 'no room: a recording doesn\'t start, saying how little is left', no?.message)
    const re = await err(`/meetings/${D.id}/reopen`, {})
    ok(!!re && /no room left/.test(re.message), 'nor does one resume', re?.message)
    FULL = D.id
    setFree(50 * GB)
  })

  // ---------- The page ----------
  const { b, which } = await browser()
  const tag = which === 'webkit' ? 'webkit-' : ''
  const open = (look = {}) => page(b, kit.url, { ...look, before: noServiceWorker })
  const openIt = async (p, id) => { await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
  await part('the page', async () => {
    // A meeting cut short: the notice at the top, Recover first.
    const E = await api('/meetings', { title: 'Customer call', call: false })
    await send(E.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    await until(async () => (await meeting(E.id)).transcript.length >= 1, 15000)
    await send(E.id, pcm(2, true))
    await kit.crash()
    const { p } = await open({ width: 1280 })
    const notice = p.locator('.call-prompt.mt-stopped')
    ok(!!(await until(() => notice.isVisible().catch(() => false), 10000)) && /^A meeting was cut short: Customer call$/.test(await notice.locator('b').innerText()) && (await notice.locator('button').first().innerText()).trim() === 'Recover', 'opened again: "A meeting was cut short", Recover first', await notice.innerText().catch(() => ''))
    await shot(p, `${tag}safe-cut-short`)
    await notice.locator('button', { hasText: 'Recover' }).click()
    ok(!!(await until(async () => (await p.locator('.mt-view input.mt-title').first().inputValue().catch(() => '')) === 'Customer call', 10000)), 'Recover opens the meeting', await p.locator('.mt-view input.mt-title').first().inputValue().catch(() => ''))
    const line = p.locator('.mt-interrupted').first()
    ok(!!(await until(async () => /Recovered: 1 more line from what was recorded/.test(await line.innerText().catch(() => '')), 30000, 300)), 'its page says how it went: recovered, one more line', await line.innerText().catch(() => ''))
    ok((await notice.count()) === 0 && (await meeting(E.id)).interrupted.seen === true, 'and the notice is put away, on every device')
    await shot(p, `${tag}safe-recovered`)
    // Stopped by a full disk: its page says so.
    await openIt(p, FULL)
    ok(/Recording stopped at .+: the disk was nearly full \(100 MB left\)\. Everything recorded until then is kept\./.test(await p.locator('.mt-diskstop').innerText().catch(() => '')), 'a meeting the disk stopped says so', await p.locator('.mt-diskstop').innerText().catch(() => ''))
    // Recording elsewhere (the computer, seen from here): the disk nearly full, and its last sleep.
    const F = await api('/meetings', { title: 'All hands', call: false })
    await send(F.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    await api('/meetings/power', { state: 'sleep', at: Date.now() - 4 * 60e3 })
    await api('/meetings/power', { state: 'wake', at: Date.now() })
    setFree(700 * MB)
    await until(async () => (await meeting(F.id)).disk?.low, 8000, 200)
    await openIt(p, F.id)
    const els = p.locator('.mt-elsewhere')
    ok(!!(await until(async () => /The disk is nearly full: 700 MB left/.test(await els.innerText().catch(() => '')) && /Paused while the computer slept, from .+ to .+\. Recording carried on when it woke\./.test(await els.innerText().catch(() => '')), 8000, 200)), 'a meeting recording elsewhere says the disk is nearly full, and when the computer slept', await els.innerText().catch(() => ''))
    await shot(p, `${tag}safe-elsewhere`)
    // The phone: the same, and the notice for a meeting cut short.
    const G = await api('/meetings', { title: 'Phone sync', call: false })
    await send(G.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    await api(`/meetings/${F.id}/stop`, {})
    setFree(50 * GB)
    await kit.crash()
    const { p: ph } = await open({ phone: true, mode: 'dark' })
    const pn = ph.locator('.call-prompt.mt-stopped')
    ok(!!(await until(() => pn.isVisible().catch(() => false), 12000)) && (await pn.locator('button', { hasText: 'Recover' }).count()) === 1, 'on a phone: a meeting cut short, with Recover', await pn.innerText().catch(() => ''))
    const f1 = await phoneFaults(ph, '.call-prompt.mt-stopped')
    ok(!Object.keys(f1).length, 'the notice fits the phone, each of its buttons a whole 40 px target nothing covers', f1)
    await shot(ph, `${tag}safe-phone-cut-short`)
    await pn.locator('button', { hasText: 'Recover' }).click()
    await ph.waitForSelector('.mt-view .mt-title', { timeout: 15000 }).catch(() => {})
    ok(!!(await until(async () => /Recover(ing|ed)/.test(await ph.locator('.mt-interrupted').first().innerText().catch(() => '')), 15000, 300)), 'Recover from the phone', await ph.locator('.mt-interrupted').first().innerText().catch(() => ''))
    const f2 = await phoneFaults(ph, '.mt-interrupted')
    ok(!Object.keys(f2).length, 'its page\'s line fits the phone', f2)
    await shot(ph, `${tag}safe-phone-recovered`)
    // Recording elsewhere, seen from the phone: the disk nearly full and the last sleep.
    const H = await api('/meetings', { title: 'Phone watch', call: false })
    await send(H.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
    await api('/meetings/power', { state: 'sleep', at: Date.now() - 2 * 60e3 })
    await api('/meetings/power', { state: 'wake', at: Date.now() })
    setFree(600 * MB)
    await until(async () => (await meeting(H.id)).disk?.low, 8000, 200)
    await openIt(ph, H.id)
    const pe = ph.locator('.mt-elsewhere')
    ok(!!(await until(async () => /nearly full: 600 MB left/.test(await pe.innerText().catch(() => '')) && /Paused while the computer slept/.test(await pe.innerText().catch(() => '')), 8000, 200)), 'on a phone, a meeting recording on the computer says the same', await pe.innerText().catch(() => ''))
    const f3 = await phoneFaults(ph, '.mt-elsewhere')
    ok(!Object.keys(f3).length, 'and fits', f3)
    await shot(ph, `${tag}safe-phone-elsewhere`)
    await api(`/meetings/${H.id}/stop`, {})
    setFree(50 * GB)
    await ph.close()
    // The recording bar, in the window recording it (Chromium's fake mic): kept awake, the disk.
    if (which === 'chromium') {
      await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
      await p.locator('.mt-view .pane-head button', { hasText: 'Start recording' }).click()
      const bar = p.locator('.mt-recbar')
      ok(!!(await until(() => bar.isVisible().catch(() => false), 10000)), 'recording in this window')
      await api('/meetings/power', { awake: true })
      setFree(900 * MB)
      ok(!!(await until(async () => (await bar.locator('.mt-awake').count()) === 1 && /The disk is nearly full: 900 MB left\. If it fills up, the recording stops by itself and keeps everything recorded until then\./.test(await bar.innerText()), 10000, 200)), 'the recording bar says the computer is kept awake, and warns of the disk', await bar.innerText().catch(() => ''))
      ok(/stays awake while it records/.test(await bar.locator('.mt-awake').getAttribute('title')), 'with what that means', await bar.locator('.mt-awake').getAttribute('title'))
      await shot(p, `${tag}safe-recbar`)
      setFree(50 * GB)
      await api('/meetings/power', { awake: false })
      await bar.locator('button', { hasText: 'Stop' }).click()
      await until(async () => !(await bar.isVisible().catch(() => false)), 10000)
    } else skip('the recording bar, in the window recording it', `${which} has no fake mic`)
    await p.close()
  })
  await b.close()
} finally {
  kit.stop()
  model.stop()
}
process.exitCode = done().fail ? 1 : 0
