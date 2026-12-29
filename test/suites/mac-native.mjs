// Bridge AI on a Mac beyond its own windows (server/macapp.js; Settings › You › On This Mac), with
// stand-ins for macOS: the tools' helper (stand-ins/bridgetools.cjs), whose "app that opens PDFs"
// is a file of the test's own (BRIDGE_TEST_VIEWER), never this computer's, and a made-up Bridge AI
// app (BRIDGE_TEST_APP). Run in the browser BRIDGE_TEST_BROWSER names.
//   Which app opens PDFs: asked of macOS each time (Preview to start); turned on only by a person
//   (the app's own window, a paired phone), never a program with the key or a browser tab; the app
//   before it kept and put back as it's turned off; another picked in Finder meanwhile, shown, and
//   nothing put back over it; macOS refusing, said; run from Bridge AI's code (no app), why not.
//   A PDF opened from Finder or dropped on the Dock (the desktop app's opened): where it is for
//   Studio, at the computer only; not a PDF, gone, or in a folder Bridge AI keeps out of, said.
//   PDF to Pictures and Crop PDF on a Mac go to the helper (pages, trim), and to pdf.js when it can't
//   draw them, with each page made once.
//   Quick Actions in Finder (server/quickactions.js), with a Services folder of the test's own
//   (BRIDGE_SERVICES_DIR) and macOS's list of Services stood in for (BRIDGE_PBS): added only by a
//   person, each a Quick Action macOS reads (plutil), for the files it takes, in Finder's context;
//   one of yours by the same name left alone; each run as Finder runs it (zsh, the files as its
//   arguments): the tool runs on them, door finder, its file beside them; one with … opens its form
//   in the app (the app's own feed); Bridge AI opened when its server doesn't answer; what can't
//   start said (too few files, turned off, Tools off, not ours); notes that aren't a Quick Action's
//   (a link, a stranger's tool) let go; a note left while Bridge AI was closed taken as it starts;
//   taken out of Finder as they're turned off; the last one used. Only a note with this install's
//   key (in the Quick Actions, made anew as they're made) is taken; a merge of files from more than
//   one folder opens its form instead of running; a note that's a pipe or can't be taken away first
//   (an immutable file) is never run, nor stalls the rest; more than 10 a minute, said and let go;
//   a form waits unseen behind a notification. Turned on only by a person through Settings' own
//   routes too (PATCH, the file), and a tool off for AI apps runs only for a person, whatever door
//   the asker names.
//   The Tools key and the menu bar only (desktop/macmode.js, Electron stood in for: no key is ever
//   taken from this computer, no Dock icon hidden): off to start; a key picked only by a person, one
//   of the few offered; registered, and Bridge AI at Tools when pressed; one another app holds, said;
//   changed and turned off, let go; no Dock icon only while the menu bar has Bridge AI; what came of
//   them told to the server once (again to a server that restarted), and shown in Settings.
//   In the window (light and dark): On This Mac's switch, what opens your PDFs now, turned on and
//   off; in a browser tab, why not; the desktop app's PDF from Finder opening in Studio, several
//   files getting the tools; a phone through the relay: the same switch, as this computer's,
//   nothing wider than the screen. Not a Mac: one line saying it's a Mac's, no switch.
import fs from 'node:fs'
import path from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import sharp from 'sharp'
import { startKit, startRelay, checks, until, sleep, browser, page, shot as shotNow, phoneFaults, phoneNotes, phoneSaw, asWindow, listening, OUT, ROOT, TEST, IS_MAC } from '../lib/harness.mjs'
import { textPdf } from '../lib/toolfiles.mjs'
import { appOf } from '../../server/macapp.js'
import * as quick from '../../server/quickactions.js'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const { ok, skip, done } = checks('mac-native')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const DIR = path.join(OUT, `mac-native-${process.env.BRIDGE_TEST_BROWSER || 'chromium'}-${process.pid}`)
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

// A made-up app: its Info.plist with its id, as macOS reads one.
// pdf: it opens PDFs (its document types take com.adobe.pdf).
const fakeApp = (name, id, { pdf = true } = {}) => {
  const app = path.join(DIR, 'Applications', `${name}.app`)
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true })
  const types = pdf ? '<key>CFBundleDocumentTypes</key><array><dict><key>LSItemContentTypes</key><array><string>com.adobe.pdf</string></array></dict></array>' : ''
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>${name}</string>${types}</dict></plist>\n`)
  return app
}
const BRIDGE = fakeApp('Bridge AI', 'dev.bridge-ai.app')
const SKIM = fakeApp('Skim', 'net.sourceforge.skim-app.skim')
const NOTES = fakeApp('Notes', 'com.example.notes', { pdf: false })
const SLOW = path.join(DIR, 'viewer-slow')
const IGNORE = path.join(DIR, 'viewer-ignore')
const VIEWER = path.join(DIR, 'viewer.json')
const REFUSE = path.join(DIR, 'refuse')
const viewerNow = () => { try { return JSON.parse(fs.readFileSync(VIEWER, 'utf8')) } catch { return { app: '/System/Applications/Preview.app', name: 'Preview' } } }
// The helper: the stand-in, or (with a mark file) one that can't draw pages, as a damaged one couldn't,
// or one that names a file outside its folder as a page it drew (EVIL: what it names).
const NOPAGES = path.join(DIR, 'no-pages')
const EVIL = path.join(DIR, 'evil-pages')
const SERVICES = path.join(DIR, 'Services')
const PBS = path.join(DIR, 'pbs')
const PBS_LOG = path.join(DIR, 'pbs.log')
fs.writeFileSync(PBS, `#!/bin/sh\necho "$@" >> "${PBS_LOG}"\n`, { mode: 0o755 })
const helperFor = (bin) => {
  const h = path.join(bin, 'bridgetools')
  fs.writeFileSync(h, `#!/bin/sh\nif [ "$1" = pages ] && [ -e "${NOPAGES}" ]; then echo "Page 1 couldn't be drawn." >&2; exit 1; fi\nif [ "$1" = pages ] && [ -e "${EVIL}" ]; then cat > /dev/null; f=$(cat "${EVIL}"); printf '{"pages":[{"page":1,"file":"%s","width":10,"height":10},{"page":2,"file":"%s","width":10,"height":10}]}' "$f" "$f"; exit 0; fi\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
  return h
}

// ---------- The app it belongs to ----------
await part('the Bridge AI app around the server', async () => {
  const was = process.env.BRIDGE_TEST_APP
  delete process.env.BRIDGE_TEST_APP
  try {
    const helper = '/Applications/Bridge AI.app/Contents/Frameworks/Bridge AI Helper.app/Contents/MacOS/Bridge AI Helper'
    const want = IS_MAC ? '/Applications/Bridge AI.app' : null
    ok(appOf(helper, true) === want && appOf('/usr/local/bin/node', false) === null && appOf('/Volumes/Work/Apps/Bridge AI.app/Contents/MacOS/Bridge AI', true) === (IS_MAC ? '/Volumes/Work/Apps/Bridge AI.app' : null),
      'the outermost .app around the app\'s own Helper (a Mac\'s app only; none when it runs from Bridge AI\'s code)', [appOf(helper, true)])
  } finally { if (was) process.env.BRIDGE_TEST_APP = was }
})

const relay = await startRelay('mac-native')
const kit = await startKit('mac-native', {
  window: true,
  env: ({ bin, data }) => {
    fs.writeFileSync(path.join(data, 'relay.json'), JSON.stringify(relay.relayFile))
    return { BRIDGE_TOOLS_HELPER: helperFor(bin), BRIDGE_TEST_VIEWER: VIEWER, BRIDGE_TEST_APP: BRIDGE, BRIDGE_COMPUTER_NAME: 'Studio Mac', BRIDGE_TEST_VIEWER_REFUSE: REFUSE, BRIDGE_TEST_VIEWER_SLOW: SLOW, BRIDGE_TEST_VIEWER_IGNORE: IGNORE, BRIDGE_SERVICES_DIR: SERVICES, BRIDGE_PBS: PBS }
  },
})
const rawM = async (method, p, body, headers = {}) => {
  const r = await fetch(`${kit.url}/api${p}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const raw = async (p, body, headers = {}) => {
  const r = await fetch(`${kit.url}/api${p}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, ...(await r.json().catch(() => ({}))) }
}
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)

try {
  await kit.api('/setup', { name: 'Tester' })

  if (!IS_MAC) {
    await part('not a Mac', async () => {
      const st = await kit.api('/mac')
      ok(st.mac === false && st.pdf === null, 'this computer isn\'t a Mac: nothing to turn on', st)
      const r = await kit.app('/mac/pdf', { on: true }).then((x) => x, (e) => ({ refused: e.message }))
      ok(!!r.refused, 'turning it on is refused', r)
    })
  } else {
    // ---------- Which app opens PDFs ----------
    await part('which app opens PDFs', async () => {
      const st = await kit.api('/mac')
      ok(st.mac && st.pdf.can && !st.pdf.on && st.pdf.now?.name === 'Preview' && !st.pdf.error, 'macOS asked: Preview opens PDFs, Bridge AI can be made the one', st)
      const key = await raw('/mac/pdf', { on: true })
      ok(key.status === 403 && key.code === 'person' && /Bridge AI's own window on Studio Mac, or on a phone paired with it/.test(key.error) && viewerNow().name === 'Preview', 'a program with the key can\'t change it (nor a browser tab, nor an agent): said where it\'s done, nothing changed', key)
      const on = await kit.app('/mac/pdf', { on: true })
      ok(on.pdf.on && on.pdf.was?.name === 'Preview' && viewerNow().app === BRIDGE, 'turned on in the app\'s window: Bridge AI is the one, Preview kept to put back', { on, now: viewerNow() })
      const off = await kit.app('/mac/pdf', { on: false })
      ok(!off.pdf.on && off.pdf.now?.name === 'Preview' && viewerNow().name === 'Preview' && !fs.existsSync(path.join(kit.data, 'pdf-app.json')), 'turned off: Preview put back, nothing kept', { off, now: viewerNow() })
      // Another app before it: that one put back.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      const on2 = await kit.app('/mac/pdf', { on: true })
      const off2 = await kit.app('/mac/pdf', { on: false })
      ok(on2.pdf.was?.name === 'Skim' && off2.pdf.now?.name === 'Skim' && viewerNow().app === SKIM, 'the app before it, whichever it was, is the one put back', { on2, off2 })
      // Another picked in Finder while it was on: shown as it is, and nothing put back over it.
      await kit.app('/mac/pdf', { on: true })
      fs.writeFileSync(VIEWER, JSON.stringify({ app: '/System/Applications/Preview.app', id: 'com.apple.Preview', name: 'Preview' }))
      const st2 = await kit.api('/mac')
      const off3 = await kit.app('/mac/pdf', { on: false })
      ok(!st2.pdf.on && st2.pdf.now?.name === 'Preview' && !off3.pdf.on && viewerNow().name === 'Preview' && !fs.existsSync(path.join(kit.data, 'pdf-app.json')), 'another picked in Finder meanwhile: shown, and turning it off leaves that one', { st2, off3 })
      // macOS saying no: said, and nothing changed.
      fs.writeFileSync(REFUSE, '')
      const no = await kit.app('/mac/pdf', { on: true })
      fs.rmSync(REFUSE)
      ok(!no.pdf.on && /macOS didn't change the app that opens PDFs/.test(no.pdf.error || '') && viewerNow().name === 'Preview', 'macOS refusing: said, and the app before it still opens them', no)
      const still = await kit.api('/mac')
      await kit.app('/mac/pdf', { on: true })
      const fine = await kit.app('/mac/pdf', { on: false })
      ok(/macOS didn't change/.test(still.pdf.error || '') && !fine.pdf.error && viewerNow().name === 'Preview', 'what went wrong stays said until the next change goes through', { still: still.pdf, fine: fine.pdf })
    })

    // ---------- One change at a time, macOS's own word, nothing changed by a look ----------
    await part('which app opens PDFs: one change at a time, as macOS says, a look changes nothing', async () => {
      const kept = path.join(kit.data, 'pdf-app.json')
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      await kit.app('/mac/pdf', { on: true })
      // Another app picked in Finder meanwhile: a look at Settings changes nothing.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: '/System/Applications/Preview.app', id: 'com.apple.Preview', name: 'Preview' }))
      await kit.api('/mac')
      await kit.api('/mac')
      ok(fs.existsSync(kept), 'a look at what opens PDFs changes nothing (what was kept to put back stays)')
      // Turned off with a third app the one: that app left, and what was kept let go then.
      const off = await kit.app('/mac/pdf', { on: false })
      ok(viewerNow().name === 'Preview' && !fs.existsSync(kept) && !off.pdf.on, 'turned off while a third app opens them: that app left as it is, and only now what was kept let go', off.pdf)
      // On then off, the second asked while macOS is still making the first: they go in turn.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: SKIM, id: 'net.sourceforge.skim-app.skim', name: 'Skim' }))
      fs.writeFileSync(SLOW, '700')
      const both = Promise.all([kit.app('/mac/pdf', { on: true }), sleep(150).then(() => kit.app('/mac/pdf', { on: false }))])
      await both
      fs.rmSync(SLOW)
      ok(viewerNow().app === SKIM && !fs.existsSync(kept), 'on, then off while the first is still being made: one at a time, so off wins and Skim is back', viewerNow())
      // macOS saying yes and changing nothing: its own word goes.
      fs.writeFileSync(IGNORE, '')
      const said = await kit.app('/mac/pdf', { on: true })
      fs.rmSync(IGNORE)
      ok(!said.pdf.on && /macOS kept Skim as the app that opens PDFs/.test(said.pdf.error || '') && !fs.existsSync(kept), 'macOS saying yes but keeping another: what it kept is said, nothing to put back', said.pdf)
      // An app that doesn't open PDFs, kept: never made the one again; Preview instead.
      fs.writeFileSync(VIEWER, JSON.stringify({ app: NOTES, id: 'com.example.notes', name: 'Notes' }))
      await kit.app('/mac/pdf', { on: true })
      const back = await kit.app('/mac/pdf', { on: false })
      ok(viewerNow().name === 'Preview' && !back.pdf.error, 'the app kept doesn\'t open PDFs: Preview put back instead', { now: viewerNow(), back: back.pdf })
      const studio = fs.readFileSync(path.join(ROOT, 'src', 'components', 'studio', 'pdf', 'pdfjs.js'), 'utf8')
      ok((studio.match(/isEvalSupported: false/g) || []).length >= 2, 'Studio\'s pdf.js (a PDF opened from Finder opens there) never runs code a PDF carries: isEvalSupported off where it opens one')
    })

    // ---------- A PDF opened from Finder or the Dock ----------
    await part('a PDF opened from Finder or the Dock', async () => {
      await textPdf(D('Contract.pdf'), [['A contract to read']])
      const at = await kit.api('/mac/opened', { file: D('Contract.pdf') })
      ok(at.at?.root === 'home' && at.at.path === 'Documents/Contract.pdf' && at.at.name === 'Contract.pdf', 'where it is, for Studio to open it', at)
      fs.writeFileSync(D('Notes.txt'), 'notes')
      const txt = await raw('/mac/opened', { file: D('Notes.txt') })
      const gone = await raw('/mac/opened', { file: D('Gone.pdf') })
      fs.writeFileSync(path.join(kit.data, 'Secret.pdf'), '%PDF-1.4')
      const inside = await raw('/mac/opened', { file: path.join(kit.data, 'Secret.pdf') })
      const far = await raw('/mac/opened', { file: D('Contract.pdf') }, { 'x-bridge-relay': '1' })
      ok(txt.status === 400 && gone.status === 404 && /Gone\.pdf isn't there any more/.test(gone.error) && inside.at === null && far.status === 403, 'not a PDF, gone, in Bridge AI\'s own folder (kept out of), or asked from afar: said, nothing opened', { txt, gone, inside, far })
      const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      ok(/CustomEvent\('bridge-tool', \{ detail: \{ files: \$\{JSON\.stringify\(files\)\}, door: 'drop', opened: true \} \}\)/.test(main), 'the desktop app says a file it was opened with (Finder, the Dock) is one it was opened with')
    })

    // ---------- PDF to Pictures and Crop PDF: the helper, then pdf.js ----------
    await part('PDF to Pictures and Crop PDF on a Mac', async () => {
      await textPdf(D('Deck.pdf'), [['Slide one'], ['Slide two']])
      const run = async (tool, opts) => { let j = await kit.api('/tools/run', { tool, inputs: [{ root: 'home', path: 'Documents/Deck.pdf' }], opts, wait: 30000 }); for (let i = 0; j.state === 'running' && i < 10; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`); return j }
      const white = async (f) => (await sharp(f).stats()).channels.every((c) => c.min === 255)
      const j = await run('pdf-to-images', { format: 'png', dpi: '72' })
      const dir = D('Deck (pictures)')
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []
      ok(j.state === 'done' && files.join() === 'Deck p1.png,Deck p2.png' && await white(path.join(dir, files[0])), 'drawn by the Mac\'s helper (the stand-in\'s pages are white)', { files, j })
      fs.writeFileSync(NOPAGES, '')
      const k = await run('pdf-to-images', { format: 'png', dpi: '72' })
      fs.rmSync(NOPAGES)
      const dir2 = D('Deck (pictures) 2')
      const files2 = fs.existsSync(dir2) ? fs.readdirSync(dir2).sort() : []
      ok(k.state === 'done' && files2.join() === 'Deck p1.png,Deck p2.png' && !(await white(path.join(dir2, files2[0]))), 'the helper can\'t draw them: pdf.js does, each page made once', { files2, k })
      // A helper naming a file outside its own folder as a page: never copied out; pdf.js draws them.
      const secret = path.join(kit.home, 'Private', 'secret.png')
      fs.mkdirSync(path.dirname(secret), { recursive: true })
      fs.writeFileSync(secret, 'not for the pictures folder')
      fs.writeFileSync(EVIL, secret)
      const e = await run('pdf-to-images', { format: 'png', dpi: '72' })
      fs.rmSync(EVIL)
      const dir3 = D('Deck (pictures) 3')
      const files3 = fs.existsSync(dir3) ? fs.readdirSync(dir3).sort() : []
      ok(e.state === 'done' && files3.length === 2 && files3.every((f) => !fs.readFileSync(path.join(dir3, f)).equals(fs.readFileSync(secret))), 'a page the helper says is outside its own folder: never copied out (pdf.js draws them instead)', { files3, e })
      fs.writeFileSync(D('Deck.pdf.trim'), JSON.stringify({ left: 50, top: 60, right: 70, bottom: 80, blank: [2] }))
      const c = await run('pdf-crop', { mode: 'auto', padding: 10 })
      const box = fs.existsSync(D('Deck (cropped).pdf')) ? (await PDFDocument.load(fs.readFileSync(D('Deck (cropped).pdf')))).getPage(0).getCropBox() : null
      ok(c.state === 'done' && box && box.x === 40 && box.y === 70 && box.width === 612 - 40 - 60 && box.height === 792 - 70 - 50 && /cropped 1 page/.test(c.notes.join()), 'Auto-trim by the helper: the white it found, less the padding; a blank page left', { box, notes: c.notes })
    })
  }

  // ---------- Quick Actions in Finder ----------
  // The app's own feed (as desktop/main.js hears it): what a Quick Action says to the app.
  const feedAc = new AbortController()
  const finderSaid = []
  fetch(`${kit.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': '9.9.9' }, signal: feedAc.signal }).then(async (r) => {
    const dec = new TextDecoder()
    let buf = ''
    for await (const c of r.body) {
      buf += dec.decode(c, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        if (/^event: finder$/m.test(block)) finderSaid.push(JSON.parse(block.split('\n').find((l) => l.startsWith('data: ')).slice(6)))
      }
    }
  }).catch(() => {})
  const bundle = (name) => path.join(SERVICES, `Bridge AI – ${name}.workflow`)
  const scriptOf = (name) => spawnSync('/usr/bin/plutil', ['-extract', 'actions.0.action.ActionParameters.COMMAND_STRING', 'raw', path.join(bundle(name), 'Contents', 'Resources', 'document.wflow')], { encoding: 'utf8' }).stdout
  // A Quick Action run as Finder runs it: zsh, the files picked as its arguments; PATH with a
  // stand-in open (what it opened, written down) before the system's.
  const OPENED = path.join(DIR, 'opened.log')
  const fakeBin = path.join(DIR, 'fakebin')
  fs.mkdirSync(fakeBin, { recursive: true })
  fs.writeFileSync(path.join(fakeBin, 'open'), `#!/bin/sh\necho "$@" >> "${OPENED}"\n`, { mode: 0o755 })
  const pick = (text, files) => spawnSync('/bin/zsh', ['-c', text, 'zsh', ...files], { encoding: 'utf8', timeout: 15000, env: { PATH: `${fakeBin}:/usr/bin:/bin`, HOME: kit.home } })
  const jobsOf = async () => [...(await kit.api('/tools/jobs')).running, ...(await kit.api('/tools/jobs')).ended]
  // A note as a Quick Action leaves it: this install's key, the tool, the files.
  const keyNow = () => { try { return fs.readFileSync(path.join(kit.data, 'finder-key'), 'utf8').trim() } catch { return '' } }
  const note = (name, tool, files, key = keyNow()) => fs.writeFileSync(path.join(kit.data, 'finder', name), `${[key, tool, ...files].join('\0')}\0`)
  if (IS_MAC) {
    await part('Quick Actions in Finder: added and run', async () => {
      const st = await kit.api('/mac')
      ok(st.quick && !st.quick.on && st.quick.tools && st.quick.list.map((x) => x.tool).join() === quick.QUICK.map((q) => q.tool).join() && !fs.existsSync(SERVICES), 'off to start, nothing in the Services folder; the ones this computer runs listed', st.quick)
      const key = await raw('/mac/quick', { on: true })
      ok(key.status === 403 && key.code === 'person' && !fs.existsSync(SERVICES), 'a program with the key can\'t add them: said where it\'s done', key)
      // One of your own by the same name: left as it is.
      fs.mkdirSync(path.join(bundle('Remove Background'), 'Contents'), { recursive: true })
      fs.writeFileSync(path.join(bundle('Remove Background'), 'Contents', 'Info.plist'), '<plist><dict><key>CFBundleIdentifier</key><string>com.example.mine</string></dict></plist>')
      const on = await kit.app('/mac/quick', { on: true })
      const made = quick.QUICK.filter((q) => q.tool !== 'img-cutout').map((q) => q.name.replace(/…$/, ''))
      const lint = spawnSync('/usr/bin/plutil', ['-lint', ...made.flatMap((n) => [path.join(bundle(n), 'Contents', 'Info.plist'), path.join(bundle(n), 'Contents', 'Resources', 'document.wflow')])], { encoding: 'utf8' })
      ok(on.quick.on && made.every((n) => fs.existsSync(bundle(n))) && lint.status === 0, 'added from the app\'s window: a Quick Action for each, each one macOS reads', { lint: lint.stdout + lint.stderr, list: on.quick.list })
      ok(/com\.example\.mine/.test(fs.readFileSync(path.join(bundle('Remove Background'), 'Contents', 'Info.plist'), 'utf8')) && on.quick.missing === 1, 'one of yours by the same name: left as it is (and that one said missing)', on.quick)
      fs.rmSync(bundle('Remove Background'), { recursive: true, force: true })
      const info = (n, key) => spawnSync('/usr/bin/plutil', ['-extract', key, 'raw', path.join(bundle(n), 'Contents', 'Info.plist')], { encoding: 'utf8' }).stdout.trim()
      ok(info('Compress PDF', 'NSServices.0.NSMenuItem.default') === 'Compress PDF' && info('Add Password', 'NSServices.0.NSMenuItem.default') === 'Add Password…' && info('Compress PDF', 'NSServices.0.NSSendFileTypes.0') === 'com.adobe.pdf' && info('Compress Pictures', 'NSServices.0.NSSendFileTypes.0') === 'public.image' && info('Compress PDF', 'NSServices.0.NSRequiredContext.NSApplicationIdentifier') === 'com.apple.finder',
        'each named as the tool, shown only for the files it takes, in Finder')
      ok(!!(await until(() => fs.existsSync(PBS_LOG) && /-update/.test(fs.readFileSync(PBS_LOG, 'utf8')), 5000)), 'macOS\'s list of Services told to look again')

      // Picked in Finder: the tool runs on the files, its file beside them.
      await textPdf(D('Report.pdf'), [['A report to make smaller', 'with a second line']])
      const before = (await jobsOf()).length
      const r = pick(scriptOf('Compress PDF'), [D('Report.pdf')])
      const j = await until(async () => (await jobsOf()).find((x) => x.tool === 'pdf-compress' && x.door === 'finder' && x.state !== 'running'), 10000)
      ok(r.status === 0 && !!j && (await jobsOf()).length > before && !fs.existsSync(OPENED), 'Compress PDF picked in Finder: run by Bridge AI on that file (door finder), and Bridge AI not opened again while it answers', { r: r.stderr, j })
      ok(!fs.readdirSync(path.join(kit.data, 'finder')).length, 'the note read once, then gone', fs.readdirSync(path.join(kit.data, 'finder')))
      // Merge PDFs with one file: said.
      finderSaid.length = 0
      pick(scriptOf('Merge PDFs'), [D('Report.pdf')])
      const one = await until(() => finderSaid.find((x) => x.said), 8000)
      ok(one?.said.title === "Merge PDFs couldn't start" && /needs at least 2 files/.test(one.said.body), 'Merge PDFs on one file: why it couldn\'t start, said to the app', one)
      // Add Password…: its form, in the app, with the file in it.
      pick(scriptOf('Add Password'), [D('Report.pdf')])
      const form = await until(() => finderSaid.find((x) => x.tool), 8000)
      ok(form?.tool === 'pdf-protect' && form.files?.[0]?.file === D('Report.pdf') && form.files[0].name === 'Report.pdf', 'Add Password…: its form opened in the app with the file picked', form)
      const st2 = await kit.api('/mac')
      ok(st2.quick.last?.tool === 'pdf-protect' && st2.quick.last.form === true, 'the last one used, kept for Settings', st2.quick.last)
      // Bridge AI not answering: opened, in the background.
      const dead = quick.script(quick.QUICK[0], { data: kit.data, app: BRIDGE, port: 9 })
      const opened = pick(dead, [D('Report.pdf')])
      ok(opened.status === 0 && fs.readFileSync(OPENED, 'utf8').trim() === `-g -a ${BRIDGE}`, 'Bridge AI\'s server not answering: Bridge AI opened in the background, to take it', fs.existsSync(OPENED) ? fs.readFileSync(OPENED, 'utf8') : opened.stderr)
      await until(async () => !fs.readdirSync(path.join(kit.data, 'finder')).length, 8000)
      // Gone from its data folder: Finder shows why.
      const lost = pick(quick.script(quick.QUICK[0], { data: path.join(DIR, 'nowhere'), app: BRIDGE, port: 9 }), [D('Report.pdf')])
      ok(lost.status === 1 && /Bridge AI isn't set up on this Mac any more/.test(lost.stderr), 'its data folder gone: one sentence Finder shows', lost.stderr)
      // Notes that aren't a Quick Action's: let go, nothing run.
      finderSaid.length = 0
      const inbox = path.join(kit.data, 'finder')
      fs.symlinkSync(D('Report.pdf'), path.join(inbox, '0-link.ask'))
      note('1-stranger.ask', 'rm-everything', [D('Report.pdf')])
      note('2-relative.ask', 'pdf-compress', ['Report.pdf'])
      const n0 = (await jobsOf()).length
      await sleep(1500)
      ok(!fs.readdirSync(inbox).length && (await jobsOf()).length === n0 && finderSaid.some((x) => /isn't one of Bridge AI's Quick Actions/.test(x.said?.body || '')) && finderSaid.some((x) => /Finder gave it no files/.test(x.said?.body || '')), 'a link, a tool that isn\'t one, a path that isn\'t a whole one: let go, nothing run, said', finderSaid)
      // This install's key, in every Quick Action, and needed in a note.
      ok(keyNow().length >= 32 && scriptOf('Compress PDF').includes(keyNow()) && fs.statSync(path.join(kit.data, 'finder-key')).mode % 0o1000 === 0o600, 'each Quick Action carries this install\'s key (kept readable by you alone)', keyNow().length)
      finderSaid.length = 0
      note('3-nokey.ask', 'pdf-compress', [D('Report.pdf')], 'not-the-key')
      await sleep(1200)
      ok((await jobsOf()).length === n0 && !fs.readdirSync(inbox).length, 'a note without this install\'s key: never run', finderSaid)
      ok(finderSaid.length === 1 && finderSaid[0].said?.title === 'A Quick Action didn\'t run' && /Pick it again in Finder\./.test(finderSaid[0].said.body), 'and a notification says one didn\'t run and to pick it again', finderSaid)
      // Merge PDFs on files from two folders: its form, never run by itself.
      fs.mkdirSync(D('Elsewhere'), { recursive: true })
      await textPdf(D('Elsewhere', 'Tax Return.pdf'), [['Private']])
      finderSaid.length = 0
      note('4-merge.ask', 'pdf-merge', [D('Report.pdf'), D('Elsewhere', 'Tax Return.pdf')])
      const mf = await until(() => finderSaid.find((x) => x.tool || x.said), 8000)
      ok(mf?.tool === 'pdf-merge' && mf.files.length === 2 && !(await jobsOf()).some((x) => x.tool === 'pdf-merge' && x.door === 'finder'), 'Merge PDFs on files from two folders: its form, to look at first, not run by itself', mf)
      // A pipe left as a note doesn't stall the rest; one that can't be taken away first never runs.
      spawnSync('/usr/bin/mkfifo', [path.join(inbox, '5-pipe.ask')])
      note('6-after.ask', 'pdf-compress', [D('Report.pdf')])
      const n1 = (await jobsOf()).length
      ok(!!(await until(async () => (await jobsOf()).length > n1, 8000)), 'a pipe left as a note: passed over, the next one still taken')
      fs.rmSync(path.join(inbox, '5-pipe.ask'), { force: true })
      // (Made immutable as soon as it's written; one Bridge AI took first is tried again, and what it
      // ran counted before the look.)
      let stuck = null
      for (let i = 0; i < 5 && !stuck; i++) {
        const f = path.join(inbox, `7-stuck-${i}.ask`)
        note(path.basename(f), 'pdf-compress', [D('Report.pdf')])
        if (spawnSync('/usr/bin/chflags', ['uchg', f]).status === 0) stuck = f
      }
      await sleep(1500)
      const n2 = (await jobsOf()).length
      fs.writeFileSync(path.join(inbox, 'nudge'), '')
      await sleep(1500)
      ok(!!stuck && fs.existsSync(stuck) && (await jobsOf()).length === n2, 'a note that can\'t be taken away first (immutable): never run, so never run twice', (await jobsOf()).length - n2)
      if (stuck) spawnSync('/usr/bin/chflags', ['nouchg', stuck])
      if (stuck) fs.rmSync(stuck, { force: true })
      fs.rmSync(path.join(inbox, 'nudge'), { force: true })
      // A form waits unseen in the app, behind a notification that brings it forward.
      const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
      const fn = main.slice(main.indexOf('function onFinder('), main.indexOf('function onFinder(') + 2500)
      ok(/CustomEvent\('bridge-tool'[^\n]*`, false\)/.test(fn) && /new Notification\(/.test(fn.slice(0, fn.indexOf('if (!x?.said'))), 'a form from Finder waits unseen in the app, with a notification to bring it forward (nothing takes the screen)', fn.slice(0, 600))
    })

    await part('Quick Actions: only a person turns them on, by any route; doors aren\'t taken at their word', async () => {
      const patch = await rawM('PATCH', '/settings', { mac: { quickActions: false } })
      const on = await rawM('PATCH', '/settings', { mac: { quickActions: true } })
      const file = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
      const put = await rawM('PUT', '/settings/raw', { text: JSON.stringify({ ...file, mac: { quickActions: true } }) })
      ok(patch.status === 200 && on.status === 403 && on.code === 'person' && put.status === 403 && put.code === 'person' && (await kit.api('/settings')).user.mac?.quickActions !== true, 'turned on with the key through Settings\' own routes (PATCH, the whole file): refused, said where it\'s done; turned off: fine', { on, put })
      const byWin = await kit.app('/settings', { mac: { quickActions: true } }, 'PATCH')
      ok(byWin.settings?.user?.mac?.quickActions === true && !!(await until(() => fs.existsSync(bundle('Compress PDF')), 8000)), 'turned on in the app\'s own window through Settings: on, and in Finder at once')
      // A tool off for AI apps (Recommendations, which lists your apps and files): run only for a person,
      // whatever door the asker names.
      const asPage = await rawM('POST', '/tools/run', { tool: 'space-recs', inputs: [], door: 'page' })
      const asFinder = await rawM('POST', '/tools/run', { tool: 'space-recs', inputs: [], door: 'finder' })
      const asWindow = await kit.app('/tools/run', { tool: 'space-recs', inputs: [], door: 'page', wait: 100 }).then((x) => x, (e) => ({ refused: e.message }))
      ok(asPage.status === 403 && asPage.code === 'toolOff' && asFinder.status === 403 && !!asWindow.id, 'a tool off for AI apps: refused for the key, whatever door it names (page, finder); run for the app\'s window', { asPage, asFinder, asWindow })
    })

    await part('Quick Actions: how long the key before is taken', async () => {
      // (The server's own code here, on a folder of its own, its clock moved on.)
      const data = path.join(DIR, 'quick-keys')
      fs.mkdirSync(data, { recursive: true })
      const was = process.env.BRIDGE_SERVICES_DIR
      process.env.BRIDGE_SERVICES_DIR = path.join(data, 'Services')
      const now = Date.now
      let on = 0
      const runs = []
      const told = []
      quick.configure({ data, offered: async () => ['pdf-compress'], run: async (j) => { runs.push(j.inputs[0].file); return { id: 'j' } }, tellApp: (_, x) => told.push(x), on: () => true })
      const pickedWith = async (key) => { const n = runs.length; fs.writeFileSync(path.join(data, 'finder', `${++on}.ask`), `${[key, 'pdf-compress', D('Report.pdf')].join('\0')}\0`); await quick.sweep(); return runs.length > n }
      try {
        await quick.install({ fresh: true })
        const one = quick.keyNow()
        const making = quick.install()
        ok(await pickedWith(one), 'one picked while they\'re being made again runs')
        await making
        const two = quick.keyNow()
        await quick.install()
        ok(one !== two && await pickedWith(one) && await pickedWith(two) && await pickedWith(quick.keyNow()), 'made again twice in a moment: the keys before are still taken, and the new one')
        Date.now = () => now() + 61_000
        told.length = 0
        ok(!(await pickedWith(one)) && !(await pickedWith(two)) && await pickedWith(quick.keyNow()) && told.length === 2 && told.every((x) => /didn't run/.test(x.said?.title || '')), 'a minute later only the new one is, and each one turned away is said', told)
        for (let i = 0; i < 8; i++) await pickedWith('not-the-key')
        ok(told.length === 5 && !JSON.stringify(told).includes('not-the-key') && !JSON.stringify(told).includes('Report.pdf'), 'a flood of them without the key: said 5 times in a minute at most, with nothing of what they asked for', told.length)
        const three = quick.keyNow()
        await quick.install({ fresh: true })
        ok(!(await pickedWith(three)) && await pickedWith(quick.keyNow()), 'turned on afresh: no key from before is taken, not for a moment')
      } finally {
        Date.now = now
        if (was === undefined) delete process.env.BRIDGE_SERVICES_DIR; else process.env.BRIDGE_SERVICES_DIR = was
      }
    })

    await part('Quick Actions: turned off, and while Bridge AI was closed', async () => {
      // A note left while Bridge AI was closed: taken as it starts.
      // (Once the Quick Actions turned on just before are all made: the key they were made with.)
      let keyBefore = null
      await until(async () => { const k = keyNow(); await sleep(400); if (k && k === keyNow() && scriptOf('Pictures to PDF').includes(k)) keyBefore = k; return keyBefore }, 8000, 100)
      await kit.restart(async () => { note('9-left.ask', 'pdf-compress', [D('Report.pdf')], keyBefore) })
      ok(!!(await until(async () => (await jobsOf()).find((x) => x.door === 'finder' && x.tool === 'pdf-compress'), 15000)) && !fs.existsSync(path.join(kit.data, 'finder', '9-left.ask')), 'a note left while Bridge AI was closed: taken as it starts')
      ok(fs.existsSync(bundle('Compress PDF')) && keyNow() !== keyBefore && scriptOf('Compress PDF').includes(keyNow()), 'made again as Bridge AI starts, with a new key')
      const n9 = (await jobsOf()).filter((x) => x.door === 'finder').length
      note('9-meanwhile.ask', 'pdf-compress', [D('Report.pdf')], keyBefore)
      ok(!!(await until(async () => (await jobsOf()).filter((x) => x.door === 'finder').length > n9, 8000)), 'one picked as they were being made again, with the key before: it runs')
      // Tools off: said.
      await kit.api('/settings', { tools: { on: false } }, 'PATCH')
      finderSaid.length = 0
      const ac2 = new AbortController()
      fetch(`${kit.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': '9.9.9' }, signal: ac2.signal }).then(async (r) => { const dec = new TextDecoder(); for await (const c of r.body) for (const m of dec.decode(c).matchAll(/event: finder\ndata: (.*)\n/g)) finderSaid.push(JSON.parse(m[1])) }).catch(() => {})
      await sleep(300)
      pick(scriptOf('Compress PDF'), [D('Report.pdf')])
      ok(!!(await until(() => finderSaid.find((x) => /Tools are turned off/.test(x.said?.body || '')), 8000)), 'Tools turned off: said', finderSaid)
      await kit.api('/settings', { tools: { on: true } }, 'PATCH')
      // Turned off (by anyone: it only takes away): gone from Finder; one picked after, said.
      const off = await raw('/mac/quick', { on: false })
      ok(off.status === 200 && !off.quick.on && !quick.QUICK.some((q) => fs.existsSync(bundle(q.name.replace(/…$/, '')))), 'turned off: taken out of Finder', off)
      note('9-late.ask', 'pdf-compress', [D('Report.pdf')])
      ok(!!(await until(() => finderSaid.find((x) => /Quick Actions are turned off/.test(x.said?.body || '')), 8000)), 'one picked after: said they\'re off', finderSaid)
      // More than 10 in a minute: the rest let go, and said once.
      await kit.app('/mac/quick', { on: true })
      finderSaid.length = 0
      const n3 = (await jobsOf()).filter((x) => x.door === 'finder').length
      for (let i = 10; i < 24; i++) note(`${i}-flood.ask`, 'pdf-compress', [D('Report.pdf')])
      await sleep(4000)
      const ran = (await jobsOf()).filter((x) => x.door === 'finder').length - n3
      ok(ran <= 10 && ran >= 5 && finderSaid.filter((x) => /Too many Quick Actions at once/.test(x.said?.body || '')).length === 1 && !fs.readdirSync(path.join(kit.data, 'finder')).filter((f) => f.endsWith('.ask')).length, 'more than 10 in a minute: the rest let go, said once', { ran, said: finderSaid })
      await kit.app('/mac/quick', { on: false })
      ac2.abort()
    })
  }
  feedAc.abort()

  // ---------- The Tools key and the menu bar only ----------
  await part('the Tools key and the menu bar only, in the app', async () => {
    const { create, TOOLS_KEYS } = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'macmode.js'))
    const server = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
    ok(server.includes(`const TOOLS_KEYS = ${JSON.stringify(TOOLS_KEYS).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']")}`), 'the server offers the keys the app takes', TOOLS_KEYS)
    const held = new Set(['Shift+Alt+Command+T'])
    const keys = new Map()
    const did = []
    const gs = { register: (k, f) => { did.push(['register', k]); if (held.has(k)) return false; keys.set(k, f); return true }, unregister: (k) => { did.push(['unregister', k]); keys.delete(k) } }
    const dock = { hidden: false, hide() { this.hidden = true }, show() { this.hidden = false } }
    const told = []
    let tools = 0
    const m = create({ app: { dock }, globalShortcut: gs, platform: 'darwin', openTools: () => tools++, report: (x) => told.push(x) })
    m.apply({ menuBar: true, mac: { toolsKey: null, dockHidden: false, heard: true } })
    ok(!did.length && !dock.hidden && told.length === 1 && told[0].toolsKey === null, 'off to start: no key taken, the Dock icon there', { did, told })
    m.apply({ menuBar: true, mac: { toolsKey: 'Control+Alt+T', dockHidden: false, heard: true } })
    keys.get('Control+Alt+T')?.()
    ok(keys.has('Control+Alt+T') && tools === 1 && told.at(-1).toolsKeyOk === true, 'a key picked: taken, and pressed, Bridge AI at Tools; told', { told })
    m.apply({ menuBar: true, mac: { toolsKey: 'Control+Alt+T', dockHidden: false, heard: true } })
    ok(told.length === 2 && did.filter((d) => d[0] === 'register').length === 1, 'the same again: nothing taken twice, nothing told twice', { did, told })
    m.apply({ menuBar: true, mac: { toolsKey: 'Shift+Alt+Command+T', dockHidden: false, heard: true } })
    ok(!keys.has('Control+Alt+T') && !keys.has('Shift+Alt+Command+T') && told.at(-1).toolsKey === 'Shift+Alt+Command+T' && told.at(-1).toolsKeyOk === false, 'changed to one another app holds: the old one let go, and said it couldn\'t be taken', told.at(-1))
    m.apply({ menuBar: true, mac: { toolsKey: 'Command+Q', dockHidden: false, heard: true } })
    ok(!did.some((d) => d[1] === 'Command+Q') && told.at(-1).toolsKey === null, 'a key that isn\'t one offered: never taken', told.at(-1))
    m.apply({ menuBar: true, mac: { toolsKey: null, dockHidden: true, heard: true } })
    ok(dock.hidden && m.hidden() && told.at(-1).dockHidden === true, 'the menu bar only: no Dock icon', told.at(-1))
    m.apply({ menuBar: false, mac: { toolsKey: null, dockHidden: true, heard: true } })
    ok(!dock.hidden && told.at(-1).dockHidden === false, 'the menu bar turned off: the Dock icon back, so there\'s always a way in', told.at(-1))
    const n = told.length
    m.apply({ menuBar: false, mac: { toolsKey: null, dockHidden: true, heard: false } })
    ok(told.length === n + 1, 'a server that hasn\'t heard (it restarted): told again', told.length - n)
    // With no Dock icon: the menu bar's menu has Show in Dock, and opening Bridge AI again brings its window.
    const mbm = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'menubar.js'))
    const did2 = []
    const act = new Proxy({}, { get: (_t, k) => (...a) => did2.push(k) })
    const base = { allDay: true, bar: false, word: 'menu bar', needs: { count: 0, asks: [], more: 0, other: 0, review: 0 }, calls: { calendar: null, next: [], recording: null, prompt: null } }
    const hiddenMenu = mbm.template({ ...base, calls: { ...base.calls, mac: { dockHidden: true }, menuBar: true } }, act)
    const shownMenu = mbm.template({ ...base, calls: { ...base.calls, mac: { dockHidden: false }, menuBar: true } }, act)
    hiddenMenu.find((i) => i.label === 'Show in Dock')?.click()
    ok(!!hiddenMenu.find((i) => i.label === 'Show in Dock') && !shownMenu.find((i) => i.label === 'Show in Dock') && did2.includes('showDock'), 'no Dock icon: the menu bar\'s menu has Show in Dock (only then), which brings it back', hiddenMenu.map((i) => i.label))
    const mainJs = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(/app\.on\('activate', \(\) => \{ forward\(\);/.test(mainJs), 'opening Bridge AI again with no Dock icon brings the app forward with its window')
    // Electron makes the whole app one with no Dock icon and no menus, until it's opened again, for an ordinary window
    // over full-screen apps. So each of the app's is a panel that leaves the app alone (desktop/overapps.js).
    const files = fs.readdirSync(path.join(ROOT, 'desktop')).filter((f) => f.endsWith('.js') && f !== 'overapps.js').map((f) => [f, fs.readFileSync(path.join(ROOT, 'desktop', f), 'utf8')])
    const own = files.filter(([, js]) => /setVisibleOnAllWorkspaces|type: 'panel'/.test(js)).map(([f]) => f)
    const over = files.map(([f, js]) => [f, (js.match(/\boverApps\(\w+\)/g) || []).length, (js.match(/\.\.\.PANEL\b/g) || []).length]).filter((x) => x[1] || x[2])
    ok(!own.length && over.reduce((n, x) => n + x[1], 0) >= 9 && over.reduce((n, x) => n + x[1] - x[2], 0) === 0, 'every window over other apps is a panel, made in the one place that leaves Bridge AI its Dock icon and menus', { own, over })
    const said = []
    for (const on of ['darwin', 'win32']) {
      const out = spawnSync(process.execPath, ['-e', `Object.defineProperty(process, 'platform', { value: ${JSON.stringify(on)} }); const o = require(${JSON.stringify(path.join(ROOT, 'desktop', 'overapps.js'))}); o.overApps({ setVisibleOnAllWorkspaces: (...a) => console.log(JSON.stringify([o.PANEL, ...a])) })`], { encoding: 'utf8' })
      said.push(JSON.parse(out.stdout))
    }
    ok(said[0][0].type === 'panel' && said[0][1] === true && said[0][2].visibleOnFullScreen && said[0][2].skipTransformProcessType === true && !said[1][0].type && said[1][2].skipTransformProcessType === false, 'over full-screen apps, on every desktop, with the app left as it is; nothing of it on Windows', said)
    const pc = create({ app: { dock }, globalShortcut: gs, platform: 'win32', report: (x) => told.push(x) })
    const before = did.length
    pc.apply({ menuBar: true, mac: { toolsKey: 'Control+Alt+T', dockHidden: true } })
    ok(did.length === before && told.length === n + 1, 'not a Mac: nothing taken, nothing told')
  })

  if (IS_MAC) {
    await part('the Tools key and the menu bar only, on the server', async () => {
      const st = await kit.api('/mac')
      ok(st.app && st.app.toolsKey === null && !st.app.dockHidden && st.app.keys.length === 3 && st.app.said === null, 'off to start, the keys offered, nothing heard from the app yet', st.app)
      const key = await raw('/mac/keys', { toolsKey: 'Control+Alt+T' })
      const odd = await kit.app('/mac/keys', { toolsKey: 'Command+Q' }).then(() => null, (e) => e.message)
      ok(key.status === 403 && key.code === 'person' && /That key isn't one Bridge AI offers/.test(odd || ''), 'a key picked only by a person, and only one offered', { key, odd })
      const on = await kit.app('/mac/keys', { toolsKey: 'Control+Alt+T' })
      const calls = await kit.api('/calls')
      ok(on.app.toolsKey === 'Control+Alt+T' && calls.mac?.toolsKey === 'Control+Alt+T' && calls.mac.heard === false, 'picked: the app takes it from what it asks every few seconds', calls.mac)
      // Your dictation key too: dictation has it, said beside both keys, and the app isn't given it for Tools.
      await kit.you('/settings', { dictation: { key: 'Control+Alt+T' } }, 'PATCH')
      const both = { dictation: (await kit.api('/config')).dictation.clash, tools: (await kit.api('/mac')).app.toolsClash, key: (await kit.api('/calls')).mac.toolsKey }
      await kit.you('/settings', { dictation: { key: null } }, 'PATCH')
      ok(both.dictation === 'tools' && both.tools === 'dictation' && both.key === null && (await kit.api('/calls')).mac.toolsKey === 'Control+Alt+T', 'your dictation key too: dictation has it, and both say so', both)
      const far = await raw('/mac/app', { toolsKey: 'Control+Alt+T', toolsKeyOk: false }, { 'x-bridge-relay': '1' })
      await kit.app('/mac/app', { toolsKey: 'Control+Alt+T', toolsKeyOk: false, dockHidden: false })
      const said = await kit.api('/mac')
      ok(far.status === 403 && said.app.said?.toolsKeyOk === false && (await kit.api('/calls')).mac.heard === true, 'what the app made of it: from the app at this computer only, shown in Settings', { far, said: said.app.said })
      const dockKey = await raw('/mac/dock', { hidden: true })
      const dockOn = await kit.app('/mac/dock', { hidden: true })
      ok(dockKey.status === 403 && dockOn.app.dockHidden && (await kit.api('/calls')).mac.dockHidden === true, 'the menu bar only: turned on by a person, and the app told', dockOn.app)
      // Only the app itself says what came of them: not a program with the key.
      const byKey = await raw('/mac/app', { toolsKey: 'Control+Alt+T', toolsKeyOk: true })
      ok(byKey.status === 403, 'what the app made of them: from the app\'s own window only, not a program with the key', byKey)
      // Through Settings' own routes too (PATCH, the whole file): a key, or no Dock icon, only by a person.
      const rawM2 = async (method, p, body) => { const r = await fetch(`${kit.url}/api${p}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json().catch(() => ({}))) } }
      await kit.app('/mac/dock', { hidden: false })
      await kit.app('/mac/keys', { toolsKey: null })
      const pk = await rawM2('PATCH', '/settings', { desktop: { toolsKey: 'Shift+Alt+Command+T' } })
      const pd = await rawM2('PATCH', '/settings', { desktop: { dockHidden: true } })
      const fileNow = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
      const pr = await rawM2('PUT', '/settings/raw', { text: JSON.stringify({ ...fileNow, desktop: { ...(fileNow.desktop || {}), toolsKey: 'Control+Alt+T', dockHidden: true } }) })
      const offK = await rawM2('PATCH', '/settings', { desktop: { toolsKey: null, dockHidden: null } })
      const user = (await kit.api('/settings')).user
      ok(pk.status === 403 && pk.code === 'person' && pd.status === 403 && pr.status === 403 && offK.status === 200 && !user.desktop?.toolsKey && !user.desktop?.dockHidden, 'a Tools key or no Dock icon through Settings\' own routes with the key (PATCH, the whole file): refused; turned off: fine', { pk, pd, pr })
      const winK = await kit.app('/settings', { desktop: { toolsKey: 'Control+Alt+T' } }, 'PATCH')
      ok(winK.settings?.user?.desktop?.toolsKey === 'Control+Alt+T', 'from the app\'s own window through Settings: fine')
      await kit.app('/settings', { desktop: { toolsKey: null } }, 'PATCH')
      const off = await raw('/mac/dock', { hidden: false })
      const keyOff = await raw('/mac/keys', { toolsKey: null })
      ok(off.status === 200 && !off.app.dockHidden && keyOff.status === 200 && keyOff.app.toolsKey === null, 'turned off by anyone: that only gives back', { off: off.app, keyOff: keyOff.app })
    })
  }

  // ---------- In the window, a browser tab and a phone ----------
  const { b, which } = await browser()
  const tag = which === 'webkit' ? 'webkit-' : ''
  const shot = async (p, name) => { await p.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {})))).catch(() => {}); return shotNow(p, name) }
  const openYou = async (p) => {
    await listening(p, 'bridge-open-settings')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'you' } })))
    await p.locator('.modal.settings .st-you').waitFor({ timeout: 15000 })
  }
  // On This Mac's first part (Open PDFs; on a computer that isn't a Mac, its one line), and Quick Actions.
  const mac = (root) => root.locator('.st-mac').first()
  const quickOf = (root) => root.locator('.st-mac[data-setting="quick-actions"]')
  try {
    for (const mode of ['light', 'dark']) {
      await part(`On This Mac in the window (${mode})`, async () => {
        fs.rmSync(VIEWER, { force: true })
        const { p, errors } = await page(b, kit.url, { mode, before: (ctx) => asWindow(ctx, kit.windowSecret) })
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await openYou(p)
        if (!IS_MAC) {
          const text = await mac(p).innerText()
          ok(/Opening your PDFs in Bridge AI, its tools in Finder's right-click menu, the Tools key and the menu bar only are for a Mac\. Not on Windows or Linux yet\./.test(text) && !(await mac(p).locator('input').count()), 'not a Mac: one line saying so, nothing to turn on', text)
          await mac(p).scrollIntoViewIfNeeded()
          await shot(p, `${tag}mac-native-not-mac-${mode}`)
          await p.context().close()
          return
        }
        const sw = mac(p).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        ok(/On This Mac/.test(await mac(p).innerText()) && /Open PDFs in Bridge AI/.test(await mac(p).innerText()) && !(await sw.isChecked()) && /Preview opens your PDFs now\./.test(await mac(p).innerText()), 'On This Mac: Open PDFs in Bridge AI, off, and what opens them now', await mac(p).innerText())
        await mac(p).scrollIntoViewIfNeeded()
        await shot(p, `${tag}mac-native-off-${mode}`)
        await sw.click()
        ok(await until(async () => /Bridge AI opens your PDFs\. Turned off, Preview opens them again\./.test(await mac(p).innerText()) && viewerNow().app === BRIDGE && await sw.isChecked(), 8000), 'turned on: Bridge AI opens them, and which comes back', await mac(p).innerText())
        await shot(p, `${tag}mac-native-on-${mode}`)
        await sw.click()
        ok(await until(async () => /Preview opens your PDFs now\./.test(await mac(p).innerText()) && viewerNow().name === 'Preview' && !(await sw.isChecked()), 8000), 'turned off: Preview again')
        if (mode === 'light') {
          // Quick Actions in Finder: added from here, which ones, one taken out since, Add Them Again.
          const q = quickOf(p)
          const qs = q.locator('input[type="checkbox"]')
          await q.scrollIntoViewIfNeeded()
          ok(/Quick Actions in Finder/.test(await q.innerText()) && !(await qs.isChecked()), 'Quick Actions in Finder: off', await q.innerText())
          await qs.click()
          ok(!!(await until(async () => /In Finder: Compress PDF, Merge PDFs, Make Searchable, Add Password…/.test(await q.innerText()) && fs.existsSync(bundle('Compress PDF')), 8000)), 'turned on: which tools are in Finder now', await q.innerText())
          fs.rmSync(bundle('Merge PDFs'), { recursive: true, force: true })
          await p.keyboard.press('Escape')
          await openYou(p)
          await q.scrollIntoViewIfNeeded()
          ok(/1 of them isn't in Finder any more\./.test(await q.innerText()) && /Last: /.test(await q.innerText()), 'one taken out of Finder since: said, with Add Them Again; and the last one used', await q.innerText())
          await shot(p, `${tag}mac-native-quick-${mode}`)
          await q.locator('button', { hasText: 'Add Them Again' }).click()
          ok(!!(await until(async () => !/isn't in Finder any more/.test(await q.innerText()) && fs.existsSync(bundle('Merge PDFs')), 8000)), 'Add Them Again: back in Finder')
          // The Tools Key and the Menu Bar Only.
          const tk = p.locator('.st-mac[data-setting="tools-key"]')
          await kit.app('/mac/app', { toolsKey: null, dockHidden: false })
          await tk.scrollIntoViewIfNeeded()
          await tk.locator('button[role="radio"]', { hasText: '⌃⌥T' }).first().click()
          ok(!!(await until(async () => (await kit.api('/settings')).user.desktop?.toolsKey === 'Control+Alt+T' && /Bridge AI's app takes ⌃⌥T as it opens\./.test(await tk.innerText()), 8000)), 'Tools Key: ⌃⌥T picked, and that the app takes it', await tk.innerText())
          await kit.app('/mac/app', { toolsKey: 'Control+Alt+T', toolsKeyOk: false })
          await p.keyboard.press('Escape')
          await openYou(p)
          await tk.scrollIntoViewIfNeeded()
          ok(/Another app has ⌃⌥T already: pick another\./.test(await tk.innerText()), 'one another app holds: said, to pick another', await tk.innerText())
          const mbo = p.locator('.st-mac[data-setting="menu-bar-only"]')
          await mbo.locator('input').click()
          ok(!!(await until(async () => (await kit.api('/calls')).mac?.dockHidden === true && await mbo.locator('input').isChecked(), 8000)), 'Menu Bar Only: on, and the app told')
          await shot(p, `${tag}mac-native-keys-${mode}`)
          await mbo.locator('input').click()
          await tk.locator('button[role="radio"]', { hasText: 'Off' }).click()
          await until(async () => !(await kit.api('/calls')).mac?.dockHidden && !(await kit.api('/calls')).mac?.toolsKey, 8000)
          // A Quick Action that asks first (Add Password…): its form, with the file from Finder in it.
          await p.keyboard.press('Escape')
          await textPdf(D('Locked up.pdf'), [['To lock']])
          await listening(p, 'bridge-tool')
          await p.evaluate((f) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { id: 'pdf-protect', files: [{ file: f, name: 'Locked up.pdf' }], door: 'finder' } })), D('Locked up.pdf'))
          const dlg = p.locator('.tl-dialog[data-tool="pdf-protect"]')
          ok(!!(await until(async () => (await dlg.count()) && /Locked up\.pdf/.test(await dlg.innerText()), 8000)), 'Add Password… from Finder: its form, the file in it', await dlg.innerText().catch(() => ''))
          await shot(p, `${tag}mac-native-quick-form`)
          await p.keyboard.press('Escape')
          // The desktop app's PDF from Finder or the Dock: in Studio.
          await textPdf(D('Opened.pdf'), [['Opened from Finder']])
          await p.keyboard.press('Escape')
          await listening(p, 'bridge-tool')
          await p.evaluate((f) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { files: [{ file: f, name: 'Opened.pdf' }], door: 'drop', opened: true } })), D('Opened.pdf'))
          ok(!!(await until(async () => (await p.locator('.sd-pdf').count()) > 0 && /Opened\.pdf/.test(await p.locator('body').innerText()), 15000)), 'a PDF opened from Finder or the Dock opens in Studio, its pages to read')
          await shot(p, `${tag}mac-native-opened`)
          await p.evaluate((fs2) => window.dispatchEvent(new CustomEvent('bridge-tool', { detail: { files: fs2, door: 'drop', opened: true } })), [{ file: D('Opened.pdf'), name: 'Opened.pdf' }, { file: D('Contract.pdf'), name: 'Contract.pdf' }])
          ok(!!(await until(async () => /Tools for 2 PDFs/i.test(await p.locator('.tl-picker').getAttribute('aria-label').catch(() => '')), 8000)), 'two at once: the tools for them, as before')
        }
        ok(!errors.length, `no page errors (${mode})`, errors)
        await p.context().close()
      })
    }

    if (IS_MAC) {
      await part('in a browser tab', async () => {
        const { p } = await page(b, kit.url, { mode: 'light' })
        await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
        await openYou(p)
        const sw = mac(p).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        await sw.click()
        ok(await until(async () => /changed in Bridge AI's own window on Studio Mac, or on a phone paired with it/.test(await mac(p).innerText()), 8000) && !(await sw.isChecked()) && viewerNow().name === 'Preview', 'a browser tab can\'t: it says where, and the switch stays off', await mac(p).innerText())
        await p.context().close()
      })
    }

    // ---------- A phone, for this computer ----------
    await until(async () => (await kit.api('/relay')).online, 20000)
    for (const mode of ['light', 'dark']) {
      await part(`on a phone (${mode})`, async () => {
        const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(which === 'chromium' ? { isMobile: true } : {}), hasTouch: true, deviceScaleFactor: 2, colorScheme: mode })
        await ctx.addInitScript(() => { try { localStorage.setItem('cc-toured', JSON.stringify({ desktop: true, phone: true })) } catch { /* no storage */ } })
        await phoneNotes(ctx)
        const ph = await ctx.newPage()
        const errs = []
        ph.on('pageerror', (e) => errs.push(e.message))
        const before = new Set((await kit.api('/relay')).devices.map((x) => x.id))
        await ph.goto(`${relay.url}/#pair=${(await kit.api('/relay/pair', {})).pairing.code}`)
        await ph.locator('#pair-go').click({ timeout: 15000 })
        const frame = () => ph.frames().find((f) => f !== ph.mainFrame() && f.url().startsWith(relay.url))
        const opened = await until(() => frame()?.locator('.tabbar button').count(), 40000)
        const dev = await until(async () => (await kit.api('/relay')).devices.find((x) => !before.has(x.id) && x.kind !== 'computer'), 15000, 200)
        if (dev) await until(() => kit.you(`/relay/devices/${dev.id}/keep`, {}).then(() => true, () => false), 10000, 200)
        ok(!!opened && !!dev, `paired through the relay (${mode})`, opened && dev ? null : await phoneSaw(ph))
        if (!opened || !dev) { await ctx.close(); return }
        const fr = frame()
        await openYou(fr)
        if (!IS_MAC) { ok(/are for a Mac/.test(await mac(fr).innerText()), 'not a Mac: the line, on the phone too'); await ctx.close(); return }
        const sw = mac(fr).locator('input[type="checkbox"]')
        await sw.waitFor({ timeout: 10000 })
        await mac(fr).scrollIntoViewIfNeeded()
        ok(/On This Mac/.test(await mac(fr).innerText()) && /opens your PDFs/.test(await mac(fr).innerText()) && /Quick Actions in Finder/.test(await quickOf(fr).innerText()) && /In Finder: Compress PDF/.test(await quickOf(fr).innerText()), 'the phone shows this computer\'s switches: what opens its PDFs, and its Quick Actions in Finder', [await mac(fr).innerText(), await quickOf(fr).innerText()])
        ok(await fr.locator('.st-mac[data-setting="tools-key"] button[role="radio"]').count() === 4 && await fr.locator('.st-mac[data-setting="menu-bar-only"] input').count() === 1, 'and the Tools Key and the Menu Bar Only, as this computer\'s')
        if (mode === 'light') {
          await sw.click()
          ok(await until(() => viewerNow().app === BRIDGE, 8000), 'turned on from the phone (a phone of yours is you): Bridge AI opens the computer\'s PDFs')
          await until(() => sw.isChecked(), 5000)
          await sw.click()
          await until(() => viewerNow().name === 'Preview', 8000)
        }
        const faults = await phoneFaults(fr, '.modal.settings')
        ok(!faults.wider && !faults.past?.length && !(await fr.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `nothing wider than the screen (${mode})`, faults)
        await fr.evaluate(() => Promise.all(document.getAnimations().map((x) => x.finished.catch(() => {})))).catch(() => {})
        await sleep(200)
        await shotNow(ph, `${tag}mac-native-phone-${mode}`)
        await fr.locator('.st-mac[data-setting="menu-bar-only"]').scrollIntoViewIfNeeded()
        await sleep(200)
        await shotNow(ph, `${tag}mac-native-phone-keys-${mode}`)
        ok(!errs.length, `no page errors on the phone (${mode})`, errs)
        await ctx.close()
      })
    }
  } finally { await b.close() }

  // ---------- Run from Bridge AI's code: no app to open PDFs with ----------
  if (IS_MAC) {
    await part('run from Bridge AI\'s code', async () => {
      const k2 = await startKit('mac-native-code', { env: ({ bin }) => ({ BRIDGE_TOOLS_HELPER: helperFor(bin), BRIDGE_TEST_VIEWER: VIEWER }) })
      try {
        const st = await k2.api('/mac')
        ok(st.mac && !st.pdf.can && /for the Bridge AI app/.test(st.pdf.why), 'no app around the server: why it can\'t be turned on here', st)
      } finally { k2.stop() }
    })
  } else skip('run from Bridge AI\'s code', 'a Mac\'s')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally {
  kit.stop()
  relay.stop()
}
process.exit(done().fail ? 1 : 0)
