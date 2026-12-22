// A meeting stopped by a full disk stays stopped (server/meetings.js diskFull, stop, keepUnsaved).
// With no room even for meeting.json (stand-ins/disk.mjs: every write fails as a full disk's does),
// it stops once: two lines in the server's log, said once however long the disk stays full (the
// log's last lines go with a crash report), not stopped again at every look. Meanwhile it's stopped
// wherever it's asked about, saying why, and nothing records. With room again, meeting.json is
// written, said once, and its notes go on as for any meeting stopped. With no browser, a stand-in
// speech service (stand-ins/model.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { startKit, startModel, checks, until, sleep, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-disk-full')
const RATE = 16000
const model = await startModel('meeting-disk-full')
let diskFile = null
const kit = await startKit('meeting-disk-full', {
  env: ({ data }) => {
    diskFile = path.join(path.dirname(data), 'disk-free')
    return { BRIDGE_TEST_DISK: diskFile, BRIDGE_TEST_DISK_ROOTS: data, BRIDGE_DISK_CHECK_MS: '300', NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'disk.mjs')).href}` }
  },
})
const api = kit.api
const meeting = (id) => api(`/meetings/${id}`)
const pcm = (seconds, say) => {
  const b = Buffer.alloc(Math.round(seconds * RATE) * 2)
  if (say) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 8000), i * 2)
  return b
}
let seq = 0
const send = async (id, buf) => {
  for (let o = 0; o < buf.length; o += RATE * 2) await fetch(`${kit.url}/api/meetings/${id}/audio?src=you&seq=${seq++}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: buf.subarray(o, o + RATE * 2) })
}
// The server's log lines saying re (one meeting here).
const said = (re) => kit.log().split('\n').filter((l) => re.test(l))
const onDisk = (id) => { try { return JSON.parse(fs.readFileSync(path.join(kit.data, 'meetings', id, 'meeting.json'), 'utf8')) } catch { return null } }

try {
  await api('/setup', { name: 'Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, autoSave: false } }, 'PATCH')
  const M = await api('/meetings', { title: 'Offsite', call: false })
  await send(M.id, Buffer.concat([pcm(0.5), pcm(2, true), pcm(1.5)]))
  await until(async () => (await meeting(M.id)).transcript.length >= 1, 15000)

  // The disk full: not even meeting.json can be written.
  fs.writeFileSync(diskFile, '0')
  ok(!!(await until(() => said(/stopped: the disk is nearly full/).length, 8000, 100)), 'the disk full: it stops by itself')
  await sleep(3000) // ten looks at the disk and more, with the disk still full
  const stops = said(/stopped: the disk is nearly full/).length
  const unsaid = said(/stopped with no room left to say so in meeting\.json/).length
  ok(stops === 1 && unsaid === 1, 'stopped once, and said once, however long the disk stays full', { stops, unsaid })
  const x = await meeting(M.id)
  ok(x.status !== 'recording' && x.status !== 'paused' && x.diskStop?.free === 0, 'meanwhile it\'s stopped wherever it\'s asked about, saying it was the disk', x && { status: x.status, diskStop: x.diskStop })
  ok(!(await api('/calls')).recording && !(await api('/meetings')).meetings.some((m) => m.id === M.id && ['recording', 'paused'].includes(m.status)), 'and nothing records: not on the floating card, not in the list')
  ok(onDisk(M.id)?.status === 'recording', '(meeting.json, which couldn\'t be written, still says recording)', onDisk(M.id)?.status)

  // Room again.
  fs.rmSync(diskFile, { force: true })
  ok(!!(await until(() => onDisk(M.id)?.status && onDisk(M.id).status !== 'recording', 8000, 100)) && !!onDisk(M.id)?.diskStop, 'room again: meeting.json is written, stopped and saying why', onDisk(M.id) && { status: onDisk(M.id).status, diskStop: onDisk(M.id).diskStop })
  ok(!!(await until(async () => (await meeting(M.id)).status === 'done', 15000, 200)), 'and its notes go on as for any meeting stopped: done', (await meeting(M.id)).status)
  ok(said(/meeting\.json written, now there's room/).length === 1 && said(/stopped: the disk is nearly full|stopped with no room left/).length === 2, 'said once in the log, and it isn\'t stopped again', said(/Meeting |stopped/))
} finally {
  fs.rmSync(diskFile, { force: true })
  kit.stop()
  model.stop()
}
process.exitCode = done().fail ? 1 : 0
