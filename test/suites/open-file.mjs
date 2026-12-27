// Open in your browser shows the file (server/openfile.js), in a browser that was never let in to
// Bridge AI, as most people's is; and a tab never shows the JSON a program gets.
//   A link to one file: for the addresses that show a file only; to read only; that file and nothing
//   else; ended after twelve hours unused; made for nobody but this computer; the browser isn't let in.
//   The desktop app (main.js openLink, with stand-ins) asks for one before it opens a file, and opens
//   a site as it is.
//   In a browser: a picture, a PDF with its name, a sound's parts; a file opened by its own address, one
//   moved since and a link that ended, each said on a page in light and dark; a program still gets JSON.
//   A linked computer's file: at that computer's own port, and one gone from it said on a page too.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { startKit, startRelay, checks, until, shot, ROOT } from '../lib/harness.mjs'
import { makeOpenLinks, pageFor } from '../../server/openfile.js'

const { ok, done } = checks('open-file')
const require = createRequire(import.meta.url)
const enc = encodeURIComponent
const kits = [], relays = []
let cold = null
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64')
// One page saying its name.
const pdf = () => {
  const text = 'BT /F1 24 Tf 60 700 Td (Quarterly plan) Tj ET'
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  let out = '%PDF-1.4\n'
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n })
  const x = out.length
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`)
}
// As a program asks, with no key and only the headers given.
const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const r = http.request(url, { method, headers }, (res) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => { const buf = Buffer.concat(b); let j = null; try { j = JSON.parse(buf) } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, buf, text: buf.toString(), j }) }) })
  r.on('error', reject); r.end()
})
const TAB = { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', accept: 'text/html' }
const NAME = 'Plan for "Q1" & a long name, v10 (external).pdf'

try {
  // ---------- The links ----------
  {
    let t = 1000
    const l = makeOpenLinks({ now: () => t })
    const base = 'http://127.0.0.1:1'
    const ask = (u, method = 'GET') => l.take({ method, path: new URL(u).pathname })
    const u = l.make('/api/agents/w1%3Ap1/raw?path=docs%2Fa%20b.pdf', base)
    ok(/^http:\/\/127\.0\.0\.1:1\/open\/[\w-]{32}\/a%20b\.pdf$/.test(u), 'a file\'s link ends in its name', u)
    ok(ask(u) === '/api/agents/w1%3Ap1/raw?path=docs%2Fa%20b.pdf' && ask(u, 'HEAD') && !ask(u, 'POST') && !ask(u, 'DELETE'), 'it shows that file, to read only')
    const no = ['/api/config', '/api/settings', '/', '/?window=w1', '//evil.example/api/upload/raw', '/\\evil.example', 'http://evil.example/api/upload/raw?path=x', '/api/agents/w1/file?path=x', '/api/agents/w1/raw/../../../config', '/m/x/api/config', '/m/a/m/b/api/upload/raw', '/api/browser-link', '', null, 7, {}]
    ok(no.every((x) => l.make(x, base) === null), 'and is made for nothing but a file', no.filter((x) => l.make(x, base) !== null))
    ok(['/m/abc/api/agents/w1/raw?path=x.png', '/api/upload/raw?path=%2Fx%2Fy.png', '/api/agents/w1/image?uuid=1&i=0', '/api/insights/report', '/api/meetings/m1/links/l1/file'].every((x) => /\/open\//.test(l.make(x, base))), 'every place a file is opened from has one')
    const site = `/api/agents/w1/site/~${'k'.repeat(32)}/index.html`
    ok(l.make(site, base) === `${base}${site}`, 'an HTML preview\'s address has a key of its own: as it is')
    t += 11 * 3600e3; const still = ask(u); t += 11 * 3600e3; const used = ask(u); t += 13 * 3600e3
    ok(still && used && !ask(u), 'twelve hours from when it was last used, then it has ended')
    const first = l.make('/api/upload/raw?path=first', base); for (let i = 0; i < 300; i++) l.make(`/api/upload/raw?path=${i}`, base)
    ok(!ask(first), 'the oldest go when there are many')
    ok(!/<img|<script/.test(pageFor(500, { error: '<img src=x><script>1</script>' })), 'what a page says is only words')
  }

  // ---------- The desktop app ----------
  {
    const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
    const code = /const openLink = [\s\S]*?\nasync function openFile[\s\S]*?\n}\n/.exec(main)?.[0]
    const pages = require('../../desktop/senders.js').create(7420, { ports: () => ({ desk: 7555 }) })
    const run = async (at, url, answer) => {
      const opened = [], asked = []
      const box = { pages, URL, shell: { openExternal: (u) => opened.push(u) }, local: async (p, b) => { asked.push([p, b.to]); if (answer instanceof Error) throw answer; return answer } }
      vm.runInNewContext(`${code}; globalThis.go = openLink`, box)
      const r = box.go({ webContents: { getURL: () => at } })({ url })
      await new Promise((x) => setTimeout(x, 10))
      return { opened, asked, action: r.action }
    }
    const own = 'http://127.0.0.1:7420/', file = 'http://127.0.0.1:7420/api/agents/w1%3Ap1/raw?path=a%20b.pdf'
    const a = await run(own, file, { url: 'http://127.0.0.1:7420/open/x/a%20b.pdf' })
    ok(a.action === 'deny' && a.opened.join() === 'http://127.0.0.1:7420/open/x/a%20b.pdf' && a.asked[0][0] === '/open-link' && a.asked[0][1] === '/api/agents/w1%3Ap1/raw?path=a%20b.pdf', 'a file goes to the browser by a link of its own', a)
    const d = await run('http://127.0.0.1:7555/m/desk/', 'http://127.0.0.1:7555/m/desk/api/agents/w1/raw?path=x', { url: 'L' })
    ok(d.opened.join() === 'L' && d.asked[0][1] === '/m/desk/api/agents/w1/raw?path=x', 'so does another computer\'s, from a window showing it', d)
    const s = await run(own, 'https://example.com/x', { url: 'L' })
    ok(s.opened.join() === 'https://example.com/x' && !s.asked.length, 'a site is opened as it is', s)
    const f = await run(own, file, new Error('no'))
    ok(f.opened.join() === file, 'with no link to be had, its address, which says how to open it', f)
    const x = await run('http://127.0.0.1:7555/m/desk/', file, { url: 'L' })
    ok(!x.opened.length && !x.asked.length, 'another computer\'s window still opens none of this one\'s', x)
  }

  // ---------- Two computers ----------
  const [rs, rd] = [await startRelay('open-file-studio'), await startRelay('open-file-desk')]
  relays.push(rs, rd)
  const files = ({ home, data }) => {
    const dir = path.join(home, 'plans'); fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, NAME), pdf()); fs.writeFileSync(path.join(dir, 'chart.png'), PNG); fs.writeFileSync(path.join(dir, 'talk.wav'), Buffer.alloc(5000, 1))
    return data
  }
  const mk = async (name, r, computer) => {
    const k = await startKit(name, { env: (x) => { fs.writeFileSync(path.join(files(x), 'relay.json'), JSON.stringify(r.relayFile)); return { BRIDGE_COMPUTER_NAME: computer } } })
    kits.push(k); await k.api('/setup', { name: 'Tester' }); return k
  }
  const [kit, desk] = await Promise.all([mk('open-file', rs, 'Studio'), mk('open-file-desk', rd, 'Desk')])
  const paneOf = async (k) => { await k.api('/agents/launch', { kind: 'shell', cwd: path.join(k.home, 'plans'), label: 'Plans' }); return until(async () => (await k.api('/panes')).panes.find((x) => /plans$/.test(x.cwd || ''))?.paneId, 15000, 200) }
  const [pane, there] = await Promise.all([paneOf(kit), paneOf(desk)])
  ok(!!pane && !!there, 'an agent in a folder on each', [pane, there])
  const raw = (name, p = pane, m = '') => `${m}/api/agents/${enc(p)}/raw?path=${enc(name)}`
  const link = async (to) => (await kit.api('/open-link', { to })).url
  const named = await link(raw(NAME))
  {
    const r = await get(named, TAB)
    ok(r.status === 200 && r.headers['content-type'] === 'application/pdf' && r.buf.equals(pdf()) && !r.headers['set-cookie'], 'the file, with no key and nobody let in', [r.status, r.headers['content-type']])
    ok(decodeURIComponent(new URL(named).pathname.split('/').at(-1)) === NAME, 'by its name', named)
    const w = await get(await link(raw('talk.wav')), { range: 'bytes=100-199' })
    ok(w.status === 206 && w.buf.length === 100, 'in parts, as a player asks', w.status)
    const posted = await get(named, {}, 'POST')
    const other = await get(named.replace(/\/open\/[^/]+/, `/open/${'A'.repeat(32)}`))
    const more = await get(`${kit.url}/api/config`)
    ok(posted.status === 404 && other.status === 404 && more.status === 401, 'nothing else: not to write, not by guessing, and the rest still asks for the key', [posted.status, other.status, more.status])
    const noKey = await get(`${kit.url}/api/open-link`, {}, 'POST')
    const far = await fetch(`${kit.url}/api/open-link`, { method: 'POST', headers: { authorization: `Bearer ${kit.key}`, 'content-type': 'application/json', 'x-bridge-relay': 'phone' }, body: JSON.stringify({ to: raw(NAME) }) })
    const bad = await fetch(`${kit.url}/api/open-link`, { method: 'POST', headers: { authorization: `Bearer ${kit.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ to: '/api/config' }) })
    ok(noKey.status === 401 && far.status === 403 && bad.status === 400, 'a link is made only here, with the key, and only for a file', [noKey.status, far.status, bad.status])
    const prog = await get(`${kit.url}${raw(NAME)}`)
    ok(prog.status === 401 && prog.j?.code === 'apiKey', 'a program without the key gets JSON, as before', prog.text.slice(0, 80))
    // As the app's service worker passes a tab's page on (no destination), and a frame in a page.
    const passed = await get(`${kit.url}/open/${'C'.repeat(32)}/x.pdf`, { 'sec-fetch-mode': 'navigate' })
    const framed = await get(`${kit.url}/open/${'C'.repeat(32)}/x.pdf`, { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' })
    ok(/This link has ended/.test(passed.text) && !passed.j && framed.j?.code === 'ended', 'through the service worker, a page too; in a frame, what the page there reads', [passed.text.slice(0, 60), framed.text.slice(0, 60)])
    // What went wrong inside Bridge AI, opened in a tab: in plain words, never its own.
    const inside = await get(`${kit.url}/api/agents/nobody/raw?path=x`, { ...TAB, authorization: `Bearer ${kit.key}` })
    ok(inside.status === 404 && !inside.j && !/at \S+:\d+|ENOENT|TypeError/.test(inside.text), 'an agent that isn\'t there: a page', inside.text.slice(-200))
    // A whole address in the request line, its host as long as what comes before "meetings" in the
    // file's own: Express cut that much from it, which left the list of every meeting.
    const mt = await link('/api/meetings/m1/links/l1/file')
    const whole = []
    for (let n = 1; n <= 40; n++) {
      const u = new URL(kit.url)
      whole.push(await new Promise((resolve) => { const r = http.request({ host: u.hostname, port: u.port, path: `http://${'a'.repeat(n)}${new URL(mt).pathname}`, headers: { host: u.host } }, (res) => { res.resume(); resolve(res.statusCode) }); r.on('error', () => resolve(0)); r.end() }))
    }
    ok(whole.every((x) => x === 404), 'a link asked for as a whole address shows nothing', [...new Set(whole)])
    const alias = await get(`${kit.url}/api/agents/${enc(pane)}/raw/${enc(NAME)}?path=${enc(NAME)}`, { authorization: `Bearer ${kit.key}` })
    ok(alias.status === 200 && alias.buf.equals(pdf()) && (await kit.api(`/agents/${enc(pane)}/file?path=${enc(NAME)}`)).named === true, 'in the app too the PDF viewer has its name, not "raw"', alias.status)
  }
  const code = (await desk.api('/relay/pair', {})).pairing.code
  await until(async () => (await kit.api('/relay')).online && (await desk.api('/relay')).online, 20000)
  await kit.you('/machines', { link: `${rd.url} ${code}` })
  const m = await until(async () => (await kit.api('/machines')).machines.find((x) => x.name === 'Desk' && x.online && x.port), 30000, 300)
  ok(!!m, 'Studio is linked with Desk')

  // What this computer's page fetches of that one can't be kept by the browser and then opened as a
  // page here (its type and how long to keep it are that computer's to say).
  {
    const key = { authorization: `Bearer ${kit.key}`, 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors' }
    const at = `/m/${m.id}/api/agents/${enc(there)}/raw?path=chart.png`
    const [here, by] = [await get(`${kit.url}${at}`, key), await get(await link(at), { 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors' })]
    ok([here, by].every((r) => r.status === 200 && r.buf.equals(PNG) && r.headers['cache-control'] === 'no-store' && r.headers['content-security-policy'] === 'sandbox'), 'a linked computer\'s picture shown on a page here: never kept, never a page', [here, by].map((r) => [r.status, r.headers['cache-control'], r.headers['content-security-policy']]))
    const own = await get(`http://127.0.0.1:${m.port}${at}`, key)
    ok(own.status === 200 && own.headers['cache-control'] !== 'no-store', 'at its own port, as it says', own.headers['cache-control'])
  }

  // ---------- In a browser never let in ----------
  const pw = await import('playwright-core')
  const which = process.env.BRIDGE_TEST_BROWSER === 'webkit' ? 'webkit' : 'chromium'
  cold = await pw[which].launch()
  const tag = which === 'webkit' ? 'webkit-' : ''
  const words = (p) => p.locator('body').innerText().catch(() => '')
  const clean = (t) => !/[{}]|"error"|api-token|undefined|null/.test(t)
  for (const mode of ['light', 'dark']) {
    const ctx = await cold.newContext({ viewport: { width: 1024, height: 640 }, colorScheme: mode })
    const p = await ctx.newPage()
    if (mode === 'light') {
      await p.goto(await link(raw('chart.png')))
      ok(await p.evaluate(() => document.images[0]?.naturalWidth) === 10, 'a picture is shown')
      ok((await ctx.cookies()).length === 0 && (await p.goto(`${kit.url}/`)).status() === 401, 'and the browser isn\'t let in to Bridge AI by it')
      const from = await link(raw('chart.png', there, `/m/${m.id}`))
      await p.goto(from)
      ok(await p.evaluate(() => document.images[0]?.naturalWidth) === 10 && new URL(p.url()).port === String(m.port), 'a linked computer\'s file is shown, at that computer\'s own port', p.url())
      const gone = await p.goto(await link(raw('moved.pdf', there, `/m/${m.id}`)))
      const t = await words(p)
      ok(gone.status() === 404 && /This file isn't there any more/.test(t) && clean(t), 'one gone from it: said on a page', t)
    }
    const g = await p.goto(await link(raw('moved.pdf')))
    const a = await words(p)
    ok(g.status() === 404 && /This file isn't there any more/.test(a) && /open it from there/.test(a) && clean(a), `a file moved since (${mode}): said on a page`, a)
    await shot(p, `${tag}open-file-gone-${mode}`)
    const own = await p.goto(`${kit.url}${raw(NAME)}`)
    const b = await words(p)
    ok(own.status() === 401 && /Open this from Bridge AI/.test(b) && /click Open in your browser/.test(b) && clean(b), `by its own address (${mode}): how to open it, never the program's error`, b)
    await shot(p, `${tag}open-file-key-${mode}`)
    const e = await p.goto(`${kit.url}/open/${'B'.repeat(32)}/${enc(NAME)}`)
    const c = await words(p)
    ok(e.status() === 404 && /This link has ended/.test(c) && /Open the file again from Bridge AI/.test(c) && clean(c), `a link that ended (${mode}): said so`, c)
    await ctx.close()
  }
  // The PDF itself, in the browser's own viewer (only the whole Chromium has one; not on every computer).
  if (which === 'chromium') {
    const full = await pw.chromium.launch({ channel: 'chromium' }).catch(() => null)
    if (full) {
      const p = await (await full.newContext({ viewport: { width: 1100, height: 700 } })).newPage()
      const r = await p.goto(named).catch((err) => ({ status: () => err.message.slice(0, 80) }))
      await p.waitForTimeout(2500)
      ok(r.status() === 200, 'the PDF opens in Chromium\'s own viewer', r.status())
      await shot(p, 'open-file-pdf')
      await full.close()
    }
  }
} catch (e) {
  ok(false, `crashed: ${e.message}`)
  console.log(e.stack)
  for (const k of kits) console.log(k.log().slice(-1200))
} finally {
  await cold?.close().catch(() => {})
  for (const k of kits) k.stop()
  for (const r of relays) r.stop()
}
process.exit(done().fail ? 1 : 0)
