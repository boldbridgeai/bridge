// What the server's log says of a meeting: its id, never its title. The log's last lines go with a
// crash report (server/crashes.js, sent by itself unless that's turned off), and a meeting's title
// can be anything (a client's name, a deal, a diagnosis). With no browser, a stand-in speech service
// (stand-ins/model.mjs), the disk (stand-ins/disk.mjs) and the clock (stand-ins/clock.mjs), meetings
// with a title of their own go through each thing the log says of one:
//   killed while a page still records, and carried on by its next piece;
//   killed, and not carried on (no room to record by then);
//   the computer going to sleep, waking, and a gap in time noticed without the app;
//   the disk full as it records: stopped, with no room left to say so in meeting.json.
// Each is in the log by the meeting's id, and no title is anywhere in it.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { startKit, startModel, checks, until, sleep, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-log')
const RATE = 16000
const MB = 1024 ** 2
// (Words no line of Bridge AI's own has: any of them in the log came from a title.)
const TITLE = 'Quokka Zephyr'
const model = await startModel('meeting-log')
let diskFile = null
let clockFile = null
const kit = await startKit('meeting-log', {
  env: ({ data }) => {
    diskFile = path.join(path.dirname(data), 'disk-free')
    clockFile = path.join(path.dirname(data), 'clock-ahead')
    fs.writeFileSync(clockFile, '0')
    const imports = ['clock.mjs', 'disk.mjs'].map((f) => `--import=${pathToFileURL(path.join(TEST, 'stand-ins', f)).href}`).join(' ')
    return { BRIDGE_TEST_DISK: diskFile, BRIDGE_TEST_DISK_ROOTS: data, BRIDGE_DISK_CHECK_MS: '400', BRIDGE_SLEEP_CHECK_MS: '300', BRIDGE_TEST_CLOCK_FILE: clockFile, NODE_OPTIONS: imports }
  },
})
// Bytes free on the data folder's disk (0: full, every write there fails), or the disk as it is;
// once the stand-in has looked again (every tenth of a second at most).
const setFree = async (n) => { if (n == null) fs.rmSync(diskFile, { force: true }); else fs.writeFileSync(diskFile, String(n)); await sleep(250) }
const api = kit.api
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const meeting = (id) => api(`/meetings/${id}`)
const pcm = (seconds, say) => {
  const b = Buffer.alloc(Math.round(seconds * RATE) * 2)
  if (say) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 8000), i * 2)
  return b
}
let seq = 0
// As the page sends it: a second at a time, each numbered. What the server said back, last.
const send = async (id, buf) => {
  let last = null
  for (let o = 0; o < buf.length; o += RATE * 2) last = await fetch(`${kit.url}/api/meetings/${id}/audio?src=you&seq=${seq++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf.subarray(o, o + RATE * 2) }).then((r) => r.json())
  return last
}
const heard = () => Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)])
// The log's lines that name this meeting by its id.
const linesOf = (id) => kit.log().split('\n').filter((l) => l.includes(`Meeting ${id}`))

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, autoSave: false } }, 'PATCH')

  await part('killed while a page still records: carried on', async () => {
    const A = await api('/meetings', { title: `${TITLE} pricing`, call: false })
    await send(A.id, heard())
    await until(async () => (await meeting(A.id)).transcript.length >= 1, 15000)
    await kit.crash()
    await send(A.id, heard())
    ok(!!(await meeting(A.id)).carriedOn, 'killed, then carried on by the page\'s next piece')
    ok(linesOf(A.id).some((l) => /was cut short when Bridge AI's server stopped; the page recording it carried it on/.test(l)), 'the log says so by the meeting\'s id', linesOf(A.id))
    await api(`/meetings/${A.id}/stop`, {})
  })

  await part('killed, and not carried on', async () => {
    const B = await api('/meetings', { title: `${TITLE} board`, call: false })
    await send(B.id, heard())
    await until(async () => (await meeting(B.id)).transcript.length >= 1, 15000)
    // (No room to record by the time it starts again.)
    await kit.crash(() => setFree(100 * MB))
    await send(B.id, heard())
    ok(!(await meeting(B.id)).carriedOn, 'with no room to record, the page\'s next piece doesn\'t carry it on')
    ok(linesOf(B.id).some((l) => /couldn't carry on by itself \(status 507/.test(l)), 'the log says so by the meeting\'s id, with the codes of why', linesOf(B.id))
    await setFree(null)
  })

  await part('sleep, waking, and a gap in time', async () => {
    const C = await api('/meetings', { title: `${TITLE} standup`, call: false })
    await send(C.id, heard())
    await api('/meetings/power', { state: 'sleep' })
    ok((await meeting(C.id)).status === 'paused', 'the computer going to sleep: paused')
    await api('/meetings/power', { state: 'wake' })
    ok((await meeting(C.id)).status === 'recording', 'waking: recording again')
    fs.writeFileSync(clockFile, String(5 * 60e3))
    ok(!!(await until(async () => (await meeting(C.id)).slept?.by === 'gap', 8000, 200)), 'a gap in time, noticed without the app')
    const lines = linesOf(C.id)
    ok(lines.some((l) => / paused: the computer is going to sleep\.$/.test(l)) && lines.some((l) => /: the computer woke; recording again\.$/.test(l)) && lines.some((l) => /: nothing was heard of this computer from .+ \(asleep\); it carried on as it woke\.$/.test(l)), 'each in the log by the meeting\'s id', lines)
    await api(`/meetings/${C.id}/stop`, {})
  })

  await part('the disk full as it records', async () => {
    const D = await api('/meetings', { title: `${TITLE} offsite`, call: false })
    await send(D.id, heard())
    await setFree(0)
    ok(!!(await until(() => linesOf(D.id).some((l) => /stopped with no room left to say so in meeting\.json; its sound is kept\.$/.test(l)), 10000, 200)), 'stopped with no room left to say so in meeting.json: in the log by the meeting\'s id', linesOf(D.id))
    await setFree(null)
  })

  const log = kit.log()
  const named = log.split('\n').filter((l) => /quokka|zephyr/i.test(l))
  ok(log.length > 0 && !named.length, 'no meeting\'s title is anywhere in the server\'s log', named)
} finally {
  fs.rmSync(diskFile, { force: true })
  kit.stop()
  model.stop()
}
process.exitCode = done().fail ? 1 : 0
