// Export… with everything in it (server/meetexport.js, zipout.js; src/components/meetings/
// exportall.jsx, bulk.jsx, actions.jsx, Meetings.jsx), in the browser named by BRIDGE_TEST_BROWSER,
// with a stand-in model for Meeting notes (stand-ins/model.mjs writes the Smart Summaries), the
// video encoder stood in for (stand-ins/video-encoder.cjs as ffmpeg, so a smaller copy is made with no
// real video), the disk's room too (BRIDGE_TEST_DISK_FREE), and a pause after each part of a zip
// (BRIDGE_TEST_EXPORT_MS) so its progress and Cancel can be looked at. Made-up meetings: a workshop
// over three days ("Design workshop – day 1" to 3), with transcripts, summaries, notes, pictures of
// the screen and pasted, two short clips (test/fixtures/clip.mp4) and a recording's sound; and a
// meeting whose name no Mac or Windows would take as a file's. Nothing is recorded from a real
// screen or microphone, and no real model is asked.
//   The server (Chromium's run only): the plan (each part's size as Word, PDF and Markdown, the zip's
//   name by its topic and dates, the Smart Summaries missing and the model that would write them,
//   about how big smaller); with no model, it says none can be written and the summaries as they are
//   go in. Then a zip, unzipped and checked: 00 Combined summary.docx, a folder a meeting in the order
//   they happened named by its day, Summary, Transcript and Notes (Word files Word reads), the
//   screenshots named by their time and note, the pasted picture, the video stored as it is (the same
//   bytes), no sound unless ticked; the Smart Summaries written first and in it. Names safe on a Mac
//   and Windows, none twice. Markdown (its pictures by where they are in the zip) and PDF. Smaller
//   videos: a copy made by the encoder goes in, the original untouched. The sound when ticked. Cancel
//   mid-way: nothing half-written left, nor the work it made. Not enough room: said, nothing made.
//   Another at once: refused. A folder's: named by the folder, renamed with every meeting in it. For
//   a phone: made into the cache and taken from there. zip64 (zipout.js with ZIP64): read back whole.
//   The app (Chromium and WebKit, light and dark, computer and phone): the bar's Export…, Move to a
//   folder and the series' folder offered; the dialog (zip by default for several, Word, each part
//   with its size, the total changing as they're ticked, Preview of the combined summary, the Smart
//   Summaries said first); Save zip with its progress, then where it went with Show in Finder and
//   Done in Save's place; Cancel; a folder's row under its tab (what it holds, Combined summary,
//   Export…) and the tab's right-click; a meeting's right-click Export… (one document by
//   default); on a phone paired through the relay, the same dialog, the zip made on the computer and
//   handed to the phone's share sheet (Web Share stood in for), and past 100 MB asked first.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import JSZip from 'jszip'
import { startKit, startRelay, startModel, checks, until, sleep, browser, page, shot, phoneFaults, phoneNotes, phoneSaw, browserNotice, noServiceWorker, TEST, ROOT } from '../lib/harness.mjs'
import { chartPng } from '../lib/wordfile.mjs'
import { problems as wordProblems } from '../lib/docxcheck.mjs'

const { ok, done } = checks('meetings-export-zip')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const server = which === 'chromium' // the server's own checks, once (the app's in both browsers)
const DAY = 864e5
const pad = (n) => String(n).padStart(2, '0')
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const RATE = 16000
const wav = (s) => { const n = Math.round(s * RATE); const w = Buffer.alloc(44 + n * 2); w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(RATE, 24); w.writeUInt32LE(RATE * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / RATE) * 6000), 44 + i * 2); return w }
// A zip's parts: name -> { method, size, data }, as JSZip reads them (every CRC checked).
async function unzip(file) {
  const z = await JSZip.loadAsync(fs.readFileSync(file), { checkCRC32: true })
  const out = {}
  for (const [name, f] of Object.entries(z.files)) if (!f.dir) out[name] = { method: f._data?.compression?.magic === '\x08\x00' ? 8 : 0, data: await f.async('nodebuffer') }
  return out
}
// How each part is packed, from the zip's own list (zip.js openZip).
async function methods(file) {
  const { openZip } = await import(path.join(ROOT, 'server', 'zip.js'))
  const z = await openZip(file)
  try { return Object.fromEntries([...z.entries.values()].map((e) => [e.name, e.method])) } finally { await z.close() }
}
const docxText = async (buf) => ((await (await JSZip.loadAsync(buf)).file('word/document.xml')?.async('string')) || '').replace(/<w:tab\/>/g, ' ').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')

const relay = await startRelay('meetings-export-zip')
const model = await startModel('meetings-export-zip')
let kit = null
try {
  kit = await startKit('meetings-export-zip', {
    window: true,
    config: { meetings: { videoKeepFreeGB: 0 } },
    env: ({ bin, data }) => {
      fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
      fs.writeFileSync(path.join(bin, 'encoder'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'video-encoder.cjs')}" "$@"\n`, { mode: 0o755 })
      fs.writeFileSync(path.join(bin, 'disk-free'), String(100e9))
      fs.writeFileSync(path.join(bin, 'encoder.json'), JSON.stringify({ mode: 'ok', seconds: 600, bytes: 3e6, steps: 2, stepMs: 100 }))
      return { BRIDGE_FFMPEG: path.join(bin, 'encoder'), BRIDGE_AVCONVERT: 'none', BRIDGE_AFCONVERT: 'none', BRIDGE_TEST_ENCODER: path.join(bin, 'encoder.json'), BRIDGE_TEST_ENCODER_LOG: path.join(bin, 'encoder.log'), BRIDGE_TEST_DISK_FREE: path.join(bin, 'disk-free'), BRIDGE_TEST_SHRINK_MS: '20000', BRIDGE_TEST_EXPORT_MS: '250', BRIDGE_COMPUTER_NAME: 'Studio' }
    },
  })
  const api = kit.api
  const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
  const notes = path.join(kit.home, 'Meeting notes')
  const cache = path.join(kit.data, 'cache', 'meetexport')
  const dirOf = (id) => path.join(kit.data, 'meetings', id)
  const leftovers = () => [...(fs.existsSync(notes) ? fs.readdirSync(notes).filter((f) => /\.part$|^\.bridge-export/.test(f)) : []), ...(fs.existsSync(cache) ? fs.readdirSync(cache) : [])]
  const zipsIn = () => (fs.existsSync(notes) ? fs.readdirSync(notes).filter((f) => f.endsWith('.zip')) : [])
  await api('/setup', { name: 'Sam Tester' })
  await api('/settings', { meetings: { autoSummary: false, cleanup: false, nameSpeakers: false, folder: notes } }, 'PATCH')

  // ---------- The meetings ----------
  const clip = fs.readFileSync(path.join(TEST, 'fixtures', 'clip.mp4'))
  const made = async (title, daysAgo, { said = [], summary = '', mine = '', pics = [], video = null, sound = false } = {}) => {
    const m = await api('/meetings', { title, call: false, event: { title, attendees: ['Priya Shah', 'Dan Ruiz'] } })
    await api(`/meetings/${m.id}/stop`, {})
    const dir = dirOf(m.id)
    if (said.length) fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${said.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n')}\n`)
    if (summary) fs.writeFileSync(path.join(dir, 'summary.md'), summary)
    if (mine) await api(`/meetings/${m.id}/notes`, { text: mine }, 'PUT')
    for (const [t, note, w, kind = 'screen'] of pics) await fetch(`${kit.url}/api/meetings/${m.id}/captures?${new URLSearchParams({ kind, t: String(t), note })}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: chartPng(w, 500) })
    if (video) {
      fs.writeFileSync(path.join(dir, 'video-1.mp4'), clip)
      const at = new Date(Date.now() - 3600e3).toISOString()
      fs.writeFileSync(path.join(dir, 'videos.json'), JSON.stringify([{ id: '1', file: 'video-1.mp4', type: 'video/mp4', t: 0, at, lastAt: at, endedAt: at, bytes: video.bytes ?? clip.length, seconds: video.seconds ?? 600, seq: 9, state: 'done', why: null, label: 'Slides', sound: 'mic', size: video.size ?? null }]))
    }
    if (sound) fs.writeFileSync(path.join(dir, 'audio-you.wav'), wav(2))
    const at = new Date(Date.now() - daysAgo * DAY)
    at.setHours(10, 0, 0, 0)
    await api(`/meetings/${m.id}`, { startedAt: at.toISOString() }, 'PATCH')
    return { id: m.id, title, at }
  }
  const W1 = await made('Design workshop – day 1', 4, {
    said: [['you', 5, 'Welcome to day one: research and the plan.'], ['them', 9, 'We interviewed twelve customers.'], ['you', 20, 'Next, the journey map.']],
    summary: '## Summary\n- Day one: the research.\n\n## Action items\n- [ ] Priya Shah: share the interview notes\n\n## Decisions\n- Focus on onboarding.\n',
    mine: 'Research first.\n- [0:12] The journey map slide',
    pics: [[12, 'Journey map', 900], [15, '', 700], [16, 'Whiteboard', 400, 'paste']],
    video: { bytes: 41.4e6, seconds: 600 }, sound: true,
  })
  const W2 = await made('Design workshop – day 2', 3, {
    said: [['them', 4, 'Day two: the prototypes.'], ['you', 8, 'Let us test the second one.']],
    summary: '## Summary\n- Day two: the prototypes.\n\n## Decisions\n- Prototype B goes on.\n',
    video: {},
  })
  const W3 = await made('Design workshop – day 3', 2, { said: [['you', 3, 'Day three: what we ship.'], ['them', 7, 'Onboarding, in March.']], summary: '## Summary\n- Day three: the plan for March.\n' })
  const WS = [W1, W2, W3]
  const dates = `${W1.at.getDate()}${W1.at.getMonth() === W3.at.getMonth() ? '' : ` ${MON[W1.at.getMonth()]}${W1.at.getFullYear() === W3.at.getFullYear() ? '' : ` ${W1.at.getFullYear()}`}`}${W1.at.getMonth() === W3.at.getMonth() ? '–' : ' – '}${W3.at.getDate()} ${MON[W3.at.getMonth()]} ${W3.at.getFullYear()}`
  const zipName = `Design workshop (${dates}).zip`
  const folderOf = (w) => `${ymd(w.at)} ${w.title}`
  const job = (body) => api('/meetings/export', body)
  const ended = (id, ms = 90000) => until(async () => { const j = await api(`/meetings/export/${id}`); return j.state !== 'running' && j }, ms, 150)

  if (server) {
    // ---------- The plan ----------
    await part('plan, no model', async () => {
      const pl = await api('/meetings/export/plan', { ids: [W3.id, W1.id, W2.id] })
      ok(pl.name === zipName && pl.topic === 'Design workshop' && pl.meetings.map((m) => m.title).join('|') === WS.map((w) => w.title).join('|') && pl.meetings.map((m) => m.folder).join('|') === WS.map(folderOf).join('|'),
        'the plan: the zip named by the series and its dates, the meetings in the order they happened, each folder by its day', { name: pl.name, want: zipName, folders: pl.meetings.map((m) => m.folder) })
      const m1 = pl.meetings[0]
      ok(m1.summary.docx > 0 && m1.summary.pdf > m1.summary.docx && m1.transcript.docx > 0 && m1.notes?.docx > 0 && !pl.meetings[1].notes && m1.screenshots.n === 2 && m1.pictures.n === 1 && m1.screenshots.bytes > 1000 && m1.videos.bytes === 41.4e6 && m1.videos.smaller > 13e6 && m1.videos.smaller < 15e6 && m1.sound?.bytes > 0 && !pl.meetings[1].sound,
        'each part\'s size, as Word, PDF and Markdown; the pictures, the video and about how big smaller, the sound', m1)
      ok(pl.smaller?.by === 'ffmpeg' && pl.combined?.write === true && pl.smart.missing === 3 && !pl.smart.model && /no model/.test(pl.smart.why || ''), 'with no model: three Smart Summaries missing, and why none can be written', pl.smart)
    })
    await part('zip, no model', async () => {
      const j0 = await job({ ids: WS.map((w) => w.id) })
      const j = await ended(j0.id)
      ok(j?.state === 'done' && j.name === zipName && fs.existsSync(path.join(notes, zipName)) && /^No Smart Summary could be written \(there's no model for meeting notes\), so their own summaries went in for the 3 meetings without one\.$/.test(j.notes.join(' ')),
        'no model: the zip is made all the same, saying no Smart Summary could be written and their own summaries went in', j)
      if (j?.state === 'done') {
        const z = await unzip(path.join(notes, zipName))
        const s1 = await docxText(z[`${folderOf(W1)}/Summary.docx`].data)
        ok(/Day one: the research\./.test(s1) && /share the interview notes/.test(s1) && !/Research first\./.test(s1), 'each Summary.docx is its own summary laid out, without your notes (they\'re a document of their own)', s1.slice(0, 400))
        fs.rmSync(path.join(notes, zipName))
      }
    })
    await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    await api('/settings', { jobModels: { notes: ['openai:gpt-5'] } }, 'PATCH')
    await part('plan, with a model', async () => {
      const pl = await api('/meetings/export/plan', { ids: WS.map((w) => w.id) })
      ok(pl.smart.missing === 3 && pl.smart.model?.id === 'openai:gpt-5' && pl.smart.model.name === 'gpt-5', 'with a model: the three missing, and the model that writes them, said before it starts', pl.smart)
    })

    // ---------- The zip ----------
    await part('zip', async () => {
      const j0 = await job({ ids: WS.map((w) => w.id), format: 'docx' })
      ok(j0.state === 'running' && j0.name === zipName, 'started: under way at once', j0)
      const steps = new Set()
      const j = await until(async () => { const x = await api(`/meetings/export/${j0.id}`); steps.add(x.step === 'smart' ? `smart ${x.i}/${x.n}` : x.step); return x.state !== 'running' && x }, 120000, 100)
      ok(j?.state === 'done' && j.file === `~${notes.replace(/^\/Users\/[^/]+/, '')}/${zipName}`.replace(/^~~/, '~') || j?.file?.endsWith(zipName), 'done: in the notes folder, named by the series and its dates', j)
      ok(['smart 1/3', 'smart 2/3', 'smart 3/3', 'combined', 'docs', 'pictures', 'videos'].every((s) => steps.has(s)), 'how far it got, step by step: the Smart Summaries 1 to 3 of 3, the combined summary, the documents, the pictures, the videos', [...steps])
      ok(WS.every((w) => fs.existsSync(path.join(dirOf(w.id), 'smart.json'))), 'the Smart Summaries missing were written first, and kept with each meeting')
      const file = path.join(notes, zipName)
      const z = fs.existsSync(file) ? await unzip(file) : {}
      const names = Object.keys(z).sort()
      const want = [
        '00 Combined summary.docx',
        `${folderOf(W1)}/Notes.docx`, `${folderOf(W1)}/Pictures/Picture 1 Whiteboard.png`, `${folderOf(W1)}/Screen video.mp4`, `${folderOf(W1)}/Screenshots/00-00-12 Journey map.png`, `${folderOf(W1)}/Screenshots/00-00-15.png`, `${folderOf(W1)}/Summary.docx`, `${folderOf(W1)}/Transcript.docx`,
        `${folderOf(W2)}/Screen video.mp4`, `${folderOf(W2)}/Summary.docx`, `${folderOf(W2)}/Transcript.docx`,
        `${folderOf(W3)}/Summary.docx`, `${folderOf(W3)}/Transcript.docx`,
      ].sort()
      ok(names.join('\n') === want.join('\n'), 'unzipped: the combined summary, then a folder for each meeting by its day, with its summary, transcript, notes (where there are some), screenshots by their time and note, the pasted picture and the screen video; no sound unless ticked', { names, want })
      if (names.length) {
        const meth = await methods(file)
        ok(sha(z[`${folderOf(W1)}/Screen video.mp4`].data) === sha(fs.readFileSync(path.join(dirOf(W1.id), 'video-1.mp4'))) && meth[`${folderOf(W1)}/Screen video.mp4`] === 0, 'the video: the same bytes, stored as it is (not packed again)')
        const s1 = await docxText(z[`${folderOf(W1)}/Summary.docx`].data)
        ok(/To agree the price and the beta date for Design workshop – day 1\./.test(s1) && /Send the updated budget to finance/.test(s1), 'Summary.docx is the Smart Summary written first', s1.slice(0, 300))
        const c = await docxText(z['00 Combined summary.docx'].data)
        ok(/Themes/.test(c) && /Across 3 meetings the team agreed/.test(c), 'the combined summary across them, written by AI', c.slice(0, 400))
        const tr = await docxText(z[`${folderOf(W1)}/Transcript.docx`].data)
        ok(/Welcome to day one/.test(tr) && /journey map/.test(tr) && tr.indexOf('We interviewed') < tr.indexOf('Journey map'), 'the transcript, its screenshot where it was taken', tr.slice(0, 500))
        const nt = await docxText(z[`${folderOf(W1)}/Notes.docx`].data)
        ok(/Research first\./.test(nt) && /The journey map slide/.test(nt), 'your notes, all of them', nt.slice(0, 300))
        for (const n of ['00 Combined summary.docx', `${folderOf(W1)}/Summary.docx`, `${folderOf(W1)}/Transcript.docx`, `${folderOf(W1)}/Notes.docx`]) {
          const strict = await wordProblems(z[n].data)
          ok(!strict.length, `${n} as Word reads one`, strict.slice(0, 6))
        }
        ok(j.lost === 0 && !j.notes.length, 'nothing left out, and nothing to say', j)
      }
      ok(!leftovers().length, 'nothing half-made beside it, and nothing left in the cache', leftovers())
      const again = await ended((await job({ ids: WS.map((w) => w.id) })).id)
      ok(again?.state === 'done' && again.name === zipName.replace(/\.zip$/, ' 2.zip') && fs.existsSync(path.join(notes, zipName)), 'made again: beside the first ("… 2.zip"), never over it', again?.name)
      if (again?.name) fs.rmSync(path.join(notes, again.name), { force: true })
      // Show in Finder and Open (BRIDGE_FIX_DRYRUN: what they'd run).
      const r = await api(`/meetings/export/${j0.id}/reveal`, {})
      ok(r.dry?.includes(file) || r.dry?.some((a) => String(a).endsWith(zipName)), 'Show in Finder shows the zip', r)
      fs.rmSync(file, { force: true })
    })

    // ---------- Markdown and PDF ----------
    await part('markdown and pdf', async () => {
      const jm = await ended((await job({ ids: [W1.id], format: 'md' })).id)
      const one = `Design workshop – day 1 (${W1.at.getDate()} ${MON[W1.at.getMonth()]} ${W1.at.getFullYear()}).zip`
      ok(jm?.state === 'done' && jm.name === one, 'one meeting: named by its own name and day', jm?.name)
      if (jm?.state === 'done') {
        const z = await unzip(path.join(notes, jm.name))
        const tr = z[`${folderOf(W1)}/Transcript.md`]?.data.toString('utf8') || ''
        const links = [...tr.matchAll(/!\[[^\]]*\]\(<([^>]+)>\)/g)].map((m) => m[1])
        ok(!z['00 Combined summary.md'] && links.length === 2 && links.every((l) => z[`${folderOf(W1)}/${l}`]), 'Markdown: each screenshot linked where it was taken, to its file in the zip', { links, names: Object.keys(z) })
        const nt = z[`${folderOf(W1)}/Notes.md`]?.data.toString('utf8') || ''
        ok(/Research first\./.test(nt), 'and the notes as Markdown', nt)
        fs.rmSync(path.join(notes, jm.name))
      }
      const jp = await ended((await job({ ids: [W1.id, W2.id], format: 'pdf', parts: { videos: false, pictures: false } })).id)
      if (jp?.state === 'done') {
        const z = await unzip(path.join(notes, jp.name))
        ok(Object.keys(z).length === 6 && Object.entries(z).every(([n, x]) => n.endsWith('.pdf') && x.data.subarray(0, 5).toString('latin1') === '%PDF-') && !Object.keys(z).some((n) => /video|Screenshots/.test(n)), 'PDF, the videos and pictures left out: the documents only, each a PDF', Object.keys(z))
        fs.rmSync(path.join(notes, jp.name))
      } else ok(false, 'PDF made', jp)
    })

    // ---------- A model that fails ----------
    await part('a model that fails', async () => {
      const L = await made('Budget review', 1, { said: [['you', 2, 'The budget for March.']], summary: '## Summary\n- The March budget.\n', mine: 'LIMIT-FOR-TEST' })
      const j = await ended((await job({ ids: [L.id] })).id)
      ok(j?.state === 'done' && /^Budget review: its Smart Summary couldn't be written \(.*usage limit.*\), so its own summary went in\.$/.test(j.notes.join(' ')), 'a model that fails: the zip is made all the same, saying the Smart Summary couldn\'t be written and why, and its own summary went in', j?.notes)
      if (j?.state === 'done') {
        const z = await unzip(path.join(notes, j.name))
        ok(/The March budget\./.test(await docxText(z[`${ymd(L.at)} Budget review/Summary.docx`]?.data || Buffer.alloc(0)).catch(() => '')), 'its own summary is in it', Object.keys(z))
        fs.rmSync(path.join(notes, j.name))
      }
      await api('/meetings/bulk', { ids: [L.id], action: 'archive' })
    })

    // ---------- Smaller videos and the sound ----------
    await part('smaller videos, sound', async () => {
      const before = sha(fs.readFileSync(path.join(dirOf(W1.id), 'video-1.mp4')))
      const j = await ended((await job({ ids: [W1.id], parts: { sound: true }, smaller: true })).id)
      ok(j?.state === 'done', 'Smaller videos in the zip, and the sound: made', j)
      if (j?.state === 'done') {
        const z = await unzip(path.join(notes, j.name))
        const v = z[`${folderOf(W1)}/Screen video.mp4`]
        const s = Object.keys(z).find((n) => /\/Sound\.(m4a|wav)$/.test(n))
        ok(v && v.data.length >= 2.9e6 && v.data.length <= 3.1e6 && sha(fs.readFileSync(path.join(dirOf(W1.id), 'video-1.mp4'))) === before, 'the video in the zip is the smaller copy the encoder made; the one kept is exactly as it was', { size: v?.data.length })
        ok(!!s && z[s].data.length > 40, 'the sound, as one file', s)
        fs.rmSync(path.join(notes, j.name))
      }
      ok(!leftovers().length, 'the smaller copy is gone from the cache', leftovers())
    })

    // ---------- Names ----------
    await part('names', async () => {
      const odd = await made('CON: a/b "c"? <d>|*. ', 1, { said: [['you', 1, 'Odd name.']] })
      const twin1 = await made('Standup', 1, { said: [['you', 1, 'First standup.']] })
      const twin2 = await made('Standup', 1, { said: [['you', 1, 'Second standup.']] })
      await api(`/meetings/${twin2.id}`, { startedAt: new Date(twin1.at.getTime() + 3600e3).toISOString() }, 'PATCH')
      const j = await ended((await job({ ids: [odd.id, twin1.id, twin2.id], parts: { combined: false } })).id)
      ok(j?.state === 'done', 'made', j)
      if (j?.state === 'done') {
        const names = Object.keys(await unzip(path.join(notes, j.name)))
        const dirs = [...new Set(names.map((n) => n.split('/')[0]))]
        const bad = names.filter((n) => n.split('/').some((p) => /[<>:"\\|?*\u0000-\u001f]/.test(p) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p) || /[. ]$/.test(p) || /^\./.test(p)))
        ok(!bad.length && dirs.some((d) => d === `${ymd(twin1.at)} Standup`) && dirs.some((d) => d === `${ymd(twin1.at)} Standup (2)`) && dirs.some((d) => /^\d{4}-\d\d-\d\d _?CON- a-b c d-$/.test(d) || /^\d{4}-\d\d-\d\d .*CON/.test(d)), 'names safe on a Mac and on Windows, and none twice: the second Standup of the day is "(2)"', { dirs, bad })
        fs.rmSync(path.join(notes, j.name))
      }
      for (const m of [odd, twin1, twin2]) await api('/meetings/bulk', { ids: [m.id], action: 'archive' })
    })

    // ---------- Cancel, room, one at a time ----------
    await part('cancel', async () => {
      const j0 = await job({ ids: WS.map((w) => w.id) })
      await until(async () => (await api(`/meetings/export/${j0.id}`)).step === 'docs', 30000, 50)
      const busy = await err('/meetings/export', { ids: [W1.id] })
      ok(busy?.status === 409 && /Another export is being made/.test(busy.message), 'another at once: refused, saying why', busy?.message)
      const c = await api(`/meetings/export/${j0.id}/cancel`, {})
      ok(c.state === 'cancelled', 'Cancel: stopped at once', c)
      const clean = await until(() => !leftovers().length && !zipsIn().length, 8000, 100)
      ok(!!clean, 'and nothing half-written is left: no zip, no part of one, nothing in the cache', { left: leftovers(), zips: zipsIn() })
    })
    await part('room', async () => {
      fs.writeFileSync(path.join(kit.bin, 'disk-free'), String(1.05e9))
      const pl = await api('/meetings/export/plan', { ids: [W1.id, W2.id] })
      ok(pl.free === 1.05e9 && pl.keep === 1024 ** 3, 'the plan says how much room there is, and what\'s kept free', { free: pl.free, keep: pl.keep })
      const j = await ended((await job({ ids: [W1.id, W2.id] })).id)
      ok(j?.state === 'failed' && /^There isn't room on this computer's disk for the zip: it needs about .+, with 1 GB kept free for recordings, and .+ is free\. Free some space, or leave the videos out\.$/.test(j.error) && !zipsIn().length && !leftovers().length, 'not enough room: said, and nothing made', j?.error)
      fs.writeFileSync(path.join(kit.bin, 'disk-free'), String(100e9))
    })

    // ---------- A folder ----------
    await part('folder', async () => {
      await api('/meetings/bulk', { ids: WS.map((w) => w.id), action: 'folder', folder: 'Workshop' })
      const pl = await api('/meetings/export/plan', { folder: 'Workshop' })
      ok(pl.name === `Workshop (${dates}).zip` && pl.meetings.length === 3, 'a folder\'s: its meetings, named by the folder', pl.name)
      const r = await api('/meetings/folders/rename', { from: 'Workshop', to: 'Design workshop' })
      const list = (await api('/meetings')).meetings
      ok(r.n === 3 && WS.every((w) => list.find((m) => m.id === w.id)?.folder === 'Design workshop'), 'renamed: every meeting in it moves with it', r)
      const none = await err('/meetings/export/plan', { folder: 'Nothing here' })
      ok(none?.status === 404 && /No meetings are in "Nothing here"/.test(none.message), 'a folder with nothing in it: said', none?.message)
    })

    // ---------- For a phone ----------
    await part('for a phone', async () => {
      const j = await ended((await job({ folder: 'Design workshop', parts: { videos: false }, to: 'phone' })).id)
      ok(j?.state === 'done' && !zipsIn().length && fs.readdirSync(path.join(cache, j.id)).join() === j.name, 'for a phone: made in the cache, not the notes folder', { j, zips: zipsIn() })
      const r = await fetch(`${kit.url}/api/meetings/export/${j.id}/file`)
      const buf = Buffer.from(await r.arrayBuffer())
      ok(r.ok && r.headers.get('content-type') === 'application/zip' && buf.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && buf.length === j.bytes, 'and taken from there whole', { status: r.status, size: buf.length })
      fs.rmSync(path.join(cache, j.id), { recursive: true, force: true }) // (kept a day for the phone, else)
    })

    // ---------- zip64 ----------
    await part('zip64', async () => {
      process.env.BRIDGE_FIX_DRYRUN = '1'
      process.env.BRIDGE_TEST_ZIP64 = '1'
      const { zipTo } = await import(`${path.join(ROOT, 'server', 'zipout.js')}?zip64`)
      const f = path.join(kit.home, 'z64.zip')
      const big = path.join(kit.home, 'big.bin')
      fs.writeFileSync(big, crypto.randomBytes(3 * 1024 * 1024 + 7))
      const z = await zipTo(f)
      await z.add('00 Combined summary.md', '# Design workshop\n\n'.repeat(200))
      await z.addFile('2026-12-08 Design workshop – day 1/Screen video.mp4', big)
      await z.finish()
      const back = await unzip(f)
      const m = await methods(f)
      let unzipOk = null
      try { unzipOk = /No errors detected/.test(execFileSync('unzip', ['-t', f], { encoding: 'utf8' })) } catch (e) { unzipOk = e.code === 'ENOENT' ? 'no unzip' : false }
      ok(sha(back['2026-12-08 Design workshop – day 1/Screen video.mp4'].data) === sha(fs.readFileSync(big)) && m['00 Combined summary.md'] === 8 && m['2026-12-08 Design workshop – day 1/Screen video.mp4'] === 0 && unzipOk !== false && fs.readFileSync(f).includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])),
        'zip64, as a zip past 4 GB is written: read back whole by JSZip, zip.js and unzip', { methods: m, unzipOk })
    })
  }

  // ---------- The app ----------
  // As the server half left them, or fresh (WebKit's run): a model for Meeting notes, and the
  // workshop in no folder, to be offered one.
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { jobModels: { notes: ['openai:gpt-5'] } }, 'PATCH')
  await api('/meetings/bulk', { ids: WS.map((w) => w.id), action: 'folder', folder: null })
  for (const f of zipsIn()) fs.rmSync(path.join(notes, f), { force: true })
  // (One of them without its Smart Summary, and none across them: written first, and said.)
  fs.rmSync(path.join(dirOf(W3.id), 'smart.json'), { force: true })
  fs.rmSync(path.join(kit.data, 'meeting-smart'), { recursive: true, force: true })
  const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: noServiceWorker })
  const home = p.locator('.mt-home')
  const mrow = (title) => home.locator('.mt-row', { hasText: title }).first()
  const bar = home.locator('.mt-bulk')
  const dlg = p.locator('.mt-dialog .mt-x')
  const settle = (fn, ms = 8000) => until(async () => (await fn()) || null, ms, 100)
  const said = (re, ms = 60000) => settle(async () => { const x = await dlg.locator('.mt-x-said').innerText().catch(() => ''); return re.test(x) && x }, ms)
  const total = async () => (await dlg.locator('.mt-x-total b').innerText().catch(() => '')).trim()
  await part('the bar and the series', async () => {
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
    await mrow(W3.title).locator('.mt-row-open').click({ button: 'right' })
    await p.locator('.ctx-menu button', { hasText: /^Select$/ }).click({ timeout: 4000 })
    await mrow(W1.title).locator('.mt-row-open').click({ modifiers: ['Shift'] })
    ok(!!(await settle(async () => /^3 meetings selected$/.test(await bar.locator('.mt-bulk-n').innerText().catch(() => '')))), 'three selected, a run with Shift-click')
    const buttons = (await bar.locator('.mt-bulk-acts button').allInnerTexts()).map((x) => x.trim())
    ok(buttons.join('|') === 'Export…|Move to a folder|Send to Chief of Staff|' && await bar.locator('.mt-bulk-folder').isVisible(), 'the bar: Export…, Move to a folder (not under ⋯), Send to Chief of Staff and ⋯', buttons)
    const offer = await bar.locator('.mt-bulk-series').innerText().catch(() => '')
    ok(/These look like one series: put them in a folder named "Design workshop"\?/.test(offer) && /Make the folder/.test(offer), 'a series offered a folder of its name', offer)
    await bar.locator('.mt-bulk-more').click()
    const more = await p.locator('.ctx-menu.mt-bulk-menu button').allInnerTexts()
    ok(more.includes('New folder from these…') && !more.includes('Move to a folder'), '⋯ has New folder from these…', more)
    await p.keyboard.press('Escape')
    await shot(p, `${tag}export-bar`)
    await bar.locator('.mt-bulk-series-yes').click()
    const inIt = await settle(async () => (await home.locator('.mt-places button[data-folder="Design workshop"]').count()) > 0 && (await api('/meetings')).meetings.filter((m) => m.folder === 'Design workshop').length === 3)
    ok(!!inIt, 'Make the folder: the three in "Design workshop", and its tab there')
  })
  await part('a folder\'s export', async () => {
    await home.locator('.mt-places button[data-folder="Design workshop"]').click()
    // The folder's row under the filters (the filters' row has only filters): what it holds, its
    // Combined summary and Export….
    const row = home.locator('.mt-folder-row')
    await row.waitFor({ timeout: 5000 })
    const rowText = (await row.innerText()).replace(/\s+/g, ' ').trim()
    const acts = (await row.locator('button').allInnerTexts()).map((x) => x.trim())
    ok(/^Design workshop ?· 3 meetings · \S/.test(rowText) && acts.join('|') === 'Combined summary|Export…' && !(await home.locator('.mt-places button', { hasText: 'Export' }).count()), 'a folder picked: its row says what it holds, with Combined summary and Export…; the filters\' row is only filters', { rowText, acts })
    await shot(p, `${tag}export-folder-tab`)
    await row.locator('.mt-folder-combined').click()
    const combined = await settle(async () => /^Combined summary|Smart Summary of Design workshop/.test(await p.locator('.mt-dialog header').innerText().catch(() => '')) && (await p.locator('.sm-many').count()) > 0)
    ok(!!combined, 'Combined summary opens the summary across its meetings', await p.locator('.mt-dialog header').innerText().catch(() => ''))
    await p.keyboard.press('Escape')
    await settle(async () => !(await p.locator('.sm-many').count()))
    await row.locator('.mt-folder-export').click({ timeout: 5000 })
    await dlg.waitFor({ timeout: 8000 })
    await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
    const head = await p.locator('.mt-dialog > header').innerText()
    const pkg = await dlg.locator('button[data-pkg][aria-checked="true"]').getAttribute('data-pkg')
    const fmt = await dlg.locator('button[data-format][aria-checked="true"]').getAttribute('data-format')
    ok(/^Export Design workshop/.test(head) && pkg === 'zip' && fmt === 'docx', 'the folder\'s tab › Export…: a zip with everything and Word, to start with', { head, pkg, fmt })
    const rows = await dlg.locator('.mt-x-row').evaluateAll((els) => els.map((e) => [e.dataset.part, e.querySelector('input').checked, e.querySelector('.mt-x-size')?.innerText.trim() || '']))
    ok(rows.map((r) => r[0]).join() === 'combined,summary,transcript,notes,pictures,videos,smaller,sound' && rows.filter((r) => r[1]).map((r) => r[0]).join() === 'combined,summary,transcript,notes,pictures,videos' && rows.filter((r) => r[0] !== 'smaller').every((r) => /\d+(\.\d+)? (KB|MB|GB)$/.test(r[2])),
      'each part a tick-box with its size: everything but the sound (and smaller videos) ticked', rows)
    const smart = await dlg.locator('.mt-x-smart').innerText().catch(() => '')
    ok(/written first, with gpt-5\./.test(smart), 'what\'s written first by AI, and with which model, said before it starts', smart)
    const t0 = await total()
    await dlg.locator('.mt-x-row[data-part="videos"] input').uncheck()
    const t1 = await settle(async () => { const x = await total(); return x !== t0 && x })
    await dlg.locator('.mt-x-row[data-part="sound"] input').check()
    const t2 = await settle(async () => { const x = await total(); return x !== t1 && x })
    ok(!!t1 && !!t2 && /^About /.test(t0) && !(await dlg.locator('.mt-x-row[data-part="smaller"]').count()), 'the total as the ticks change: less without the videos (and no Smaller videos then), more with the sound', { t0, t1, t2 })
    await dlg.locator('.mt-x-row[data-part="videos"] input').check()
    await dlg.locator('.mt-x-row[data-part="sound"] input').uncheck()
    await dlg.locator('.mt-x-preview-btn').click()
    const pv = await settle(async () => { const x = await dlg.locator('.mt-x-preview').innerText().catch(() => ''); return /Contents/.test(x) && WS.every((w) => x.includes(w.title)) && x })
    ok(!!pv, 'Preview: the combined summary, as it would go in', pv || await dlg.locator('.mt-x-preview').innerText().catch(() => ''))
    await shot(p, `${tag}export-dialog`)
    await dlg.locator('.mt-x-preview-btn').click()
    // Cancel while it's made: nothing left.
    await dlg.locator('.mt-x-go').click()
    const going = await settle(async () => { const x = await dlg.locator('.mt-x-job').innerText().catch(() => ''); return /Writing|Adding|Starting/.test(x) && x }, 30000)
    ok(!!going, 'Save zip: how far it\'s got, by step', going)
    await shot(p, `${tag}export-progress`)
    await dlg.locator('.mt-x-job button', { hasText: 'Cancel' }).click()
    const stopped = await said(/^Stopped\. Nothing was saved\.$/, 5000)
    const clean = await until(() => !leftovers().length && !zipsIn().length, 10000, 100)
    ok(!!stopped && !!clean, 'Cancel: stopped at once, nothing saved, and nothing half-written left', { stopped, left: leftovers(), zips: zipsIn() })
    // And made.
    await dlg.locator('.mt-x-go').click()
    const saved = await said(/^Saved to ~?.*\.zip · /, 120000)
    const name = zipsIn()[0]
    ok(!!saved && /^Design workshop \(.+\)\.zip$/.test(name || '') && saved.includes(name), 'then made: where it went, named by the folder and its dates', { saved, name })
    ok(await dlg.locator('.mt-x-said button', { hasText: /Show in (Finder|Explorer|file manager)/ }).isVisible() && await dlg.locator('.mt-x-said button', { hasText: /^Open$/ }).isVisible(), 'with Show in Finder and Open')
    const after = (await dlg.locator('.mt-x-acts button').allInnerTexts()).map((x) => x.trim())
    ok(after.join('|') === 'Done' && !(await dlg.locator('.mt-x-go').count()), 'saved: Done in Save\'s place, so it isn\'t saved twice by mistake', after)
    await shot(p, `${tag}export-saved`)
    if (name) {
      const z = await unzip(path.join(notes, name))
      ok(z['00 Combined summary.docx'] && WS.every((w) => z[`${folderOf(w)}/Summary.docx`]) && z[`${folderOf(W1)}/Screen video.mp4`], 'the zip it made: the combined summary and each meeting\'s folder', Object.keys(z))
      fs.rmSync(path.join(notes, name))
    }
    await dlg.locator('.mt-x-done').click()
    ok(!!(await settle(async () => !(await dlg.count()))), 'Done closes it')
  })
  await part('a folder tab\'s right-click', async () => {
    await home.locator('.mt-places button[data-folder="Design workshop"]').click({ button: 'right' })
    const items = await p.locator('.ctx-menu button').allInnerTexts()
    ok(items.map((x) => x.trim()).join('|') === 'Export…|Rename…', 'right-click a folder\'s tab: Export… and Rename…', items)
    await p.locator('.ctx-menu button', { hasText: 'Rename…' }).click()
    const box = p.locator('.mt-dialog input[aria-label="Folder name"]')
    await box.fill('Design workshop, December')
    await p.locator('.mt-dialog button[type="submit"]', { hasText: 'Rename' }).click()
    const renamed = await settle(async () => (await home.locator('.mt-places button[data-folder="Design workshop, December"][aria-selected="true"]').count()) > 0 && (await api('/meetings')).meetings.filter((m) => m.folder === 'Design workshop, December').length === 3)
    ok(!!renamed, 'Rename…: the tab and every meeting in it, the tab still picked')
  })
  await part('one meeting', async () => {
    // (Without its Smart Summary: written first, as a zip's are.)
    fs.rmSync(path.join(dirOf(W1.id), 'smart.json'), { force: true })
    await mrow(W1.title).locator('.mt-row-open').click({ button: 'right' })
    const items = await p.locator('.ctx-menu button').allInnerTexts()
    ok(items.includes('Export…'), 'right-click a meeting: Export…', items)
    await p.locator('.ctx-menu button', { hasText: /^Export…$/ }).click()
    await dlg.locator('.mt-x-parts').waitFor({ timeout: 15000 })
    const pkg = await dlg.locator('button[data-pkg][aria-checked="true"]').getAttribute('data-pkg')
    const parts = await dlg.locator('.mt-x-row').evaluateAll((els) => els.map((e) => e.dataset.part))
    ok(pkg === 'doc' && parts.join() === 'summary,transcript,notes', 'one meeting: one document to start with, and only what a document holds', { pkg, parts })
    const smartLine = await dlg.locator('.mt-x-smart').innerText().catch(() => '')
    ok(/^1 meeting has no Smart Summary yet\. It's written first, with gpt-5\.$/.test(smartLine.trim()), 'its Smart Summary missing: said, with the model, before it starts', smartLine)
    await dlg.locator('.mt-x-go').click()
    const saved = await said(/^Saved to .*\.docx/, 90000)
    const want = `${W1.title} (${W1.at.getDate()} ${MON[W1.at.getMonth()]} ${W1.at.getFullYear()}).docx`
    ok(!!saved && fs.existsSync(path.join(notes, want)), 'Save as Word: one document, named by the meeting and its day', { saved, want, files: fs.readdirSync(notes) })
    if (fs.existsSync(path.join(notes, want))) {
      const text = await docxText(fs.readFileSync(path.join(notes, want)))
      ok(/Welcome to day one/.test(text) && /Research first\./.test(text) && /To agree the price and the beta date for Design workshop – day 1\./.test(text) && fs.existsSync(path.join(dirOf(W1.id), 'smart.json')), 'its Smart Summary written first and in it, with its notes and transcript', text.slice(0, 400))
    }
    await p.keyboard.press('Escape')
    ok(!errors.length, 'no page errors at a desk', errors)
  })
  await ctx.close()
  // Dark, for a look.
  await part('dark', async () => {
    const dark = await page(b, kit.url, { mode: 'dark', theme: 'midnight', store: { 'cc-rail-meetings': true }, before: noServiceWorker })
    await dark.p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    await dark.p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
    await dark.p.locator('.mt-places button[data-folder="Design workshop, December"]').click()
    await dark.p.locator('.mt-folder-row').waitFor({ timeout: 5000 })
    await shot(dark.p, `${tag}export-folder-tab-dark`)
    await dark.p.locator('.mt-folder-export').click()
    await dark.p.locator('.mt-dialog .mt-x-parts').waitFor({ timeout: 15000 })
    await sleep(200)
    await shot(dark.p, `${tag}export-dialog-dark`)
    // Saved, in dark too.
    await dark.p.locator('.mt-dialog .mt-x-go').click()
    const savedDark = await until(async () => /^Saved to /.test(await dark.p.locator('.mt-x-said').innerText().catch(() => '')) && await dark.p.locator('.mt-x-done').isVisible(), 120000, 150)
    ok(!!savedDark, 'dark: saved, with Done')
    await sleep(200)
    await shot(dark.p, `${tag}export-saved-dark`)
    for (const z of zipsIn()) fs.rmSync(path.join(notes, z), { force: true })
    ok(!dark.errors.length, 'no page errors in dark', dark.errors)
    await dark.ctx.close()
  })

  // ---------- On a phone ----------
  ok(!!(await until(async () => (await api('/relay')).online, 20000)), 'Studio is connected to its relay')
  const origin = new URL(relay.url).origin
  for (const mode of ['light', 'dark']) {
    await part(`${mode} phone`, async () => {
      const pctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
      await pctx.addInitScript((look) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: look, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
      await phoneNotes(pctx)
      await pctx.addInitScript((o) => {
        if (window === window.top || location.origin !== o) return
        window.__shared = []
        Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: (d) => Array.isArray(d?.files) })
        Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async (d) => { const f = d.files[0]; const buf = await f.arrayBuffer(); window.__shared.push({ name: f.name, type: f.type, size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf.slice(0, 4))) }) } })
      }, origin)
      const perrors = []
      const code = (await api('/relay/pair', {})).pairing.code
      const pp = await pctx.newPage()
      pp.on('pageerror', (e) => { if (!browserNotice(e.message)) perrors.push(e.message) })
      await pp.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
      await pp.locator('#pair-go').click({ timeout: 15000 })
      const frame = () => pp.frames().find((fr) => fr !== pp.mainFrame() && fr.url().startsWith(relay.url))
      const opened = await until(() => frame()?.evaluate(() => fetch('/api/version').then((r) => r.ok)), 30000, 200)
      ok(!!opened, `${mode} phone: paired through the relay`, opened ? undefined : await phoneSaw(pp))
      if (!opened) { await pctx.close(); return }
      const phone = (await api('/relay')).devices.filter((d) => d.kind !== 'computer').sort((a, c) => String(a.addedAt).localeCompare(String(c.addedAt))).at(-1)
      await api(`/relay/devices/${phone.id}/keep`, {})
      const f = frame()
      await f.locator('.tabbar button').first().waitFor({ timeout: 15000 })
      if (await f.locator('.aic-back .aic-yes').waitFor({ timeout: 3000 }).then(() => true, () => false)) await f.locator('.aic-back .aic-yes').click()
      await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
      await f.waitForSelector('.mt-home .mt-row', { timeout: 20000 })
      const ph = f.locator('.mt-home')
      await f.locator('.mt-home-more').click()
      await f.locator('.menu .menu-item', { hasText: 'Select' }).first().click()
      await ph.locator('.mt-row', { hasText: W2.title }).first().locator('.mt-row-open').click()
      await ph.locator('.mt-row', { hasText: W3.title }).first().locator('.mt-row-open').click()
      const pbar = ph.locator('.mt-bulk')
      ok(!!(await until(async () => (await pbar.locator('.mt-bulk-n').innerText().catch(() => '')) === '2 meetings selected', 5000, 100)), `${mode} phone: two selected`)
      const bf = await phoneFaults(f, '.mt-home .mt-bulk')
      ok(!Object.keys(bf).length, `${mode} phone: the bar fits, Move to a folder in it`, bf)
      await shot(pp, `${tag}export-phone-bar-${mode}`)
      await pbar.locator('.mt-bulk-export').click()
      const pd = f.locator('.mt-dialog .mt-x')
      await pd.locator('.mt-x-parts').waitFor({ timeout: 15000 })
      const df = await phoneFaults(f, '.mt-dialog')
      ok(!Object.keys(df).length && /^Share…$/.test((await pd.locator('.mt-x-go').innerText()).trim()), `${mode} phone: the same dialog, fitting the phone, with Share…`, df)
      await shot(pp, `${tag}export-phone-dialog-${mode}`)
      if (mode === 'light') {
        await pd.locator('.mt-x-go').click()
        const ready = await until(async () => { const s = await f.locator('.so-said').innerText().catch(() => ''); return /^Ready\. Tap Share/.test(s) && s }, 90000, 150)
        ok(!!ready && /Design workshop.*\.zip/.test(ready), 'phone: the zip is made on the computer, comes to the phone, then waits for a tap', ready || await f.locator('.so-sheet').innerText().catch(() => ''))
        await shot(pp, `${tag}export-phone-share`)
        await f.locator('.so-ready button').click().catch(() => {})
        const got = await until(async () => (await f.evaluate(() => window.__shared))[0], 10000, 150)
        ok(got?.head === 'PK\u0003\u0004' && /^Design workshop.*\.zip$/.test(got.name) && got.type === 'application/zip', 'and reaches the share sheet as a zip', got)
        ok(!zipsIn().length, 'nothing left in the notes folder for it')
        await f.locator('.so-x').click().catch(() => {})
        // Past 100 MB: asked first, with Save on the computer instead.
        const vj = path.join(dirOf(W2.id), 'videos.json')
        const keep = fs.readFileSync(vj, 'utf8')
        fs.writeFileSync(vj, JSON.stringify(JSON.parse(keep).map((v) => ({ ...v, bytes: 150e6 }))))
        if (!(await pbar.count())) { await f.locator('.mt-home-more').click(); await f.locator('.menu .menu-item', { hasText: 'Select' }).first().click(); await ph.locator('.mt-row', { hasText: W2.title }).first().locator('.mt-row-open').click() }
        await pbar.locator('.mt-bulk-export').click()
        await pd.locator('.mt-x-parts').waitFor({ timeout: 15000 })
        await pd.locator('.mt-x-go').click()
        const ask = await until(async () => { const x = await pd.locator('.mt-x-ask').innerText().catch(() => ''); return /This zip is about 150 MB: sending it to the phone may take a while\./.test(x) && x }, 8000, 100)
        ok(!!ask && await pd.locator('.mt-x-ask button', { hasText: 'Save on the computer' }).isVisible(), 'phone, past 100 MB: asked first, with Save on the computer instead', ask)
        await shot(pp, `${tag}export-phone-ask`)
        await pd.locator('.mt-x-ask button', { hasText: 'Save on the computer' }).click()
        const kept = await until(async () => { const x = await pd.locator('.mt-x-said').innerText().catch(() => ''); return /^Saved on your computer to .*\.zip/.test(x) && x }, 90000, 150)
        ok(!!kept && zipsIn().length === 1, 'Save on the computer: made there, and it says where', kept)
        for (const z of zipsIn()) fs.rmSync(path.join(notes, z))
        fs.writeFileSync(vj, keep)
      }
      ok(!perrors.length, `${mode} phone: no page errors`, perrors)
      await pctx.close()
    })
  }
} finally {
  await b.close()
  await kit?.stop()
  relay?.stop()
  model?.stop?.()
}
process.exit(done().fail ? 1 : 0)
