// Reduce Size: a meeting's video of the screen made again smaller, in its place, on the computer
// (server/meetshrink.js, src/components/meetings/reduce.jsx), with the encoders stood in for
// (stand-ins/video-encoder.cjs as ffmpeg, and as macOS's avconvert) and the disk's room too
// (BRIDGE_TEST_DISK_FREE): no real video is made or recorded, and nothing asks macOS anything.
//   About how big: a video made before 3.26.0 at Small and at Medium, one made at Full quality, and
//   none smaller for one made at Small.
//   Who: a program with the key, the agents' key and a browser tab can't start one (Reduce all
//   neither), and nothing runs; this computer's own window and a phone paired with it can. Not while
//   it records, nor one already Small.
//   In place: ffmpeg given fixed arguments (the video's own path, Small's width, frames a second and
//   bits, a file beside it), its progress, then checked (played from its start and at its end), the
//   same file smaller, the meeting saying from how big to how big, its sound, transcript and pictures
//   as they were, nothing left beside it. A WebM made an MP4 in its place.
//   Never losing it: ffmpeg failing, one cut off, one too short, one that doesn't play, one no
//   smaller, and the time limit each leave the original as it was (the same bytes), saying why.
//   Cancel: one being made (the encoder stopped) and one waiting its turn (never run); one at a time.
//   The disk too full: said before anything runs. Its meeting deleted while it's made: it stops.
//   Bridge AI closed in the middle of one: what it left goes once it's open again.
//   Reduce all videos: how many, how big and about how big after; each made smaller, one at a time.
//   avconvert (a Mac without ffmpeg): its preset for Small and for Medium, its check, in place; a
//   WebM refused (it can't read one), saying to install ffmpeg. Neither here: why, on the server and
//   in the Video view.
//   In the app (Chromium and WebKit, light and dark): Reduce size in the meeting's details and in its
//   Video view, how big now and about how big at Small and Medium, how it's going, Reduced from … to
//   …; why it failed, and Cancel; in a browser tab, where it works instead. Settings › Meetings &
//   Voice › Reduce all videos: how many and how big, asked first, how it's going, how it went. A
//   phone paired through the relay: the sizes, and Reduce size started there, made on the computer.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, startRelay, checks, until, sleep, browser, page, shot, phoneFaults, phoneNotes, phoneSaw, rawFetch, asWindow, withoutCutOff, TEST } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-video-reduce')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const LIVE = ['waiting', 'reducing', 'checking']
// Reduce all's "Bigger than" pick: each of its words clear of its chevron (select.st-input draws it
// 13 px wide, 10 px in from its right edge, in its padding), not under it.
const pickClear = (box) => box.locator('select.mt-reduce-to').evaluate((s) => {
  const c = getComputedStyle(s)
  const g = document.createElement('canvas').getContext('2d')
  g.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`
  const room = s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)
  const widest = Math.max(...[...s.options].map((o) => g.measureText(o.text).width))
  return { ok: parseFloat(c.paddingRight) >= 10 + 13 + 4 && widest <= room + 1, padRight: c.paddingRight, room, widest }
})
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const refused = (p) => p.then(() => null, (e) => e)
// The encoder stood in for, as ffmpeg or avconvert (as: its env name), told what to do in
// bin/encoder.json; each run a line of bin/encoder.log.
const encoderEnv = (bin, as) => {
  fs.writeFileSync(path.join(bin, 'encoder'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'video-encoder.cjs')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'disk-free'), String(100e9))
  fs.writeFileSync(path.join(bin, 'encoder.json'), JSON.stringify({ mode: 'ok' }))
  const none = { BRIDGE_FFMPEG: 'none', BRIDGE_AVCONVERT: 'none' }
  return { ...none, ...(as ? { [as]: path.join(bin, 'encoder') } : {}), BRIDGE_TEST_ENCODER: path.join(bin, 'encoder.json'), BRIDGE_TEST_ENCODER_LOG: path.join(bin, 'encoder.log'), BRIDGE_TEST_DISK_FREE: path.join(bin, 'disk-free'), BRIDGE_TEST_SHRINK_MS: '9000', BRIDGE_COMPUTER_NAME: 'Studio' }
}
// A kit with the app's window keys (WINDOW), an encoder as `as`, and the relay given.
async function kitWith(name, as, relay = null) {
  const k = await startKit(name, {
    window: true,
    config: { meetings: { videoKeepFreeGB: 0 } },
    env: ({ bin, data }) => {
      if (relay) fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
      return encoderEnv(bin, as)
    },
  })
  await k.api('/setup', { name: 'Tester' })
  const enc = (o) => fs.writeFileSync(path.join(k.bin, 'encoder.json'), JSON.stringify(o))
  const runs = () => { try { return fs.readFileSync(path.join(k.bin, 'encoder.log'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  const starts = () => runs().filter((x) => x.args)
  const dirOf = (id) => path.join(k.data, 'meetings', id)
  // The fixture clip (a real MP4 that plays), with room at its end to bytes.
  const clipOf = (bytes) => {
    const c = fs.readFileSync(path.join(TEST, 'fixtures', 'clip.mp4'))
    const pad = Math.max(0, Math.round(bytes) - c.length)
    if (pad < 8) return c
    const f = Buffer.alloc(pad)
    f.writeUInt32BE(pad, 0)
    f.write('free', 4, 'latin1')
    return Buffer.concat([c, f])
  }
  // A meeting recorded with its screen (stopped), its video this big and long, made at size (null:
  // before 3.26.0), with its sound, transcript and a picture beside it.
  const videoMeeting = async (title, { bytes = 41.4e6, seconds = 600, size = null, ext = 'mp4' } = {}) => {
    const m = await k.api('/meetings', { title, call: false })
    await k.api(`/meetings/${m.id}/stop`, {})
    const dir = dirOf(m.id)
    const file = `video-1.${ext}`
    fs.writeFileSync(path.join(dir, file), clipOf(bytes))
    fs.writeFileSync(path.join(dir, 'audio-you.wav'), Buffer.alloc(64, 7))
    fs.writeFileSync(path.join(dir, 'shot-1.png'), Buffer.alloc(64, 8))
    fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 3, text: 'Here is the first slide.', engine: 'test' })}\n`)
    const at = new Date(Date.now() - 3600e3).toISOString()
    fs.writeFileSync(path.join(dir, 'videos.json'), JSON.stringify([{ id: '1', file, type: ext === 'webm' ? 'video/webm' : 'video/mp4', t: 0, at, lastAt: at, endedAt: at, bytes: Math.round(bytes), seconds, seq: 9, state: 'done', why: null, label: 'Slides', sound: 'mic', size }]))
    return { ...m, dir, file: path.join(dir, file) }
  }
  const jobOf = async (id, vid = '1') => (await k.api('/meeting-videos/reduce')).jobs.find((j) => j.id === id && j.vid === vid) || null
  const ended = (id) => until(async () => { const j = await jobOf(id); return j && !LIVE.includes(j.state) && j }, 25000, 150)
  const reduce = (id, body = {}) => k.app(`/meetings/${id}/videos/1/reduce`, body)
  const others = (dir) => ['audio-you.wav', 'shot-1.png', 'transcript.jsonl'].map((f) => sha(path.join(dir, f))).join()
  const leftover = (dir) => fs.readdirSync(dir).filter((f) => /reducing/.test(f))
  return { ...k, window: () => k.windowSecret, enc, runs, starts, dirOf, clipOf, videoMeeting, jobOf, ended, reduce, others, leftover }
}

const relay = await startRelay('meeting-video-reduce')
const kit = await kitWith('meeting-video-reduce', 'BRIDGE_FFMPEG', relay)
const WINDOW = kit.window()
const api = kit.api
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const server = which === 'chromium' // the server's own checks, once (the app's in both browsers)

try {
  let A, B, C, F0
  if (server) {
    // ---------- About how big ----------
    await part('about how big', async () => {
      A = await kit.videoMeeting('Weekly sync', { bytes: 41.4e6, seconds: 600 })
      const a0 = (await api(`/meetings/${A.id}`)).videos[0]
      ok(a0.smaller?.small > 13.5e6 && a0.smaller.small < 14e6 && a0.smaller.medium > 29.8e6 && a0.smaller.medium < 30.3e6 && !a0.reduced, 'a video made before 3.26.0 (1 Mbit/s): about how big it would be at Small and at Medium', a0.smaller)
      F0 = await kit.videoMeeting('Full quality', { bytes: 120e6, seconds: 600, size: 'full' })
      const f0 = (await api(`/meetings/${F0.id}`)).videos[0]
      ok(f0.smaller?.small > 16.6e6 && f0.smaller.small < 17e6 && f0.smaller.medium > 36.6e6 && f0.smaller.medium < 37e6, 'one made at Full quality: Small and Medium, as much smaller as their bits are', f0.smaller)
      const S0 = await kit.videoMeeting('Already small', { bytes: 30e6, seconds: 3600, size: 'small' })
      ok((await api(`/meetings/${S0.id}`)).videos[0].smaller === null, 'one made at Small: nothing smaller to make it')
      const no = await refused(kit.reduce(S0.id))
      ok(no?.j?.code === 'small' && /^It's already about as small as Small makes it\.$/.test(no.message) && !kit.starts().length, 'asked anyway: said, and nothing runs', no?.message)
    })

    // ---------- Who may start one ----------
    await part('who', async () => {
      const prog = await refused(api(`/meetings/${A.id}/videos/1/reduce`, { to: 'small' }))
      ok(prog?.status === 403 && prog.j.code === 'person' && prog.message === "Reduce size works in Bridge AI's own window on Studio, or on a phone paired with it: not from a program, an agent or a browser tab.", "a program with the key (Terminal, MCP, Chief of Staff) can't start one", prog?.message)
      const agentKey = crypto.createHmac('sha256', String(kit.key)).update('bridge-ai agents: pointers and the manual').digest('base64url')
      const agent = await rawFetch(`${kit.url}/api/meetings/${A.id}/videos/1/reduce`, { method: 'POST', headers: { authorization: `Bearer ${agentKey}`, 'content-type': 'application/json' }, body: '{}' })
      ok(agent.status === 401 || agent.status === 403, "nor an agent, with the agents' key", agent.status)
      const c = kit.cookie
      const tab = await rawFetch(`${kit.url}/api/meetings/${A.id}/videos/1/reduce`, { method: 'POST', headers: { cookie: `${c.name}=${c.value}`, 'content-type': 'application/json' }, body: '{}' })
      ok(tab.status === 403 && (await tab.json()).code === 'person', 'nor a browser tab let in (its cookie)', tab.status)
      const all = await refused(api('/meeting-videos/reduce', { to: 'small' }))
      ok(all?.status === 403 && all.j.code === 'person', 'nor Reduce all videos, from a program', all?.message)
      ok(!kit.starts().length && fs.statSync(A.file).size === 41.4e6, 'and nothing ran: the video is as it was')
      const st = await api('/meeting-videos/reduce')
      ok(st.canStart === false && st.encoder === 'ffmpeg' && st.computer === 'Studio' && (await kit.app('/meeting-videos/reduce')).canStart === true, "it says who may (this computer's own window), so the page can say where it works", st)
      ok((await refused(kit.reduce('%2E%2E')))?.status === 404 && (await refused(kit.reduce('nope')))?.status === 404, 'a meeting that isn\'t one: refused')
      // One still recording: not until it stops.
      const R = await api('/meetings', { title: 'Still recording', call: false })
      const rv = await api(`/meetings/${R.id}/videos`, { type: 'video/mp4', sound: 'mic', size: 'full' })
      await fetch(`${kit.url}/api/meetings/${R.id}/videos/${rv.id}?seq=0&s=60`, { method: 'POST', headers: { 'content-type': 'video/mp4' }, body: Buffer.alloc(2000, 1) })
      const rec = await refused(kit.app(`/meetings/${R.id}/videos/${rv.id}/reduce`, {}))
      ok(rec?.j?.code === 'recording' && /^It's still recording\. Reduce its size once it stops\.$/.test(rec.message), 'one still recording: not until it stops', rec?.message)
      await api(`/meetings/${R.id}/videos/${rv.id}/end`, { seconds: 60 })
      await api(`/meetings/${R.id}/stop`, {})
    })

    // ---------- In place ----------
    await part('in place', async () => {
      kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 6, stepMs: 250 })
      const o0 = kit.others(A.dir)
      const n0 = kit.runs().length
      const j1 = await kit.reduce(A.id, { to: 'small' })
      ok(LIVE.includes(j1.state) && j1.from === 41.4e6 && j1.to === 'small' && j1.title === 'Weekly sync', "Reduce size, from this computer's own window: started", j1)
      let mid = null
      await until(async () => { const j = await kit.jobOf(A.id); if (j?.state === 'reducing' && j.progress > 0 && j.progress < 1) mid = j; return mid || (j && !LIVE.includes(j.state)) }, 10000, 80)
      const a1 = await kit.ended(A.id)
      ok(!!mid, 'how far it has got, as it goes', mid)
      ok(a1?.state === 'done' && a1.from === 41.4e6 && a1.bytes === 6e6 && !a1.why, 'then done: from how big to how big', a1)
      const v1 = (await api(`/meetings/${A.id}`)).videos[0]
      const head = fs.readFileSync(A.file).subarray(4, 8).toString('latin1')
      ok(fs.statSync(A.file).size === 6e6 && head === 'ftyp' && v1.bytes === 6e6 && v1.size === 'small' && v1.ext === 'mp4' && v1.reduced?.from === 41.4e6 && v1.reduced.to === 6e6 && v1.reduced.by === 'ffmpeg' && v1.smaller === null && !v1.reduceFailed, 'in its place: the same file, smaller, and the meeting says from how big', v1)
      ok(kit.others(A.dir) === o0, "the meeting's sound, transcript and pictures as they were")
      ok(!kit.leftover(A.dir).length, 'nothing left beside it', kit.leftover(A.dir))
      const r = kit.runs().slice(n0).filter((x) => x.args)
      const make = r.find((x) => !x.check)
      const a = make?.args || []
      // (Made in a folder of its own beside it, named at random: .reducing-XXXXXX/video.mp4.)
      const out = a.at(-1) || ''
      ok(path.dirname(path.dirname(out)) === A.dir && /^\.reducing-[\w-]{6,}$/.test(path.basename(path.dirname(out))) && !a.includes('-y'), 'made in a folder of its own beside it, named at random, never over a file that was there', out)
      const asIs = (x) => x[x.indexOf('-i') - 2] === '-f' && x[x.indexOf('-i') - 1] === 'mov' && x[x.indexOf('-protocol_whitelist') + 1] === 'file'
      ok(asIs(a) && a[a.indexOf('-i') + 1] === A.file && a.at(-1) === out && a.includes("scale=w='min(1280,iw)':h='min(800,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=5") && a[a.indexOf('-maxrate') + 1] === '300k' && a[a.indexOf('-b:a') + 1] === '64k' && a[a.indexOf('-c:v') + 1] === 'libx264' && a.includes('+faststart') && a.includes('-nostdin'), "ffmpeg given fixed arguments: the video's own path, read only as an MP4 from the disk, Small's width, frames a second and bits, into a file beside it", a)
      const checked = r.filter((x) => x.check)
      ok(checked.length === 2 && checked.every((x) => x.args.includes('-xerror') && asIs(x.args) && x.args.includes(out)) && checked.some((x) => x.args.includes('-sseof')), 'then checked: played from its start and at its end', checked.map((x) => x.args))
    })

    // ---------- Never losing it ----------
    await part('never losing it', async () => {
      B = await kit.videoMeeting('Keeps its video', { bytes: 41.4e6, seconds: 600 })
      const b0 = sha(B.file)
      for (const [mode, why, what] of [
        ['fail', /^ffmpeg couldn't make it smaller: Conversion failed: Invalid data found when processing input\. The video is as it was\.$/, 'ffmpeg failing'],
        ['broken', /^The smaller video didn't pass its check \(it ends before its last part does\), so it wasn't used\. The video is as it was\.$/, 'one cut off in the middle'],
        ['short', /didn't pass its check \(it's 200 seconds long, not 600\)/, 'one too short'],
        ['noplay', /didn't pass its check \(it doesn't play through: \[h264 @ 0x1\] Invalid NAL unit size/, "one that doesn't play to its end"],
        ['big', /^It came out no smaller \(45 MB\), so the original is kept\.$/, 'one no smaller'],
        ['hang', /^ffmpeg couldn't make it smaller: it took longer than 9 seconds, so it was stopped\. The video is as it was\.$/, 'the time limit'],
      ]) {
        kit.enc({ mode, seconds: 600, bytes: mode === 'big' ? 45e6 : 6e6 })
        await kit.reduce(B.id)
        const j = await kit.ended(B.id)
        const v = (await api(`/meetings/${B.id}`)).videos[0]
        const pid = kit.starts().filter((x) => !x.check).at(-1)?.pid
        ok(j?.state === 'failed' && why.test(j.why) && sha(B.file) === b0 && v.bytes === 41.4e6 && !v.reduced && v.reduceFailed?.why === j.why && !kit.leftover(B.dir).length && !alive(pid), `${what}: the original kept as it was (the same bytes), and it says why`, { j, v, left: kit.leftover(B.dir) })
      }
    })

    // ---------- Cancel, and one at a time ----------
    await part('cancel', async () => {
      const b0 = sha(B.file)
      kit.enc({ mode: 'hang' })
      await kit.reduce(B.id)
      await until(async () => (await kit.jobOf(B.id))?.state === 'reducing' && kit.starts().at(-1)?.mode === 'hang' && kit.starts().at(-1).args.includes(B.file), 6000, 100)
      const pid = kit.starts().at(-1).pid
      C = await kit.videoMeeting('Waits its turn', { bytes: 41.4e6, seconds: 600 })
      const w = await kit.reduce(C.id)
      ok(w.state === 'waiting' && (await kit.jobOf(B.id)).state === 'reducing', 'one at a time: another waits its turn while the first is made', w)
      // (Cancel is anyone's: it only leaves a video as it was.)
      await api('/meeting-videos/reduce/cancel', { id: C.id, vid: '1' })
      ok((await kit.jobOf(C.id))?.state === 'cancelled', 'Cancel one waiting: it never starts')
      await kit.app('/meeting-videos/reduce/cancel', { id: B.id, vid: '1' })
      const jb = await kit.ended(B.id)
      await sleep(300)
      ok(jb?.state === 'cancelled' && jb.why === 'Stopped. The video is as it was.' && !alive(pid) && sha(B.file) === b0 && !kit.leftover(B.dir).length, 'Cancel one being made: the encoder stopped, the original as it was', jb)
      ok(!kit.starts().some((x) => x.args.includes(C.file)), 'and the one cancelled while it waited never ran')
    })

    // ---------- The disk too full ----------
    await part('disk', async () => {
      const b0 = sha(B.file)
      fs.writeFileSync(path.join(kit.bin, 'disk-free'), String(600e6))
      const n = kit.starts().length
      await kit.reduce(B.id)
      const j = await kit.ended(B.id)
      ok(j?.state === 'failed' && j.why === "There isn't room on this computer's disk to make it smaller: 600 MB free, and making it takes up to 41 MB for a while, with 1 GB kept free for recordings. Free some space, then try again." && kit.starts().length === n && sha(B.file) === b0, 'the disk too full: said before anything runs, the video as it was', j)
      fs.writeFileSync(path.join(kit.bin, 'disk-free'), String(100e9))
    })

    // ---------- A WebM, its meeting deleted, Bridge AI closed in the middle ----------
    await part('webm, deleted, closed', async () => {
      kit.enc({ mode: 'ok', seconds: 300, bytes: 3e6 })
      const W = await kit.videoMeeting('From Firefox', { bytes: 20e6, seconds: 300, ext: 'webm' })
      await kit.reduce(W.id)
      const jw = await kit.ended(W.id)
      const vw = (await api(`/meetings/${W.id}`)).videos[0]
      const wa = kit.starts().filter((x) => !x.check).at(-1)?.args || []
      ok(wa[wa.indexOf('-i') - 1] === 'webm' && wa[wa.indexOf('-i') + 1] === W.file, 'a WebM read only as a WebM', wa)
      ok(jw?.state === 'done' && vw.ext === 'mp4' && vw.type === 'video/mp4' && vw.bytes === 3e6 && fs.statSync(path.join(W.dir, 'video-1.mp4')).size === 3e6 && !fs.existsSync(path.join(W.dir, 'video-1.webm')), 'a WebM (made in Firefox): an MP4 in its place, the WebM gone once it is', { jw, vw })
      const played = await fetch(`${kit.url}/api/meetings/${W.id}/videos/1`, { headers: { range: 'bytes=0-99' } })
      ok(played.status === 206 && /^video\/mp4/.test(played.headers.get('content-type') || ''), 'and it plays from there, as an MP4', played.headers.get('content-type'))

      kit.enc({ mode: 'hang' })
      const D = await kit.videoMeeting('Deleted while it shrinks', { bytes: 41.4e6, seconds: 600 })
      await kit.reduce(D.id)
      await until(async () => (await kit.jobOf(D.id))?.state === 'reducing' && kit.starts().at(-1)?.args.includes(D.file), 6000, 100)
      const pid = kit.starts().at(-1).pid
      await kit.app(`/meetings/${D.id}`, null, 'DELETE') // (deleted from the app's own window: server/index.js deletePerson)
      const jd = await kit.ended(D.id)
      ok(jd?.state === 'cancelled' && !alive(pid) && !fs.existsSync(D.dir), 'its meeting deleted while it was made: it stops', jd)

      // What Bridge AI left when it closed in the middle of one: gone once it's open again.
      fs.writeFileSync(path.join(B.dir, 'video-1.reducing.mp4'), Buffer.alloc(1000, 1))
      fs.mkdirSync(path.join(B.dir, '.reducing-abc123'))
      fs.writeFileSync(path.join(B.dir, '.reducing-abc123', 'video.mp4'), Buffer.alloc(1000, 1))
      const b0 = sha(B.file)
      await kit.restart()
      ok(!!(await until(() => !kit.leftover(B.dir).length, 10000, 200)) && sha(B.file) === b0, 'Bridge AI closed while one was made: what it left goes once it\'s open again, the video as it was', kit.leftover(B.dir))
    })

    // ---------- Reduce all videos ----------
    await part('reduce all', async () => {
      kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 3, stepMs: 120 })
      const was = (await kit.app('/meeting-videos/reduce?to=small')).all
      // (B couldn't be made smaller before, so it's left out: its Video view says why, and Reduce size
      // there tries it again.)
      ok(was.over === 2 && was.count >= 6 && was.from === 41.4e6 + 120e6 && was.about > 30e6 && was.about < 32e6 && was.encoder === 'ffmpeg', 'Reduce all videos: how many there are, how many are bigger than Small (not one that couldn\'t be made smaller before) and about how big they\'d be', was)
      const n = kit.starts().length
      const go = await kit.app('/meeting-videos/reduce', { to: 'small' })
      ok(go.started === 2, 'started, each', go)
      ok(!!(await until(async () => (await kit.app('/meeting-videos/reduce')).jobs.filter((j) => [C.id, F0.id].includes(j.id)).every((j) => j.state === 'done'), 30000, 200)) && !kit.starts().slice(n).some((x) => x.args.includes(B.file)), 'each made smaller, and B left as it was', (await kit.app('/meeting-videos/reduce')).jobs)
      const now = (await kit.app('/meeting-videos/reduce?to=small')).all
      ok(now.over === 0 && now.bytes === was.bytes - was.from + 2 * 6e6, 'and none is bigger than Small now', now)
      const makes = kit.runs().slice(kit.runs().findIndex((x, i) => x.args && kit.runs().slice(0, i + 1).filter((y) => y.args).length > n)).filter((x) => x.args && !x.check)
      const ends = kit.runs().filter((x) => x.end)
      const endOf = (pid) => ends.find((x) => x.pid === pid)?.end
      const apart = makes.every((x, i) => !i || x.at >= endOf(makes[i - 1].pid))
      ok(makes.length === 2 && apart, 'one at a time: each started once the one before had ended', makes.map((x) => ({ at: x.at, end: endOf(x.pid) })))
      const refusedAll = await refused(kit.app('/meeting-videos/reduce', { to: 'small' }))
      ok(refusedAll?.j?.code === 'small' && /^No video here is bigger than Small makes it\.$/.test(refusedAll.message), 'asked again: none to make smaller, said', refusedAll?.message)
    })

    // ---------- The screen's settings: off until a person turns them on ----------
    await part('settings', async () => {
      const no = await refused(api('/settings', { meetings: { screenWatch: true } }, 'PATCH'))
      ok(no?.status === 403 && no.j.code === 'person' && (await api('/settings')).user.meetings?.screenWatch !== true, "watching the call's window can't be turned on by a program with the key", no?.message)
      const noSize = await refused(api('/settings', { meetings: { screenVideo: 'small' } }, 'PATCH'))
      ok(noSize?.status === 403 && noSize.j.code === 'person' && (await api('/settings')).user.meetings?.screenVideo !== 'small', 'nor Screen recording from Off to a size', noSize?.message)
      const raw = (await api('/settings')).raw
      const noRaw = await refused(api('/settings/raw', { text: JSON.stringify({ ...JSON.parse(raw), meetings: { ...JSON.parse(raw).meetings, screenWatch: true, screenVideo: 'full' } }) }, 'PUT'))
      ok(noRaw?.status === 403 && (await api('/settings')).user.meetings?.screenWatch !== true, 'nor by writing the settings file whole', noRaw?.message)
      // Speakers From the Call's Video turned on (its tile on Home, a backup put back) doesn't turn
      // watching the call's window on with it.
      await api('/settings', { meetings: { callVideo: true } }, 'PATCH')
      ok((await api('/calls/screen')).watch === false, "Speakers From the Call's Video turned on doesn't turn watching the call's window on", (await api('/settings')).user.meetings)
      await kit.app('/settings', { meetings: { screenWatch: true, screenVideo: 'small' } }, 'PATCH')
      ok((await api('/calls/screen')).watch === true && (await api('/settings')).user.meetings?.screenVideo === 'small', "this computer's own window turns either on")
      await api('/settings', { meetings: { screenWatch: false, screenVideo: 'off', callVideo: false } }, 'PATCH')
      ok((await api('/calls/screen')).watch === false && (await api('/settings')).user.meetings?.screenVideo === 'off', 'and anything may turn them off')
      // Before 3.27.0: Speakers From the Call's Video turned on then (an explicit choice) is read once
      // as watching the call's window; never set, it's off. Settled once, as Bridge AI starts.
      for (const [was, want] of [[{ callVideo: true }, true], [{}, false]]) {
        const old = await startKit('meeting-video-reduce-old', { config: { meetings: was } })
        try {
          const m = (await old.api('/settings')).user.meetings || {}
          ok(m.screenWatch === want && (await old.api('/calls/screen')).watch === want, `from before 3.27.0 with ${JSON.stringify(was)}: watching the call's window ${want ? 'on' : 'off'}, settled once`, m)
          await old.api('/settings', { meetings: { callVideo: !want } }, 'PATCH')
          ok((await old.api('/calls/screen')).watch === want, "and Speakers From the Call's Video changed after doesn't change it", (await old.api('/settings')).user.meetings)
        } finally { old.stop() }
      }
    })

    // ---------- Merged meetings ----------
    await part('merged', async () => {
      kit.enc({ mode: 'hang' })
      const M1 = await kit.videoMeeting('Merge, first', { bytes: 41.4e6, seconds: 600 })
      await sleep(30)
      const M2 = await kit.videoMeeting('Merge, second', { bytes: 41.4e6, seconds: 600, ext: 'webm' })
      await kit.reduce(M2.id)
      await until(async () => (await kit.jobOf(M2.id))?.state === 'reducing', 6000, 100)
      const no = await refused(api(`/meetings/${M1.id}/merge`, { id: M2.id }))
      ok(!!no && /being made smaller/.test(no.message) && fs.existsSync(M2.dir) && (await kit.jobOf(M2.id))?.state === 'reducing', 'a meeting whose video is being made smaller isn\'t merged until it\'s done', no?.message)
      await api('/meeting-videos/reduce/cancel', { id: M2.id, vid: '1' })
      await kit.ended(M2.id)
      await api(`/meetings/${M1.id}/merge`, { id: M2.id })
      const merged = (await api(`/meetings/${M1.id}`)).videos
      ok(merged.length === 2 && merged.every((v) => v.smaller === null && v.reduceHeld?.title === 'Merge, second'), 'merged: its videos aren\'t offered smaller while the two can still be separated, and say so', merged)
      const held = await refused(kit.reduce(M1.id))
      ok(held?.j?.code === 'merged' && /can still be separated/.test(held.message), 'asked anyway: said why', held?.message)
      const back = await api(`/meetings/${M1.id}/separate`, { id: M2.id })
      const v2 = (await api(`/meetings/${M2.id}`)).videos
      ok(back.separated === M2.id && v2.length === 1 && fs.existsSync(path.join(kit.dirOf(M2.id), v2[0].ext === 'webm' ? 'video-1.webm' : 'video-1.mp4')) && (await api(`/meetings/${M1.id}`)).videos.length === 1, 'separated again: each its own video, where its list says', { v2 })
    })

    // ---------- Odds and ends ----------
    await part('odds and ends', async () => {
      const candidates = async () => (await kit.app('/meeting-videos/reduce?to=small')).all.over
      const cand0 = await candidates()
      // Asked twice at once: one job, one encoder.
      kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 4, stepMs: 150 })
      const T = await kit.videoMeeting('Twice at once', { bytes: 41.4e6, seconds: 600 })
      const n = kit.starts().length
      const both = await Promise.all([kit.reduce(T.id), kit.reduce(T.id)])
      await kit.ended(T.id)
      ok(both[0].at === both[1].at && kit.starts().slice(n).filter((x) => !x.check).length === 1, 'asked twice at once: one job, made once', both)
      // Coming out bigger than the original as it's made: stopped there, the original kept.
      kit.enc({ mode: 'grow', seconds: 600, bytes: 45e6, steps: 20, stepMs: 150 })
      const G = await kit.videoMeeting('Comes out bigger', { bytes: 30e6, seconds: 600 })
      const g0 = sha(G.file)
      await kit.reduce(G.id)
      const jg = await kit.ended(G.id)
      ok(jg?.state === 'failed' && /coming out no smaller than the original/.test(jg.why) && sha(G.file) === g0 && !kit.leftover(G.dir).length, 'coming out no smaller as it\'s made: stopped there, the original kept', jg)
      // An error naming where things are on this computer: said without the folders.
      kit.enc({ mode: 'fail', saysPath: true })
      const P = await kit.videoMeeting('Says a path', { bytes: 41.4e6, seconds: 600 })
      await kit.reduce(P.id)
      const jp = await kit.ended(P.id)
      const vp = (await api(`/meetings/${P.id}`)).videos[0]
      ok(jp?.state === 'failed' && /video-1\.mp4/.test(jp.why) && !jp.why.includes(kit.data) && !vp.reduceFailed?.why.includes('/') && !JSON.stringify(await api('/meeting-videos/reduce')).includes(kit.data), 'an error saying where a file is: said by its name, not the folders it\'s in', jp?.why)
      // A video whose sound didn't come through: not used.
      kit.enc({ mode: 'nosound', seconds: 600, bytes: 6e6 })
      const S = await kit.videoMeeting('Loses its sound', { bytes: 41.4e6, seconds: 600 })
      const s0 = sha(S.file)
      await kit.reduce(S.id)
      const js = await kit.ended(S.id)
      ok(js?.state === 'failed' && /its sound didn't come through/.test(js.why) && sha(S.file) === s0, 'its sound lost on the way: not used, the original kept', js)
      // One cut off when Bridge AI closed while it recorded: made smaller, and still says it was cut off.
      kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 2, stepMs: 100 })
      const C = await kit.videoMeeting('Cut off', { bytes: 41.4e6, seconds: 600 })
      const vj = path.join(C.dir, 'videos.json')
      fs.writeFileSync(vj, JSON.stringify(JSON.parse(fs.readFileSync(vj, 'utf8')).map((v) => ({ ...v, state: 'recording', endedAt: undefined, lastAt: new Date(Date.now() - 120e3).toISOString() }))))
      ok((await api(`/meetings/${C.id}`)).videos[0].state === 'cut', '(a video cut off when Bridge AI closed)')
      await kit.reduce(C.id)
      const jc = await kit.ended(C.id)
      const vc = (await api(`/meetings/${C.id}`)).videos[0]
      ok(jc?.state === 'done' && vc.bytes === 6e6 && vc.state === 'cut' && /closed while the screen was recorded/.test(vc.why || ''), 'one cut off when Bridge AI closed: made smaller, still saying it was cut off', { jc, vc })
      // Ones that couldn't be made smaller are left out of Reduce all (each says why on its Video view).
      ok(await candidates() === cand0 && (await Promise.all([G, P, S].map(async (x) => !!(await api(`/meetings/${x.id}`)).videos[0].reduceFailed))).every(Boolean), 'Reduce all leaves out the ones that couldn\'t be made smaller before', { cand0, now: await candidates() })
      // A list naming a file that isn't one of its videos: refused.
      const O = await kit.videoMeeting('Odd list', { bytes: 41.4e6, seconds: 600 })
      const oj = path.join(O.dir, 'videos.json')
      fs.writeFileSync(oj, JSON.stringify(JSON.parse(fs.readFileSync(oj, 'utf8')).map((v) => ({ ...v, file: '../../escape.mp4' }))))
      const odd = await refused(kit.reduce(O.id))
      ok(odd?.status === 404 && !kit.starts().some((x) => x.args.some((a) => a.includes('escape.mp4'))) && await candidates() === cand0, 'a list naming a file that isn\'t one of its videos: refused, nothing run, and left out of Reduce all', odd?.message)
    })

    // ---------- avconvert (a Mac without ffmpeg), and neither ----------
    await part('avconvert', async () => {
      const av = await kitWith('meeting-video-reduce-av', 'BRIDGE_AVCONVERT')
      try {
        av.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 4, stepMs: 150 })
        ok((await av.api('/meeting-videos/reduce')).encoder === 'avconvert', "without ffmpeg on a Mac: macOS's own converter")
        const M = await av.videoMeeting('With macOS\'s converter', { bytes: 41.4e6, seconds: 600 })
        await av.reduce(M.id)
        const j = await av.ended(M.id)
        const v = (await av.api(`/meetings/${M.id}`)).videos[0]
        const made = av.starts().find((x) => !x.check)?.args || []
        const out = made[made.indexOf('--output') + 1] || ''
        ok(j?.state === 'done' && v.reduced?.by === 'avconvert' && v.bytes === 6e6 && fs.statSync(M.file).size === 6e6 && !av.leftover(M.dir).length, 'made smaller with it, in its place (an MP4, as it was)', { j, v })
        ok(JSON.stringify(made) === JSON.stringify(['--source', M.file, '--output', out, '--preset', 'PresetAppleM4V720pHD', '--progress']) && /^\.reducing-[\w-]{6,}$/.test(path.basename(path.dirname(out))) && path.dirname(path.dirname(out)) === M.dir && path.basename(out) === 'video.m4v', 'given fixed arguments: Apple\'s 720p preset for Small, into a folder of its own beside it', made)
        const chk = av.starts().find((x) => x.check)?.args || []
        ok(chk[chk.indexOf('--source') + 1] === out && chk[chk.indexOf('--preset') + 1] === 'Preset640x480' && chk.includes('--duration') && chk[chk.indexOf('--duration') + 1] === '1' && !chk.includes('--replace'), 'and checked: its last second played', chk)
        const F = await av.videoMeeting('Full, to Medium', { bytes: 120e6, seconds: 600, size: 'full' })
        await av.reduce(F.id, { to: 'medium' })
        await av.ended(F.id)
        ok(av.starts().filter((x) => !x.check).at(-1)?.args.includes('PresetAppleM4V1080pHD') && (await av.api(`/meetings/${F.id}`)).videos[0].size === 'medium', 'Medium: Apple\'s 1080p preset')
        av.enc({ mode: 'noplay', seconds: 600, bytes: 6e6 })
        const N = await av.videoMeeting('Doesn\'t play', { bytes: 41.4e6, seconds: 600 })
        const n0 = sha(N.file)
        await av.reduce(N.id)
        const jn = await av.ended(N.id)
        ok(jn?.state === 'failed' && /didn't pass its check \(it doesn't play through: failed with error:Invalid sample cursor\./.test(jn.why) && sha(N.file) === n0, 'one that doesn\'t play: the original kept', jn)
        const W = await av.videoMeeting('From Firefox', { bytes: 20e6, seconds: 300, ext: 'webm' })
        const no = await refused(av.reduce(W.id))
        ok(no?.j?.code === 'webm' && /^This video is a WebM \(recorded in Firefox\), which macOS's own converter can't read\. Install ffmpeg to reduce it \(brew install ffmpeg\), then try again\.$/.test(no.message), 'a WebM: macOS\'s converter can\'t read it, so it says to install ffmpeg', no?.message)
      } finally { av.stop() }
      const none = await kitWith('meeting-video-reduce-none', null)
      try {
        const st = await none.app('/meeting-videos/reduce')
        ok(st.encoder === null && /^Reduce size needs ffmpeg on this computer\. Install it/.test(st.why), 'neither here: it says why, and what to install', st)
        const M = await none.videoMeeting('Nothing to make it with', { bytes: 41.4e6, seconds: 600 })
        const no = await refused(none.reduce(M.id))
        ok(no?.j?.code === 'encoder' && no.message === st.why && !none.starts().length, 'and asked anyway: the same, nothing run')
        const x = await page(b, none.url, { store: { 'cc-rail-meetings': true }, before: (c) => asWindow(c, none.window()) })
        await x.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
        await until(async () => { await x.p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), M.id); return x.p.locator('.mt-video-reduce').isVisible() }, 15000, 1000)
        await x.p.locator('.mt-video-reduce').click()
        const why = x.p.locator('.mt-reduce [data-why="encoder"]')
        ok(!!(await until(() => why.isVisible(), 8000)) && /^Reduce size needs ffmpeg on this computer\./.test(await why.innerText()) && await x.p.locator('.mt-reduce .btn.primary').isDisabled(), 'and in the Video view: why, with Reduce size off', await x.p.locator('.mt-reduce').innerText().catch(() => ''))
        await shot(x.p, 'reduce-no-encoder')
        await x.ctx.close()
      } finally { none.stop() }
    })
  }

  // ---------- In the app ----------
  const openMeeting = (p, id, sel = '.mt-view') => until(async () => { await p.evaluate((m) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: m } })), id); return p.locator(sel).first().isVisible() }, 15000, 1000)
  await part('the Video view', async () => {
    const U = await kit.videoMeeting('Design review', { bytes: 41.4e6, seconds: 600 })
    const { ctx, p, errors } = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: (c) => asWindow(c, WINDOW) })
    await p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    // (In the header's line under the meeting's name, which a window this wide cuts short: by its words.)
    const chip = p.locator('.mt-video-reduce')
    const words = async () => ((await chip.count()) ? (await chip.first().textContent({ timeout: 1000 }).catch(() => '')).trim() : '')
    ok(!!(await openMeeting(p, U.id, '.mt-video-reduce')) && /^Reduce size · about 14 MB$/.test(await words()) && /^About 14 MB at Small instead of 41 MB\. Click to make it smaller\.$/.test(await chip.getAttribute('title')), "the meeting's details: Reduce size beside how much room its video takes", await chip.getAttribute('title').catch(() => ''))
    await shot(p, `${tag}reduce-details`)
    await chip.click()
    const panel = p.locator('.mt-video-view .mt-reduce')
    ok(!!(await until(() => panel.isVisible(), 8000)), 'a click: the Video view, with Reduce size open')
    const text = await panel.innerText()
    ok(/41 MB now\. At Small, about 14 MB\./.test(text) && /Small · about 14 MB/.test(text) && /Medium · about 30 MB/.test(text) && /It's made again on this computer with ffmpeg, then checked before it takes this one's place\. If anything goes wrong, this one stays as it is\./.test(text), 'how big it is now, about how big at Small and at Medium, and how it\'s done', text)
    await p.locator('.mt-video-view').scrollIntoViewIfNeeded().catch(() => {})
    await shot(p, `${tag}reduce-panel`)
    if (which === 'chromium') {
      await p.emulateMedia({ colorScheme: 'dark' })
      await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('cc-appearance') || '{}'); localStorage.setItem('cc-appearance', JSON.stringify({ ...v, mode: 'dark' })); window.dispatchEvent(new StorageEvent('storage', { key: 'cc-appearance' })) })
      await sleep(400)
      await shot(p, 'reduce-panel-dark')
    }
    // Medium picked, then Small again; then made smaller, how it's going, and how it went.
    await panel.locator('.mt-reduce-sizes button', { hasText: 'Medium' }).click()
    ok(/41 MB now\. At Medium, about 30 MB\./.test(await panel.innerText()), 'Medium picked: about how big at Medium')
    await panel.locator('.mt-reduce-sizes button', { hasText: 'Small' }).click()
    kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 10, stepMs: 400 })
    await panel.locator('.btn.primary', { hasText: 'Reduce size' }).click()
    const going = p.locator('.mt-video-view .mt-reduce[data-state="reducing"]')
    ok(!!(await until(async () => /^Making it smaller… [1-9]\d?%$/.test((await going.locator('.mt-reduce-now').innerText().catch(() => '')).trim()), 8000, 100)) && await going.locator('button', { hasText: 'Cancel' }).isVisible(), 'how it\'s going, with Cancel', await panel.innerText().catch(() => ''))
    ok(!!(await until(async () => /^Reducing · \d+%$/.test(await words()), 3000, 100)), 'and in its details too', await words())
    ok((await p.locator('.mt-video-view video').count()) === 1, 'the video once in the view, smaller while it\'s open', await p.locator('.mt-video-view video').count())
    await shot(p, `${which === 'chromium' ? '' : tag}reduce-going${which === 'chromium' ? '-dark' : ''}`)
    if (which === 'chromium') {
      await p.emulateMedia({ colorScheme: 'light' })
      await p.evaluate(() => { const v = JSON.parse(localStorage.getItem('cc-appearance') || '{}'); localStorage.setItem('cc-appearance', JSON.stringify({ ...v, mode: 'light' })); window.dispatchEvent(new StorageEvent('storage', { key: 'cc-appearance' })) })
    }
    const said = p.locator('.mt-msg', { hasText: 'Reduced from 41 MB to 6 MB.' })
    ok(!!(await until(() => said.isVisible(), 15000)) && fs.statSync(U.file).size === 6e6, 'done: Reduced from 41 MB to 6 MB, the computer\'s file in place', await p.locator('.mt-msg').innerText().catch(() => ''))
    const meta = p.locator('.mt-video-meta')
    ok((await p.locator('.mt-video-view video').count()) === 1, 'still one video in the view, the smaller one', await p.locator('.mt-video-view video').count())
    ok(!!(await until(async () => /Reduced from 41 MB to 6 MB\./.test(await meta.innerText()) && /6 MB/.test(await meta.innerText()), 8000)) && !(await p.locator('.mt-video-view .mt-reduce').count()) && !(await p.locator('.mt-reduce-open').count()) && !(await chip.count()), 'and under the video: how big it is now and that it was made smaller, with nothing more to reduce', await meta.innerText())
    await p.locator('.mt-video-view').evaluate((e) => { e.scrollTop = 0 }).catch(() => {})
    await sleep(300)
    await shot(p, `${tag}reduce-done`)

    // Failing, and Cancel: said, the video as it was.
    const U2 = await kit.videoMeeting('Planning', { bytes: 41.4e6, seconds: 600 })
    const u0 = sha(U2.file)
    kit.enc({ mode: 'fail' })
    await openMeeting(p, U2.id, '.mt-video-reduce')
    await p.locator('.mt-video-reduce').click()
    await panel.waitFor({ timeout: 8000 })
    await panel.locator('.btn.primary', { hasText: 'Reduce size' }).click()
    const why = panel.locator('.mt-reduce-why')
    ok(!!(await until(async () => /ffmpeg couldn't make it smaller: Conversion failed/.test(await why.innerText().catch(() => '')), 10000)) && sha(U2.file) === u0, 'failing: it says why, the video as it was', await panel.innerText().catch(() => ''))
    await shot(p, `${tag}reduce-failed`)
    kit.enc({ mode: 'hang' })
    await panel.locator('.btn.primary', { hasText: 'Reduce size' }).click()
    await until(() => going.isVisible(), 8000)
    await going.locator('button', { hasText: 'Cancel' }).click()
    ok(!!(await until(async () => /Stopped\. The video is as it was\./.test(await panel.innerText().catch(() => '')), 10000)) && sha(U2.file) === u0, 'Cancel: stopped, the video as it was', await panel.innerText().catch(() => ''))
    await panel.locator('button', { hasText: 'Cancel' }).click()
    ok(!!(await until(async () => /Reduce size didn't make it smaller: ffmpeg couldn't make it smaller/.test(await p.locator('.mt-reduce-failed').innerText().catch(() => '')), 5000)), 'closed: how the last one went stays under the video', await p.locator('.mt-video-view').innerText().catch(() => ''))
    // A video only seconds long: how much room it takes, in KB (it said "0 MB").
    const Q = await kit.videoMeeting('Quick look', { bytes: 120e3, seconds: 5, size: 'small' })
    const room = p.locator('.mt-video-room')
    const roomSays = await until(async () => { await openMeeting(p, Q.id, '.mt-video-room'); const s = ((await room.first().textContent({ timeout: 1000 }).catch(() => '')) || '').trim(); return s === '120 KB' && s }, 10000, 500)
    ok(!!roomSays, 'a video of 120 KB: its details say 120 KB, not 0.1 MB or 0 MB', await room.first().textContent({ timeout: 1000 }).catch(() => ''))
    ok(withoutCutOff(errors).length === 0, 'no page errors', errors)
    await ctx.close()

    // A browser tab: where it works instead.
    const tab = await page(b, kit.url, { store: { 'cc-rail-meetings': true } })
    await tab.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    await openMeeting(tab.p, U2.id, '.mt-video-reduce')
    await tab.p.locator('.mt-video-reduce').click()
    const person = tab.p.locator('.mt-reduce [data-why="person"]')
    ok(!!(await until(() => person.isVisible(), 8000)) && (await person.innerText()).trim() === "Reduce size works in Bridge AI's own window on Studio, or on a phone paired with it." && await tab.p.locator('.mt-reduce .btn.primary').isDisabled(), 'in a browser tab: where it works instead, and Reduce size off', await tab.p.locator('.mt-reduce').innerText().catch(() => ''))
    await shot(tab.p, `${tag}reduce-browser-tab`)
    await tab.ctx.close()
  })

  await part('Reduce all videos', async () => {
    for (const [title, bytes] of [['Standup', 30e6], ['Roadmap', 52e6]]) await kit.videoMeeting(title, { bytes, seconds: 600 })
    const x = await page(b, kit.url, { store: { 'cc-rail-meetings': true }, before: (c) => asWindow(c, WINDOW) })
    await x.p.waitForSelector('.rail-nav-row', { timeout: 15000 }).catch(() => {})
    const box = x.p.locator('[data-setting="reduce-videos"]')
    await until(async () => { if (!(await x.p.locator('.modal.settings').count())) await x.p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'reduce-videos' } }))); return box.isVisible() }, 20000, 1000)
    const all = (await kit.app('/meeting-videos/reduce?to=small')).all
    const words = await box.innerText()
    // (Planning couldn't be made smaller above, so it's left out: two at least.)
    ok(all.over >= 2 && new RegExp(`${all.count} videos of the screen take [\\d.]+ (MB|GB) on this computer\\. ${all.over} are bigger than Small makes them: about \\d+ MB instead of [\\d.]+ (MB|GB)\\.`).test(words), 'Settings › Reduce all videos: how many videos, how big, and about how big those above Small would be', words)
    const pick = await pickClear(box)
    ok(pick.ok, 'its Bigger than pick: Small and Medium each clear of the pick\'s chevron', pick)
    await box.scrollIntoViewIfNeeded()
    await shot(x.p, `${tag}reduce-all`)
    await box.locator('button', { hasText: 'Reduce all videos…' }).click()
    const ask = box.locator('.mt-reduce-ask')
    ok(new RegExp(`^Make ${all.over} videos smaller, at Small\\? About \\d+ MB instead of [\\d.]+ (MB|GB)\\.`).test(await ask.innerText()), 'asked first, with about how much room it gives back', await ask.innerText())
    await shot(x.p, `${tag}reduce-all-ask`)
    kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 6, stepMs: 300 })
    await ask.locator('.btn.primary').click()
    const going = box.locator('.mt-reduce[data-state="reducing"]')
    ok(!!(await until(async () => new RegExp(`^Making videos smaller: \\d of ${all.over}`).test((await going.innerText().catch(() => '')).trim()), 10000, 100)), 'how it\'s going: which of how many, with Cancel', await box.innerText().catch(() => ''))
    await shot(x.p, `${tag}reduce-all-going`)
    const result = box.locator('.mt-reduce-done')
    ok(!!(await until(async () => new RegExp(`^Reduced ${all.over} videos from [\\d.]+ (MB|GB) to \\d+ MB\\.`).test(await result.innerText().catch(() => '')), 60000, 300)), 'then how it went', await box.innerText().catch(() => ''))
    await shot(x.p, `${tag}reduce-all-done`)
    ok(withoutCutOff(x.errors).length === 0, 'no page errors', x.errors)
    await x.ctx.close()
  })

  // ---------- A phone paired through the relay ----------
  await part('on a phone', async () => {
    await until(async () => (await api('/relay')).online, 20000)
    for (const mode of which === 'chromium' ? ['light', 'dark'] : ['light']) {
      const P = await kit.videoMeeting(mode === 'light' ? 'Customer call' : 'Customer call, again', { bytes: 41.4e6, seconds: 600 })
      const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
      await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
      await phoneNotes(ctx)
      const ph = await ctx.newPage()
      const errs = []
      ph.on('pageerror', (e) => errs.push(e.message))
      const before = new Set((await api('/relay')).devices.map((x) => x.id))
      await ph.goto(`${relay.url}/#pair=${(await api('/relay/pair', {})).pairing.code}`)
      await ph.locator('#pair-go').click({ timeout: 15000 })
      const frame = () => ph.frames().find((f) => f !== ph.mainFrame() && f.url().startsWith(relay.url))
      const opened = await until(() => frame()?.locator('.tabbar button').count(), 40000)
      const dev = await until(async () => (await api('/relay')).devices.find((x) => !before.has(x.id) && x.kind !== 'computer'), 15000, 200)
      if (dev) await until(() => kit.you(`/relay/devices/${dev.id}/keep`, {}).then(() => true, () => false), 10000, 200)
      const fr = frame()
      ok(!!opened && !!dev, `paired through the relay: the phone shows Bridge AI from the computer (${mode})`, opened && dev ? null : await phoneSaw(ph))
      if (!opened || !dev) { await ctx.close(); continue }
      const chip = fr.locator('.mt-video-reduce')
      await until(async () => { await fr.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id } })), P.id); return fr.locator('.mt-top').isVisible() }, 20000, 1000)
      // (A finished meeting opens on its summary there: its details are under the row over it.)
      if (!(await chip.isVisible())) await fr.locator('.mt-top').click({ timeout: 10000 }).catch(() => {})
      await until(() => chip.isVisible(), 8000)
      ok(await chip.isVisible() && /Reduce size/.test(await chip.innerText()), `on the phone: Reduce size in the meeting's details (${mode})`)
      await chip.click()
      const panel = fr.locator('.mt-video-view .mt-reduce')
      await panel.waitFor({ timeout: 10000 }).catch(() => {})
      // (Its first line comes before what can be done about it, asked of the computer through the relay.)
      await until(async () => /with ffmpeg/.test(await panel.innerText().catch(() => '')) && await panel.locator('.btn.primary').isEnabled().catch(() => false), 10000)
      const text = await panel.innerText().catch(() => '')
      ok(/41 MB now\. At Small, about 14 MB\./.test(text) && /Small · about 14 MB/.test(text) && /It's made again on Studio with ffmpeg/.test(text) && await panel.locator('.btn.primary').isEnabled(), `the sizes, and that it's made on the computer, Studio (${mode})`, text)
      await panel.evaluate((e) => e.scrollIntoView({ block: 'center' })).catch(() => {})
      await sleep(300)
      const faults = await phoneFaults(fr, '.mt-video-view .mt-reduce')
      ok(!Object.keys(faults).length, `it fits the phone, every target whole and uncovered (${mode})`, faults)
      await sleep(300)
      await shot(ph, `${tag}reduce-phone-${mode}`)
      if (mode === 'light') {
        kit.enc({ mode: 'ok', seconds: 600, bytes: 6e6, steps: 4, stepMs: 300 })
        await panel.locator('.btn.primary', { hasText: 'Reduce size' }).click()
        ok(!!(await until(async () => /Reduced from 41 MB to 6 MB\./.test(await fr.locator('.mt-msg').innerText().catch(() => '')), 20000)) && fs.statSync(P.file).size === 6e6 && (await api(`/meetings/${P.id}`)).videos[0].reduced?.by === 'ffmpeg', 'started on the phone, made on the computer: in place there, and the phone says so', await fr.locator('.mt-msg').innerText().catch(() => ''))
        await fr.evaluate(() => { for (const e of [document.scrollingElement, ...document.querySelectorAll('.mt-page, .mt-notes')]) if (e) e.scrollTop = 0 }).catch(() => {})
        await sleep(500)
        await shot(ph, `${tag}reduce-phone-done`)
        // Settings › Reduce all videos there: the computer's videos, and what's above Small.
        const box = fr.locator('[data-setting="reduce-videos"]')
        await until(async () => { if (!(await fr.locator('.modal.settings').count())) await fr.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'reduce-videos' } }))); return box.isVisible() }, 20000, 1000)
        ok(/\d+ videos of the screen take [\d.]+ (MB|GB) on Studio\./.test(await box.innerText().catch(() => '')) && await box.locator('button', { hasText: 'Reduce all videos…' }).isVisible(), 'on the phone, Settings › Reduce all videos: the computer\'s videos and their sizes', await box.innerText().catch(() => ''))
        await box.evaluate((e) => e.scrollIntoView({ block: 'center' })).catch(() => {})
        await sleep(300)
        const f2 = await phoneFaults(fr, '[data-setting="reduce-videos"]')
        ok(!Object.keys(f2).length, 'and it fits the phone, every target whole and uncovered', f2)
        const pick2 = await pickClear(box)
        ok(pick2.ok, 'and its Bigger than pick on the phone: each word clear of the chevron', pick2)
        await shot(ph, `${tag}reduce-all-phone`)
      }
      ok(!errs.length, `no page errors on the phone (${mode})`, errs)
      await ctx.close()
    }
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  await b.close()
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
