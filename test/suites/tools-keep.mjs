// Tools that keep your work, long jobs, and the tools in more AI apps, with no browser:
//   Kept work (server/tools/kept.js): a form's files, options and typed text kept on this computer
//   (never a password, never a file's contents, never a file sent from a device, a bot's or one in a
//   folder Bridge AI keeps out of; each option as its kind allows), the latest first; past 7 days let
//   go (and the file written without them), a file no longer there let go as it's read back; Keep
//   Your Work off keeps nothing and lets go of what was kept, on again keeps again; Clear, one
//   tool's or all of it.
//   A long job (a Mac's Vision stood in for, slow): it keeps going with no window asking about it;
//   the computer kept awake once it has run a few seconds (a stand-in caffeinate, or systemd's
//   inhibitor, started for this server and stopped as the job ends); every job on the computer
//   listed for Home, the Tools page and the Dock, as it moves; a notification as it ends (to the
//   phone too), with what it made; a quick one, none.
//   The Dock and the notification on the computer (desktop/toolprogress.js, Electron stood in for):
//   the progress bar and the badge's percent as it moves, gone after; one notification with what it
//   made (its click: that job's form, as it was), none while a window is in front, none for a job you
//   stopped. Each window's tool forms
//   kept at once as the app quits or a window closes (keepForms), waited for up to a moment.
//   Tools They Can Run: each tool's switch for AI apps and Terminal, on unless a tool touches files
//   besides making new ones (appsMay); turned off, refused through MCP (listed as off) and through
//   Terminal, and by the API for those doors whatever the command says; turned on only at the
//   computer, off from anywhere.
//   `bridge-ai tool`: list (and --json), run with --in and --out and --opt (what's made only in that
//   folder, the original as it was), `tool <name>` the same as run, a folder that isn't there, a tool
//   that isn't one, Bridge AI not running, and with --json each failure as { ok: false, error, fix };
//   and Add the Command: a link in a folder on PATH, the line to add when that folder isn't on PATH,
//   never over a bridge-ai that isn't Bridge AI's.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { startKit, checks, until, sleep, ROOT, TEST, IS_WIN } from '../lib/harness.mjs'
import { textPdf, readPdf, ballPng } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-keep')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const require = createRequire(import.meta.url)
const { appsMay, TOOLS } = await import('../../src/tools.js')

// A Mac's Vision stood in for (so Blur Faces runs anywhere), each file taking as long as bin/slow-s
// says; a stand-in for what keeps the computer awake, saying when it starts and stops.
const AWAKE = `const fs = require('node:fs'); const path = require('node:path')
const log = path.join(__dirname, 'awake.log')
fs.appendFileSync(log, JSON.stringify({ start: process.argv.slice(2), pid: process.pid }) + '\\n')
process.on('SIGTERM', () => { fs.appendFileSync(log, JSON.stringify({ stop: process.pid }) + '\\n'); process.exit(0) })
setInterval(() => {}, 1000)
`
let pushed = null
const kit = await startKit('tools-keep', {
  window: true,
  env: ({ bin, home }) => {
    const h = path.join(bin, 'bridgetools')
    fs.writeFileSync(h, `#!/bin/sh\nsleep "$(cat "${path.join(bin, 'slow-s')}" 2>/dev/null || echo 0)"\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
    pushed = path.join(bin, 'pushed.jsonl')
    return { BRIDGE_TOOLS_HELPER: h, BRIDGE_TEST_PUSH: pushed, BRIDGE_PATH: [path.join(home, 'bin'), bin, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(path.delimiter) }
  },
})
for (const n of ['caffeinate', 'systemd-inhibit']) kit.program(n, AWAKE)
const bin = path.join(path.dirname(kit.home), 'bin')
const slow = (s) => fs.writeFileSync(path.join(bin, 'slow-s'), String(s))
const awakeLog = () => { try { return fs.readFileSync(path.join(bin, 'awake.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const pushes = () => { try { return fs.readFileSync(pushed, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const at = (name) => ({ root: 'home', path: `Documents/${name}` })
const raw = async (p, body, method, headers = {}) => {
  const r = await fetch(`${kit.url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, j: await r.json().catch(() => ({})) }
}
const WORK = path.join(kit.data, 'tools-work.json')
// `bridge-ai`, as Terminal runs it, against this kit.
const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'cli.js'), ...args], { encoding: 'utf8', cwd: docs, env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, BRIDGE_PORT: String(kit.port) }, timeout: 120000 })

try {
  await kit.api('/setup', { name: 'Tester' })

  await part('kept work', async () => {
    const empty = await kit.api('/tools/work')
    ok(empty.on === true && empty.days === 7 && empty.items.length === 0, 'Keep Your Work: on unless turned off, 7 days, nothing kept yet', empty)
    await kit.api('/tools/work/json', { typed: { text: '{"a": 1,\n "b": [1, 2]}' }, opts: { indent: '4', sort: true, nope: 'x' } }, 'PUT')
    await sleep(20)
    await textPdf(D('Contract.pdf'), [['Contract page one']])
    await kit.api('/tools/work/pdf-protect', { files: [{ root: 'home', path: 'Documents/Contract.pdf', name: 'Contract.pdf', size: 1200, blob: 'no' }, { name: 'stray.pdf' }], opts: { password: 'hunter22', again: 'hunter22' } }, 'PUT')
    const w = await kit.api('/tools/work')
    const json = w.items.find((x) => x.tool === 'json')
    const prot = w.items.find((x) => x.tool === 'pdf-protect')
    ok(w.items.map((x) => x.tool).join() === 'pdf-protect,json' && json.typed.text.startsWith('{"a": 1') && json.opts.indent === '4' && json.opts.sort === true && !('nope' in json.opts), 'kept, the latest first: what was typed and its own options (nothing it doesn\'t have)', w.items)
    ok(prot.files.length === 1 && prot.files[0].path === 'Documents/Contract.pdf' && !('blob' in prot.files[0]) && !('password' in prot.opts) && !('again' in prot.opts) && !fs.readFileSync(WORK, 'utf8').includes('hunter22'), 'a file is kept as where it is, never what\'s in it; a password is never kept, not even in the file', prot)
    ok(process.platform === 'win32' || (fs.statSync(WORK).mode & 0o777) === 0o600, 'kept in the data folder, readable only by you', (fs.statSync(WORK).mode & 0o777).toString(8))
    // Never kept: a file sent from a device (only for the run it came for), a bot's files, one in a
    // folder Bridge AI keeps out of; an option only as its kind allows.
    await textPdf(D('Gone.pdf'), [['Soon gone']])
    await textPdf(D('Draft.pdf'), [['A draft']])
    fs.writeFileSync(path.join(kit.data, 'keys.pdf'), 'x')
    const odd = await kit.api('/tools/work/pdf-compress', { files: [{ upload: path.join(kit.data, 'uploads', '123456-phone.pdf'), name: 'phone.pdf' }, { root: 'botfiles:helper', path: 'made.pdf', name: 'made.pdf' }, { file: path.join(kit.data, 'keys.pdf'), name: 'keys.pdf' }, { file: 'relative.pdf', name: 'relative.pdf' }, { root: 'home', path: 'Documents/Gone.pdf', name: 'Gone.pdf' }, { file: D('Draft.pdf'), name: 'Draft.pdf' }], opts: { level: 'tiny' } }, 'PUT')
    ok(odd.item.files.map((f) => f.name).join() === 'Gone.pdf,Draft.pdf' && !('level' in odd.item.opts), 'never kept: a file sent from a device, a bot\'s, one in Bridge AI\'s own folder, a path that isn\'t whole; an option that isn\'t one of its choices', odd.item)
    const sized = await kit.api('/tools/work/img-resize', { opts: { by: 'percent', percent: '250', side: 'big' } }, 'PUT')
    ok(sized.item.opts.by === 'percent' && sized.item.opts.percent === 100 && !('side' in sized.item.opts), 'a number kept in its range (as a number), one that isn\'t a number not kept', sized.item.opts)
    await kit.api('/tools/work/img-resize', null, 'DELETE')
    // Read back: a file that isn't there any more is let go, and the file written without it.
    fs.rmSync(D('Gone.pdf'))
    const back = (await kit.api('/tools/work')).items.find((x) => x.tool === 'pdf-compress')
    ok(back?.files.map((f) => f.name).join() === 'Draft.pdf' && !fs.readFileSync(WORK, 'utf8').includes('Gone.pdf'), 'read back: a file that isn\'t there any more is let go, from the file too', back)
    // One written into the file by hand, in Bridge AI's own folder: let go as it's read back.
    const hand = JSON.parse(fs.readFileSync(WORK, 'utf8'))
    hand.tools['pdf-merge'] = { at: new Date().toISOString(), files: [{ file: path.join(kit.data, 'keys.pdf'), name: 'keys.pdf' }, { root: 'home', path: '../outside.pdf', name: 'outside.pdf' }], opts: {}, typed: {} }
    fs.writeFileSync(WORK, JSON.stringify(hand))
    ok(!(await kit.api('/tools/work')).items.some((x) => x.tool === 'pdf-merge') && !JSON.parse(fs.readFileSync(WORK, 'utf8')).tools['pdf-merge'], 'read back: a file in a folder Bridge AI keeps out of, or outside its folder, is let go too')
    fs.rmSync(D('Draft.pdf'))
    ok(!(await kit.api('/tools/work')).items.some((x) => x.tool === 'pdf-compress') && !JSON.parse(fs.readFileSync(WORK, 'utf8')).tools['pdf-compress'], 'and with none left and nothing else to come back to, the tool\'s work is let go', (await kit.api('/tools/work')).items.map((x) => x.tool))
    const blank = await kit.api('/tools/work/img-resize', { files: [], opts: { by: 'side', side: 2000 } }, 'PUT')
    ok(blank.item === null && !(await kit.api('/tools/work')).items.some((x) => x.tool === 'img-resize'), 'a form as it opens keeps nothing', blank)
    const screen = await raw('/tools/work/net-speed', { opts: {} }, 'PUT')
    const none = await raw('/tools/work/pdf-wizard', { opts: {} }, 'PUT')
    ok(screen.status === 404 && none.status === 404, 'not for a tool with a screen of its own (it keeps what it finds itself), nor one that isn\'t a tool', [screen, none])

    // 8 days ago: let go, and the file written without it.
    const d = JSON.parse(fs.readFileSync(WORK, 'utf8'))
    d.tools.json.at = new Date(Date.now() - 8 * 864e5).toISOString()
    d.tools['pdf-protect'].at = new Date(Date.now() - 6.9 * 864e5).toISOString()
    fs.writeFileSync(WORK, JSON.stringify(d))
    const later = await kit.api('/tools/work')
    ok(later.items.map((x) => x.tool).join() === 'pdf-protect' && !JSON.parse(fs.readFileSync(WORK, 'utf8')).tools.json, 'after 7 days it\'s let go (one 6.9 days old stays), and gone from the file too', { items: later.items.map((x) => x.tool), file: Object.keys(JSON.parse(fs.readFileSync(WORK, 'utf8')).tools) })

    // Off: nothing kept, and what was is let go at once.
    await kit.api('/settings', { tools: { keepWork: false } }, 'PATCH')
    const off = await kit.api('/tools/work')
    const tried = await kit.api('/tools/work/json', { typed: { text: 'still here?' } }, 'PUT')
    ok(off.on === false && off.items.length === 0 && !fs.existsSync(WORK) && tried.item === null && !fs.existsSync(WORK) && (await kit.api('/config')).features.tools === true, 'Keep Your Work off: nothing kept, what was let go at once, the file gone, and Tools still on', { off, tried })
    await kit.api('/settings', { tools: { keepWork: true } }, 'PATCH')
    await kit.api('/tools/work/json', { typed: { text: '[1,2,3]' } }, 'PUT')
    await kit.api('/tools/work/regex', { typed: { pattern: '\\d+', text: 'a1 b22' } }, 'PUT')
    ok((await kit.api('/tools/work')).items.length === 2, 'on again: kept again')
    await kit.api('/tools/work/regex', null, 'DELETE')
    ok((await kit.api('/tools/work')).items.map((x) => x.tool).join() === 'json', 'Clear one tool\'s')
    await kit.api('/tools/work', null, 'DELETE')
    ok((await kit.api('/tools/work')).items.length === 0 && !fs.existsSync(WORK), 'Clear: all of it, in one click')
  })

  await part('a long job', async () => {
    for (const n of ['A', 'B', 'C']) await ballPng(D(`Team ${n}.png`))
    // A quick one first: nothing kept awake, no notification.
    slow(0)
    const before = pushes().length
    await kit.api('/push/subscribe', { subscription: { endpoint: 'https://push.example/phone', keys: { p256dh: 'p', auth: 'a' } }, label: 'Phone' })
    const quick = await kit.api('/tools/run', { tool: 'img-faces', inputs: [at('Team A.png')], wait: 20000 })
    ok(quick.state === 'done' && !awakeLog().length && pushes().length === before, 'a quick job: done, with nothing kept awake and no notification', { quick: quick.state, awake: awakeLog(), pushes: pushes().length })

    // The desktop app's own feed (event: tools), for the Dock and the menu bar, heard as it goes.
    const heard = []
    const feed = new AbortController()
    fetch(`${kit.url}/api/events`, { headers: { Accept: 'text/event-stream', 'x-bridge-desktop': 'test' }, signal: feed.signal }).then(async (r) => {
      const dec = new TextDecoder()
      let buf = ''
      for await (const c of r.body) {
        buf += dec.decode(c, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); if (/^event: tools$/m.test(block)) heard.push(JSON.parse(block.split('\n').find((l) => l.startsWith('data: ')).slice(6))) }
      }
    }).catch(() => {})
    // Long: 3 pictures, 4 s each, and nobody asking how it's going.
    slow(4)
    const t0 = Date.now()
    const j = await kit.api('/tools/run', { tool: 'img-faces', inputs: ['A', 'B', 'C'].map((n) => at(`Team ${n}.png`)), door: 'page', wait: 1 })
    const listed = await kit.api('/tools/jobs')
    ok(j.state === 'running' && listed.running.some((x) => x.id === j.id && x.name === 'Blur Faces' && x.files.join() === 'Team A.png,Team B.png,Team C.png'), 'every job on the computer listed, wherever it was started, as it runs', listed)
    const awake = await until(async () => (await kit.api('/tools/jobs')).awake && awakeLog().find((x) => x.start), 15000)
    const started = awakeLog().find((x) => x.start)
    ok(!!awake && (IS_WIN || (process.platform === 'darwin' ? started.start.join(' ').startsWith('-i -s -w ') : started.start.some((a) => /^--what=idle:sleep/.test(a)))), 'once it has run a few seconds, the computer is kept awake (for as long as this server runs, at most)', started)
    const moved = await until(async () => { const x = (await kit.api('/tools/jobs')).running.find((y) => y.id === j.id); return x && x.done >= 1 && x }, 20000)
    ok(!!moved && moved.done >= 1 && moved.total === 3, 'how far it\'s got, as it goes', moved)
    const end = await until(async () => { const x = await kit.api(`/tools/jobs/${j.id}`); return x.state !== 'running' && x }, 40000)
    ok(end?.state === 'done' && end.outputs.length === 3 && fs.existsSync(D('Team C (faces blurred).png')) && Date.now() - t0 >= 10000, 'it kept going to the end with nobody watching', end && { state: end.state, outputs: end.outputs.map((o) => o.name) })
    const after = await until(async () => { const s = await kit.api('/tools/jobs'); return !s.awake && awakeLog().some((x) => x.stop) && s }, 10000)
    ok(!!after && !after.running.length && after.ended[0]?.id === j.id && after.ended[0].outputs.length === 3, 'as it ends: no longer kept awake, and it\'s among those that just ended, with what it made', after)
    await until(() => heard.some((x) => !x.running.length && x.ended?.[0]?.id === j.id), 5000)
    feed.abort()
    ok(heard.some((x) => x.running?.some((y) => y.id === j.id)) && heard.some((x) => x.awake) && heard.some((x) => !x.running.length && x.ended?.[0]?.id === j.id), 'the desktop app\'s feed says it as it goes: running, kept awake, ended (for the Dock and the menu bar)', heard.map((x) => [x.running.length, x.awake, x.ended.length]))
    const note = await until(() => pushes().slice(before).find((p) => p.note.kind === 'tool'), 5000)
    ok(note?.note.title === 'Blur Faces finished' && /3 new files, in ~\/Documents/.test(note.note.body) && /^\/\?tools=/.test(note.note.url), 'a notification, to the phone too: what it made and where, opening Tools', note)
    // Stopped: no notification.
    // (Asked to wait 1 ms: it answers at once. Stopped in its third picture, after 10 seconds.)
    const s = await kit.api('/tools/run', { tool: 'img-faces', inputs: ['A', 'B', 'C'].map((n) => at(`Team ${n}.png`)), wait: 1 })
    await sleep(10500)
    await kit.api(`/tools/jobs/${s.id}/stop`, {})
    await until(async () => (await kit.api(`/tools/jobs/${s.id}`)).state !== 'running', 15000)
    await sleep(500)
    const st = await kit.api(`/tools/jobs/${s.id}`)
    ok(st.state === 'stopped' && !pushes().slice(before).some((p) => p.note.tag === `tool-${s.id}`), 'one you stopped: no notification', st.state)
    slow(0)
  })

  await part('the Dock and the notification on the computer', async () => {
    const tp = require(path.join(ROOT, 'desktop', 'toolprogress.js'))
    const bars = []
    const shown = []
    let front = false
    let painted = 0
    const W = { isDestroyed: () => false, setProgressBar: (v) => bars.push(v) }
    class N { constructor(o) { this.o = o; this.h = {} } on(e, f) { this.h[e] = f } show() { shown.push(this) } close() {} }
    let opened = 0
    let openedFor = null
    const p = tp.create({ app: {}, BrowserWindow: { getAllWindows: () => [W] }, Notification: N, platform: 'darwin', repaint: () => painted++, focused: () => front, open: (j) => { opened++; openedFor = j?.id || null } })
    const job = (o) => ({ id: 'j1', name: 'Compress PDF', state: 'running', at: new Date(Date.now() - 30000).toISOString(), total: 4, done: 1, fraction: null, outputs: [], notes: [], files: ['Deck.pdf'], ...o })
    p.update({ running: [], ended: [{ ...job({ id: 'old', state: 'done', ended: new Date().toISOString() }) }] })
    ok(!shown.length && bars.at(-1) === -1 && p.badge() === '', 'as the app starts, what had ended already is no news; no bar, no badge', { shown: shown.length, bars })
    p.update({ running: [job()], ended: [] })
    ok(bars.at(-1) === 0.25 && p.badge() === '25%' && painted > 0, 'running: the Dock\'s bar at how far it\'s got, and the badge says it (with the window closed too)', { bar: bars.at(-1), badge: p.badge() })
    p.update({ running: [job({ fraction: null, total: 1, done: 0 })], ended: [] })
    ok(bars.at(-1) === 2 && p.badge() === '…', 'one that can\'t say how far: the busy bar', bars.at(-1))
    const fin = job({ state: 'done', ended: new Date().toISOString(), outputs: [{ name: 'Deck (compressed).pdf', where: '~/Documents' }] })
    p.update({ running: [], ended: [fin] })
    ok(bars.at(-1) === -1 && p.badge() === '' && shown.length === 1 && shown[0].o.title === 'Compress PDF finished' && shown[0].o.body === 'Deck (compressed).pdf, in ~/Documents', 'as it ends: the bar and badge gone, and a notification with what it made', shown.map((n) => n.o))
    shown[0].h.click()
    ok(opened === 1 && openedFor === 'j1', 'clicking it opens what it made: that job\'s form in the window, as it was', openedFor)
    p.update({ running: [], ended: [fin] })
    ok(shown.length === 1, 'said once')
    front = true
    p.update({ running: [], ended: [fin, job({ id: 'j2', state: 'failed', ended: new Date().toISOString(), error: { why: 'It has 3 pages.', fix: null } })] })
    front = false
    p.update({ running: [], ended: [job({ id: 'j3', state: 'stopped', ended: new Date().toISOString() }), job({ id: 'j4', state: 'done', at: new Date(Date.now() - 2000).toISOString(), ended: new Date().toISOString() })] })
    ok(shown.length === 1, 'none while a Bridge AI window is in front, none for one you stopped, none for a quick one', shown.length)
    // A Quick Action's (from Finder, door finder): said however quick, a window in front or not, one
    // that ended as the app opened for it too; a click shows what it made in Finder.
    const revealed = []
    const fsays = []
    class FN extends N { show() { fsays.push(this) } }
    const fp = tp.create({ app: {}, BrowserWindow: { getAllWindows: () => [W] }, Notification: FN, platform: 'darwin', focused: () => true, open: () => opened++, reveal: (x) => revealed.push(x) })
    const quick = (o) => job({ door: 'finder', state: 'done', at: new Date(Date.now() - 900).toISOString(), ended: new Date(Date.now() - 400).toISOString(), outputs: [{ name: 'Deck (compressed).pdf', where: '~/Downloads', full: '/Volumes/Work/Downloads/Deck (compressed).pdf' }], ...o })
    fp.update({ running: [], ended: [quick({ id: 'f-old', ended: new Date(Date.now() - 10 * 60000).toISOString() }), quick({ id: 'f-now' })] })
    ok(fsays.length === 1 && fsays[0].o.title === 'Compress PDF finished' && fsays[0].o.body === 'Deck (compressed).pdf, in ~/Downloads', 'from Finder: the one that ended as the app opened for it said (one from long before isn\'t), a window in front and quick as it was', fsays.map((n) => n.o))
    fsays[0].h.click()
    ok(revealed[0] === '/Volumes/Work/Downloads/Deck (compressed).pdf', 'clicking it shows what it made in Finder', revealed)
    fp.update({ running: [], ended: [quick({ id: 'f-now' }), quick({ id: 'f-bad', state: 'failed', outputs: [], error: { why: 'Merge PDFs needs at least 2 files.', fix: 'Add another.' } })] })
    const was = opened
    fsays.at(-1).h.click()
    ok(fsays.length === 2 && fsays[1].o.title === 'Compress PDF couldn\'t finish' && /needs at least 2 files\. Add another\./.test(fsays[1].o.body) && opened === was + 1, 'one that couldn\'t: why, and a click opens Tools', fsays.map((n) => n.o))
    const win = tp.create({ app: {}, BrowserWindow: { getAllWindows: () => [W] }, platform: 'win32' })
    win.update({ running: [job()], ended: [] })
    ok(win.badge() === '' && bars.at(-1) === 0.25, 'Windows and Linux: the taskbar\'s bar, no badge text (theirs takes a number)', win.badge())
    const mb = require(path.join(ROOT, 'desktop', 'menubar.js'))
    const act = new Proxy({}, { get: () => () => {} })
    const menu = mb.template({ allDay: true, word: 'menu bar', needs: { count: 0, asks: [], more: 0, other: 0, review: 0 }, calls: { calendar: null, next: [] }, jobs: [job({ fraction: 0.64 })], awake: true }, act).map((i) => i.label || '—')
    ok(menu.slice(0, 5).join(' | ') === 'Compress PDF · Deck.pdf: 64% | Stop | Keeping this computer awake until it\'s done | Open Tools | —', 'the menu bar: the job, how far, Stop, and Tools, at the top', menu)
  })

  await part('a tool\'s form kept as the desktop app closes', async () => {
    const tp = require(path.join(ROOT, 'desktop', 'toolprogress.js'))
    ok(typeof tp.keepForms === 'function', 'the desktop app has a way to keep each window\'s tool forms at once')
    // Stand-in windows: each page's script run against its own made-up window.
    const asked = []
    const W = (page, o = {}) => ({ isDestroyed: () => !!o.destroyed, webContents: { executeJavaScript: async (js) => { asked.push(o.name); if (o.gone) throw new Error('Render frame was disposed'); return new Function('window', `return (${js})`)(page) } } })
    let kept = 0
    const working = { bridgeKeepWork: () => new Promise((r) => setTimeout(() => { kept++; r() }, 80)) }
    let t0 = Date.now()
    await tp.keepForms([W(working, { name: 'main' }), W({}, { name: 'other page' }), W(working, { name: 'closed', destroyed: true }), W(working, { name: 'gone', gone: true })], { ms: 2000 })
    ok(kept === 1 && Date.now() - t0 < 1500 && asked.join() === 'main,other page,gone', 'each open window\'s page asked to keep its forms, and waited for until it has (a page with none, or gone, doesn\'t hold it up; a closed window isn\'t asked)', { kept, asked, ms: Date.now() - t0 })
    t0 = Date.now()
    await tp.keepForms([W({ bridgeKeepWork: () => new Promise(() => {}) })], { ms: 300 })
    ok(Date.now() - t0 >= 280 && Date.now() - t0 < 1500, 'a page that never answers: waited for no longer than its time', Date.now() - t0)
    // The app: before it quits, it waits for that (as it does to tell the server it's going), and
    // each window's close asks its page at once.
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const quit = main.slice(main.indexOf("app.on('before-quit'"), main.indexOf("app.on('child-process-gone'"))
    ok(/keepForms\(BrowserWindow\.getAllWindows\(\)/.test(quit) && quit.indexOf('keepForms') < quit.indexOf('app.quit()'), 'the desktop app: before it quits, each window\'s forms kept first', quit.slice(0, 600))
    ok(/app\.on\('browser-window-created', \(_e, w\) => w\.on\('close', \(\) => \{ toolProgressDesk\.keepForms\(\[w\]\) \}\)\)/.test(main), 'and as any of its windows closes, that window\'s')
  })

  await part('Tools They Can Run', async () => {
    ok(appsMay({ id: 'x' }) === true && appsMay({ id: 'x', touches: 'moves files to the Trash' }) === false && appsMay({ id: 'x', touches: 'moves files to the Trash' }, { x: true }) === true && appsMay({ id: 'x' }, { x: false }) === false, 'a tool that touches files besides making new ones is off for AI apps until you turn it on; any other, on until you turn it off')
    ok(TOOLS.filter((t) => t.touches).every((t) => typeof t.touches === 'string' && t.touches.length > 5), 'each that touches files says how, beside its switch')
    // (What's Using Space's Recommendations answers with every path and app it found: off for them too.)
    const recs = TOOLS.find((t) => t.id === 'space-recs')
    ok(recs?.touches === 'lists your apps and files' && !appsMay(recs), 'Recommendations is off for AI apps and Terminal until you turn it on: it lists your apps and files', recs?.touches)
    const recsCli = await raw('/tools/run', { tool: 'space-recs', inputs: [], door: 'cli' })
    ok(recsCli.status === 403 && recsCli.j.code === 'toolOff' && /Recommendations is turned off for AI apps and Terminal/.test(recsCli.j.error), 'and the API refuses it for Terminal\'s door, so no list of paths and apps goes out', recsCli)
    const list = (await kit.api('/tools/apps')).tools
    ok(list.some((t) => t.id === 'pdf-rotate' && t.on) && !list.some((t) => ['text-translate', 'text-capture', 'case', 'net-speed'].includes(t.id)) && list.every((t) => t.on === !t.touches), 'the tools offered to AI apps and Terminal, each with its switch as it starts', list.map((t) => `${t.id}:${t.on}`))
    const phone = await raw('/tools/apps', { id: 'pdf-rotate', on: false }, 'POST', { 'x-bridge-relay': 'phone-1' })
    ok(phone.status === 200 && phone.j.on === false && (await kit.api('/settings')).user.toolsForApps?.['pdf-rotate'] === false, 'turned off, from anywhere (a phone too)', phone)
    const back = await raw('/tools/apps', { id: 'pdf-rotate', on: true }, 'POST', { 'x-bridge-relay': 'phone-1' })
    ok(back.status === 403 && (await kit.api('/tools/apps')).tools.find((t) => t.id === 'pdf-rotate').on === false, 'turned on only at the computer itself', back)
    await kit.api('/tools/apps', { id: 'img-resize', on: false })
    ok((await kit.api('/settings')).user.toolsForApps?.['pdf-rotate'] === false && (await kit.api('/settings')).user.toolsForApps?.['img-resize'] === false, 'each switch kept on its own (one doesn\'t undo another)')
    // Several at once (All On, All Off): on only at the computer, each as it's named.
    const two = ['pdf-merge', 'pdf-compress']
    const bulkOff = await kit.api('/tools/apps', { ids: two, on: false })
    const offNow = (await kit.api('/tools/apps')).tools
    ok(bulkOff.tools.every((x) => x.on === false) && two.every((id) => offNow.find((t) => t.id === id).on === false) && offNow.find((t) => t.id === 'pdf-split').on === true, 'several turned off at once (All Off), only those', bulkOff)
    const bulkPhone = await raw('/tools/apps', { ids: two, on: true }, 'POST', { 'x-bridge-relay': 'phone-1' })
    const bulkNope = await raw('/tools/apps', { ids: ['pdf-merge', 'pdf-wizard'], on: false }, 'POST')
    ok(bulkPhone.status === 403 && bulkNope.status === 404 && (await kit.api('/tools/apps')).tools.find((t) => t.id === 'pdf-merge').on === false, 'several turned on: only at the computer; one that isn\'t a tool: none changed', { bulkPhone, bulkNope })
    const bulkOn = await kit.api('/tools/apps', { ids: two, on: true })
    ok(bulkOn.tools.every((x) => x.on === true), 'and on again at once (All On)', bulkOn)

    // Through MCP.
    fs.mkdirSync(path.join(kit.home, 'Projects'), { recursive: true })
    await textPdf(path.join(kit.home, 'Projects', 'Plan.pdf'), [['Plan page one'], ['Plan page two']])
    await kit.api('/places', { path: path.join(kit.home, 'Projects') })
    await kit.api('/settings', { mcpServer: { on: true } }, 'PATCH')
    const mcp = async (args) => { const r = await kit.api('/mcp-server/call', { name: 'bridge_tool', args, client: { name: 'Test App', version: '1' } }); return { text: r.result.content.map((c) => c.text).join('\n'), isError: !!r.result.isError } }
    const ml = await mcp({ action: 'list' })
    ok(!/^pdf-rotate:/m.test(ml.text) && /^pdf-merge:/m.test(ml.text) && /Turned off for AI apps by the user: Rotate Pages, Resize Pictures\./.test(ml.text), 'MCP\'s list: not the ones turned off, which it names as off', ml.text.slice(-300))
    const mr = await mcp({ action: 'run', tool: 'pdf-rotate', files: ['bridge://files/Projects/Plan.pdf'], options: { angle: '90' } })
    ok(mr.isError && /Rotate Pages is turned off for AI apps: the user can turn it on in Bridge AI, Settings › Agents & Models › MCP Servers › Bridge AI as an MCP Server › Tools They Can Run\./.test(mr.text) && !fs.existsSync(path.join(kit.home, 'Projects', 'Plan (rotated).pdf')), 'MCP: one turned off is refused, saying where to turn it on, and nothing made', mr.text)
    const api = await raw('/tools/run', { tool: 'pdf-rotate', inputs: [{ file: path.join(kit.home, 'Projects', 'Plan.pdf') }], door: 'cli' })
    ok(api.status === 403 && api.j.code === 'toolOff' && /turned off for AI apps and Terminal/.test(api.j.error), 'the API refuses it for Terminal\'s door too, whatever the command says', api)
    // (The door is the asker's word: with the key, whatever door it names, it's held to the switch.)
    const said = await raw('/tools/run', { tool: 'pdf-rotate', inputs: [{ file: path.join(kit.home, 'Projects', 'Plan.pdf') }], door: 'page', wait: 20000 })
    ok(said.status === 403 && said.j.code === 'toolOff' && !fs.existsSync(path.join(kit.home, 'Projects', 'Plan (rotated).pdf')), 'the key naming Bridge AI\'s own door (page): held to the switch all the same, nothing made', said)
    const mine = await kit.app('/tools/run', { tool: 'pdf-rotate', inputs: [{ file: path.join(kit.home, 'Projects', 'Plan.pdf') }], door: 'page', wait: 20000 })
    ok(mine.state === 'done', 'in Bridge AI itself (its own window) it runs as ever (the switch is for AI apps and Terminal)', mine.state)
  })

  await part('bridge-ai tool', async () => {
    const list = cli('tool', 'list')
    ok(list.status === 0 && /^pdf-merge\s+Merge PDFs\. Join PDFs into one/m.test(list.stdout) && /--opt level=small\|balanced\|quality \(default balanced\)/.test(list.stdout) && !/^pdf-rotate\s/m.test(list.stdout) && /Turned off for AI apps and Terminal: pdf-rotate, img-resize/.test(list.stdout), 'tool list: each tool it may run, what it takes and its options; the ones turned off named apart', list.stdout.slice(0, 500) + list.stderr)
    const js = cli('tool', 'list', '--json')
    let parsed = null
    try { parsed = JSON.parse(js.stdout) } catch { /* said below */ }
    ok(js.status === 0 && Array.isArray(parsed) && parsed.find((t) => t.id === 'pdf-compress')?.options.find((o) => o.id === 'level')?.choices.join() === 'small,balanced,quality' && parsed.find((t) => t.id === 'pdf-rotate')?.on === false && !JSON.stringify(parsed).includes('"password"'), 'tool list --json: for scripts, with each one\'s switch (and no password option shown)', js.stdout.slice(0, 300))
    await textPdf(D('Report.pdf'), [['Report one'], ['Report two'], ['Report three']])
    const outDir = path.join(kit.home, 'Out')
    fs.mkdirSync(outDir)
    const before = fs.readFileSync(D('Report.pdf'))
    const run = cli('tool', 'run', 'pdf-extract', '--in', 'Report.pdf', '--out', '~/Out', '--opt', 'pages=2-3')
    ok(run.status === 0 && run.stdout.includes(`Made ${path.join(outDir, 'Report (pages 2-3).pdf')}`) && (await readPdf(path.join(outDir, 'Report (pages 2-3).pdf'))).pages.length === 2 && !fs.existsSync(D('Report (pages 2-3).pdf')) && fs.readFileSync(D('Report.pdf')).equals(before), 'tool run --in --out --opt: made in that folder only (relative paths and ~ as Terminal means them), the original as it was', run.stdout + run.stderr)
    const j = cli('tool', 'run', 'Merge PDFs', '--in', 'Report.pdf', '--in', path.join(outDir, 'Report (pages 2-3).pdf'), '--json')
    let m = null
    try { m = JSON.parse(j.stdout) } catch { /* said below */ }
    ok(j.status === 0 && m?.state === 'done' && m.made[0].path === D('Report (merged).pdf') && (await readPdf(D('Report (merged).pdf'))).pages.length === 5, 'by its name too, several --in in order, --json for a script; with no --out, beside the first', j.stdout.slice(0, 300) + j.stderr)
    const h = cli('tool', 'run', 'hash', '--in', 'Report.pdf')
    ok(h.status === 0 && /SHA-256\s+[0-9a-f]{64}/.test(h.stdout), 'one that only reads: what it found, printed', h.stdout)
    const off = cli('tool', 'run', 'pdf-rotate', '--in', 'Report.pdf')
    ok(off.status === 1 && /Rotate Pages is turned off for AI apps and Terminal\. You can turn it on in Bridge AI: Settings › Agents & Models › MCP Servers › Bridge AI as an MCP Server › Tools They Can Run\./.test(off.stderr) && !fs.existsSync(D('Report (rotated).pdf')), 'one turned off: refused, saying where to turn it on, and a non-zero exit', off.stderr)
    const nofolder = cli('tool', 'run', 'pdf-compress', '--in', 'Report.pdf', '--out', '~/Nowhere')
    ok(nofolder.status === 1 && /There's no folder Nowhere\. Make it first/.test(nofolder.stderr), 'a folder that isn\'t there: said, with what to do', nofolder.stderr)
    const keys = cli('tool', 'run', 'pdf-compress', '--in', 'Report.pdf', '--out', kit.data)
    ok(keys.status === 1 && /keeps out of that folder|isn't on a disk/.test(keys.stderr), 'never into Bridge AI\'s own folder', keys.stderr)
    const nope = cli('tool', 'run', 'pdf-wizard', '--in', 'Report.pdf')
    ok(nope.status === 1 && /There's no tool called pdf-wizard for Terminal\. bridge-ai tool list says which there are\./.test(nope.stderr), 'a tool that isn\'t one: said', nope.stderr)
    const bad = cli('tool', 'run', 'pdf-compress', '--opt', 'level')
    ok(bad.status === 2 && /--opt takes <name>=<value>/.test(bad.stderr) && /Usage: bridge-ai tool list/.test(bad.stderr), 'not used right: how to, and exit 2', bad.stderr)
    // `bridge-ai tool <name>`: the same as run; --json: a failure as a script reads it, on stdout.
    const short = cli('tool', 'hash', '--in', 'Report.pdf')
    ok(short.status === 0 && /SHA-256\s+[0-9a-f]{64}/.test(short.stdout), 'bridge-ai tool <name>: the same as tool run <name>', short.stdout + short.stderr)
    const shortJ = cli('tool', 'pdf-extract', 'Report.pdf', '--opt', 'pages=1', '--json')
    let sj = null
    try { sj = JSON.parse(shortJ.stdout) } catch { /* said below */ }
    ok(shortJ.status === 0 && sj?.ok === true && sj.state === 'done' && sj.made[0].path === D('Report (pages 1).pdf'), 'and with --json, ok: true and what it made', shortJ.stdout.slice(0, 300) + shortJ.stderr)
    const asJson = (r) => { try { return JSON.parse(r.stdout) } catch { return null } }
    const offJ = cli('tool', 'pdf-rotate', '--in', 'Report.pdf', '--json')
    const oj = asJson(offJ)
    ok(offJ.status === 1 && oj?.ok === false && oj.error === 'Rotate Pages is turned off for AI apps and Terminal.' && /Tools They Can Run\.$/.test(oj.fix || '') && !offJ.stderr.trim(), '--json, one turned off: { ok: false, error, fix } on stdout, nothing on stderr, exit 1', offJ.stdout + offJ.stderr)
    const nopeJ = asJson(cli('tool', 'pdf-wizard', '--in', 'Report.pdf', '--json'))
    ok(nopeJ?.ok === false && /no tool called pdf-wizard/.test(nopeJ.error) && /bridge-ai tool list/.test(nopeJ.fix || ''), '--json, a tool that isn\'t one: said, with what to do', nopeJ)
    const noFolderJ = asJson(cli('tool', 'run', 'pdf-compress', '--in', 'Report.pdf', '--out', '~/Nowhere', '--json'))
    ok(noFolderJ?.ok === false && /There's no folder Nowhere/.test(noFolderJ.error) && /Make it first/.test(noFolderJ.fix || ''), '--json, a folder that isn\'t there: its why and its fix apart', noFolderJ)
    const badJ = cli('tool', 'run', 'pdf-compress', '--opt', 'level', '--json')
    ok(badJ.status === 2 && asJson(badJ)?.ok === false && /--opt takes <name>=<value>/.test(asJson(badJ).error) && /Usage: bridge-ai tool list/.test(asJson(badJ).fix || ''), '--json, not used right: said as JSON too, with how to, and exit 2', badJ.stdout + badJ.stderr)
    const downJ = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'cli.js'), 'tool', 'list', '--json'], { encoding: 'utf8', env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, BRIDGE_URL: 'http://127.0.0.1:9' }, timeout: 30000 })
    ok(downJ.status === 1 && /Bridge AI isn't running/.test(asJson(downJ)?.error || ''), '--json, Bridge AI not running: said as JSON', downJ.stdout + downJ.stderr)
    const help = cli('help')
    ok(/bridge-ai tool list \[--json\]/.test(help.stdout) && /bridge-ai tool run <name> --in <file>/.test(help.stdout), 'bridge-ai help lists it', help.stdout.match(/bridge-ai tool.*/g))
    const down = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'cli.js'), 'tool', 'list'], { encoding: 'utf8', env: { ...process.env, HOME: kit.home, BRIDGE_HOME: kit.data, BRIDGE_URL: 'http://127.0.0.1:9' }, timeout: 30000 })
    ok(down.status === 1 && /Bridge AI isn't running at http:\/\/127\.0\.0\.1:9\. Start it with: bridge-ai start/.test(down.stderr), 'Bridge AI not running: said, with how to start it', down.stderr)
    await kit.api('/tools/apps', { id: 'pdf-rotate', on: true })
    await kit.api('/tools/apps', { id: 'img-resize', on: true })
    ok(cli('tool', 'run', 'pdf-rotate', '--in', 'Report.pdf').status === 0, 'turned on again: it runs')
  })

  await part('Add the Command', async () => {
    if (IS_WIN) return skip('a link on PATH', 'Windows: a .cmd in the data folder, said as the folder to add')
    const first = await kit.api('/tools/command')
    ok(first.added === false && first.onPath === false && first.at === '~/.local/bin/bridge-ai', 'not added at setup: only when asked; no folder of yours on PATH here, so ~/.local/bin', first)
    const phone = await raw('/tools/command', {}, 'POST', { 'x-bridge-relay': 'phone-1' })
    ok(phone.status === 403 && !fs.existsSync(path.join(kit.home, '.local', 'bin', 'bridge-ai')), 'only at the computer itself', phone)
    const r = await kit.api('/tools/command', {})
    const link = path.join(kit.home, '.local', 'bin', 'bridge-ai')
    ok(r.added && fs.lstatSync(link).isSymbolicLink() && fs.readlinkSync(link) === path.join(kit.data, 'bin', 'bridge-ai') && r.line === 'export PATH="$HOME/.local/bin:$PATH"', 'Add the Command: a link to Bridge AI\'s own script, and the line that puts its folder on PATH', r)
    const viaLink = spawnSync(link, ['tool', 'list', '--json'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: kit.home }, timeout: 60000 })
    ok(viaLink.status === 0 && JSON.parse(viaLink.stdout).some((t) => t.id === 'pdf-merge'), 'the command answers, as this Bridge AI, from anywhere', viaLink.stderr)
    // A folder of yours on PATH (~/bin here): the link goes there, and nothing more to do.
    fs.mkdirSync(path.join(kit.home, 'bin'))
    fs.writeFileSync(path.join(kit.home, 'bin', 'bridge-ai'), '#!/bin/sh\necho mine\n', { mode: 0o755 })
    const theirs = await raw('/tools/command', {}, 'POST')
    ok(theirs.status === 502 && /There's a bridge-ai command in ~\/bin already that isn't Bridge AI's link/.test(theirs.j.error) && fs.readFileSync(path.join(kit.home, 'bin', 'bridge-ai'), 'utf8').includes('mine'), 'one that isn\'t Bridge AI\'s is never written over: said', theirs.j)
    const st = await kit.api('/tools/command')
    ok(st.other === '~/bin/bridge-ai' && st.added === false, 'and Settings says it\'s there', st)
    fs.rmSync(path.join(kit.home, 'bin', 'bridge-ai'))
    const r2 = await kit.api('/tools/command', {})
    ok(r2.added && r2.onPath && r2.at === '~/bin/bridge-ai' && !r2.line, 'in a folder already on PATH: added, nothing more to do', r2)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally { kit.stop() }
process.exit(done().fail ? 1 : 0)
