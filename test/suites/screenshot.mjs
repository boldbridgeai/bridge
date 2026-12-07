// Screenshot Studio with no browser (src/components/tools/shotkit.js, desktop/screenshot.js,
// native/bridgecapture.swift's shot). Nothing looks at the screen or asks macOS anything: Bridge AI
// Screen and Electron are stood in for, and bridgecapture runs only as its test build (--test, made-up
// pictures).
//   A scrolling page joined: pictures of a made-up page (its pixels, not just numbers) as it scrolls
//   by steps that overlap, back up, too far at once, with a header and a footer that stay put, a
//   scroll bar that comes and goes, a page that stops scrolling, and the height it stops at; each
//   joined picture pixel for pixel the page.
//   Framed: each size (the picture's own, 16:9, 4:5) exactly, at the picture's own pixels.
//   Blur and Redact as an attacker reads them: what's under them makes no difference to a single
//   pixel (two secrets, the same picture), beside each other too; a PNG with nothing but the picture
//   (no text, time, place, profile or pixels per inch, nothing after its end), its pixels as they were.
//   The app's part: not on Windows or Linux, nor without Bridge AI Screen, each saying why and what
//   to do; nothing asked of macOS until the first capture, then once; not allowed, said, with System
//   Settings; an area through macOS's picker into a file of its own, removed after (Esc: nothing); a
//   window by itself, a screen with the window asking out of the way; only a screen or a window by
//   number; a scrolling page: the bar, Esc, Bridge AI Screen's wheel only with Accessibility and only
//   over that window, handed back the moment someone moves the mouse, Stop, the window back after;
//   only the app's own page (main.js's guard), and never from the server's pipe.
//   The real helper's test build: shot gives a PNG at the screen's and the window's own pixels,
//   and says gone for a window that isn't there.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { ROOT, OUT, IS_MAC, checks } from '../lib/harness.mjs'

const { ok, skip, done } = checks('screenshot')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await import('../../src/components/tools/shotkit.js')
const require = createRequire(import.meta.url)
const desk = require('../../desktop/screenshot.js')
const DIR = path.join(OUT, 'screenshot')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })

// ---------- A made-up page, as a window shows it ----------
// Rows of "text" (dark runs of different lengths on white), some blank; a header and a footer of
// their own; a scroll bar on the right whose thumb moves with where it's scrolled.
let seed = 11
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed }
const W = 120
function pageRows(n) {
  const rows = []
  for (let i = 0; i < n; i++) {
    const r = new Uint8ClampedArray(W * 4).fill(255)
    if (i % 7 !== 0) {
      const start = 4 + (rnd() % 10)
      const len = 20 + (rnd() % 80)
      const shade = 20 + (rnd() % 60)
      for (let x = start; x < Math.min(W - 12, start + len); x++) { const k = x * 4; r[k] = shade; r[k + 1] = shade + (i % 5); r[k + 2] = shade + 9 }
    }
    rows.push(r)
  }
  return rows
}
const band = (color, n) => Array.from({ length: n }, (_, i) => { const r = new Uint8ClampedArray(W * 4); for (let x = 0; x < W; x++) { const k = x * 4; r[k] = color[0] + i; r[k + 1] = color[1] + (x % 7); r[k + 2] = color[2]; r[k + 3] = 255 } return r })
const opaque = (rows) => { for (const r of rows) for (let k = 3; k < r.length; k += 4) r[k] = 255; return rows }
function windowAt(page, off, { head = [], foot = [], h }) {
  const body = h - head.length - foot.length
  const rows = [...head, ...page.slice(off, off + body), ...foot].map((r) => Uint8ClampedArray.from(r))
  // The scroll bar's thumb, over the right edge, where the window is in the page.
  const top = Math.round((off / page.length) * h)
  for (let y = top; y < Math.min(h, top + 12); y++) for (let x = W - 6; x < W - 1; x++) { const k = x * 4; rows[y][k] = 120; rows[y][k + 1] = 120; rows[y][k + 2] = 120 }
  const data = new Uint8ClampedArray(W * h * 4)
  rows.forEach((r, y) => data.set(r, y * W * 4))
  return data
}
// The page joined as Screenshot Studio joins it: the strips each answer names, in order.
function joined(frames, h, { most = 20000, expect = 0 } = {}) {
  const st = kit.makeStitcher({ w: W, h, most })
  const out = []
  const said = []
  const take = (s) => { for (let y = s.from; y < s.to; y++) out.push(frames[s.frame].subarray(y * W * 4, (y + 1) * W * 4)) }
  for (const f of frames) { const a = st.add(kit.rowSigs(f, W, h), { expect }); said.push(a); a.strips.forEach(take) }
  const e = st.end()
  e.strips.forEach(take)
  return { out, said, e, st }
}
// Rows the same as the page's (the scroll bar's columns aside, which change as it scrolls).
const sameRow = (a, b) => { for (let x = 0; x < W - 7; x++) for (let c = 0; c < 3; c++) if (a[x * 4 + c] !== b[x * 4 + c]) return false; return true }
const sameRows = (got, want) => got.length === want.length && got.every((r, i) => sameRow(r, want[i]))

try {
  await part('a scrolling page, joined', async () => {
    const page = opaque(pageRows(600))
    const head = band([30, 60, 140], 24)
    const foot = band([200, 40, 40], 10)
    const H = 160
    const body = H - 34
    const end = page.length - body
    // Bridge AI's steps (overlapping), a page that stops scrolling at its end: the same picture again.
    const offs = [0, 71, 142, 213, 284, 355, 426, end, end, end]
    const { out, said, e, st } = joined(offs.map((o) => windowAt(page, Math.min(o, end), { head, foot, h: H })), H)
    ok(st.header === 24 && st.footer === 10, 'the header and the footer that stay put as it scrolls are found', { header: st.header, footer: st.footer })
    ok(sameRows(out, [...head, ...page, ...foot]) && e.height === 24 + 600 + 10, 'the joined picture is the whole page, pixel for pixel: the header once, every row of the page once, the footer once', { height: e.height, rows: out.length })
    ok(said.slice(-2).every((a) => a.still && !a.strips.length) && !said.some((a) => a.lost), 'a page that has stopped scrolling adds nothing more (two still pictures: its end)', said.map((a) => (a.still ? 'still' : a.lost ? 'lost' : a.moved)))
  })
  await part('a page scrolled by hand', async () => {
    const page = opaque(pageRows(460))
    const H = 140
    // Steps of every size, a step back up, then on past where it was.
    const offs = [0, 0, 9, 50, 51, 120, 90, 60, 160, 230, 300, 300]
    const { out, said, e } = joined(offs.map((o) => windowAt(page, o, { h: H })), H)
    const want = page.slice(0, 300 + H)
    ok(sameRows(out, want) && e.height === 300 + H, 'uneven steps, still moments and a step back up join into the page as far as it went, each row once', { height: e.height, rows: out.length })
    ok(said[6].back && said[7].back && !said[6].strips.length && !said[8].lost, 'scrolled back up: passed over until it\'s past where it was, then joined from there', said.map((a) => (a.back ? 'back' : a.still ? 'still' : a.moved)))
  })
  await part('a page of solid blocks', async () => {
    // Buttons and bars: each a few rows all alike, with blank space between.
    const page = []
    for (let i = 0; page.length < 520; i++) { const tall = 6 + (i % 5) * 3; const blk = band([40 + ((i * 37) % 180), 60 + ((i * 53) % 150), 90 + ((i * 11) % 120)], 1)[0]; for (let k = 0; k < tall; k++) page.push(Uint8ClampedArray.from(blk)); for (let k = 0; k < 9; k++) page.push(new Uint8ClampedArray(W * 4).fill(255)) }
    opaque(page)
    const H = 150
    const offs = [0, 90, 180, 270, 370 - 0, 370, 370]
    const { out, said, e } = joined(offs.map((o) => windowAt(page, o, { h: H })), H, { expect: 90 })
    ok(sameRows(out, page.slice(0, 370 + H)) && !said.some((a) => a.lost), 'a page of buttons and bars (rows alike, blank between) joins exactly too', { height: e.height, said: said.map((a) => (a.lost ? 'lost' : a.still ? 'still' : a.moved)) })
  })
  await part('too far at once, and the most it takes', async () => {
    const page = opaque(pageRows(500))
    const H = 100
    const r = joined([0, 60, 300, 360].map((o) => windowAt(page, o, { h: H })), H)
    ok(r.said[2].lost && !r.said[3].lost && r.e.lost === 1, 'a step with no overlap is said (part of the page may be missing there), and the next joins on', r.said.map((a) => (a.lost ? 'lost' : a.moved)))
    const capped = joined([0, 60, 120, 180, 240].map((o) => windowAt(page, o, { h: H })), H, { most: 250 })
    ok(capped.e.height === 250 && capped.out.length === 250 && capped.said.some((a) => a.full) && sameRows(capped.out, page.slice(0, 250)), 'it stops at the most rows one picture may be, said, with what came before it whole', { height: capped.e.height })
    const one = joined([windowAt(page, 0, { h: H }), windowAt(page, 0, { h: H })], H)
    ok(one.e.height === H && sameRows(one.out, page.slice(0, H)), 'a window that never scrolled is one window\'s picture', one.e.height)
    const bad = kit.makeStitcher({ w: W, h: H }).add(new Uint32Array(H - 1))
    ok(bad.error === 'size', 'a picture of another size (the window resized) is said, not joined', bad)
  })

  await part('framed: each size exactly', async () => {
    const L = (look) => { const l = kit.frameLayout(1200, 800, look); return `${l.W}x${l.H}` }
    ok(L({}) === '1200x800', 'no frame: the picture\'s own size', L({}))
    ok(L({ pad: 6 }) === '1344x944' && L({ pad: 6, ratio: '16:9' }) === '1680x945' && L({ pad: 6, ratio: '4:5' }) === '1344x1680', 'space around, then 16:9 and 4:5: the smallest of that shape the picture and its space fit in', [L({ pad: 6 }), L({ pad: 6, ratio: '16:9' }), L({ pad: 6, ratio: '4:5' })])
    const r = kit.frameLayout(2880, 1800, { pad: 0, ratio: '16:9' })
    ok(r.W === 3200 && r.H === 1800 && r.x === 160 && r.y === 0 && r.W * 9 === r.H * 16, 'a Retina window at 16:9 with no space: its own pixels kept, centred, exactly 16:9', r)
    const tall = kit.frameLayout(1440, 9000, { pad: 4, ratio: '4:5' })
    ok(tall.W * 5 === tall.H * 4 && tall.H >= 9000 + 2 * tall.pad && tall.w === 1440, 'a tall scrolling page at 4:5: exactly 4:5, the whole page in it', tall)
    ok(kit.fitScale(35000, 20000) < 1 && kit.fitScale(1680, 945) === 1 && Math.abs(kit.fitScale(5000, 5000, { side: 8192, area: 16e6 }) - 0.8) < 1e-9, 'what\'s past what a browser draws is made smaller to fit (an iPhone\'s 16 million pixels), and only then')
    ok(kit.frameLayout(400, 300, { radius: 10 }).radius === 30, 'corners as a part of the picture\'s shorter side')
  })

  await part('Blur and Redact, as an attacker reads them', async () => {
    const PW = 80
    const PH = 60
    const base = () => { const d = new Uint8ClampedArray(PW * PH * 4); for (let i = 0; i < d.length; i += 4) { const p = i / 4; d[i] = (p * 7) % 256; d[i + 1] = (p * 13) % 256; d[i + 2] = (p * 29) % 256; d[i + 3] = 255 } return d }
    const secret = (d, r, s) => { let k = s; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const i = (y * PW + x) * 4; k = (Math.imul(k, 1664525) + 1013904223) >>> 0; d[i] = k & 255; d[i + 1] = (k >> 8) & 255; d[i + 2] = (k >> 16) & 255 } }
    const B = { x: 10.4, y: 8.6, w: 30, h: 14.2 } // (between whole pixels)
    const R = { x: 41, y: 8, w: 20, h: 16 } // right beside it
    const run = (s) => {
      const d = base()
      const hb = kit.snapRect(B, PW, PH)
      secret(d, hb, s)
      secret(d, R, s + 99)
      kit.cover(d, PW, PH, B)
      kit.cover(d, PW, PH, R, [17, 17, 17])
      kit.blurFill(d, PW, PH, B)
      return d
    }
    const a = run(1)
    const b = run(777)
    ok(Buffer.from(a).equals(Buffer.from(b)), 'two different secrets under a Blur and a Redact beside it give the very same picture, every pixel: nothing of either is left to read or undo')
    const hb = kit.snapRect(B, PW, PH)
    ok(hb.x === 10 && hb.y === 8 && hb.w === 31 && hb.h === 15, 'a pixel partly under a Blur is under it (whole pixels, outward)', hb)
    let tone = 0
    for (let y = hb.y; y < hb.y + hb.h; y++) for (let x = hb.x; x < hb.x + hb.w; x++) tone += a[(y * PW + x) * 4 + 3] === 255 ? 1 : 0
    ok(tone === hb.w * hb.h, 'Blur leaves no see-through pixels for what was under it to show through')
  })

  await part('a PNG with only the picture in it', async () => {
    const crc = (buf) => { let c = ~0; for (const v of buf) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)) } return ~c >>> 0 }
    const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'latin1'), data])), 8 + data.length); return b }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(3, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 6
    const raw = Buffer.alloc(2 * (1 + 12), 0); raw.fill(200, 1, 13); raw.fill(50, 14, 26)
    const idat = zlib.deflateSync(raw)
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('iCCP', Buffer.from('LG UltraFine\0\0x')), chunk('pHYs', Buffer.alloc(9)), chunk('tEXt', Buffer.from('Author\0Jane Doe')), chunk('eXIf', Buffer.from('GPS 51.5N')), chunk('tIME', Buffer.alloc(7)), chunk('sRGB', Buffer.from([0])), chunk('IDAT', idat), chunk('iTXt', Buffer.from('Comment\0\0\0\0\0secret')), chunk('IEND', Buffer.alloc(0)), Buffer.from('the uncropped picture was here')])
    const clean = kit.cleanPng(png)
    const c = kit.pngChunks(clean)
    ok(c.chunks.map((x) => x.type).join() === 'IHDR,sRGB,IDAT,IEND' && c.after === 0, 'only its size, colour and pixels: no text, time, place, display profile or pixels per inch, and nothing after its end', c.chunks.map((x) => x.type))
    const s = Buffer.from(clean).toString('latin1')
    ok(!/Jane|GPS|UltraFine|secret|uncropped/.test(s), 'none of what was in those is anywhere in the file')
    const idat2 = Buffer.from(clean.subarray(c.chunks[2].start + 8, c.chunks[2].end - 4))
    ok(zlib.inflateSync(idat2).equals(raw) && JSON.stringify(kit.pngSize(clean)) === '{"w":3,"h":2}', 'its pixels just as they were', kit.pngSize(clean))
    ok(kit.cleanPng(Buffer.from('not a png')) === null, 'something that isn\'t a PNG isn\'t taken for one')
  })

  await part('marks and names', async () => {
    const n = kit.numbered([{ type: 'step' }, { type: 'arrow' }, { type: 'step' }, { type: 'step' }].filter((_, i) => i !== 2))
    ok(n.filter((x) => x.type === 'step').map((x) => x.n).join() === '1,2', 'numbered steps count again once one is taken away', n)
    ok(kit.unitFor(2880, 1800) > kit.unitFor(600, 400) && kit.unitFor(10, 10) === 2, 'a mark is thicker on a bigger picture (a Retina screen\'s twice)')
    ok(kit.shotName(new Date(2026, 11, 6, 14, 5, 3)) === 'Screenshot 2026-12-06 at 14.05.03.png', 'named as the Mac names its own', kit.shotName(new Date(2026, 11, 6, 14, 5, 3)))
  })

  // ---------- The app's part, with Bridge AI Screen and Electron stood in for ----------
  const PNG = (w, h) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }
  function helperOf({ screen = true, control = false, askGives = true, list = null, shot = null, picker = 'drag', ready = null, readyAfter = 0 } = {}) {
    const h = { runs: [], spawns: [], asked: [], sent: [], allowedSeen: [], st: { ready: true } }
    h.state = () => h.st
    h.allowed = async (kinds) => { h.allowedSeen.push(kinds.join()); const v = kinds.includes('screen') ? screen : control; return { helper: v, own: false, any: v } }
    h.ask = async (what) => { h.asked.push(what); if (what === 'screen' && askGives) screen = true; return what === 'screen' ? screen : control }
    h.run = async (tool, args, o = {}) => {
      h.runs.push([tool, ...args])
      if (tool === 'bridgecapture' && args[0] === 'list') return { code: 0, stdout: JSON.stringify(list || { screens: [{ id: 'screen:1', name: 'Built-in Retina Display', w: 3024, h: 1964 }], windows: [{ id: 'window:42', name: 'Release notes', app: 'Safari', x: 100, y: 50, w: 1200, h: 800 }, { id: 'window:9', name: 'Bridge AI scrolling capture', app: 'Bridge AI', x: 0, y: 0, w: 460, h: 58 }] }), stderr: '' }
      if (tool === 'bridgecapture' && args[0] === 'shot') { const r = shot ? shot(args[1]) : { code: 0, stdout: PNG(2400, 1600), stderr: '' }; return { ...r, stdout: o.encoding === 'buffer' ? Buffer.from(r.stdout) : String(r.stdout), stderr: Buffer.from(r.stderr || '') } }
      if (tool === 'screencapture') { if (picker === 'drag') fs.writeFileSync(args[2], PNG(640, 400)); return { code: picker === 'esc' ? 1 : 0, stdout: '', stderr: '' } }
      return { code: 1, stdout: '', stderr: '' }
    }
    h.spawn = (tool, args) => {
      const c = new EventEmitter()
      c.stdout = new PassThrough()
      c.stderr = new PassThrough()
      c.stdin = new PassThrough()
      c.stdin.on('data', (d) => { for (const l of String(d).split('\n').filter(Boolean)) h.sent.push(JSON.parse(l)) })
      c.kill = () => { c.killed = true; c.emit('close', null, 'SIGTERM') }
      h.spawns.push({ tool, args, c })
      c.stdin.on('finish', () => { c.ended = true })
      setTimeout(() => c.stdout.write(ready || (control ? '{"ready":true}\n' : '{"error":"accessibility"}\n')), readyAfter)
      return c
    }
    return h
  }
  // Electron, stood in for: the window asking (hidden and shown), the bar's window, Esc.
  function electronOf() {
    const e = { log: [], bars: [], keys: new Map() }
    const win = { hidden: false, focused: true, isDestroyed: () => false, isVisible: () => !win.hidden, isFocused: () => win.focused, hide: () => { win.hidden = true; e.log.push('hide') }, show: () => { win.hidden = false; e.log.push('show') }, focus: () => {} }
    e.win = win
    e.BrowserWindow = class {
      constructor(o) { this.o = o; this.destroyed = false; e.bars.push(this) }
      static fromWebContents() { return win }
      setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} on() {} once() {} showInactive() {}
      loadURL(u) { this.url = u; return Promise.resolve() }
      isDestroyed() { return this.destroyed }
      destroy() { this.destroyed = true }
    }
    e.globalShortcut = { register: (k, fn) => { e.keys.set(k, fn); return true }, unregister: (k) => { e.keys.delete(k) } }
    e.screen = { getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 25, width: 1512, height: 957 } }), getPrimaryDisplay: () => ({ workArea: { x: 0, y: 25, width: 1512, height: 957 } }) }
    return e
  }
  const ev = { sender: {} }
  const make = (h, e = electronOf(), more = {}) => {
    const handlers = {}
    const allowed = []
    const d = desk.create({ helper: h, platform: 'darwin', ipc: { handle: (ch, fn) => { handlers[ch] = fn } }, BrowserWindow: e.BrowserWindow, globalShortcut: e.globalShortcut, screen: e.screen, URL_BASE: 'http://127.0.0.1:7421', allowScreen: () => allowed.push('screen'), allowControl: () => allowed.push('accessibility'), tmpdir: () => DIR, wait: async () => {}, ...more })
    return { d, handlers, e, allowed }
  }

  await part('the app\'s part: where it can\'t capture', async () => {
    for (const platform of ['win32', 'linux']) {
      const d = desk.create({ helper: null, platform })
      const c = await d.can()
      const t = await d.take(ev, { kind: 'area' })
      ok(!c.can && c.code === 'platform' && /Mac for now/.test(c.why) && /Open a picture/.test(c.fix) && t.error === 'platform', `${platform === 'win32' ? 'Windows' : 'Linux'}: capturing isn't offered, said, with what to do instead (open a picture)`, { c, t })
    }
    const none = desk.create({ helper: null, platform: 'darwin' })
    const c = await none.can()
    ok(!c.can && c.code === 'helper' && /Bridge AI Screen/.test(c.why) && c.fix, 'a Mac copy without Bridge AI Screen says so, with what to do', c)
    const h = helperOf()
    h.st = { ready: false, error: 'unsigned', why: 'Bridge AI Screen isn\'t the one built with this Bridge AI (its signature doesn\'t match), so it isn\'t used.' }
    const bad = await make(h).d.can()
    ok(!bad.can && bad.code === 'helper' && /signature/.test(bad.why), 'a Bridge AI Screen that isn\'t this copy\'s own isn\'t used, said in its own words', bad)
  })

  await part('the app\'s part: Screen Recording, asked on first capture only', async () => {
    const h = helperOf({ screen: false, askGives: false })
    const { d, handlers, allowed } = make(h)
    const c = await handlers['bridge:shot-can']()
    ok(c.can && c.screen === 'ask' && !h.asked.length && !h.runs.length, 'opening Screenshot Studio asks macOS nothing (a fresh install never sees a question): it only looks', { c, asked: h.asked })
    const t = await handlers['bridge:shot-sources'](ev)
    ok(h.asked.join() === 'screen' && t.error === 'screen' && /Screen & System Audio Recording/.test(t.fix) && !h.runs.some((r) => r[0] === 'bridgecapture'), 'the first capture asks macOS (as Bridge AI Screen), and still not allowed, it\'s said where to allow it, with nothing taken', { asked: h.asked, t })
    const t2 = await d.take(ev, { kind: 'area' })
    const c2 = await d.can()
    ok(h.asked.length === 1 && t2.error === 'screen' && c2.screen === 'off', 'asked once a run: after that it says so (System Settings), never asks again', { asked: h.asked, c2 })
    await handlers['bridge:shot-allow'](ev, 'screen')
    await handlers['bridge:shot-allow'](ev, 'accessibility')
    ok(allowed.join() === 'screen,accessibility', 'Open System Settings at Screen Recording, or Accessibility, from the page', allowed)
    const h2 = helperOf({ screen: false, askGives: true })
    const d2 = make(h2).d
    await d2.sources(ev)
    const ok2 = await d2.take(ev, { kind: 'window', id: 'window:42' })
    ok(ok2.png?.length > 8 && h2.asked.join() === 'screen', 'allowed at that question, the capture goes on', ok2)
  })

  await part('the app\'s part: area, window, screen', async () => {
    const h = helperOf()
    const { d, e } = make(h)
    const a = await d.take(ev, { kind: 'area' })
    const run = h.runs.find((r) => r[0] === 'screencapture')
    ok(a.png?.length && run && run[1] === '-i' && run[2] === '-x' && /bridge-shot-[^/]+\/screen\.png$/.test(run[3]) && !fs.existsSync(path.dirname(run[3])), 'an area: macOS\'s own picker (-i, no sound), into a file of its own, read and removed', { run, a: !!a.png })
    ok(e.log.join() === 'hide,show', 'Bridge AI\'s own window steps aside while an area is dragged out, and comes back', e.log)
    const esc = await make(helperOf({ picker: 'esc' })).d.take(ev, { kind: 'area' })
    ok(esc.none === true, 'Esc in the picker: nothing captured, said as such (no error)', esc)
    const e2 = electronOf()
    const d2 = make(h, e2).d
    await d2.sources(ev)
    const w = await d2.take(ev, { kind: 'window', id: 'window:42' })
    ok(w.png?.length && h.runs.some((r) => r.join(' ') === 'bridgecapture shot window:42') && !e2.log.length, 'a window: taken by itself (bridgecapture shot), so the app\'s window needn\'t move', h.runs)
    const e3 = electronOf()
    const d3 = make(h, e3).d
    await d3.sources(ev)
    const s = await d3.take(ev, { kind: 'screen', id: 'screen:1' })
    ok(s.png?.length && e3.log.join() === 'hide,show', 'a whole screen: Bridge AI\'s window out of it, and back', e3.log)
    const refused = []
    for (const o of [{ kind: 'window', id: 'window:42;rm' }, { kind: 'window', id: 'screen:1' }, { kind: 'screen', id: '../x' }, { kind: 'stream', id: 'screen:1' }]) refused.push((await d.take(ev, o)).error)
    ok(refused.every((x) => x === 'bad') && !h.runs.some((r) => /rm|\.\./.test(r.join(' '))), 'only a screen or a window by its number: nothing else reaches Bridge AI Screen', refused)
    const listed = async (h2) => { const x = make(h2).d; await x.sources(ev); return x }
    const gone = await (await listed(helperOf({ shot: () => ({ code: 4, stdout: '', stderr: '{"error":"gone"}\n' }) }))).take(ev, { kind: 'window', id: 'window:42' })
    ok(gone.error === 'gone' && /closed|minimized/.test(gone.why) && gone.fix, 'a window that closed: said, with what to do', gone)
    const nope = await (await listed(helperOf({ shot: () => ({ code: 1, stdout: '', stderr: '{"error":"not-allowed"}\n' }) }))).take(ev, { kind: 'window', id: 'window:42' })
    ok(nope.error === 'screen', 'Screen Recording taken away since: said as not allowed', nope)
    const src = await d.sources(ev)
    ok(src.windows.length === 1 && src.windows[0].id === 'window:42' && src.windows[0].app === 'Safari' && src.screens[0].name === 'Built-in Retina Display', 'the windows to pick, by name and app (never the scrolling bar\'s own)', src)
  })

  await part('the app\'s part: a scrolling page', async () => {
    // Without Accessibility: you scroll it; Bridge AI only takes its pictures.
    const h = helperOf({ control: false })
    const { d, handlers, e } = make(h)
    await d.sources(ev)
    const b = await handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
    ok(b.ok && b.auto === false && !h.spawns.length && !h.asked.includes('accessibility'), 'with no Accessibility for Bridge AI Screen, you scroll it: nothing presses anything, nothing\'s asked', { b, spawns: h.spawns.length, asked: h.asked })
    ok(e.log.join() === 'hide' && e.bars.length === 1 && /\/\?shot=bar$/.test(e.bars[0].url) && e.bars[0].o.alwaysOnTop && e.keys.has('Escape'), 'Bridge AI\'s window steps aside; the bar over everything shows instead, and Esc stops it', { log: e.log, bars: e.bars.map((x) => x.url) })
    const f = await handlers['bridge:shot-scroll'](ev, { op: 'frame', after: 300 })
    const m = await handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 480 })
    await handlers['bridge:shot-scroll'](ev, { op: 'progress', px: 3840, note: 'x' })
    const bar = await handlers['bridge:shot-bar'](ev, { op: 'state' })
    ok(f.png?.length && m.manual && bar.on && bar.px === 3840 && bar.name === 'Release notes' && bar.app === 'Safari', 'its pictures, the bar saying how far it\'s got, which window', { bar, m })
    e.keys.get('Escape')()
    const f2 = await handlers['bridge:shot-scroll'](ev, { op: 'frame', after: 300 })
    ok(f2.stopped === true, 'Esc stops it', f2)
    await handlers['bridge:shot-scroll'](ev, { op: 'end' })
    ok(e.log.join() === 'hide,show' && e.bars[0].destroyed && !e.keys.has('Escape') && !(await handlers['bridge:shot-bar'](ev, { op: 'state' })).on, 'at its end: the bar gone, Esc given back, Bridge AI\'s window back', e.log)

    // With Accessibility: Bridge AI scrolls that window, with the wheel only, until you take over.
    const h2 = helperOf({ control: true })
    const m2 = make(h2)
    await m2.d.sources(ev)
    const b2 = await m2.handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
    for (let i = 0; i < 2; i++) { await m2.handlers['bridge:shot-scroll'](ev, { op: 'frame' }); await m2.handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 480 }) }
    await new Promise((r) => setTimeout(r, 30))
    ok(b2.auto && h2.spawns[0]?.tool === 'bridgekeys' && h2.spawns[0].args.join() === 'control', 'with Accessibility for Bridge AI Screen: it scrolls the page for you (bridgekeys control)', { b2, spawns: h2.spawns.map((x) => x.tool) })
    ok(JSON.stringify(h2.sent) === JSON.stringify([{ t: 'move', x: 700, y: 450 }, { t: 'wheel', dx: 0, dy: 480 }, { t: 'wheel', dx: 0, dy: 480 }]), 'only over that window\'s middle, and only the wheel: no click, no key', h2.sent)
    // Someone moves the mouse (past its first moment): it's theirs to scroll from then on.
    const s2 = m2.d
    const child = h2.spawns[0].c
    const real = Date.now
    Date.now = () => real() + 5000
    child.stdout.write('{"local":1}\n')
    await new Promise((r) => setTimeout(r, 30))
    Date.now = real
    await m2.handlers['bridge:shot-scroll'](ev, { op: 'frame' })
    await m2.handlers['bridge:shot-scroll'](ev, { op: 'progress', px: 800, note: '' })
    const m3 = await m2.handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 480 })
    ok(m3.manual && /took over/.test(m3.note) && h2.sent.length === 3, 'moving the mouse hands it back to you: Bridge AI presses nothing more', { m3, sent: h2.sent.length })
    await m2.handlers['bridge:shot-bar'](ev, { op: 'stop' })
    const f3 = await m2.handlers['bridge:shot-scroll'](ev, { op: 'frame', after: 300 })
    s2.scrollEnd()
    ok(f3.stopped && child.killed !== undefined, 'the bar\'s Stop stops it, and the wheel\'s helper goes', f3)
    // The page running it gone (closed, crashed): it ends anyway, and the window comes back.
    const wc = new EventEmitter()
    wc.once = wc.once.bind(wc)
    const m4 = make(helperOf())
    await m4.d.sources({ sender: wc })
    await m4.d.scrollBegin({ sender: wc }, { id: 'window:42' })
    wc.emit('render-process-gone')
    ok(!m4.d.busy() && m4.e.bars[0].destroyed && m4.e.log.join() === 'hide,show' && !m4.e.keys.has('Escape'), 'the page running it gone: it ends anyway, the bar gone, Esc given back, the window back', m4.e.log)
    // Stop with no page asking for the next picture (it reloaded): ended a moment later all the same.
    const m5 = make(helperOf())
    await m5.d.sources(ev)
    await m5.d.scrollBegin(ev, { id: 'window:42' })
    await m5.handlers['bridge:shot-bar'](ev, { op: 'stop' })
    await new Promise((r) => setTimeout(r, 5300))
    ok(!m5.d.busy() && m5.e.bars[0].destroyed && m5.e.log.join() === 'hide,show', 'Stop with nothing left running it still ends it, and the window comes back', m5.e.log)
    const unknown = await make(helperOf()).handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
    ok(unknown.error === 'bad', 'only a window just listed for it (its place known) is scrolled', unknown)
    const busy = make(helperOf())
    await busy.d.sources(ev)
    await busy.d.scrollBegin(ev, { id: 'window:42' })
    const again = await busy.d.take(ev, { kind: 'area' })
    ok(again.error === 'busy' && (await busy.d.scrollBegin(ev, { id: 'window:42' })).error === 'busy', 'one capture at a time', again)
    busy.d.scrollEnd()
  })

  await part('who may capture: Screenshot Studio\'s own window, with a person at it', async () => {
    // Windows of their own, each a page of the app's (main.js's guard lets each through): the main
    // window, which has Screenshot Studio, and others that never show it (the floating card, the
    // dictation window, Remote Screen's capture window, an agent popped out...).
    const windows = (e) => {
      const wins = new Map()
      e.BrowserWindow = class extends e.BrowserWindow { static fromWebContents(wc) { return wins.get(wc) || null } }
      return (wc, focused = true) => { const w = { wc, hidden: false, focused, isDestroyed: () => false, isVisible: () => !w.hidden, isFocused: () => w.focused, hide: () => { w.hidden = true; e.log.push(`hide ${wc.name}`) }, show: () => { w.hidden = false; e.log.push(`show ${wc.name}`) }, focus: () => {} }; wins.set(wc, w); return w }
    }
    const wcOf = (name) => Object.assign(new EventEmitter(), { name })
    const main = wcOf('main')
    const card = wcOf('card')
    const at = (wc) => ({ sender: wc })
    const ran = (h) => h.runs.filter((r) => r[0] === 'bridgecapture' && r[1] !== 'list' || r[0] === 'screencapture').length

    // Only the window that has Screenshot Studio (studio: main.js's), not any other of the app's.
    {
      const h = helperOf({ control: true })
      const e = electronOf()
      const win = windows(e)
      win(main); win(card)
      const { handlers } = make(h, e, { studio: (wc) => wc === main })
      const said = []
      said.push(await handlers['bridge:shot-sources'](at(card)))
      said.push(await handlers['bridge:shot-take'](at(card), { kind: 'area' }))
      said.push(await handlers['bridge:shot-take'](at(card), { kind: 'window', id: 'window:42' }))
      said.push(await handlers['bridge:shot-scroll'](at(card), { op: 'begin', id: 'window:42' }))
      ok(said.every((x) => x?.error === 'refused') && !h.runs.length && !h.asked.length && !h.spawns.length, 'another of the app\'s windows (the floating card, the dictation window, Remote Screen\'s...) lists nothing, takes nothing and scrolls nothing: only the window with Screenshot Studio', said.map((x) => x?.error))
    }
    // A person at it: the window in front when it lists what there is, or drags out an area.
    {
      const h = helperOf()
      const e = electronOf()
      const win = windows(e)
      const w = win(main, false)
      const { d } = make(h, e, { studio: (wc) => wc === main })
      const s = await d.sources(at(main))
      const a = await d.take(at(main), { kind: 'area' })
      ok(s.error === 'away' && a.error === 'away' && /Click/.test(s.fix) && !h.runs.length && !h.asked.length, 'with Bridge AI\'s window not in front (someone working in another app), nothing is listed or taken, and macOS isn\'t asked', { s, a })
      w.focused = true
      ok((await d.sources(at(main))).windows?.length === 1, 'in front, as a click in it leaves it, it lists them')
    }
    // Only a window or a screen from the list that window was just shown.
    {
      const h = helperOf()
      const e = electronOf()
      const win = windows(e)
      win(main); win(card)
      let now = 1_000_000
      const { d } = make(h, e, { now: () => now })
      const never = await d.take(at(main), { kind: 'window', id: 'window:7' })
      await d.sources(at(main))
      const notListed = await d.take(at(main), { kind: 'window', id: 'window:7' })
      const theBar = await d.take(at(main), { kind: 'window', id: 'window:9' })
      const others = await d.take(at(card), { kind: 'window', id: 'window:42' })
      ok([never, notListed, theBar, others].every((x) => x.error === 'bad') && !ran(h), 'a window that wasn\'t in the list (any other on the screen, the scrolling bar\'s own), or one listed for another window, isn\'t taken', [never, notListed, theBar, others].map((x) => x.error))
      const good = await d.take(at(main), { kind: 'window', id: 'window:42' })
      const screen = await d.take(at(main), { kind: 'screen', id: 'screen:1' })
      now += 10 * 60_000
      const old = await d.take(at(main), { kind: 'window', id: 'window:42' })
      const oldScroll = await d.scrollBegin(at(main), { id: 'window:42' })
      ok(good.png && screen.png && old.error === 'stale' && /again/.test(old.fix) && oldScroll.error === 'stale', 'one from the list just shown is taken; a list from minutes ago isn\'t good any more (pick again)', { old, oldScroll })
    }
    // A scrolling capture is the window's that began it: no other may take its pictures, scroll or end it.
    {
      const h = helperOf({ control: true })
      const e = electronOf()
      const win = windows(e)
      win(main); win(card)
      const { d, handlers } = make(h, e)
      await d.sources(at(main))
      await handlers['bridge:shot-scroll'](at(main), { op: 'begin', id: 'window:42' })
      const f = await handlers['bridge:shot-scroll'](at(card), { op: 'frame', after: 0 })
      const m = await handlers['bridge:shot-scroll'](at(card), { op: 'move', dy: 4000 })
      const pr = await handlers['bridge:shot-scroll'](at(card), { op: 'progress', px: 99, note: 'Not yours' })
      const end = await handlers['bridge:shot-scroll'](at(card), { op: 'end' })
      await new Promise((r) => setTimeout(r, 30))
      ok(!f?.png && !m?.ok && !pr && !end && d.busy() && !h.sent.some((x) => x.t === 'wheel') && d.barState().note == null, 'another window gets none of its pictures, can\'t scroll the wheel, say how far it\'s got or end it', { f, m, pr, end })
      const mine = await handlers['bridge:shot-scroll'](at(main), { op: 'frame', after: 0 })
      await handlers['bridge:shot-scroll'](at(main), { op: 'end' })
      ok(mine.png && !d.busy(), 'the window that began it goes on, and ends it')
    }
    // Scrolled for you only while Bridge AI Screen can tell someone here moved the mouse.
    {
      const h = helperOf({ control: true, ready: '{"ready":true,"watch":false}\n' })
      const { d, handlers } = make(h)
      await d.sources(ev)
      const b = await handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
      await handlers['bridge:shot-scroll'](ev, { op: 'frame' })
      const m = await handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 480 })
      await new Promise((r) => setTimeout(r, 30))
      ok(b.ok && !b.auto && m.manual && !h.sent.some((x) => x.t === 'wheel') && h.spawns[0].c.ended, 'bridgekeys can\'t watch for someone here (watch off): nothing is scrolled for you (you scroll it), and it\'s let go', { b, m })
      d.scrollEnd()
      const h2 = helperOf({ control: true })
      const m2 = make(h2)
      await m2.d.sources(ev)
      await m2.handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
      h2.spawns[0].c.stdout.write('{"watch":false}\n')
      await new Promise((r) => setTimeout(r, 30))
      await m2.handlers['bridge:shot-scroll'](ev, { op: 'frame' })
      await m2.handlers['bridge:shot-scroll'](ev, { op: 'progress', px: 800, note: '' })
      const after = await m2.handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 480 })
      ok(after.manual && !h2.sent.some((x) => x.t === 'wheel') && h2.spawns[0].c.ended && /yourself/.test(after.note), 'its watch turned off by macOS mid-capture: Bridge AI stops scrolling at once, and says to scroll it yourself', after)
      m2.d.scrollEnd()
    }
    // Stopped while Bridge AI Screen's wheel was starting: that wheel goes too.
    {
      const h = helperOf({ control: true, readyAfter: 60 })
      const { d } = make(h)
      await d.sources(ev)
      const begun = d.scrollBegin(ev, { id: 'window:42' })
      await new Promise((r) => setTimeout(r, 10))
      d.scrollEnd()
      const b = await begun
      await new Promise((r) => setTimeout(r, 30))
      ok(b.error === 'stopped' && (h.spawns[0].c.killed || h.spawns[0].c.ended), 'stopped while bridgekeys control was starting: it\'s ended, not left running with nothing to stop it', b)
    }
    // The page that began it loaded afresh: it ends, as when the page goes.
    {
      const wc = new EventEmitter()
      const m = make(helperOf())
      await m.d.sources({ sender: wc })
      await m.d.scrollBegin({ sender: wc }, { id: 'window:42' })
      wc.emit('did-navigate')
      ok(!m.d.busy() && m.e.log.join() === 'hide,show' && !m.e.keys.has('Escape') && m.e.bars[0].destroyed, 'the page that began it loaded afresh (nothing left to ask for its pictures): it ends, the window comes back, Esc is given back', m.e.log)
    }
    // The wheel at most once for each picture taken.
    {
      const h = helperOf({ control: true })
      const { d, handlers } = make(h)
      await d.sources(ev)
      await handlers['bridge:shot-scroll'](ev, { op: 'begin', id: 'window:42' })
      const said = []
      const move = async () => said.push((await handlers['bridge:shot-scroll'](ev, { op: 'move', dy: 4000 })).ok === true)
      for (let i = 0; i < 20; i++) await move()
      await handlers['bridge:shot-scroll'](ev, { op: 'frame' })
      await move(); await move()
      await handlers['bridge:shot-scroll'](ev, { op: 'frame' })
      await move()
      await new Promise((r) => setTimeout(r, 30))
      const wheels = h.sent.filter((x) => x.t === 'wheel')
      ok(wheels.length === 2 && said.slice(0, 20).every((x) => !x) && said.slice(20).join() === 'true,false,true', 'the wheel once for each picture taken (none before the first), never a flood of it', { wheels: wheels.length, said: said.slice(20) })
      d.scrollEnd()
    }
    const main_ = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    ok(/screenshotDesk\.create\(\{[\s\S]{0,400}studio: \(wc\) => [^\n]*win\?\.webContents[^\n]*machineWins\.get\(''\)/.test(main_), 'main.js names the windows with Screenshot Studio: the main window, and this computer\'s in a window of its own')
    const swift = fs.readFileSync(path.join(ROOT, 'native', 'bridgecapture.swift'), 'utf8')
    ok(/c\.windows\.first\(where: \{ \$0\.windowID == wid && pickable\(\$0\) \}\)/.test(swift), 'bridgecapture shot takes only a window a person would pick (as list offers), never a panel, a menu or another level\'s')
  })

  await part('who may ask: the app\'s own page, never the server', async () => {
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const senders = require('../../desktop/senders.js')
    ok(/screenshotDesk\.create\(\{\s*helper: IS_MAC \? bridgeScreen : null, ipc,/.test(main) && /^const ipc = pages\.guard\(ipcMain/m.test(main), 'its channels go through main.js\'s guard (the app\'s own page only)')
    ok(![...senders.MACHINE, ...senders.SELF].some((c) => /shot/.test(c)), 'not one of the channels another computer\'s page, or a tile, may use', senders.MACHINE)
    const sh = require('../../desktop/screenhelper.js')
    const no = sh.relayAllows('bridgecapture', ['shot', 'window:42'])
    ok(no.ok === false, 'the server\'s pipe still never runs bridgecapture, shot included (an agent with Bridge AI\'s key gets no picture)', no)
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
    ok(pkg.build.files.includes('screenshot.js'), 'it\'s in the built app', pkg.build.files)
    const pre = fs.readFileSync(path.join(ROOT, 'desktop', 'preload.js'), 'utf8')
    ok(/^if \(!own\) \{[\s\S]*?\} else contextBridge\.exposeInMainWorld\('bridgeApp', \{[\s\S]*shot: \{/m.test(pre) && !/if \(!own\) \{[^}]*shot/.test(pre), 'only the app\'s own page has it (another computer\'s page in a window of this app doesn\'t)')
  })

  await part('the real helper\'s test build: shot', async () => {
    if (!IS_MAC) return skip('bridgecapture shot', 'macOS only')
    if (spawnSync('swiftc', ['--version']).status !== 0 && !process.env.CI) return skip('bridgecapture shot', 'no swiftc here (Xcode\'s command line tools)')
    const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), DIR, '--only', 'bridgecapture', '--strict'], { encoding: 'utf8' })
    const bin = path.join(DIR, 'bridgecapture')
    ok(built.status === 0 && fs.existsSync(bin), 'bridgecapture builds', built.stderr)
    const run = (args) => spawnSync(bin, [...args, '--test'], { maxBuffer: 64 * 1024 * 1024 })
    const s = run(['shot', 'screen:1'])
    const w = run(['shot', 'window:7'])
    const g = run(['shot', 'window:99'])
    const l = JSON.parse(String(run(['list']).stdout))
    ok(s.status === 0 && JSON.stringify(kit.pngSize(s.stdout)) === '{"w":2560,"h":1600}', 'a screen: one PNG at its own pixels (a Retina screen\'s twice its points)', { status: s.status, size: kit.pngSize(s.stdout) })
    ok(w.status === 0 && JSON.stringify(kit.pngSize(w.stdout)) === '{"w":1200,"h":800}', 'a window: one PNG of it', kit.pngSize(w.stdout))
    ok(g.status === 4 && /"gone"/.test(String(g.stderr)) && !g.stdout.length, 'a window that isn\'t there: gone, and no picture', { status: g.status, err: String(g.stderr) })
    ok(l.windows[0].x === 100 && l.windows[0].y === 80, 'the windows listed with where they are (for the wheel over one)', l.windows[0])
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) }
process.exit(done().fail ? 1 : 0)
