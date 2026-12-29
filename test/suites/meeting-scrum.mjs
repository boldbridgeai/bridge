// A daily scrum as people have them: 45 minutes, six people with long names, 400 lines, your own long
// notes, 13 suggestions still open, a board of 28 (and 9 left off it) and a summary with links and 22 action items. The
// other meeting tests say two tidy lines, and the screens they pass on aren't the ones people see.
// Everyone and everything said here is made up; the model is a stand-in, here, with answers as long
// as a real one's.
// - The floating card: one suggestion at a time, from AI Assist's last look only, for five minutes.
//   Dismissing it never brings up what an earlier look said (those wait in the meeting's Suggestions).
// - After the meeting: your notes whole, the transcript from its start, each view from its top, the
//   board and the suggestions as finished things (no switch, no How often, nothing "goes there as it
//   comes"), Keep all in view, the board's words not squeezed, links in the accent, the name readable
//   beside its buttons, and no word of a table broken in two.
// - While it records: your notes at their end, the bar's buttons together with Stop last at its right.
// - As it ends: the Summary, which says what it's waiting for. A model's failure in whole sentences.
// - Its board opened, and Back: the meeting where you left it, on its Board.
// - On a phone while it records on the computer: Pause and Stop near the top with the details folded,
//   a view you tap on the screen rather than under your notes, the transcript at what was just said,
//   and what the summary waits for as it ends. After: the next meeting's name readable, and Files
//   without the keyboard over it.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, sleep, browser, page, ROOT, IS_MAC, listening } from '../lib/harness.mjs'

const { ok, skip, done } = checks('meeting-scrum')
const TITLE = 'Daily scrum: Harborlight checkout rewrite, warehouse sync and the week 52 release (Fulfilment + Payments)'
const PEOPLE = ['Priyadarshini Venkataraghavan', 'Maximiliano Fernández-Etcheverry', 'Oluwaseun Adebayo-Thompson', 'Wilhelmina Sørensen-Blackwood', 'Jean-Baptiste Kowalczyk', 'Tester']
const SAID = [
  ['them', 'Okay, uh, can everyone hear me? I think Max is still joining.'], ['you', 'Yes, we can hear you.'],
  ['them', 'So yesterday I finished the, um, the retry logic for the payment webhook, and I started on'], ['them', 'Sorry, go ahead.'],
  ['them', 'The staging box is down again, it has been returning 502 since about 8:40.'], ['you', 'Is that the same thing as last Thursday, or'],
  ['them', 'It is https://tickets.example.com/browse/HBL-4821?focusedCommentId=118243&page=com.example.tabpanels:comment-tabpanel if anybody wants it.'],
  ['them', 'Una cosa rápida: el proveedor de etiquetas dice que la entrega llega el jueves, no el miércoles.'],
]
const LINES = Array.from({ length: 400 }, (_, i) => ({ src: SAID[i % 8][0], text: SAID[i % 8][1], t0: i * 6.75, t1: i * 6.75 + 5, engine: 'stand-in' }))
const NOTES = `Things to ask\n${Array.from({ length: 36 }, (_, i) => `- [${i}:12] ${['refund = with tax, write it up', 'load test 850 rps, need 1200', 'index on Monday not Friday', 'juniper-otter only in staging'][i % 4]}`).join('\n')}\n- the last line I wrote`
const DO = ['clear the disk on the staging box and put the log rotation back', 'find the 312 orders with no postcode and send the list to the warehouse', 'write up that the refund screen shows the amount with the tax, so that support can point people to it']
const SUMMARY = `## Summary\n- The staging box is back in an hour. See [the ticket](https://tickets.example.com/browse/HBL-4821).\n${'- The warehouse sync still has 312 orders stuck, down from 1,240 on Friday, and almost all of them have no postcode.\n'.repeat(12)}\n## Action items\n${Array.from({ length: 22 }, (_, i) => `- [ ] ${PEOPLE[i % 5]}: ${DO[i % 3]}${i === 3 ? ' (https://tickets.example.com/browse/HBL-4821)' : ''}`).join('\n')}\n`
const SMART = `Purpose: To go through what is in the way before the release.\n\n## Summary\nThe staging box is being brought back today.\n\n## Action items\n| What | Who | When |\n|---|---|---|\n${Array.from({ length: 8 }, (_, i) => `| ${DO[i % 3]} | ${PEOPLE[i % 5]} | ${['Before lunch', 'Monday', 'Wednesday afternoon'][i % 3]} |`).join('\n')}\n`
const BOARD = [
  ...['Keep the old label printer service until 9 January', 'Show refunds with the tax included, everywhere', 'Test the labels on Friday morning', 'No database changes on a Friday', 'Leave juniper-otter off for customers', 'Use HBL-4821 for the disk', 'Designs by Wednesday noon'].map((text, i) => ({ part: 'decision', text, t: i * 60 })),
  ...['Waiting on the supplier for the A6 labels', 'The staging box answers 502', 'No access to the order lines on the replica', 'The review needs the numbers first', 'Nobody can sign the new contract yet'].map((text, i) => ({ part: 'blocker', text, who: PEOPLE[i % 5], t: 600 + i * 60 })),
  ...Array.from({ length: 16 }, (_, i) => ({ part: 'action', text: `${DO[i % 3]}, part ${i + 1}`, who: PEOPLE[i % 5], t: 1200 + i * 50 })),
]
// What AI Assist heard and left off it, with why.
const LEFT = Array.from({ length: 9 }, (_, i) => ({ key: `left${i}`, part: 'action', text: `${DO[i % 3]}, more ${i + 1}`, ...(i % 3 === 2 ? {} : { who: PEOPLE[i % 5] }), t: 2000 + i * 40, why: ['more', 'update', 'nobody'][i % 3] }))
// Suggestions from nine looks, two a look, the last one a moment ago; the first five kept or dismissed.
const ago = (min) => new Date(Date.now() - min * 60000).toISOString()
const ASSIST = (last = 0.2) => Array.from({ length: 18 }, (_, i) => ({ id: `sug${String(i).padStart(5, '0')}`, t: 120 + i * 140, look: 1 + Math.floor(i / 2), at: ago(last + (8 - Math.floor(i / 2)) * 1.5), kind: ['question', 'point', 'check'][i % 3], text: `Suggestion ${i + 1}: ask who switches the old label printer service off on 9 January, since nobody has said`, why: 'Just said', state: i < 3 ? 'kept' : i < 5 ? 'dismissed' : 'new', model: 'openai:gpt-5' }))

// The model: its failure is a provider's own, word for word but for the address.
const mode = { fail: false, slow: 0 }
const RAW = 'The server had an error while processing your request. Sorry about that! You can retry your request, or contact us through our help center at help.example.com if the error persists. (Please include the request ID req_8f1c22be4d9b4b7e in your message.)'
const service = http.createServer(async (req, res) => {
  let b = ''
  for await (const x of req) b += x.toString('latin1')
  const j = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)) }
  if (/\/models$/.test(req.url)) return j({ data: [{ id: 'gpt-5', object: 'model' }] })
  if (/transcriptions/.test(req.url)) return j({ text: '' })
  if (mode.fail) return j({ error: { message: RAW, type: 'server_error' } }, 500)
  if (mode.slow) await sleep(mode.slow)
  const smart = /Write a Smart Summary/.test(b), sum = /Write meeting notes in Markdown/.test(b)
  j({ choices: [{ message: { role: 'assistant', content: smart ? SMART : sum ? SUMMARY : '{"fix":{},"drop":[]}' } }] })
})
await new Promise((r) => service.listen(0, '127.0.0.1', r))
const kit = await startKit('meeting-scrum', { window: true, env: { BRIDGE_BOARD_MS: '600000', BRIDGE_ASSIST_MS: '600000', BRIDGE_SUMMARY_RETRY_MS: '600000' } })
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const put = (id, name, x) => fs.writeFileSync(path.join(dirOf(id), name), typeof x === 'string' ? x : JSON.stringify(x))
const patch = (id, p) => put(id, 'meeting.json', { ...JSON.parse(fs.readFileSync(path.join(dirOf(id), 'meeting.json'), 'utf8')), ...p })
const get = (id) => kit.api(`/meetings/${id}`)

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `http://127.0.0.1:${service.address().port}/v1` } }, 'PUT')
  await kit.api('/settings', { trials: { 'meeting-board': true }, meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: true } }, 'PATCH')
  if (IS_MAC) kit.program('icalBuddy', `const d = new Date(), p = (n) => String(n).padStart(2, '0'), hm = (t) => p(t.getHours()) + ':' + p(t.getMinutes())
const day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
process.stdout.write('@@EV@@' + ${JSON.stringify(TITLE)} + ' (Work)\\u00a6' + day + ' at ' + hm(new Date(Math.max(+d - 3e5, new Date(d).setHours(0, 0, 0, 0)))) + ' - ' + hm(new Date(Math.min(+d + 24e5, new Date(d).setHours(23, 59, 0, 0)))) + '\\u00a6attendees: ' + ${JSON.stringify(PEOPLE.join(', '))} + '\\n')`)
  // The meeting as it is on the disk once it has ended, 45 minutes long.
  const scrum = async (title, { summary = true } = {}) => {
    const at = new Date(Date.now() - 50 * 60000)
    const m = await kit.api('/meetings', { title, call: false, event: { title, start: at.toISOString(), end: new Date(+at + 27e5).toISOString(), attendees: PEOPLE } })
    await kit.api(`/meetings/${m.id}/stop`, {})
    await until(async () => (await get(m.id)).status === 'done', 8000, 100)
    put(m.id, 'transcript.jsonl', LINES.map((l) => JSON.stringify(l)).join('\n') + '\n')
    put(m.id, 'notes.md', NOTES)
    if (summary) put(m.id, 'summary.md', SUMMARY)
    patch(m.id, { startedAt: at.toISOString(), endedAt: new Date(+at + 27e5).toISOString(), seconds: 2700, ...(summary ? { summaryModel: 'gpt-5', summaryAt: ago(1) } : {}) })
    return { id: m.id, at }
  }
  const { id, at } = await scrum(TITLE)
  put(id, 'assist.json', { items: ASSIST(), at: ago(0.2), upTo: 2700, error: null, looks: 9 })
  process.env.BRIDGE_HOME = kit.data
  const mb = await import(pathToFileURL(path.join(ROOT, 'server', 'meetboard.js')))
  const r = await mb.add({ id, title: TITLE, startedAt: at.toISOString() }, BOARD, { by: 'GPT-5' })
  put(id, 'board.json', { at: ago(1), upTo: 2700, error: null, looks: 40, model: 'openai:gpt-5', board: r.id, added: r.keys.map((key, i) => ({ key, part: BOARD[i].part, text: BOARD[i].text })), left: LEFT })
  patch(id, { assist: true, board: true, boardId: r.id })

  // ---------- A failure, in whole sentences ----------
  const bad = await scrum('Scrum with a model that failed', { summary: false })
  mode.fail = true
  await kit.api(`/meetings/${bad.id}/summary`, { kind: 'standup' }).catch(() => {})
  const why = (await until(async () => { const g = await get(bad.id); return g.summaryError && !g.summarizing && g }, 15000))?.summaryError
  mode.fail = false
  ok(why === 'OpenAI had a problem of its own: The server had an error while processing your request. Sorry about that!', 'the model failed: its words in whole sentences, without what\'s for its support desk (nor cut off in the middle)', why)

  // One nobody spoke in, for the phone below.
  const quiet = await kit.api('/meetings', { title: 'Meeting at 9:40', call: false })
  for (let s = 0; s < 20; s++) await fetch(`${kit.url}/api/meetings/${quiet.id}/audio?src=you&seq=${s}`, { method: 'POST', body: Buffer.alloc(32000) })
  await kit.api(`/meetings/${quiet.id}/stop`, {})
  await until(async () => (await get(quiet.id)).status === 'done', 10000, 100)

  const { b } = await browser()
  // (WebKit's mic is a faint tone, as in meeting-long; the screen watched is a canvas, whose long
  // name the page puts on it.)
  const LABEL = 'Harborlight board, a window with a long name: weekly numbers for fulfilment and payments'
  const media = (c) => c.addInitScript((label) => {
    const md = window.MediaDevices?.prototype
    if (!md) return
    if (!navigator.userAgent.includes('Chrome')) md.getUserMedia = async () => { const ac = new AudioContext(); const o = ac.createOscillator(); const g = ac.createGain(); const d = ac.createMediaStreamDestination(); g.gain.value = 0.001; o.connect(g).connect(d); o.start(); return d.stream }
    md.getDisplayMedia = async () => {
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = 360
      const g = cv.getContext('2d'); setInterval(() => { g.fillStyle = '#fff'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#123'; g.fillRect(40, 40, 200, 20) }, 300)
      const s = cv.captureStream(4); Object.defineProperty(s.getVideoTracks()[0], 'label', { get: () => label }); return s
    }
  }, LABEL)
  const open = async (p, mid) => { await listening(p, 'bridge-open-meeting'); await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), mid); await p.waitForSelector('.mt-view .seg button[data-view]', { timeout: 15000 }) }
  const view = async (p, v) => { await p.locator(`.mt-view .seg button[data-view="${v}"]`).click(); await sleep(400) }
  try {
    // ---------- After the meeting ----------
    const { ctx, p, errors } = await page(b, kit.url, { width: 1440, height: 900, window: kit.windowSecret, before: media })
    await open(p, id)
    await p.waitForSelector('.mt-summary a', { timeout: 15000 })
    const link = await p.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--accent)'; document.querySelector('.mt-view').append(probe); const want = getComputedStyle(probe).color; probe.remove(); return { got: getComputedStyle(document.querySelector('.mt-summary a')).color, want } })
    ok(link.got === link.want, 'a link in the summary is in the accent, not the browser\'s own blue', link)
    const inItem = await until(async () => p.locator('.mt-item-text a').first().evaluate((e) => getComputedStyle(e).color, null, { timeout: 1000 }).catch(() => null), 8000)
    ok(inItem === link.want, 'and one in an action item', { got: inItem, want: link.want })
    const top = await until(async () => (await p.locator('.mt-transcript .mt-line').count()) > 300 && p.locator('.mt-lines').evaluate((e) => ({ top: e.scrollTop, more: e.scrollHeight > e.clientHeight + 500 })), 15000)
    ok(top?.top === 0 && top.more, 'the transcript of a meeting that has ended is there from its start', top)

    await view(p, 'mine')
    const notes = await p.locator('.mt-mine').evaluate((e) => ({ hidden: e.scrollHeight - e.clientHeight, h: e.clientHeight, last: /the last line I wrote$/.test(e.value) }))
    ok(notes.last && notes.hidden <= 1 && notes.h > 700, 'My notes: all 38 lines there to read, not in a small box of its own', notes)

    await view(p, 'assist')
    const sug = await p.locator('.mt-assist').evaluate((e) => ({ text: e.innerText, checks: e.querySelectorAll('input[type=checkbox], input[type=range]').length, tips: e.querySelectorAll('.mt-tip').length }))
    ok(sug.tips === 16 && !sug.checks && !/Suggest now|How often|On for this meeting/.test(sug.text) && /From while the meeting recorded/.test(sug.text), 'Suggestions after the meeting: what there was, with no switch, How often or Suggest now', sug)
    const col = p.locator('.mt-cols > .mt-notes')
    await col.evaluate((e) => { e.scrollTop = 900 })
    await view(p, 'board')
    const bt = await col.evaluate((e) => {
      const box = e.getBoundingClientRect(), all = [...e.querySelectorAll('button')].find((x) => /Keep all/.test(x.innerText))?.getBoundingClientRect()
      return { top: e.scrollTop, all: !!all && all.top >= box.top && all.bottom <= box.bottom, text: e.innerText.slice(0, 400), checks: e.querySelectorAll('input').length, items: e.querySelectorAll('.mt-board-parts .mt-bitem').length, heads: [...e.querySelectorAll('.mt-bpart h5')].map((x) => x.textContent), more: [...e.querySelectorAll('.mt-bpart-more')].map((x) => x.textContent), left: e.querySelector('.mt-board-left')?.innerText }
    })
    ok(bt.top === 0, 'the Board opens at its top, however far down the last view was', bt.top)
    ok(bt.items === 12 && bt.all && bt.heads.join('|') === 'Decisions · 7|Blockers · 5|Who does what · 16' && bt.more.join('|') === 'Show 3 earlier|Show 1 earlier|Show 12 earlier', '28 on it: twelve in view, the latest of each list, the rest under a count, and Keep all there as it opens', bt)
    ok(bt.left === '9 more things heard, left off the board', 'what it heard and left off: under a count of its own', bt.left)
    await p.locator('.mt-bpart.p-action .mt-bpart-more').click()
    ok((await p.locator('.mt-bpart.p-action .mt-bitem').count()) === 16 && (await p.locator('.mt-board-parts .mt-bitem').count()) === 24, 'Show 12 earlier: that list whole, the others as they were')
    await p.locator('.mt-board-left button').first().click()
    const off = await p.locator('.mt-board-left li').allInnerTexts()
    ok(off.length === 9 && /an update/.test(off[1]) && /nobody named/.test(off[2]) && /three at a time/.test(off[0]), 'and each thing left off, with why', off)
    ok(!bt.checks && /Kept while the meeting recorded/.test(bt.text) && !/as it comes/.test(bt.text), 'and it says it\'s finished: no switch, nothing going anywhere "as it comes"', bt.text)

    // No word of the Smart Summary's table broken over two lines ("befor", "e lunch").
    await view(p, 'summary')
    await p.locator('.mt-view button', { hasText: 'Smart Summary' }).first().click()
    await p.locator('.mt-view button', { hasText: 'Write the Smart Summary' }).first().click()
    await p.waitForSelector('.sm-table td', { timeout: 20000 })
    const broken = () => p.evaluate(() => {
      const out = []
      for (const td of document.querySelectorAll('.sm-table :is(td, th)')) {
        const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT)
        for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/[^\s-]+/g)) {
          const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length)
          if (new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size > 1) out.push(m[0])
        }
      }
      return [...new Set(out)]
    })
    let bw = await broken()
    ok(!bw.length, 'the Smart Summary\'s table keeps its words whole', bw)

    // Smaller windows: the board's words with room, the meeting's name readable.
    await p.setViewportSize({ width: 1280, height: 800 })
    await view(p, 'board')
    const thin = await p.locator('.mt-bitem .mt-bitem-text').evaluateAll((es) => es.map((e) => e.clientWidth || e.getBoundingClientRect().width).sort((x, y) => x - y)[0])
    ok(thin >= 180, 'at 1280, what\'s on the board isn\'t squeezed into a word a line', thin)
    await p.setViewportSize({ width: 1100, height: 760 })
    const name = await until(async () => { const x = await p.evaluate(() => ({ w: document.querySelector('.mt-view .pane-titles').clientWidth, said: document.querySelector('.mt-view .mt-resume')?.getAttribute('aria-label') })); return x.w >= 140 && x }, 5000) || await p.evaluate(() => ({ w: document.querySelector('.mt-view .pane-titles').clientWidth }))
    ok(name.w >= 140 && name.said === 'Resume recording', 'at 1100, the meeting\'s name has room beside its buttons', name)
    // Its line of details: every chip whole, ending in "…", or its icon alone; none cut by the edge.
    const chips = () => p.evaluate(() => { const s = document.querySelector('.mt-view .pane-sub'), r = s.getBoundingClientRect(); return [...s.querySelectorAll('.path-chip')].map((c) => { const w = c.querySelector('span'), b = c.getBoundingClientRect(), wb = w.getBoundingClientRect(); return { is: c.className.replace(/path-chip|\s/g, ''), in: b.right <= r.right + 1, off: wb.top >= b.bottom - 1, w: Math.round(wb.width), cut: w.scrollWidth > w.clientWidth + 1 } }) })
    const wrong = (cs) => cs.filter((c) => !c.in || (!c.off && c.cut && c.w < 40))
    const c11 = await chips()
    await p.setViewportSize({ width: 1440, height: 900 })
    await sleep(400)
    const c14 = await chips()
    const head = await p.evaluate(() => ({ name: document.querySelector('.mt-view .pane-titles').clientWidth, who: Math.round(document.querySelector('.mt-view .pane-sub .mt-people > span').getBoundingClientRect().width), said: [...document.querySelectorAll('.mt-view .pane-head .seg button')].every((x) => x.getAttribute('aria-label') || x.title), resume: document.querySelector('.mt-view .mt-resume').innerText.trim() }))
    ok(head.name >= 140 && head.who >= 100 && head.said && /^Resume( recording)?$/.test(head.resume), 'at 1440, its name and who was there have room, before the views\' words, which have icons', head)
    ok(c14.length >= 2 && !wrong(c11).length && !wrong(c14).length, 'the line under its name: nobody\'s name cut by the edge, no chip down to a letter', { 1100: c11, 1440: c14 })

    // Opened in a window that size, not made that size with it open.
    {
      const small = await page(b, kit.url, { width: 1100, height: 760, window: kit.windowSecret })
      await open(small.p, id)
      const wide = async () => small.p.locator('.mt-view .pane-titles').evaluate((e) => e.clientWidth)
      ok(!!(await until(async () => (await wide()) >= 140, 6000)), 'opened at 1100, its name has room straight away', await wide())
      await small.ctx.close()
    }

    // ---------- One whose summary failed ----------
    await open(p, bad.id)
    const says = await until(async () => { const t = await p.locator('.mt-sumerr').innerText({ timeout: 500 }).catch(() => ''); return /couldn't be written/.test(t) && t }, 10000)
    ok(/^The summary couldn't be written with GPT-5( or [^\d][^:]*)?: OpenAI had a problem of its own: The server had an error while processing your request\. Sorry about that!\n/.test(says || '') && !/other model you have/.test(says), 'a summary that failed: which models were tried, and why, in whole sentences', says)
    await open(p, id)
    await p.waitForSelector('.mt-board-link', { timeout: 15000 })

    // ---------- Its board, and back ----------
    await view(p, 'summary')
    const pair = await p.locator('.mt-board-link').evaluate((e) => { const [a, b] = [...e.querySelectorAll('button')].map((x) => x.getBoundingClientRect()), s = e.querySelector('span.small'); return { lines: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight) || 0), gap: Math.round(b.left - a.right), end: Math.round(e.getBoundingClientRect().right - b.right) } })
    ok(pair.gap <= 16 && pair.end <= 20, 'the live board under the summary: its two ways to open it side by side at the end', pair)
    await view(p, 'board')
    await p.locator('.mt-board button', { hasText: 'Open the board' }).click()
    const wb = await until(() => p.evaluate(() => document.querySelector('.tab.on, [role=tab][aria-selected=true]')?.innerText && !document.querySelector('.mt-view') && document.body.innerText.match(/Daily scrum Harborlight[^\n]*, \d+ \w+/)?.[0]), 15000)
    ok(/warehouse sync, \d/.test(wb || ''), 'the board is named with whole words', wb)
    await p.waitForSelector('.excalidraw canvas', { timeout: 15000 })
    await p.goBack()
    ok(!!(await until(async () => (await p.locator('.mt-view .seg button[data-view="board"]').getAttribute('aria-selected').catch(() => null)) === 'true', 8000)), 'and back from it: the meeting is on its Board, as you left it')
    await view(p, 'summary')

    // ---------- While it records ----------
    await p.locator('.mt-view .mt-resume').click()
    await p.waitForSelector('.mt-recbar', { timeout: 15000 })
    await p.waitForSelector('.mt-mynotes.pinned .mt-mine', { timeout: 10000 })
    const end = await until(() => p.locator('.mt-mynotes.pinned .mt-mine').evaluate((e) => (e.scrollHeight - e.scrollTop - e.clientHeight < 30 && e.scrollHeight > e.clientHeight + 200) || null), 5000)
    ok(!!end, 'recording, with long notes: they\'re at their end, where you write next', await p.locator('.mt-mine').evaluate((e) => [e.scrollTop, e.scrollHeight, e.clientHeight]))
    const ring = await p.locator('.mt-mynotes.pinned .mt-mine').evaluate((e) => { const s = getComputedStyle(e); return { on: document.activeElement === e, outline: s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset) } })
    ok(ring.on && ring.outline <= 0, 'the cursor is in them, with no ring drawn past the column that cuts it off', ring)
    await p.locator('.mt-recbar button', { hasText: 'Watch a screen' }).click()
    await p.waitForSelector('.mt-recbar .mt-watching', { timeout: 10000 })
    await sleep(500)
    const bar = await p.locator('.mt-recbar').evaluate((e) => {
      const r = e.getBoundingClientRect(), bs = [...e.querySelectorAll('.btn')].map((x) => ({ t: x.innerText.trim(), r: x.getBoundingClientRect() }))
      const said = e.querySelector('.mt-watching span')
      return { rows: new Set(bs.map((x) => Math.round(x.r.top))).size, last: bs.at(-1).t, gap: Math.round(r.right - bs.at(-1).r.right), names: bs.map((x) => x.t), dots: !!said && getComputedStyle(said).textOverflow === 'ellipsis' && said.scrollWidth > said.clientWidth }
    })
    ok(bar.rows === 1 && bar.last === 'Stop' && bar.gap < 20, 'a screen watched: the bar\'s buttons in one row, Stop last at its right end', bar)
    ok(bar.dots, 'the window\'s long name ends in "…"', bar)

    // ---------- On a phone, meanwhile ----------
    {
      const live = await page(b, kit.url, { phone: true, window: kit.windowSecret }), q = live.p
      await q.setViewportSize({ width: 320, height: 640 })
      await open(q, id)
      await q.waitForSelector('.mt-elsewhere', { timeout: 15000 })
      await sleep(600)
      const at = await q.evaluate(() => { const g = document.querySelector('.mt-page').getBoundingClientRect(), stop = [...document.querySelectorAll('.mt-elsewhere .btn')].at(-1).getBoundingClientRect(); return { stop: Math.round(stop.bottom - g.top), of: Math.round(g.height), meta: !!document.querySelector('.mt-meta'), says: document.querySelector('.mt-elsewhere').innerText } })
      ok(at.stop < at.of / 2 && !at.meta && /on another device/.test(at.says), '320, while it records on the computer: Pause and Stop near the top, its details folded', at)
      const seen = {}
      for (const v of ['board', 'transcript', 'files', 'assist']) {
        await view(q, v)
        await sleep(400)
        seen[v] = await q.evaluate(() => { const g = document.querySelector('.mt-page').getBoundingClientRect(), s = document.querySelector('.mt-cols > section:not(.pinned):not(.off)').getBoundingClientRect(); return Math.round(Math.min(g.bottom, s.bottom) - Math.max(g.top, s.top)) / Math.round(g.height) })
      }
      ok(Object.values(seen).every((x) => x > 0.4), '320: a view you tap is there to read, not further down than the screen', seen)
      await view(q, 'transcript')
      await sleep(400)
      const last = await q.evaluate(() => { const g = document.querySelector('.mt-page').getBoundingClientRect(), l = [...document.querySelectorAll('.mt-lines .mt-line')].at(-1).getBoundingClientRect(); return { top: Math.round(l.top - g.top), of: Math.round(g.height) } })
      ok(last.top > 0 && last.top < last.of, '320: the transcript shows what was just said, not the start of the meeting', last)
      await q.setViewportSize({ width: 390, height: 844 })
      await view(q, 'files')
      await q.locator('.mt-page').evaluate((e) => { e.scrollTop = 0 })
      await view(q, 'transcript')
      const big = await q.evaluate(() => { const g = document.querySelector('.mt-page').getBoundingClientRect(), l = [...document.querySelectorAll('.mt-lines .mt-line')].at(-1).getBoundingClientRect(), n = document.querySelector('.mt-mine').getBoundingClientRect(); return { last: Math.round(g.bottom - l.bottom), notes: Math.round(n.bottom - g.top) } })
      ok(big.last >= 0 && big.notes >= 40, '390: and there your notes are still over it', big)
      await live.ctx.close()
    }
    await p.setViewportSize({ width: 1100, height: 760 })
    await sleep(400)
    const small = await p.locator('.mt-recbar').evaluate((e) => new Set([...e.querySelectorAll('.btn')].map((x) => Math.round(x.getBoundingClientRect().top))).size)
    ok(small === 1, 'at 1100 too: Stop isn\'t on a row of its own', small)
    await view(p, 'assist')
    const tips = await p.locator('.mt-assist-list').evaluate((e) => { const c = e.getBoundingClientRect(), x = e.querySelector('.mt-tip-text').getBoundingClientRect(), ask = document.querySelector('.mt-recent-look')?.getBoundingClientRect(); return { of: Math.round(x.width / c.width * 100), under: !ask || ask.top >= c.bottom, ask: !!ask } })
    ok((await p.locator('.mt-assist .mt-tip').count()) === 1 && /^15 earlier suggestions$/.test((await p.locator('.mt-assist-before').innerText()).trim()), 'while it records, one suggestion at a time: the latest, the others under a count', await p.locator('.mt-assist').innerText())
    ok(tips.of >= 85 && tips.under, 'at 1100, a suggestion has the column\'s width, and comes before the offer to look for files', tips)
    await p.setViewportSize({ width: 1440, height: 900 })

    // ---------- The floating card ----------
    // (Its last look a moment ago: the fixture's times are from when this started.)
    put(id, 'assist.json', { items: ASSIST(), at: ago(0.2), upTo: 2700, error: null, looks: 9 })
    patch(id, { assist: true })
    const card = await ctx.newPage()
    card.on('pageerror', (e) => errors.push(`card: ${e.message}`))
    await card.setViewportSize({ width: 384, height: 700 })
    await card.goto(`${kit.url}/?float=1`)
    const tip = card.locator('.float-card .fc-tip')
    const said = async () => ((await tip.count()) ? (await tip.locator('.fc-tip-text').innerText().catch(() => '')).slice(0, 14) : null)
    ok(!!(await until(async () => (await said()) === 'Suggestion 18:', 10000)), 'the card shows the last look\'s suggestion', await said())
    await tip.locator('button[aria-label="Dismiss"]').click()
    ok(!!(await until(async () => (await said()) === 'Suggestion 17:', 8000)), 'dismissed: the other one of that look', await said())
    await tip.locator('button[aria-label="Dismiss"]').click()
    ok(!!(await until(async () => (await tip.count()) === 0, 8000)) && (await get(id)).assistItems.filter((x) => x.state === 'new').length === 11, 'dismissed too: the card is clear, though 11 from before still wait in Suggestions', await said())
    await sleep(2500)
    ok((await tip.count()) === 0, 'and stays clear')
    put(id, 'assist.json', { items: ASSIST(6), at: ago(6), upTo: 2700, error: null, looks: 9 })
    await sleep(2500)
    ok((await get(id)).assistTip === null && (await tip.count()) === 0, 'a suggestion from six minutes ago is let go')
    await card.close()

    // ---------- As it ends ----------
    fs.rmSync(path.join(dirOf(id), 'summary.md'))
    mode.slow = 4000
    const by = await page(b, kit.url, { phone: true, window: kit.windowSecret })
    await by.p.setViewportSize({ width: 320, height: 640 })
    await open(by.p, id)
    await by.p.waitForSelector('.mt-elsewhere', { timeout: 15000 })
    await p.bringToFront()
    await p.locator('.mt-recbar button.danger-soft', { hasText: 'Stop' }).click()
    const next = await until(async () => { const t = await p.locator('.mt-notes[aria-label="Summary"] .mt-working').innerText({ timeout: 300 }).catch(() => ''); return /Your summary is next\./.test(t) && `${t} | ${await p.evaluate(() => document.querySelector('.mt-notes[aria-label="Summary"] .mt-working') && document.querySelector('.mt-state').innerText.trim())}` }, 10000, 60)
    ok(!!next && !/Done/.test(next) && (await p.locator('.mt-view .seg button[data-view="summary"]').getAttribute('aria-selected')) === 'true', 'just ended: the Summary, which says what it\'s waiting for, and its state isn\'t Done yet', next || await p.locator('.mt-cols').innerText().catch(() => ''))
    const onPhone = await until(() => by.p.evaluate(() => { const w = document.querySelector('.mt-notes[aria-label="Summary"] .mt-working'), g = document.querySelector('.mt-page')?.getBoundingClientRect(); if (!w) return null; return { below: Math.round(w.getBoundingClientRect().bottom - g.bottom), resume: document.querySelector('.mt-resume-row')?.innerText.trim() } }), 6000, 60)
    ok(!!onPhone && onPhone.below < 0 && onPhone.resume === 'Resume recording', '320: and on a phone, without scrolling to it', onPhone)
    await by.ctx.close()
    mode.slow = 0
    ok(!!(await until(async () => /The staging box is back in an hour/.test(await p.locator('.mt-notes[aria-label="Summary"]').innerText().catch(() => '')), 20000)), 'and there it comes, with nothing to press')

    // ---------- Since last time: yesterday's 22 ----------
    const day = 864e5, was = await scrum(TITLE)
    patch(was.id, { startedAt: new Date(+was.at - day).toISOString(), endedAt: new Date(+was.at - day + 27e5).toISOString() })
    await open(p, was.id)
    await open(p, id)
    // (It's asked for every 30 s, and yesterday's was made only now.)
    await p.locator('.mt-since-head').click({ timeout: 40000 })
    await sleep(300)
    const since = await p.locator('.mt-since').evaluate((e) => ({ items: e.querySelectorAll('.mt-since-item').length, h: Math.round(e.offsetHeight / document.querySelector('.mt-page').clientHeight * 100), none: (e.innerText.match(/not handed on/g) || []).length }))
    ok(since.items >= 20 && since.h < 45 && !since.none, 'Since last time, opened: all of yesterday\'s in a part of the page, not over all of it', since)
    ok(errors.length === 0, 'no page errors', errors)
    await ctx.close()

    // ---------- On a phone ----------
    for (const vw of [390, 320]) {
      const ph = await page(b, kit.url, { phone: true, window: kit.windowSecret })
      await ph.p.setViewportSize({ width: vw, height: vw < 350 ? 640 : 844 })
      const q = ph.p
      if (!IS_MAC) skip(`${vw}: the next meeting's name`, 'its calendar is macOS\'s')
      else {
        await q.locator('.m-tabs button, .tabbar button, nav button', { hasText: 'Meetings' }).first().click()
        await q.waitForSelector('.mt-next', { timeout: 15000 }).catch(() => {})
        const n = await q.evaluate(() => { const c = document.querySelector('.mt-next'); if (!c) return null; const a = c.querySelector('b').getBoundingClientRect(), bs = [...c.querySelectorAll(':scope > .btn')].map((x) => x.getBoundingClientRect()); return { name: Math.round(a.width), under: bs.every((x) => x.top >= a.bottom), h: Math.round(a.height), side: document.documentElement.scrollWidth <= innerWidth } })
        ok(!!n && n.name >= vw * 0.55 && n.under && n.side, `${vw}: the meeting on now by its name, what to press under it`, n)
      }
      await open(q, id)
      await view(q, 'files')
      await sleep(400)
      const f = await q.evaluate(() => ({ on: document.activeElement?.tagName, form: !!document.querySelector('.mt-attach input') }))
      ok(f.form && f.on !== 'INPUT', `${vw}: Files opens without the keyboard`, f)
      await open(q, quiet.id)
      const empty = await until(async () => { const t = await q.locator('.mt-cols').innerText({ timeout: 500 }).catch(() => ''); return /No one was heard speaking in the 20 s recorded, so nothing was transcribed\./.test(t) && t }, 5000)
      ok(!!empty, `${vw}: a meeting nobody was heard in says so as it opens, not an empty My notes`, empty || await q.locator('.mt-cols').innerText().catch(() => ''))
      ok(ph.errors.length === 0, `${vw}: no page errors`, ph.errors)
      await ph.ctx.close()
    }
  } finally { await b.close() }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2000))
} finally {
  kit.stop()
  service.close()
}
process.exit(done().fail ? 1 : 0)
