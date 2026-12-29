// Share from the phone (src/share/out.js, ShareOut.jsx; meetings/share.jsx, studio/share.jsx;
// server/meetsound.js), in the browser named by BRIDGE_TEST_BROWSER at a phone's 390 px: the phone
// page paired with a Bridge AI ("Studio") through a relay (stand-ins/relay.mjs). A meeting with a
// summary, a picture of the screen, both sides' sound (a WAV each: no ffmpeg on the kit's PATH, so a
// Mac's afconvert makes it an M4A, elsewhere a WAV) and two videos of the screen (3 MB, and one said
// to be 150 MB). The phone's share sheet is stood in for each way: a browser's (the Web Share API,
// its navigator.share), the iPhone app's (Bridge AI's frame's bridgeNative, its save: the computer's
// file taken over the link, with how far it's got, then the share sheet; Cancel stops it) and the
// Android app's (the phone page's window.bridgeTools channel, as PhoneTools.kt answers: share, and a
// big file a part at a time, part and drop), none of their Swift or Kotlin run.
//   Nothing goes anywhere without a pick: the meeting's ⋯ › Share… lists Notes as PDF and as Word,
//   the recording's sound and each video, each with its size, and nothing is fetched or shared until
//   one is picked. A phone not kept yet is told to keep it for the sound (Pass It's rule: the server's
//   shareAsker); kept, the sound is one file of both sides, and reaches the share call named after
//   the meeting with its kind, byte for byte the computer's. The PDF is made on the phone, in the
//   meeting's order (exporting.js). A video past 100 MB says how big it is and that the sound or the
//   notes are quicker, and Cancel there fetches nothing. A share sheet closed with nothing picked says
//   so. No Web Share: it downloads, and says so.
//   The iPhone app: the sound goes to the app's own save (the address it takes is the computer's
//   file), the video comes with its progress and Cancel stops it (the app is told, and deletes what it
//   had); the notes, with an app from before its own tools, are kept on the computer first, as Save
//   as PDF is, and the app takes them from there.
//   The Android app: the notes as Word handed over whole; the 3 MB video a part at a time (2 MB, then
//   1 MB) and put back together byte for byte; Cancel part way has the app drop what it had; an app
//   from before parts, a big one is too big, and says to update.
//   The rules: through the link itself (test/lib/linkclient.mjs), a phone paired and not kept is
//   refused the sound (and, as today, not the video), kept it gets both, kept out it gets neither and
//   the page says why.
//   A file in Files: Share… in its menu and in Quick Look; a tool's result: Share beside Save. A
//   name with a right-to-left mark or a hidden character reaches the share sheet without them. Light
//   and dark; the sheet's targets 40 px and more, nothing past the screen; the tab bar as it was.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, startRelay, checks, until, browser, shot, phoneNotes, phoneSaw, phoneFaults, browserNotice, sleep, tapPlace, IS_MAC, ROOT, TEST } from '../lib/harness.mjs'
import { linkAs } from '../lib/linkclient.mjs'
import { ballPng, wordDoc } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('phone-share-out')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
let relay = null
let kit = null
try {
  relay = await startRelay('phone-share-out')
  kit = await startKit('phone-share-out', {
    env: ({ data, bin }) => {
      fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
      // (The Mac's tools helper stood in for, for a tool run from the phone.)
      const h = path.join(bin, 'bridgetools')
      fs.writeFileSync(h, `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
      return { BRIDGE_COMPUTER_NAME: 'Studio', BRIDGE_FFMPEG: 'none', BRIDGE_TOOLS_HELPER: h }
    },
  })
  const api = kit.api
  await api('/setup', { name: 'Tester' })
  ok(!!(await until(async () => (await api('/relay')).online, 20000)), 'Studio is connected to its relay')
  const origin = new URL(relay.url).origin

  // ---------- A meeting with notes, a picture, both sides' sound and two videos ----------
  const M = await api('/meetings', { title: 'Pricing review', call: false, event: { title: 'Pricing review', attendees: ['Priya Shah'] } })
  await api(`/meetings/${M.id}/stop`, {})
  const dir = path.join(kit.data, 'meetings', M.id)
  fs.writeFileSync(path.join(dir, 'summary.md'), '## Summary\n- Pricing goes up in March.\n\n## Action items\n- [ ] You: send the deck to Priya\n')
  fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${[{ src: 'you', t0: 1, t1: 3, text: 'Shall we raise it in March?', engine: 'test' }, { src: 'them', t0: 3, t1: 5, text: 'March works for us.', engine: 'test' }].map((x) => JSON.stringify(x)).join('\n')}\n`)
  await ballPng(path.join(kit.home, 'ball.png'))
  await fetch(`${kit.url}/api/meetings/${M.id}/captures?kind=screen&t=2&note=The+price+slide`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: fs.readFileSync(path.join(kit.home, 'ball.png')) })
  const RATE = 16000
  const tone = (hz, s) => { const n = Math.round(s * RATE); const w = Buffer.alloc(44 + n * 2); w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVE', 8); w.write('fmt ', 12); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(RATE, 24); w.writeUInt32LE(RATE * 2, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / RATE) * 6000), 44 + i * 2); return w }
  fs.writeFileSync(path.join(dir, 'audio-you.wav'), tone(440, 3))
  fs.writeFileSync(path.join(dir, 'audio-them.wav'), tone(330, 5))
  const mp4 = (n) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), crypto.randomBytes(n - 12)])
  const video1 = mp4(3 * 1024 * 1024)
  const video2 = mp4(26 * 1024 * 1024)
  fs.writeFileSync(path.join(dir, 'video-1.mp4'), video1)
  fs.writeFileSync(path.join(dir, 'video-2.mp4'), video2)
  const at = new Date().toISOString()
  const v = (id, bytes) => ({ id, file: `video-${id}.mp4`, type: 'video/mp4', t: 0, at, lastAt: at, endedAt: at, bytes, seconds: 5, seq: 3, state: 'done', why: null, label: '', sound: 'mic', size: 'medium' })
  fs.writeFileSync(path.join(dir, 'videos.json'), JSON.stringify([v('1', video1.length), v('2', 150e6)]))
  const soundFile = () => { const d = path.join(kit.data, 'cache', 'meetsound'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.endsWith('.json')).map((f) => path.join(d, f))[0] || null : null }
  const ext = IS_MAC ? 'm4a' : 'wav'

  // ---------- The server: what can be shared, and the sound as one file ----------
  const info = await api(`/meetings/${M.id}/share`)
  ok(info.notes.name === 'Pricing review-summary' && info.notes.pictures === 1 && info.notes.pdf > 0 && info.sound?.seconds === 5 && info.sound.ext === ext && !info.sound.exact && info.videos.length === 2 && info.videos[1].bytes === 150e6,
    'what a meeting can share: its notes (with their picture), its sound (5 s, about how big until it\'s made) and both videos', info)
  ok(soundFile() === null, 'and nothing is made until something is picked')

  // ---------- Phones, paired through the relay ----------
  const ctxOf = async ({ mode = 'light', ua = null, init = null, downloads = false, size = { width: 390, height: 844 } } = {}) => {
    const ctx = await b.newContext({ viewport: size, isMobile: which === 'chromium', hasTouch: true, deviceScaleFactor: 2, colorScheme: mode, acceptDownloads: downloads, ...(ua ? { userAgent: ua } : {}) })
    await ctx.addInitScript((look) => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })); localStorage.setItem('cc-appearance', JSON.stringify({ mode: look, theme: 'sky', text: 'm' })) } catch { /* no storage */ } }, mode)
    await phoneNotes(ctx)
    if (init) await ctx.addInitScript(init, origin)
    return ctx
  }
  const errors = []
  const pair = async (ctx) => {
    const code = (await api('/relay/pair', {})).pairing.code
    const p = await ctx.newPage()
    p.on('pageerror', (e) => { if (!browserNotice(e.message)) errors.push(`${which}: ${e.message}`) })
    await p.goto(`${relay.url}/#pair=${code}`, { waitUntil: 'commit' })
    await p.locator('#pair-go').click({ timeout: 15000 })
    const app = () => p.frames().find((f) => f !== p.mainFrame() && f.url().startsWith(relay.url))
    const opened = await until(() => app()?.evaluate(() => fetch('/api/version').then((x) => x.ok)), 30000, 200)
    if (!opened) return { p, f: null, saw: await phoneSaw(p) }
    const phone = (await api('/relay')).devices.filter((d) => d.kind !== 'computer').sort((a, c) => String(a.addedAt).localeCompare(String(c.addedAt))).at(-1)
    return { p, f: app(), id: phone?.id }
  }
  const sheet = (f) => f.locator('.so-sheet')
  const row = (f, key) => f.locator(`.so-row[data-share="${key}"]`)
  const said = (f, re, ms = 30000) => until(async () => { const x = await f.locator('.so-said').innerText().catch(() => ''); return re.test(x) && x }, ms, 150)
  const openShare = async (f) => {
    if (await sheet(f).isVisible().catch(() => false)) return
    await f.locator('.pane-head button[aria-label="More actions"]').click({ timeout: 15000 })
    await f.locator('.menu .menu-item', { hasText: 'Share…' }).click({ timeout: 10000 })
    await sheet(f).waitFor({ timeout: 15000 })
    await row(f, 'pdf').waitFor({ timeout: 15000 })
  }
  const toMeeting = async (f) => {
    await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
    await f.locator('.mt-row-open', { hasText: 'Pricing review' }).click({ timeout: 15000 })
  }

  // ---------- A phone's browser with a share sheet for files (Web Share) ----------
  {
    const ctx = await ctxOf({
      init: (o) => {
        if (window === window.top || location.origin !== o) return
        window.__shared = []
        const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')
        Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: (d) => Array.isArray(d?.files) })
        Object.defineProperty(Navigator.prototype, 'share', {
          configurable: true,
          value: async (d) => {
            const f = d.files[0]
            const buf = await f.arrayBuffer()
            if (window.__answer === 'cancel') { window.__shared.push({ cancelled: true, name: f.name }); throw new DOMException('Share canceled', 'AbortError') }
            window.__shared.push({ name: f.name, type: f.type, size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf.slice(0, 12))), sha: hex(await crypto.subtle.digest('SHA-256', buf)) })
          },
        })
      },
    })
    const { p, f, id, saw } = await pair(ctx)
    ok(!!f, 'a phone\'s browser paired through the relay, Bridge AI open in it', saw)
    if (f) {
      await toMeeting(f)
      const tabs = await f.locator('.tabbar').boundingBox()
      await openShare(f)
      const rows = await f.locator('.so-row').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
      ok(rows.length === 5 && /^Notes as PDF About [\d.]+ (KB|MB) · 1 picture$/.test(rows[0]) && /^Notes as Word About/.test(rows[1]) && /^The recording's sound About [\d.]+ KB · 5 s$/.test(rows[2]) && /^The screen video 1 3 MB · 5 s$/.test(rows[3]) && /^The screen video 2 150 MB · 5 s$/.test(rows[4]),
        "⋯ › Share… lists the notes as PDF and Word, the recording's sound and each video, each with its size", rows)
      ok(/It comes to this phone first\. Nothing goes anywhere else until you pick where in the share sheet\./.test(await sheet(f).innerText()), 'and says nothing goes anywhere until you pick where')
      await sleep(400)
      ok((await f.evaluate(() => window.__shared.length)) === 0 && soundFile() === null, 'nothing is fetched or shared without a pick')
      const faults = await phoneFaults(f, '.so-sheet')
      ok(!Object.keys(faults).length, 'the sheet fits the phone: every target 40 px or more, nothing past the screen, nothing cut short or covered', faults)
      const sheetBox = await f.locator('.so-sheet').boundingBox()
      ok(sheetBox && Math.abs(sheetBox.y + sheetBox.height - 844) < 2 && sheetBox.width >= 389, 'it comes up from the bottom, the width of the phone', sheetBox)
      await sleep(300)
      await shot(p, `${tag}share-out-meeting`)

      // Not kept yet: the sound is refused, and why is said.
      await row(f, 'sound').locator('.so-pick').click()
      const notKept = await said(f, /Couldn't share/)
      ok(/^Couldn't share Pricing review\.(m4a|wav): Keep this phone in Bridge AI on Studio first, where it says it paired\.$/.test(notKept || ''), 'a phone not kept yet: the sound is refused, and it says to keep the phone first', notKept)
      await kit.you(`/relay/devices/${id}/keep`, {})

      // Kept: the sound, as one file of both sides.
      await row(f, 'sound').locator('.so-pick').click()
      const ready = await said(f, /^Ready\. Tap Share/)
      ok(!!ready && (await f.evaluate(() => window.__shared.length)) === 0, 'kept: the sound comes to the phone, and waits for a tap to share (a share follows a tap)', ready)
      await row(f, 'sound').locator('.so-ready button').click()
      await said(f, /^Shared Pricing review/)
      const made = soundFile()
      const kept = made ? fs.readFileSync(made) : null
      const s1 = (await f.evaluate(() => window.__shared))[0]
      ok(!!kept && s1?.name === `Pricing review.${ext}` && s1.type === (IS_MAC ? 'audio/mp4' : 'audio/wav') && s1.size === kept.length && s1.sha === sha(kept) && (IS_MAC ? s1.head.slice(4, 8) === 'ftyp' : s1.head.startsWith('RIFF')),
        `the recording's sound reaches the share sheet named after the meeting, as ${ext.toUpperCase()}, byte for byte the computer's`, { s1, size: kept?.length })
      if (!IS_MAC) ok(kept.length === 44 + 5 * RATE * 2, 'one file of both sides: as long as the longer (5 s)', kept.length)
      const info2 = await api(`/meetings/${M.id}/share`)
      ok(info2.sound.exact && info2.sound.size === kept.length, 'once made, its size is said exactly', info2.sound)

      // The notes as PDF, made on the phone.
      await row(f, 'pdf').locator('.so-pick').click()
      await said(f, /^Ready\. Tap Share Pricing review-summary\.pdf/, 60000)
      await row(f, 'pdf').locator('.so-ready button').click()
      await said(f, /^Shared Pricing review-summary\.pdf/)
      const s2 = (await f.evaluate(() => window.__shared)).at(-1)
      ok(s2?.name === 'Pricing review-summary.pdf' && s2.type === 'application/pdf' && s2.head.startsWith('%PDF-') && s2.size > 1000, 'the notes as PDF, made on the phone, reach the share sheet named as Save as PDF names them', s2)

      // A big video: how big, and the sound or the notes are quicker; Cancel there fetches nothing.
      await row(f, 'video-2').locator('.so-pick').click()
      const warn = await row(f, 'video-2').locator('.so-warn').innerText({ timeout: 5000 }).catch(() => '')
      ok(/This video is 150 MB; sending it to the phone may take a while\. The sound or the notes are quicker\./.test(warn) && /A smaller video size is a recording setting: Settings › Meetings & Voice › Meetings › Screen recording\./.test(warn),
        'a video past 100 MB says how big it is, that the sound or the notes are quicker, and where its size is set', warn)
      await shot(p, `${tag}share-out-warning`)
      await row(f, 'video-2').locator('.so-warn button', { hasText: 'Cancel' }).click()
      await sleep(400)
      ok(!(await row(f, 'video-2').locator('.so-warn').isVisible()) && !(await row(f, 'video-2').locator('.so-job').isVisible()), 'Cancel there: nothing comes')

      // A share sheet closed with nothing picked.
      await f.evaluate(() => { window.__answer = 'cancel' })
      await row(f, 'video-1').locator('.so-pick').click()
      await said(f, /^Ready\. Tap Share/)
      await row(f, 'video-1').locator('.so-ready button').click()
      const none = await said(f, /^Not shared/)
      ok(none === 'Not shared: nothing was picked.', 'the share sheet closed with nothing picked: it says so', none)
      await f.evaluate(() => { window.__answer = null })

      // The tab bar is as it was.
      await f.locator('.so-x').click()
      ok(!(await sheet(f).isVisible()) && JSON.stringify(await f.locator('.tabbar').boundingBox()) === JSON.stringify(tabs), 'closed, the tab bar is as it was', { tabs, now: await f.locator('.tabbar').boundingBox() })

      // Kept out (Which Devices May Connect, unticked) with the sheet open: the app says it isn't let
      // in, in place of everything, and nothing more comes to the phone.
      await openShare(f)
      const before = await f.evaluate(() => window.__shared.length)
      await kit.you('/remote/devices', { id, allowed: false })
      const out = await until(async () => { const x = await f.locator('.letin-screen').innerText().catch(() => ''); return /Studio hasn't let this device in/.test(x) && x }, 30000, 200)
      ok(!!out && !(await sheet(f).isVisible().catch(() => false)) && (await f.evaluate(() => window.__shared.length)) === before, 'a phone kept out: the app says Studio hasn\'t let it in, the sheet goes, and nothing more is shared', out)
    }
    await ctx.close()
  }

  // ---------- Dark, a tablet's width, and no Web Share: it downloads, and says so ----------
  {
    const ctx = await ctxOf({ mode: 'dark', downloads: true, size: { width: 820, height: 1180 }, init: (o) => { if (window !== window.top && location.origin === o) { try { delete Navigator.prototype.share; delete Navigator.prototype.canShare } catch { /* none */ } } } })
    const { p, f, id } = await pair(ctx)
    if (f) {
      await kit.you(`/relay/devices/${id}/keep`, {})
      await toMeeting(f)
      await openShare(f)
      await sleep(500) // (as it's come up)
      await shot(p, `${tag}share-out-meeting-dark`)
      const dl = p.waitForEvent('download', { timeout: 30000 }).catch(() => null)
      await row(f, 'sound').locator('.so-pick').click()
      const d = await dl
      const got = d && await d.path().then((x) => fs.readFileSync(x), () => null)
      const words = await said(f, /downloading/)
      ok(d?.suggestedFilename() === `Pricing review.${ext}` && !!got && sha(got) === sha(fs.readFileSync(soundFile())), 'a browser with no share sheet for files: the sound downloads to the phone', { name: d?.suggestedFilename(), size: got?.length })
      ok(words === `This browser can't share files, so Pricing review.${ext} is downloading to this phone.`, 'and says so', words)
    } else ok(false, 'the dark phone paired')
    await ctx.close()
  }

  // ---------- The iPhone app: its own save, then its share sheet ----------
  {
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
    const ctx = await ctxOf({
      ua: `Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) BridgeAIApp/${version} Mobile/15E148 Safari/604.1`,
      init: (o) => {
        if (window === window.top || location.origin !== o || window.bridgeNative) return
        window.__saves = []
        window.__cancels = []
        const stopped = new Set()
        const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('')
        window.bridgeNative = {
          platform: 'ios',
          post: (m) => {
            if (m?.type !== 'save') return
            if (m.cancel) { window.__cancels.push(m.cancel); stopped.add(m.cancel); return }
            const x = { id: m.id, url: m.url, name: m.name }
            window.__saves.push(x)
            const tell = (d) => window.dispatchEvent(new CustomEvent('bridge-save', { detail: { id: m.id, ...d } }))
            const u = new URL(m.url)
            if (u.origin !== location.origin || !/^\/(m\/[A-Za-z0-9_-]{1,20}\/)?api\//.test(u.pathname)) { x.refused = true; return }
            ;(async () => {
              const r = await fetch(u.pathname + u.search)
              if (!r.ok) { tell({ error: `Your computer answered ${r.status}` }); return }
              const total = Number(r.headers.get('content-length')) || 0
              const reader = r.body.getReader()
              const parts = []
              let got = 0
              for (;;) {
                if (stopped.has(m.id)) { x.deleted = true; return } // (the app deletes what it had)
                const { done: end, value } = await reader.read()
                if (end) break
                parts.push(value)
                got += value.byteLength
                tell({ got, total })
                if (window.__slow) await new Promise((res) => setTimeout(res, 250))
              }
              const all = new Uint8Array(got)
              let k = 0
              for (const q of parts) { all.set(q, k); k += q.byteLength }
              Object.assign(x, { size: got, sha: hex(await crypto.subtle.digest('SHA-256', all)) })
              tell({ done: true })
            })()
          },
        }
      },
    })
    const { p, f, id } = await pair(ctx)
    ok(!!f, 'the iPhone app (stood in for), paired through the relay')
    if (f) {
      await kit.you(`/relay/devices/${id}/keep`, {})
      // From the list: a meeting's own menu has Share… too.
      await f.locator('.tabbar button', { hasText: 'Meetings' }).click({ timeout: 15000 })
      await f.locator('.mt-row-open', { hasText: 'Pricing review' }).click({ button: 'right', timeout: 15000 })
      await f.locator('.ctx-menu button', { hasText: 'Share…' }).click({ timeout: 10000 })
      ok(await row(f, 'sound').waitFor({ timeout: 15000 }).then(() => true, () => false), "the meetings list: a meeting's own menu has Share…, the same sheet")
      await row(f, 'sound').locator('.so-pick').click()
      const inSheet = await said(f, /in the share sheet/)
      const s = (await f.evaluate(() => window.__saves))[0]
      const kept = fs.readFileSync(soundFile())
      ok(inSheet === `Pricing review.${ext} is in the share sheet: pick where it goes.` && new URL(s?.url).pathname === `/api/meetings/${encodeURIComponent(M.id)}/sound/file` && s.name === `Pricing review.${ext}` && s.sha === sha(kept),
        'the sound goes to the app\'s own save (the computer\'s file, over the link), then its share sheet', { inSheet, s })
      // The video, slowly: how far it's got, and Cancel.
      await f.evaluate(() => { window.__slow = true })
      await row(f, 'video-1').locator('.so-pick').click()
      const going = await until(async () => { const x = await row(f, 'video-1').locator('.so-job').innerText().catch(() => ''); return /\d+(\.\d+)? (KB|MB) of 3 MB/.test(x) && x }, 20000, 100)
      ok(!!going, 'the video comes with how far it\'s got', going)
      await shot(p, `${tag}share-out-progress`)
      await row(f, 'video-1').locator('.so-job button', { hasText: 'Cancel' }).click()
      const stoppedSaid = await said(f, /^Stopped/)
      await sleep(600)
      const st = await f.evaluate(() => ({ cancels: window.__cancels, saves: window.__saves }))
      const vsave = st.saves.find((x) => /videos\/1/.test(x.url))
      ok(stoppedSaid === 'Stopped. Nothing was shared.' && st.cancels.includes(vsave?.id) && vsave.deleted && !vsave.sha, 'Cancel: the app is told to stop, and deletes what it had of it', { stoppedSaid, st })
      await f.evaluate(() => { window.__slow = false })
      // The notes, with an app from before its own tools: kept on the computer first.
      await row(f, 'pdf').locator('.so-pick').click()
      const pdfSaid = await said(f, /in the share sheet/, 60000)
      const ps = (await f.evaluate(() => window.__saves)).at(-1)
      const exported = (await api(`/meetings/${M.id}`)).exported?.pdf
      ok(pdfSaid === 'Pricing review-summary.pdf is in the share sheet: pick where it goes.' && new URL(ps.url).pathname === `/api/meetings/${encodeURIComponent(M.id)}/export/pdf` && !!exported && ps.sha === sha(fs.readFileSync(exported)),
        'the notes, in an iPhone app from before its own tools: kept beside the meeting\'s note, as Save as PDF does, and the app takes them from there', { pdfSaid, ps, exported })
    }
    await ctx.close()
  }

  // ---------- The Android app: its share sheet, a big one a part at a time ----------
  const androidInit = (o) => {
    if (window === window.top) {
      if (location.origin !== o) return
      const st = window.__tools = { shared: [], parts: {}, drops: [], partsAsked: [], hasParts: true }
      const hex = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('')
      const unb64 = (s) => { const t = atob(s); const out = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) out[i] = t.charCodeAt(i); return out }
      const ch = {
        onmessage: null,
        postMessage(text) {
          const m = JSON.parse(text)
          const reply = (result, error) => setTimeout(() => ch.onmessage?.({ data: JSON.stringify(error ? { id: m.id, error } : { id: m.id, result }) }), 0)
          ;(async () => {
            if (m.op === 'caps') return reply({ save: true, share: true, copy: true, ...(st.hasParts ? { parts: true } : {}) })
            if (m.op === 'part') {
              if (st.slow) await new Promise((r) => setTimeout(r, 700))
              const have = st.parts[m.ref] || new Uint8Array(0)
              if (m.at !== have.length) return reply(null, 'A part of it went missing on the way. Try again.')
              const add = unb64(m.data)
              const next = new Uint8Array(have.length + add.length); next.set(have); next.set(add, have.length)
              st.parts[m.ref] = next
              st.partsAsked.push({ ref: m.ref, at: m.at, size: add.length })
              return reply({ got: next.length })
            }
            if (m.op === 'drop') { st.drops.push(m.ref); delete st.parts[m.ref]; return reply({ done: true }) }
            if (m.op === 'share') {
              const x = m.files[0]
              const bytes = x.ref ? st.parts[x.ref] : unb64(x.data)
              if (x.ref) delete st.parts[x.ref]
              st.shared.push({ name: x.name, type: x.type, ref: x.ref || null, size: bytes?.length ?? -1, head: bytes ? String.fromCharCode(...bytes.slice(0, 12)) : '', sha: bytes ? await hex(bytes) : null })
              return reply({ done: true })
            }
            reply(null, 'Unknown request')
          })()
        },
      }
      window.bridgeTools = ch
      return
    }
    if (location.origin === o) window.bridgeAndroid = { recording: () => {} }
  }
  {
    const ctx = await ctxOf({ init: androidInit })
    const { p, f, id } = await pair(ctx)
    ok(!!f, 'the Android app (stood in for), paired through the relay')
    if (f) {
      await kit.you(`/relay/devices/${id}/keep`, {})
      await toMeeting(f)
      await openShare(f)
      const tools = () => p.evaluate(() => window.__tools)
      await row(f, 'docx').locator('.so-pick').click()
      const w = await said(f, /in the share sheet/, 60000)
      const s1 = (await tools()).shared[0]
      ok(w === 'Pricing review-summary.docx is in the share sheet: pick where it goes.' && s1?.name === 'Pricing review-summary.docx' && s1.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && s1.head.startsWith('PK') && !s1.ref,
        'the notes as Word, made on the phone, handed to the app\'s share sheet whole, named and typed as a Word file', { w, s1 })
      await row(f, 'video-1').locator('.so-pick').click()
      await said(f, /in the share sheet/, 30000)
      const t1 = await tools()
      const s2 = t1.shared.at(-1)
      ok(s2?.name === 'Pricing review - screen 1.mp4' && s2.type === 'video/mp4' && !!s2.ref && s2.sha === sha(video1) && t1.partsAsked.map((x) => `${x.at}+${x.size}`).join(' ') === `0+${2 * 1024 * 1024} ${2 * 1024 * 1024}+${1024 * 1024}`,
        'the 3 MB video a part at a time (2 MB, then 1 MB), put back together byte for byte, then shared', { s2, parts: t1.partsAsked })
      // Cancel part way: the app drops what it had.
      await p.evaluate(() => { window.__tools.slow = true })
      await row(f, 'video-1').locator('.so-pick').click()
      await until(async () => (await tools()).partsAsked.length >= 3, 15000, 100)
      await row(f, 'video-1').locator('.so-job button', { hasText: 'Cancel' }).click()
      const st = await said(f, /^Stopped/)
      await sleep(1200)
      const t2 = await tools()
      const ref = t2.partsAsked.at(-1)?.ref
      ok(st === 'Stopped. Nothing was shared.' && t2.drops.includes(ref) && !t2.parts[ref] && t2.shared.length === 2, 'Cancel part way: nothing is shared, and the app drops what it had of it', { st, drops: t2.drops, ref })
      await p.evaluate(() => { window.__tools.slow = false })
      await shot(p, `${tag}share-out-android`)
    }
    await ctx.close()
  }
  {
    // An Android app from before parts: one too big to hand over whole says to update.
    const ctx = await ctxOf({ init: androidInit })
    const { p, f, id } = await pair(ctx)
    if (f) {
      await p.evaluate(() => { window.__tools.hasParts = false })
      await kit.you(`/relay/devices/${id}/keep`, {})
      await toMeeting(f)
      await openShare(f)
      await row(f, 'video-2').locator('.so-pick').click()
      await row(f, 'video-2').locator('.so-warn button', { hasText: 'Share the Video' }).click()
      const big = await said(f, /Couldn't share/)
      ok(/^Couldn't share Pricing review - screen 2\.mp4: Pricing review - screen 2\.mp4 is 27 MB: too big to share from this version of the app\. Update the Bridge AI app, or share something smaller\.$/.test(big || ''), 'an Android app from before parts: a 27 MB video is too big, and it says to update', big)
    } else ok(false, 'the older Android app paired')
    await ctx.close()
  }

  // ---------- The rules, through the link itself ----------
  {
    const code = (await api('/relay/pair', {})).pairing.code
    const c = await linkAs(relay.url, { code, name: 'Node phone' })
    ok(!c.refused && !!c.deviceId, 'a phone paired through the link', c.refused)
    if (c.deviceId) {
      const sound = () => c.request('GET', `/api/meetings/${encodeURIComponent(M.id)}/sound/file`, null, [['range', 'bytes=0-0']])
      const video = () => c.request('GET', `/api/meetings/${encodeURIComponent(M.id)}/videos/1`, null, [['range', 'bytes=0-0']])
      const a = await sound()
      const av = await video()
      ok(a.status === 403 && /Keep this phone in Bridge AI on Studio first/.test(a.json?.error || ''), 'not kept yet: the sound is refused (Pass It\'s rule), saying to keep it', a)
      ok(av.status === 206, 'and the video, as every download through the relay today, isn\'t (a phone paired and not kept yet can download)', av.status)
      await kit.you(`/relay/devices/${c.deviceId}/keep`, {})
      const b2 = await sound()
      ok(b2.status === 206, 'kept: the sound', b2.status)
      await kit.you('/remote/devices', { id: c.deviceId, allowed: false })
      const c3 = await sound()
      const cv = await video()
      ok(c3.status === 403 && c3.json?.code === 'notLetIn' && cv.status === 403 && cv.json?.code === 'notLetIn', 'kept out: neither, each refused saying it isn\'t let in', { c3, cv })
      c.close()
    }
  }

  // ---------- A file in Files, a Studio document and a tool's result ----------
  {
    const plans = path.join(kit.home, 'Plans')
    fs.mkdirSync(plans, { recursive: true })
    fs.writeFileSync(path.join(plans, 'budget.zip'), Buffer.concat([Buffer.from('PK\u0003\u0004'), crypto.randomBytes(40000)]))
    await ballPng(path.join(plans, 'Ball.png'))
    fs.writeFileSync(path.join(plans, 'notes.md'), '# Launch notes\n\nWe ship on **Tuesday**.\n\n- Write the post\n- Tell the team\n')
    await wordDoc(path.join(plans, 'report.docx'))
    const ctx = await ctxOf({
      init: (o) => {
        if (location.origin !== o) return
        try { localStorage.setItem('cc-fx-where:here', JSON.stringify({ root: 'home', path: 'Plans' })); localStorage.setItem('cc-fx-view', JSON.stringify('list')) } catch { /* no storage */ }
        if (window === window.top) return
        window.__shared = []
        Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: (d) => Array.isArray(d?.files) })
        Object.defineProperty(Navigator.prototype, 'share', { configurable: true, value: async (d) => { const buf = await d.files[0].arrayBuffer(); window.__shared.push({ name: d.files[0].name, type: d.files[0].type, size: buf.byteLength, head: String.fromCharCode(...new Uint8Array(buf.slice(0, 5))), text: d.files[0].type === 'text/markdown' ? new TextDecoder().decode(buf) : null }) } })
      },
    })
    const { p, f, id } = await pair(ctx)
    ok(!!f, 'a phone for Files, Studio and Tools')
    if (f) {
      await kit.you(`/relay/devices/${id}/keep`, {})
      const shared = () => f.evaluate(() => window.__shared)
      const shareReady = async (n) => { await said(f, /^Ready\. Tap Share/, 60000); await f.locator('.so-ready button').click(); await said(f, /^Shared /); return (await shared())[n] }
      await tapPlace(f, 'studio')
      const zipRow = f.locator('.fx-row[data-name="budget.zip"]')
      await zipRow.waitFor({ timeout: 20000 })
      await zipRow.click({ button: 'right' })
      await f.locator('.fx-menu button', { hasText: 'Share…' }).click({ timeout: 10000 })
      await sheet(f).waitFor({ timeout: 10000 })
      const z = await shareReady(0)
      ok(z?.name === 'budget.zip' && z.type === 'application/zip' && z.size === fs.statSync(path.join(plans, 'budget.zip')).size && z.head.startsWith('PK'), 'a file in Files: Share… in its menu, straight to the share sheet with its name, kind and every byte', z)
      await shot(p, `${tag}share-out-file`)
      await f.locator('.so-x').click()
      // Quick Look's own Share.
      await f.locator('.fx-row[data-name="Ball.png"]').click()
      await f.locator('.fx-ql-acts button[aria-label="Share…"]').click({ timeout: 10000 })
      const ball = await shareReady(1)
      ok(ball?.name === 'Ball.png' && ball.type === 'image/png' && ball.size === fs.statSync(path.join(plans, 'Ball.png')).size, 'and from Quick Look, its Share', ball)
      await f.locator('.so-x').click()
      await f.locator('.fx-ql-acts button[aria-label="Close"]').click()
      // A Studio document: as Word and as PDF, made on the phone.
      await f.locator('.fx-row[data-name="notes.md"]').click()
      await f.locator('.sd-shareout-btn').click({ timeout: 20000 })
      await row(f, 'docx').waitFor({ timeout: 10000 })
      const studioRows = await f.locator('.so-row').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
      await sleep(300)
      const early = await f.locator('.so-said').innerText().catch(() => '')
      ok(studioRows.join(' | ') === 'As PDF Made on this phone | As Word Made on this phone | As Markdown 1 KB' && !early, 'a Studio document: as PDF, as Word and as Markdown, and nothing under way until one is picked', { studioRows, early })
      await shot(p, `${tag}share-out-studio`)
      await row(f, 'docx').locator('.so-pick').click()
      const w = await shareReady(2)
      await row(f, 'pdf').locator('.so-pick').click()
      const pdf = await shareReady(3)
      ok(w?.name === 'notes.docx' && w.head.startsWith('PK') && pdf?.name === 'notes.pdf' && pdf.type === 'application/pdf' && pdf.head === '%PDF-', 'as Word and as PDF, made on the phone, named after it', { w, pdf })
      await f.locator('.so-x').click()
      // A Word document: as PDF and as Markdown, made on the phone; as Word, the file as it's saved.
      await tapPlace(f, 'studio', { again: true })
      await f.locator('.fx-row[data-name="report.docx"]').click({ timeout: 15000 })
      await f.locator('.sd-shareout-btn').click({ timeout: 20000 })
      await row(f, 'md').waitFor({ timeout: 10000 })
      const wordRows = await f.locator('.so-row').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
      await row(f, 'md').locator('.so-pick').click()
      const md = await shareReady(4)
      await row(f, 'pdf').locator('.so-pick').click()
      const wpdf = await shareReady(5)
      ok(/^As PDF Made on this phone \| As Word \d+ KB \| As Markdown Made on this phone$/.test(wordRows.join(' | ')) && md?.name === 'report.md' && /Quarterly report/.test(md.text || '') && /twelve percent/.test(md.text || '') && wpdf?.name === 'report.pdf' && wpdf.head === '%PDF-',
        'a Word document: as Markdown (its words) and as PDF, made on the phone; as Word, the file itself', { wordRows, md, wpdf })
      await f.locator('.so-x').click()
      // A tool's result, made on the computer from a file there (Files' menu › Convert Pictures, which
      // runs at once and says it's done in the tray): Share beside Save.
      await tapPlace(f, 'studio', { again: true })
      await f.locator('.fx-row[data-name="Ball.png"]').click({ button: 'right', timeout: 15000 })
      await f.locator('.fx-menu button', { hasText: 'Convert Pictures' }).click({ timeout: 10000 })
      const out = f.locator('.tl-out', { hasText: 'Ball.jpg' })
      await out.waitFor({ timeout: 20000 })
      const acts = await out.locator('.tl-out-acts button').allInnerTexts()
      ok(acts.map((x) => x.trim()).join(' ') === 'Save Share', 'a tool\'s result on the phone: Share beside Save', acts)
      await out.locator('.tl-out-acts button', { hasText: 'Share' }).click()
      const r = await shareReady(6)
      ok(r?.name === 'Ball.jpg' && r.type === 'image/jpeg' && r.size === fs.statSync(path.join(plans, 'Ball.jpg')).size, 'what the tool made on the computer reaches the share sheet, named and typed as it is, every byte', r)
      await shot(p, `${tag}share-out-result`)
      await f.locator('.so-x').click()
      // And one the phone's own tools made: Share as in the apps.
      await tapPlace(f, 'tools')
      await f.locator('.tl-tile[data-tool="img-convert"]').click({ timeout: 15000 })
      const own = f.locator('.tl-dialog[data-tool="img-convert"]')
      await own.waitFor({ timeout: 5000 })
      const chooser = p.waitForEvent('filechooser', { timeout: 5000 })
      await own.locator('button', { hasText: 'Choose files…' }).click()
      await (await chooser).setFiles(path.join(plans, 'Ball.png'))
      await own.locator('select').selectOption('jpeg') // (WebKit's canvas makes no WebP)
      await own.locator('.btn.primary').click()
      await own.locator('.tl-out').waitFor({ timeout: 20000 })
      const foot = own.locator('.modal-foot button', { hasText: /^\s*Share\s*$/ })
      const offered = await foot.isVisible().catch(() => false)
      if (offered) await foot.click()
      const mine = await until(async () => (await shared()).find((x, i) => i > 6 && x.name === 'Ball.jpg'), 10000, 150)
      ok(offered && !!mine && /Shared\./.test(await own.innerText()), "a result of the phone's own tools: Share too, straight to the browser's share sheet", { offered, mine })
      await own.locator('.modal-foot button', { hasText: 'Done' }).click().catch(() => {})
      // A file whose name hides its kind (a right-to-left mark: "invoice‮fdp.zip" shows as
      // "invoicepiz.pdf") reaches the share sheet, and whoever it's sent to, named without it.
      const rlo = 'invoice‮fdp​.zip'
      fs.writeFileSync(path.join(plans, rlo), Buffer.concat([Buffer.from('PK\u0003\u0004'), crypto.randomBytes(2000)]))
      await tapPlace(f, 'studio', { again: true })
      const rloRow = f.locator('.fx-row', { hasText: 'invoice' })
      await rloRow.waitFor({ timeout: 20000 })
      await rloRow.click({ button: 'right' })
      await f.locator('.fx-menu button', { hasText: 'Share…' }).click({ timeout: 10000 })
      await said(f, /^Ready\. Tap Share/, 30000)
      const readyWords = await f.locator('.so-said').innerText()
      await f.locator('.so-ready button').click()
      await said(f, /^Shared /)
      const plain = (await shared()).at(-1)
      ok(plain?.name === 'invoicefdp.zip' && !/[‮​]/.test(readyWords) && plain.size === fs.statSync(path.join(plans, rlo)).size, 'a name with a right-to-left mark and a hidden character reaches the share sheet without them', { name: plain?.name, readyWords })
      await f.locator('.so-x').click()
    }
    await ctx.close()
  }

  // (Unticking a phone ends what it has open through its link, with why: WebKit reports what was on
  // its way then as a page error. Expected there, and only there.)
  const real = errors.filter((e) => !/^\w+: Error: Studio stopped letting this device connect\.$/.test(e))
  ok(real.length === 0, 'no errors in the pages', real)
} finally {
  await b.close()
  await kit?.stop()
  relay?.stop()
}
process.exit(done().fail ? 1 : 0)
