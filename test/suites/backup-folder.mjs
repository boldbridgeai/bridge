// Back Up to a Folder and Restore From a Folder (server/backupfolder.js; Settings › Back Up & Move,
// settings/BackUpFolder.jsx), with two Bridge AIs: Studio, whose meetings, recordings and dictations
// go to a folder on a stand-in drive (a folder of its kit's, offered as a drive plugged in:
// BRIDGE_VOLUMES), its clock a stand-in the test moves on (stand-ins/clock.mjs) and the space free
// there a number the test sets (BRIDGE_TEST_BACKUP_FREE); and Spare, a fresh one, where they're
// restored. Only the kits' own folders, never this computer's data. In the browser named by
// BRIDGE_TEST_BROWSER. Checked:
//   Before a folder: Settings says to pick one, offers the drive and the cloud's folder there, and says
//   the folder isn't encrypted; a folder that isn't one, or one inside Bridge AI's own, is refused;
//   A full backup (Back Up Now, in the app): what it takes said first; every meeting's notes, summary,
//   transcript, pictures, files, audio and screen video, meeting memory, the dictations and their
//   recordings, your meeting templates and notes written before a meeting (meetnotes.js), each
//   file's contents once, named by their SHA-256, the same bytes; voice prints and
//   copies for agents left out; a meeting still recording waits, and says so; the folder's README says
//   it isn't encrypted; Settings says when it ran and what's in it;
//   Incremental: a note changed and a dictation added copy those two, not the recordings again;
//   the last N kept: older backups taken out with what only they named, the recordings kept;
//   The schedule, fast-forwarded: every day; not due before a day; a day on, not while a meeting
//   records; once it's stopped, it runs by itself, with that meeting in it, and says when it's next;
//   A full disk: what it takes against what's free, said in the app before it writes; Back Up Now
//   turned down with why and what to do, nothing half-written left there; with room again, it works;
//   the drive unplugged: said in the app before the next backup, and why one can't run, with the fix;
//   Restore onto a fresh kit (Spare, in the app): the backups in the folder, the newest picked, what
//   comes back; restored: the meetings with their recordings, the dictations (listed at once, as
//   they're read again), meeting memory, your own template and the notes written before a meeting;
//   voice prints not there;
//   Never over newer: a meeting changed on Spare keeps its notes and gets what it's missing; ticked,
//   it's replaced, Spare's kept aside; a dictation edited there stays as it is;
//   The phone's layout: nothing wider than the screen; no page errors.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page, shot, TEST } from '../lib/harness.mjs'
import { openSettings } from '../lib/bots.mjs'

const { ok, done } = checks('backup-folder')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const kits = []
const DAY = 864e5
// A WAV of n bytes of sound, as a dictation's recording is kept.
const wav = (n) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n, 40); return Buffer.concat([h, crypto.randomBytes(n)]) }
const A = '2026-11-20-aaa111'
const B = '2026-11-21-bbb222'
const D = '2026-11-23-ddd444'
const AUDIO = { you: crypto.randomBytes(1_500_000), them: crypto.randomBytes(1_500_000), video: crypto.randomBytes(800_000), b: crypto.randomBytes(600_000), d: crypto.randomBytes(3_000_000) }
// A meeting as Bridge AI keeps it, written into a data folder.
function meeting(data, id, title, files) {
  const d = path.join(data, 'meetings', id)
  fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(d, 'meeting.json'), JSON.stringify({ id, title, startedAt: `${id.slice(0, 10)}T10:00:00.000Z`, endedAt: `${id.slice(0, 10)}T10:30:00.000Z`, status: 'done', seconds: 1800, kind: 'general', call: 'off' }, null, 2))
  for (const [f, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), v) }
}
const line = (t0, src, text) => `${JSON.stringify({ t0, t1: t0 + 3, src, text })}\n`

try {
  // ---------- Studio, with its meetings and a drive to back up to ----------
  let drive = null
  let freeFile = null
  let clockFile = null
  const studio = await startKit('backup-folder-studio', {
    config: { name: 'Tester', dictation: { keepAudio: true } },
    env: ({ data, home }) => {
      const dir = path.dirname(data)
      const vols = path.join(dir, 'Volumes')
      drive = path.join(vols, 'Backup Drive')
      fs.mkdirSync(drive, { recursive: true })
      fs.mkdirSync(path.join(home, 'Dropbox'), { recursive: true })
      freeFile = path.join(dir, 'free-mb')
      fs.writeFileSync(freeFile, '100000')
      clockFile = path.join(dir, 'clock-ahead')
      fs.writeFileSync(clockFile, '0')
      meeting(data, A, 'Pricing review', {
        'transcript.jsonl': line(0, 'you', 'Shall we raise the starter plan?') + line(4, 'them', 'Ten dollars is fine.'),
        'notes.md': '- raise the starter plan\n', 'summary.md': '# Pricing review\n\nStarter goes to $10.\n',
        'speakers.json': '{"them":"Dana"}', 'captures/c1.png': crypto.randomBytes(2000), 'files/brief.txt': 'The brief.\n',
        'audio-you.ogg': AUDIO.you, 'audio-them.ogg': AUDIO.them, 'video-1.webm': AUDIO.video, 'videos.json': '[{"id":"1","file":"video-1.webm"}]',
        'voices.jsonl': '{"key":"you:0","v":[0.1,0.2]}\n', 'for-agents/Pricing review.md': '# for an agent\n',
      })
      meeting(data, B, 'Standup', { 'transcript.jsonl': line(0, 'you', 'Done: the invoices.'), 'summary.md': '# Standup\n', 'audio-you.wav': AUDIO.b })
      fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: [{ id: 'm1', term: 'Priya Shah', heard: ['pria'], note: 'Runs sales', kind: 'person', source: 'you', seen: 1, meetings: [A], updatedAt: '2026-11-20T11:00:00.000Z' }] }, null, 2))
      fs.writeFileSync(path.join(data, 'meetings', 'voices.json'), JSON.stringify({ voices: [{ name: 'Dana', v: 'AAAA' }] }))
      return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_VOLUMES: vols, BRIDGE_TEST_BACKUP_FREE: freeFile, BRIDGE_BACKUP_TICK_MS: '1000', BRIDGE_BACKUP_RETRY_MS: '3000', NODE_OPTIONS: `--import=${pathToFileURL(path.join(TEST, 'stand-ins', 'clock.mjs')).href}`, BRIDGE_TEST_CLOCK_FILE: clockFile }
    },
  })
  kits.push(studio)
  // (Set up, as someone who's used it: no first-run steps over the page.)
  await studio.api('/setup', { name: 'Tester' })
  const ahead = (ms) => fs.writeFileSync(clockFile, String(ms))
  const st = () => studio.api('/backup-folder')
  const mineDir = () => { const top = path.join(drive, 'Bridge AI Backups'); const d = fs.readdirSync(top).find((n) => /^Studio \([0-9a-f]{6}\)$/.test(n)); return d ? path.join(top, d) : null }
  const backups = () => fs.readdirSync(path.join(mineDir(), 'backups')).filter((f) => f.endsWith('.json')).sort()
  const newest = () => JSON.parse(fs.readFileSync(path.join(mineDir(), 'backups', backups().at(-1)), 'utf8'))
  const objects = () => fs.readdirSync(path.join(mineDir(), 'files')).flatMap((d) => (/^[0-9a-f]{2}$/.test(d) ? fs.readdirSync(path.join(mineDir(), 'files', d)) : []))
  const obj = (h) => path.join(mineDir(), 'files', h.slice(0, 2), h)
  // Dictations, as the app sends them, one with its recording kept.
  const d1 = await studio.api('/dictations', { text: 'Send the price sheet to Dana.', ms: 2100, how: 'pasted', app: { name: 'Slack', bundle: 'com.tinyspeck.slackmacgap' } })
  const d2 = await studio.api('/dictations', { text: 'Book the review for Friday.', ms: 1500, how: 'copied' })
  const rec = wav(32000)
  const keptRec = await fetch(`${studio.url}/api/dictations/${d1.id}/audio`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: rec }).then((r) => r.json())
  ok(keptRec.kept !== false && fs.existsSync(path.join(studio.data, 'dictations', 'audio', `${d1.id}.wav`)), '(Studio: two dictations, one with its recording kept)', keptRec)
  // A meeting still recording (it waits for the next backup).
  const C = await studio.api('/meetings', { title: 'Still going', call: false })
  ok(C.status === 'recording', '(Studio: a meeting recording)', C.status)
  // A template of your own and notes written before a meeting (meetnotes.js: meeting-templates.json
  // and meeting-early/), which a backup carries with the meetings (backupfolder.js TEMPLATES).
  const BOARD = { id: 'ev-board', title: 'Board update', start: '2026-12-03T16:00:00.000Z', end: '2026-12-03T17:00:00.000Z' }
  const starters = (await studio.api('/meetings/templates')).templates
  await studio.api('/meetings/templates', { templates: [...starters, { name: 'Board update', match: 'board update', outline: '## Numbers\n\n## Asks\n' }] }, 'PUT')
  await studio.api('/meetings/early', { event: BOARD, text: 'ask about the runway', base: '' }, 'PUT')
  const earlyHere = (() => { try { return fs.readdirSync(path.join(studio.data, 'meeting-early')) } catch { return [] } })()
  ok(earlyHere.length === 1 && fs.existsSync(path.join(studio.data, 'meeting-templates.json')), '(Studio: a template of its own, and notes written before a meeting)', earlyHere)

  // ---------- Before a folder ----------
  await part('before a folder', async () => {
    const s = await st()
    ok(!s.folder && s.encrypted === false && s.every === 'off' && s.keep === 7 && s.parts.meetings && s.parts.recordings && s.parts.dictations, 'to start: no folder, every part ticked, Back Up Now only, the last 7 kept, and not encrypted', s)
    // (The Mac's own hidden disks aren't places, whatever they're called: read in a program of its own, in the test's folder.)
    const said = ['/dev/disk5s1 on /Volumes/Creedence11M6270.SECUREPKITRUSTSTORE (apfs, sealed, local, read-only, journaled, nobrowse)', '/dev/disk6s1 on /Volumes/T7 (Work) (apfs, local, journaled)', '//sam@nas/x on /Volumes/x (smbfs, nodev, nosuid, mounted by sam)'].join('\n')
    const left = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(path.join(TEST, '..', 'server', 'backupfolder.js')).href)}); console.log(JSON.stringify([...m.hiddenDisks(process.env.SAID)])); process.exit(0)`], { env: { ...process.env, BRIDGE_HOME: path.join(path.dirname(path.dirname(drive)), 'none'), SAID: said }, encoding: 'utf8' })
    ok(left.stdout.trim() === '["/Volumes/Creedence11M6270.SECUREPKITRUSTSTORE"]', 'a disk macOS hides isn\'t offered as a place; a drive and a network share are', left.stdout + left.stderr)
    ok(s.places.some((p) => p.label === 'Backup Drive' && p.kind === 'drive') && s.places.some((p) => p.label === 'Dropbox' && p.kind === 'cloud'), 'the drive plugged in and the cloud\'s folder there offered as places', s.places)
    ok(s.sizes.meetings.n === 2 && s.sizes.recordings.files === 5 && s.sizes.dictations.n === 2 && s.sizes.waiting === 1, 'what\'s in it: two meetings (the one recording waits), their recordings and the dictation\'s, two dictations', s.sizes)
    const no = await studio.api('/backup-folder', { folder: path.join(studio.dir, 'not-here') }, 'PUT').catch((e) => e)
    ok(no.status === 400 && no.j?.code === 'not-folder', 'a folder that isn\'t there: refused, saying so', no.message)
    const inside = await studio.api('/backup-folder', { folder: path.join(studio.data, 'meetings') }, 'PUT').catch((e) => e)
    ok(inside.status === 400 && inside.j?.code === 'inside' && /outside Bridge AI's own folder/.test(inside.message), 'one inside Bridge AI\'s own folder: refused', inside.message)
    const run = await studio.api('/backup-folder/run', { wait: true })
    ok(run.last?.ok === false && run.last.code === 'no-folder' && /Pick a folder/.test(run.last.error), 'Back Up Now with no folder: says to pick one', run.last)
  })

  // ---------- A full backup, in the app ----------
  let first = null
  await part('a full backup', async () => {
    const { ctx, p, errors } = await page(b, studio.url)
    await openSettings(p, 'backup', '.modal.settings [data-setting="backup-folder"]')
    const sec = p.locator('[data-setting="backup-folder"]')
    const said = await sec.innerText()
    ok(/Back Up to a Folder/.test(said) && /Not encrypted: anyone who can open this folder can read your meetings and dictations/.test(said), 'Settings: Back Up to a Folder, saying plainly the folder isn\'t encrypted', said.slice(0, 600))
    ok(await sec.locator('button', { hasText: 'Back Up Now' }).isDisabled(), 'Back Up Now waits for a folder')
    await sec.locator('.bkf-place', { hasText: 'Backup Drive' }).click()
    ok(!!(await until(async () => (await st()).folder === drive, 10000)), 'the drive, picked as a place: the folder it backs up to')
    const est = sec.locator('[data-estimate]')
    await est.waitFor({ timeout: 15000 })
    ok(/The first backup: \d.* (MB|KB)\. .* free there\./.test(await est.innerText()), 'before it\'s written: what the first backup takes, and what\'s free there', await est.innerText())
    ok(/2 meetings · /.test(await sec.locator('[data-part="meetings"]').innerText()) && /5 recordings · /.test(await sec.locator('[data-part="recordings"]').innerText()) && /2 dictations · /.test(await sec.locator('[data-part="dictations"]').innerText()), 'each part with what\'s in it and its size', await sec.locator('.bkf-parts').innerText())
    await sec.locator('button', { hasText: 'Back Up Now' }).click()
    ok(!!(await until(async () => (await sec.locator('[data-state="ok"]').count()) > 0, 30000)), 'Back Up Now: done, and it says so')
    const ran = await sec.locator('[data-state="ok"]').innerText()
    ok(/Last backed up today at .*: .* in all, .* of it new\./.test(ran) && /2 meetings, 2 dictations, 5 recordings\./.test(ran) && /Still going was still recording, so it waits for the next backup\./.test(ran) && /It runs when you click Back Up Now\./.test(ran), 'when it ran, what\'s in it, the meeting that waits, and when the next one is', ran)
    await shot(p, `${tag}backup-folder-done`)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
    first = newest()
    const s = await st()
    ok(s.last.ok && s.last.copied === first.files.length && s.last.copiedBytes === s.last.bytes, 'the first backup copies everything in it, once', s.last)
    const paths = first.files.map((f) => f.p)
    const want = [`meetings/${A}/meeting.json`, `meetings/${A}/transcript.jsonl`, `meetings/${A}/notes.md`, `meetings/${A}/summary.md`, `meetings/${A}/speakers.json`, `meetings/${A}/captures/c1.png`, `meetings/${A}/files/brief.txt`, `meetings/${A}/audio-you.ogg`, `meetings/${A}/audio-them.ogg`, `meetings/${A}/video-1.webm`, `meetings/${A}/videos.json`, `meetings/${B}/audio-you.wav`, 'meetings/memory.json', `dictations/${new Date().toISOString().slice(0, 7)}.jsonl`, `dictations/audio/${d1.id}.wav`]
    ok(want.every((x) => paths.includes(x)), 'in it: each meeting\'s notes, summary, transcript, who spoke, pictures, files, audio and screen video; meeting memory; the dictations and their recording', want.filter((x) => !paths.includes(x)))
    ok(paths.includes('meeting-templates.json') && paths.filter((x) => /^meeting-early\/[^/]+\.json$/.test(x)).length === 1, 'and your meeting templates, and the notes written before a meeting', paths.filter((x) => /^meeting-/.test(x)))
    ok(!paths.some((x) => /voices\.jsonl$|for-agents\/|^meetings\/voices\.json$/.test(x)) && !paths.some((x) => x.includes(C.id)) && first.waited.some((w) => w.id === C.id), 'left out: voice prints and copies for agents; the meeting recording waits', paths)
    const audio = first.files.find((f) => f.p === `meetings/${A}/audio-you.ogg`)
    ok(audio.h === sha(AUDIO.you) && fs.readFileSync(obj(audio.h)).equals(AUDIO.you), 'each file\'s contents named by their SHA-256: the same bytes', audio)
    const mine = mineDir()
    const readme = fs.readFileSync(path.join(mine, 'README.txt'), 'utf8')
    const mark = JSON.parse(fs.readFileSync(path.join(mine, 'backup.json'), 'utf8'))
    ok(/This folder isn't encrypted/.test(readme) && /Restore From a Folder/.test(readme) && mark.kind === 'bridge-ai-folder-backup' && mark.computer === 'Studio', 'its folder: named for Studio, with a README saying it isn\'t encrypted and how to bring it back', { mine, mark })
    ok(!fs.readdirSync(mine, { recursive: true }).some((f) => String(f).endsWith('.tmp')), 'nothing half-written left there')
  })

  // ---------- Incremental ----------
  await part('incremental', async () => {
    const was = new Set(objects())
    const audioAt = fs.statSync(obj(sha(AUDIO.you))).mtimeMs
    fs.appendFileSync(path.join(studio.data, 'meetings', A, 'notes.md'), '- send Dana the sheet\n')
    await studio.api('/dictations', { text: 'Ask about the annual plan.', ms: 1200, how: 'typed' })
    const r = (await studio.api('/backup-folder/run', { wait: true })).last
    const now = objects().filter((x) => !was.has(x))
    const before = new Map(first.files.map((f) => [f.p, f.h]))
    const changed = newest().files.filter((f) => before.get(f.p) !== f.h).map((f) => f.p)
    const month = `dictations/${new Date().toISOString().slice(0, 7)}.jsonl`
    // (Meeting memory notes when it last looked at a dictation, so it changes with one too.)
    ok(r.ok && changed.includes(`meetings/${A}/notes.md`) && changed.includes(month) && changed.every((p) => [`meetings/${A}/notes.md`, month, 'meetings/memory.json'].includes(p)) && r.copied === now.length && r.copied === changed.length && r.copiedBytes < 20_000, 'a note changed and a dictation added: those copied, nothing else', { copied: r.copied, bytes: r.copiedBytes, changed })
    ok(fs.statSync(obj(sha(AUDIO.you))).mtimeMs === audioAt && r.bytes > 4_000_000, 'the recordings not copied again (in the backup, as they were)', r.bytes)
    ok(backups().length === 2 && newest().files.find((f) => f.p === `meetings/${A}/notes.md`).h === sha(fs.readFileSync(path.join(studio.data, 'meetings', A, 'notes.md'))), 'a second backup, naming the note as it is now')
  })

  // ---------- The last N kept ----------
  await part('the last N kept', async () => {
    const oldNotes = first.files.find((f) => f.p === `meetings/${A}/notes.md`).h
    await studio.api('/backup-folder', { keep: 2 }, 'PUT')
    const r = (await studio.api('/backup-folder/run', { wait: true })).last
    ok(r.ok && r.copied === 0 && r.removed === 1 && backups().length === 2, 'keep 2: a third backup, nothing new to copy, the oldest taken out', { r, backups: backups() })
    ok(!fs.existsSync(obj(oldNotes)) && fs.existsSync(obj(sha(AUDIO.you))) && fs.existsSync(obj(sha(AUDIO.b))), 'what only it named goes (the note as it was); the recordings stay', { oldNotes })
    const bad = await studio.api('/backup-folder', { keep: 0 }, 'PUT').catch((e) => e)
    ok(bad.status === 400 && bad.j?.code === 'keep', 'keep none: refused', bad.message)
  })

  // ---------- The schedule, fast-forwarded ----------
  await part('the schedule', async () => {
    const { ctx, p, errors } = await page(b, studio.url)
    await openSettings(p, 'backup-folder', '.modal.settings [data-setting="backup-folder"]')
    const sec = p.locator('[data-setting="backup-folder"]')
    await sec.locator('select[aria-label="How often"]').selectOption('day')
    ok(!!(await until(async () => (await st()).every === 'day', 10000)), 'Every day, picked in the app')
    const before = (await st()).lastOk.at
    const n = backups().length
    await new Promise((r) => setTimeout(r, 3500))
    ok((await st()).lastOk.at === before, 'not due before a day has gone by')
    ok(/Next: tomorrow at/.test(await sec.innerText()), 'it says when the next one is', await sec.locator('[data-state]').innerText())
    // A day on, with a meeting recording: it waits for it.
    ahead(DAY + 3600e3)
    await new Promise((r) => setTimeout(r, 4000))
    ok((await st()).lastOk.at === before && (await st()).next && Date.parse((await st()).next) <= Date.parse((await st()).lastOk.at) + 2 * DAY, 'a day on, while a meeting records: not now, after it', await st())
    await studio.api(`/meetings/${C.id}/stop`, {})
    ok(!!(await until(async () => !['recording', 'paused', 'transcribing'].includes((await studio.api(`/meetings/${C.id}`)).status), 20000)), '(the meeting stopped)')
    const ran = await until(async () => { const s = await st(); return s.last?.how === 'scheduled' && s.last.at !== before ? s.last : null }, 20000, 500)
    ok(ran?.ok && ran.meetings === 3 && !ran.waited.length && newest().files.some((f) => f.p === `meetings/${C.id}/meeting.json`), 'once it\'s stopped: a backup by itself, with that meeting in it', ran)
    ok(backups().length === n, 'still the last 2 kept', backups())
    await shot(p, `${tag}backup-folder-scheduled`)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- A full disk, and the drive unplugged ----------
  await part('a full disk', async () => {
    meeting(studio.data, D, 'Board call', { 'transcript.jsonl': line(0, 'them', 'Welcome, everyone.'), 'audio-them.ogg': AUDIO.d })
    fs.writeFileSync(freeFile, '1')
    const n = backups().length
    const was = new Set(objects())
    const { ctx, p, errors } = await page(b, studio.url)
    await openSettings(p, 'backup-folder', '.modal.settings [data-setting="backup-folder"]')
    const sec = p.locator('[data-setting="backup-folder"]')
    const short = sec.locator('[data-space="short"]')
    await short.waitFor({ timeout: 15000 })
    ok(/That's more than the 1\.0 MB free there\. Free up space there, keep fewer backups, untick Recordings, or pick a bigger drive\./.test(await short.innerText()) && /up to 3\.\d MB of it new/.test(await sec.locator('[data-estimate]').innerText()), 'before it\'s written: what it takes against what\'s free, and what to do', await short.innerText())
    await sec.locator('button', { hasText: 'Back Up Now' }).click()
    const bad = sec.locator('[data-state="failed"]')
    await bad.waitFor({ timeout: 20000 })
    // (Its clock is a day and an hour on by now: run in the last hour of a day, that's the day after
    // tomorrow, said as its date.)
    const said = await bad.innerText()
    ok(/The last backup didn't work \((today|tomorrow|[A-Z][a-z]{2} \d{1,2}) at .*\): This backup needs 3\.\d MB more there, and 1\.0 MB is free\./.test(said) && /Free up space there, keep fewer backups, untick Recordings, or pick a bigger drive\./.test(said) && /The last one that worked was/.test(said), 'Back Up Now: turned down, saying why, what to do, and the last one that worked', said)
    ok(backups().length === n && objects().every((x) => was.has(x)) && !fs.readdirSync(mineDir(), { recursive: true }).some((f) => String(f).endsWith('.tmp')), 'nothing written there: no backup, no file, nothing half-written')
    await shot(p, `${tag}backup-folder-full`)
    fs.writeFileSync(freeFile, '100000')
    await sec.locator('button', { hasText: 'Back Up Now' }).click()
    ok(!!(await until(async () => (await st()).last?.ok === true && newest().files.some((f) => f.p === `meetings/${D}/audio-them.ogg`), 20000)), 'with room again: it works, with the new recording')
    // The drive unplugged (its folder gone): said before the next backup, and as one is tried.
    const away = `${drive}-away`
    fs.renameSync(drive, away)
    ok(!!(await until(async () => /Backup Drive isn't there now: plug in the drive it's on/.test(await sec.innerText()), 15000)), 'the drive unplugged: Settings says so before the next backup', await sec.innerText())
    const r = (await studio.api('/backup-folder/run', { wait: true })).last
    ok(r.ok === false && r.code === 'gone' && /The folder isn't there/.test(r.error) && /Plug in the drive it's on/.test(r.fix), 'and a backup tried then says why it can\'t, and what to do', r)
    fs.renameSync(away, drive)
    ok((await studio.api('/backup-folder/run', { wait: true })).last.ok, 'plugged in again: it works')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- Restore onto a fresh kit ----------
  const spare = await startKit('backup-folder-spare', { config: { name: 'Tester' }, env: ({ data }) => { const vols = path.join(path.dirname(data), 'Volumes'); fs.mkdirSync(vols, { recursive: true }); return { BRIDGE_COMPUTER_NAME: 'Spare', BRIDGE_VOLUMES: vols } } })
  kits.push(spare)
  await spare.api('/setup', { name: 'Tester' })
  await part('restore onto a fresh kit', async () => {
    const { ctx, p, errors } = await page(b, spare.url)
    await openSettings(p, 'backup', '.modal.settings [data-setting="backup-folder-restore"]')
    const sec = p.locator('[data-setting="backup-folder-restore"]')
    await sec.locator('input[aria-label="Restore from"]').fill(drive)
    await sec.locator('button', { hasText: /^\s*Look$/ }).click()
    const found = sec.locator('[data-computer="Studio"]')
    await found.waitFor({ timeout: 15000 })
    ok((await found.locator('li').count()) === 2 && /4 meetings, 3 dictations, 6 recordings/.test(await found.innerText()), 'the backups in it: Studio\'s two, each with when, how big and what\'s in it', await found.innerText())
    const plan = sec.locator('.bk-plan')
    await plan.waitFor({ timeout: 15000 })
    const shown = await plan.innerText()
    ok(/From Studio, backed up/.test(shown) && /4 meetings to add/.test(shown) && /3 dictations to add; 0 here already/.test(shown) && /It copies .* here; .* is free\./.test(shown), 'the newest picked: what comes back, and what it copies', shown)
    await plan.scrollIntoViewIfNeeded()
    await shot(p, `${tag}backup-folder-restore-plan`)
    await plan.locator('button', { hasText: /^\s*Restore$/ }).click()
    const res = sec.locator('[data-restored]')
    await res.waitFor({ timeout: 30000 })
    ok(/Restored: 4 meetings, 3 dictations, 6 recordings\./.test(await res.innerText()), 'restored, and it says what came back', await res.innerText())
    const list = (await spare.api('/meetings')).meetings
    ok([A, B, C.id, D].every((id) => list.some((m) => m.id === id)) && list.find((m) => m.id === A)?.title === 'Pricing review', 'Spare\'s Meetings: every meeting', list.map((m) => m.title))
    const got = fs.readFileSync(path.join(spare.data, 'meetings', A, 'audio-you.ogg'))
    ok(got.equals(AUDIO.you) && fs.readFileSync(path.join(spare.data, 'meetings', A, 'video-1.webm')).equals(AUDIO.video) && fs.existsSync(path.join(spare.data, 'meetings', A, 'captures', 'c1.png')), 'with their recordings, screen video and pictures, the same bytes')
    ok(!fs.existsSync(path.join(spare.data, 'meetings', A, 'voices.jsonl')) && !fs.existsSync(path.join(spare.data, 'meetings', 'voices.json')), 'not the voice prints, nor the voices Studio remembers')
    const a = await spare.api(`/meetings/${A}`)
    ok(/send Dana the sheet/.test(a.notes) && /Starter goes to \$10/.test(a.summary) && a.transcript?.length === 2, 'a meeting opens on Spare with its notes, summary and transcript', { notes: a.notes, summary: a.summary, lines: a.transcript?.length })
    const ds = (await spare.api('/dictations')).items
    ok(ds.length === 3 && ds.some((x) => x.text === 'Send the price sheet to Dana.' && x.app?.name === 'Slack') && fs.readFileSync(path.join(spare.data, 'dictations', 'audio', `${d1.id}.wav`)).equals(rec), 'the dictations, listed at once (read again), with the recording kept', ds.map((x) => x.text))
    ok(/Priya Shah/.test(JSON.stringify(await spare.api('/meetings/memory'))), 'and meeting memory')
    const tpl = (await spare.api('/meetings/templates')).templates
    const before = await spare.api('/meetings/early', { event: BOARD })
    ok(tpl.some((x) => x.name === 'Board update' && /## Numbers/.test(x.outline)) && before.notes === 'ask about the runway', 'and Studio\'s own meeting template, and the notes written before a meeting', { templates: tpl.map((x) => x.name), notes: before.notes })
    ok(!(await spare.api('/backup-folder')).folder, 'restoring doesn\'t make Spare back up to that folder')
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- Never over what's newer ----------
  await part('never over newer', async () => {
    const notes = path.join(spare.data, 'meetings', A, 'notes.md')
    fs.writeFileSync(notes, '- raise the starter plan\n- changed on Spare\n')
    fs.rmSync(path.join(spare.data, 'meetings', B, 'summary.md'))
    const edit = (await spare.api('/dictations')).items.find((x) => x.text === 'Book the review for Friday.')
    await spare.api(`/dictations/${edit.id}`, { text: 'Book the review for Monday.' }, 'PATCH')
    const { ctx, p, errors } = await page(b, spare.url)
    await openSettings(p, 'backup-folder-restore', '.modal.settings [data-setting="backup-folder-restore"]')
    const sec = p.locator('[data-setting="backup-folder-restore"]')
    await sec.locator('input[aria-label="Restore from"]').fill(path.join(drive, 'Bridge AI Backups'))
    await sec.locator('button', { hasText: /^\s*Look$/ }).click()
    const plan = sec.locator('.bk-plan')
    await plan.waitFor({ timeout: 15000 })
    const newer = plan.locator('[data-plan="newer"]')
    await newer.waitFor({ timeout: 10000 })
    const said = await plan.innerText()
    ok(/1 meeting changed here since this backup\. It keeps what it has here, and gets only what it's missing, unless you tick it/.test(said) && /1 meeting here gets what it's missing/.test(said) && /Every dictation in it is here already\./.test(said) && !(await newer.locator('input').isChecked()), 'what comes: the meeting changed here kept unless ticked, the one missing a file gets it, the dictations here already', said)
    await plan.locator('button', { hasText: /^\s*Restore$/ }).click()
    await sec.locator('[data-restored]').waitFor({ timeout: 30000 })
    ok(/changed on Spare/.test(fs.readFileSync(notes, 'utf8')) && fs.existsSync(path.join(spare.data, 'meetings', B, 'summary.md')), 'restored: the notes changed on Spare kept as they are; the summary missing there back', fs.readFileSync(notes, 'utf8'))
    ok((await spare.api(`/dictations/${edit.id}`)).text === 'Book the review for Monday.', 'and the dictation edited on Spare stays as it is')
    ok(/Kept as they are here, with only what they were missing added: Pricing review\./.test(await sec.locator('[data-restored]').innerText()), 'and it says which it kept', await sec.locator('[data-restored]').innerText())
    // Ticked: replaced with the backup's, Spare's kept aside.
    await sec.locator('button', { hasText: /^\s*Look$/ }).click()
    await newer.waitFor({ timeout: 15000 })
    await newer.locator('input[type="checkbox"]').check()
    await until(async () => /It copies [1-9]/.test(await plan.innerText()), 5000)
    await plan.locator('button', { hasText: /^\s*Restore$/ }).click()
    const res = sec.locator('[data-restored]')
    await res.waitFor({ timeout: 30000 })
    const aside = await until(() => { const k = path.join(spare.data, 'restore-kept'); return fs.existsSync(k) ? fs.readdirSync(k, { recursive: true }).map(String).find((f) => f.replace(/\\/g, '/').endsWith(`meetings/${A}/notes.md`)) : null }, 5000)
    ok(!/changed on Spare/.test(fs.readFileSync(notes, 'utf8')) && /send Dana the sheet/.test(fs.readFileSync(notes, 'utf8')) && !!aside && /changed on Spare/.test(fs.readFileSync(path.join(spare.data, 'restore-kept', aside), 'utf8')), 'ticked: replaced with the backup\'s, and Spare\'s kept aside in restore-kept', aside)
    ok(/What was replaced is kept in .*restore-kept/.test(await res.innerText()), 'saying where', await res.innerText())
    await res.scrollIntoViewIfNeeded()
    await shot(p, `${tag}backup-folder-restored`)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })

  // ---------- The phone's layout ----------
  await part('the phone\'s layout', async () => {
    const { ctx, p, errors } = await page(b, studio.url, { phone: true })
    await openSettings(p, 'backup-folder', '.modal.settings [data-setting="backup-folder"]')
    await p.locator('[data-setting="backup-folder"] [data-state]').first().waitFor({ timeout: 15000 })
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    const inside = await p.evaluate(() => { const s = document.querySelector('[data-setting="backup-folder"]'); return s ? s.scrollWidth - s.clientWidth : -1 })
    ok(wide <= 0 && inside <= 1, 'at a phone\'s width: nothing wider than the screen', { wide, inside })
    await shot(p, `${tag}backup-folder-phone`)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  for (const k of kits) console.log(k.log().slice(-2500))
} finally {
  for (const k of kits) k.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
