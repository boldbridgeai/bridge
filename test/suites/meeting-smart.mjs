// A meeting's Smart Summary (server/meetsmart.js, src/components/meetings/smart.jsx), written by the
// stand-in model (stand-ins/model.mjs) for Meeting notes, and Word files ready to send as they are
// (shared/meetdoc.js, shared/meetdocx.js). Checked:
//   Written on demand for a meeting that has none: it says which model writes it before it starts,
//   then it's kept with the meeting. The model was given the transcript, the summary, your notes and
//   the pictures (by id, with their times, notes and the words on them). It has one shape: its title,
//   what it was for, when, how long and who; a summary; a topic; decisions; action items as a table
//   (a checklist the model sent made one); open questions. Its pictures are only the ones it was
//   offered, by id, each once: another id, a path and a file of the meeting's by name are taken out.
//   The meeting changing (a line said since) makes it stale, saying what changed. Your edit is kept
//   and marked; Write again refuses to replace it until you say so, then does. Cancel stops it and
//   nothing is kept; the usage limit says why and keeps nothing; no model says why.
//   Across meetings: each one's own first (the missing ones written), then one across them, with a
//   contents list linking to each, themes, decisions and action items by meeting; kept for the set
//   and for a folder, and stale once one of them changes.
//   On the meeting's page (light and dark, a computer and a phone): the Summary view's other half (the
//   views' row as it was), Smart Summary, that says
//   what it is and which model writes it, Write, then its document as Word has it (its title, the
//   action items' table, the pictures with their captions, no ids); Edit (its pictures by number,
//   no ids), kept and said; Write again asks before replacing your changes; Save as Word and PDF
//   beside the note. On a phone it fits, and Write again works from there. At the model's limit it
//   says why, offers another model, and saves the summary as it is as Word meanwhile. Several
//   selected › ⋯ › Combined summary…, and a folder's (its row's Combined summary), each its document and Save as Word.
//   From the security review of #517: by Meeting notes' setting, never a meeting's own pick; an edit
//   made to trip the picture pattern kept in moments (the server answering meanwhile), 400,000
//   characters refused; no remote picture kept (HTML or by reference); one across a folder kept with
//   the meetings it covers, saying which were added or moved out, and never written over your changes
//   without replace (the one replaced kept); Cancel across meetings at once while one of them is
//   written for someone else; the server's pictures in a Word file JPEGs of 1,600 px at most.
//   Round 2: your words between a "<" and a later ">" kept, HTML kept as escaped words, a picture
//   from elsewhere never kept however written, a title's HTML words in one across meetings; an
//   answer of 100,000 blank lines, a Word file of 50,000 "*a" and one across meetings of 99,000 "["
//   made without holding the server; a folder renamed onto one you changed keeps yours; Word files
//   a few at a time (30 at once don't take the server's memory), and Cancel stops one at once.
//   The server's Word files (summary and transcript, for a zip): Word's own structure (Title, Heading
//   1 to 3 with outline levels, real lists, a table with a header row, pictures in line with captions
//   and alt text, a transcript's speaker in bold, a header and page numbers) and no Markdown left in
//   their words; with no Smart Summary, the summary as it is.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { marked } from 'marked'
import { spawn, spawnSync } from 'node:child_process'
import { startKit, startModel, checks, until, browser, page, shot, listening, phoneFaults, spills, noServiceWorker, sleep, ROOT } from '../lib/harness.mjs'
import { chartPng } from '../lib/wordfile.mjs'
import { problems as wordProblems, pictures as wordPictures } from '../lib/docxcheck.mjs'

const { ok, done } = checks('meeting-smart')
const kit = await startKit('meeting-smart', { config: { name: 'Sam Tester' } })
const model = await startModel('meeting-smart')
const api = kit.api
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const pages = []
const open = async (look = {}) => { const pg = await page(b, kit.url, { ...look, before: noServiceWorker }); pages.push(pg); return pg }
const openMeeting = async (p, id) => { await listening(p, 'bridge-open-meeting'); await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
// The Smart Summary view: a view of its own, or on a phone the Summary view's other half, under the
// row over the summary (Details).
const smartTab = async (p) => {
  await p.waitForSelector('.seg [data-view="summary"]', { timeout: 10000 })
  if (await p.locator('.seg [data-view="smart"]').count()) { await p.locator('.seg [data-view="smart"]').click(); await p.waitForSelector('.seg [data-view="smart"].on', { timeout: 10000 }) }
  else { if (await p.locator('.mt-top[aria-expanded="false"]').count()) await p.locator('.mt-top').click(); await p.locator('.sm-halves [data-half="smart"]').click(); await p.waitForSelector('.sm-halves [data-half="smart"].on', { timeout: 10000 }) }
  await p.waitForSelector('.sm-view', { timeout: 10000 })
}
const err = (p, body, method) => api(p, body, method).then(() => null, (e) => e)
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const pic = async (id, buf, type, q) => (await fetch(`${kit.url}/api/meetings/${id}/captures?${new URLSearchParams(q)}`, { method: 'POST', headers: { 'content-type': type }, body: buf })).json()
const smart = (id) => api(`/meetings/${id}/smart`).catch((e) => ({ none: e.status === 404, ...e.j }))
const written = (id) => until(async () => { const s = await smart(id); return s.markdown ? s : null }, 30000, 200)
const docText = (xml) => xml.replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
const meeting = async (title, { notes = '', summary = '', lines = [] } = {}) => {
  const M = await api('/meetings', { title, call: false, event: { title, attendees: ['Priya Shah', 'Dan Ruiz'] } })
  await api(`/meetings/${M.id}/stop`, {})
  if (lines.length) said(M.id, lines)
  if (summary) fs.writeFileSync(path.join(dirOf(M.id), 'summary.md'), summary)
  if (notes) await api(`/meetings/${M.id}/notes`, { text: notes }, 'PUT')
  return M.id
}
const LINES = [['you', 2, 'Let us agree the price before the beta.'], ['them', 8, 'Twelve dollars a seat works for the Pro plan.'], ['you', 15, 'And the beta ships on November third.']]
const SUMMARY = '## Summary\n- The beta ships on November third.\n\n## Action items\n- [ ] You: send the budget\n'

try {
  await api('/setup', { name: 'Sam Tester' })
  await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await api('/settings', { meetings: { autoSummary: false, cleanup: false, nameSpeakers: false, folder: path.join(kit.home, 'Meeting notes') }, jobModels: { notes: ['openai:gpt-5'] } }, 'PATCH')
  const A = await meeting('Pricing review', { lines: LINES, summary: SUMMARY, notes: 'Price first.\nThen the beta date.' })
  const p1 = await pic(A, chartPng(1600, 900), 'image/png', { kind: 'screen', t: 9, note: 'Pricing slide' })
  const p2 = await pic(A, chartPng(900, 1400), 'image/png', { kind: 'screen', t: 14 })
  await pic(A, chartPng(400, 300), 'image/png', { kind: 'paste', t: 16 })

  await part('one meeting', async () => {
    const none = await smart(A)
    ok(none.none && none.code === 'none' && none.model === 'openai:gpt-5' && !none.working, 'none yet: it says so, and which model would write it (Meeting notes), before it starts', none)
    const started = await api(`/meetings/${A}/smart`, {})
    ok(started.working?.model === 'openai:gpt-5' || !!started.markdown, 'Write: started at once, by that model', started)
    const s = await written(A)
    ok(!!s, 'then kept with the meeting')
    const md = s?.markdown || ''
    ok(/^# Pricing review\n\nTo agree the price and the beta date for Pricing review\.\n\n\*\*Date:\*\* .+\n\*\*Length:\*\* .+\n\*\*People:\*\* Sam Tester, Priya Shah, Dan Ruiz\n/.test(md.replace(/ {2}\n/g, '\n')), 'its title, what it was for, then when, how long and who was there', md.slice(0, 300))
    const heads = [...md.matchAll(/^## (.+)$/gm)].map((x) => x[1])
    ok(heads.join('|') === 'Summary|Pricing|Decisions|Action items|Open questions', 'then a summary, a section for each topic, decisions, action items and open questions', heads)
    ok(/## Action items\n\n?\| What \| Who \| When \|\n\|---\|---\|---\|\n\| Send the updated budget to finance \| You \| Friday \|/.test(md), 'the action items as a table: what, who, when', md.slice(md.indexOf('## Action items'), md.indexOf('## Open')))
    const placed = [...md.matchAll(/!\[([^\]]*)\]\(([^)]*)\)/g)].map((x) => [x[1], x[2]])
    ok(placed.length === 2 && placed[0][1] === 'pic:p1' && placed[1][1] === 'pic:p2' && placed[0][0] === 'The pricing slide, as shown', 'its pictures: the ones it placed by an id it was given, each once, with a caption', placed)
    ok(!/p999|etc\/passwd|captures\/x\.png|\.\.\//.test(md), 'another id, a path and a file named by the model are taken out')
    ok(s?.pics?.length === 2 && s.pics[0].file === p1.file && s.pics[1].file === p2.file && s.pics[0].t === 9 && s.pics[1].caption === 'The screen at 0:14', 'each picture with its file in the meeting, its time and a caption (the time when the model gave none)', s?.pics)
    ok(s?.model === 'openai:gpt-5' && !s.edited && !s.stale, 'written by the model for Meeting notes, not edited, up to date', { model: s?.model, edited: s?.edited, stale: s?.stale })
    const q = model.asked(/Write a Smart Summary of this meeting/).at(-1) || ''
    ok(/Twelve dollars a seat/.test(q) && /The beta ships on November third\./.test(q) && /Price first\./.test(q), 'the model was given the transcript, the summary and your notes', q.slice(0, 400))
    ok(/^p1 \[0:09\] the screen; note: "Pricing slide"/m.test(q) && /^p3 \[0:16\] a picture pasted into the notes/m.test(q), 'and the pictures, each by an id with its time and note', q.slice(q.indexOf('Pictures you can place')))
    ok(fs.existsSync(path.join(dirOf(A), 'smart.json')), "kept in the meeting's folder")
    const m = await api(`/meetings/${A}`)
    ok(m.smart?.at === s?.at && m.smart.stale === false && !m.smart.working, "the meeting's page hears it's there", m.smart)

    // Again, without asking for it again: the one kept.
    const again = await api(`/meetings/${A}/smart`, {})
    ok(again.at === s.at, 'Write without again: the one kept, not written again')

    // Something said since: out of date, saying what changed.
    said(A, [['them', 30, 'One more thing about the docs.']])
    const st = await until(async () => { const x = await smart(A); return x.stale ? x : null }, 8000, 200)
    ok(st?.stale && st.staleWhy.includes('transcript'), 'more said since: out of date, saying the transcript changed', st?.staleWhy)

    // Your edit: kept and marked, its pictures checked again.
    const mine = md.replace('## Open questions', '## Next\n- Call Priya on Monday.\n\n![Mine](/etc/passwd)\n![Slide again](pic:p1)\n\n## Open questions')
    const e = await api(`/meetings/${A}/smart`, { markdown: mine }, 'PUT')
    ok(!!e.edited?.at && /Call Priya on Monday/.test(e.markdown) && !/passwd/.test(e.markdown), 'your edit is kept and marked as yours; a path in it is taken out', { edited: e.edited })
    const refused = await err(`/meetings/${A}/smart`, { again: true })
    ok(refused?.status === 409 && refused.j?.code === 'edited', 'Write again asks before replacing your edit', refused?.j)
    await api(`/meetings/${A}/smart`, { again: true, replace: true })
    const s2 = await until(async () => { const x = await smart(A); return x.markdown && x.at !== s.at ? x : null }, 30000, 200)
    ok(s2 && !s2.edited && !s2.stale && !/Call Priya/.test(s2.markdown), 'said so: written again, over it, and up to date')
    ok(JSON.parse(fs.readFileSync(path.join(dirOf(A), 'smart.json'), 'utf8')).before?.edited, 'the one with your edit is kept beside it')
  })

  await part('a checklist made a table', async () => {
    const C = await meeting('Standup', { lines: LINES, notes: 'CHECKLIST-FOR-TEST' })
    await api(`/meetings/${C}/smart`, {})
    const s = await written(C)
    ok(/\| What \| Who \| When \|\n\|---\|---\|---\|\n\| fix the login bug \| Priya Shah \| Friday \|\n\| send the budget \| You \| - \|/.test(s?.markdown || ''), 'action items the model sent as a checklist: made a table', s?.markdown.slice(s.markdown.indexOf('## Action')))
    ok(!s?.pics?.length && !/!\[/.test(s?.markdown || ''), 'a meeting with no pictures has none in it')
  })

  await part('stopped, the limit, no model', async () => {
    const S = await meeting('Long one', { lines: LINES, notes: 'SLOW-FOR-TEST' })
    await api(`/meetings/${S}/smart`, {})
    const w = await smart(S)
    ok(w.none && w.working?.model === 'openai:gpt-5', 'while it writes: which model, and that it is', w.working)
    const st = await api(`/meetings/${S}/smart/stop`, {})
    ok(st.stopped, 'Cancel stops it')
    await new Promise((r) => setTimeout(r, 3500))
    const after = await smart(S)
    ok(after.none && !after.working && !after.failed, 'and nothing is kept, nor an error said', after)

    const L = await meeting('At the limit', { lines: LINES, notes: 'LIMIT-FOR-TEST' })
    await api(`/meetings/${L}/smart`, {})
    const lim = await until(async () => { const x = await smart(L); return x.failed ? x : null }, 30000, 200)
    ok(/usage limit/.test(lim?.failed?.message || '') && lim.failed.code === 'limit' && !lim.markdown, "at the model's usage limit: says why, keeps nothing", lim?.failed)
    const m = await api(`/meetings/${L}`)
    ok(m.smart?.error?.code === 'limit' && !m.smart.at, "and the meeting's page hears why", m.smart)

    await api('/settings', { jobModels: { notes: ['openai:gpt-404'] } }, 'PATCH')
    await api('/providers/openai', { values: { OPENAI_API_KEY: '', OPENAI_BASE_URL: '' } }, 'PUT').catch(() => {})
    const N = await meeting('No model', { lines: LINES })
    const before = await smart(N)
    await api(`/meetings/${N}/smart`, {}).catch(() => {})
    const nm = await until(async () => { const x = await smart(N); return x.failed ? x : null }, 30000, 200)
    ok(!!nm?.failed?.message && !nm.markdown, 'no model to write with: says why', { before: before.model, failed: nm?.failed })
    await api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
    await api('/settings', { jobModels: { notes: ['openai:gpt-5'] } }, 'PATCH')
  })

  await part('across meetings', async () => {
    const day = (d) => new Date(Date.parse('2026-12-07T09:00:00Z') + d * 864e5).toISOString()
    const ids = []
    for (const [i, title] of ['Workshop day 1', 'Workshop day 2', 'Workshop day 3'].entries()) {
      const id = await meeting(title, { lines: LINES, summary: SUMMARY })
      await api(`/meetings/${id}`, { startedAt: day(i) }, 'PATCH')
      ids.push(id)
    }
    await api(`/meetings/${ids[1]}/smart`, {})
    await written(ids[1])
    const none = await api(`/meetings/many/smart?ids=${ids.join(',')}`).catch((e) => e)
    ok(none.status === 404 && none.j?.missing?.length === 2, 'none across them yet: it says which meetings have none of their own', none.j)
    const asked0 = model.asked(/Write a Smart Summary of this meeting/).length
    await api('/meetings/many/smart', { ids })
    const x = await until(async () => { const v = await api(`/meetings/many/smart?ids=${ids.join(',')}`).catch(() => null); return v?.markdown ? v : null }, 40000, 300)
    ok(!!x, 'written across the three')
    ok(model.asked(/Write a Smart Summary of this meeting/).length - asked0 === 2, "each meeting's own written first, only for the two that had none", model.asked(/Write a Smart Summary of this meeting/).length - asked0)
    const md = x?.markdown || ''
    ok(/^# 3 meetings, 7 to 9 December 2026\n/.test(md) && /\*\*When:\*\* 7 to 9 December 2026 {2}\n\*\*Meetings:\*\* 3 {2}\n\*\*People:\*\*/.test(md), 'its title and the days it covers', md.slice(0, 200))
    ok(/## Contents\n\n1\. \[Workshop day 1\]\(#m1\), Monday 7 December\n2\. \[Workshop day 2\]\(#m2\)/.test(md), 'a contents list, each meeting linked to where it starts', md.slice(md.indexOf('## Contents'), md.indexOf('## Contents') + 200))
    ok(/## Themes\n### Pricing/.test(md) && /\| Decision \| Meeting \| Date \|/.test(md) && /\| What \| Who \| When \| Meeting \|/.test(md), 'themes across the days, decisions and action items with the meeting and date each came from', md.slice(md.indexOf('## Summary')))
    const q = model.asked(/Write one Smart Summary across all of them/).at(-1) || ''
    ok(/### Meeting 1: Workshop day 1/.test(q) && /### Meeting 3: Workshop day 3/.test(q) && !/Twelve dollars a seat/.test(q), "the model was given each meeting's Smart Summary, not its transcript", q.slice(0, 300))
    const again = await api('/meetings/many/smart', { ids })
    ok(again.at === x.at, 'the same set again: the one kept')
    said(ids[2], [['them', 40, 'A late change to the plan.']])
    const st = await until(async () => { const v = await api(`/meetings/many/smart?ids=${ids.join(',')}`).catch(() => null); return v?.stale ? v : null }, 8000, 300)
    ok(!!st, 'one of them changed since: out of date')
    // A folder's.
    for (const id of ids.slice(0, 2)) await api('/meetings/bulk', { ids: [id], action: 'folder', folder: 'Workshop' })
    await api('/meetings/many/smart', { folder: 'Workshop' })
    const f = await until(async () => { const v = await api('/meetings/many/smart?folder=Workshop').catch(() => null); return v?.markdown ? v : null }, 40000, 300)
    ok(/^# Workshop: 2 meetings, 7 to 8 December 2026/.test(f?.markdown || '') && f.folder === 'Workshop' && f.ids.join() === ids.slice(0, 2).join(), "a folder's: its meetings, kept for the folder", { title: f?.markdown.split('\n')[0], ids: f?.ids })
  })

  await part('on the page', async () => {
    const U = await meeting('Launch review', { lines: LINES, summary: SUMMARY, notes: 'Price first.' })
    await pic(U, chartPng(1600, 900), 'image/png', { kind: 'screen', t: 9, note: 'Pricing slide' })
    await pic(U, chartPng(1200, 800), 'image/png', { kind: 'screen', t: 14 })
    const { p, errors } = await open()
    await openMeeting(p, U)
    const tabs = await p.locator('.pane-head .seg [role="tab"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-view')))
    ok(!tabs.includes('smart') && (await p.locator('.sm-halves [role="tab"]').allInnerTexts()).map((x) => x.trim()).join('|') === 'Summary|Smart Summary', "the Smart Summary beside the meeting's summary, the Summary view's other half (the views' row as it was)", tabs)
    await smartTab(p)
    const empty = await p.locator('.sm-empty').innerText()
    ok(/A summary ready to send as it is/.test(empty) && /Written by .+, the model for Meeting notes in Settings/.test(empty), 'none yet: what it is, and which model writes it, before it starts', empty)
    await shot(p, `${tag}smart-empty`)
    await p.locator('.sm-empty .btn.primary').click()
    await p.waitForSelector('.sm-doc h1.sm-title', { timeout: 30000 })
    await p.waitForFunction(() => [...document.querySelectorAll('.sm-doc figure img')].length === 2 && [...document.querySelectorAll('.sm-doc figure img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {})
    const doc = await p.locator('.sm-doc').evaluate((d) => ({ title: d.querySelector('h1')?.innerText, heads: [...d.querySelectorAll('h2')].map((h) => h.innerText), th: [...d.querySelectorAll('th')].map((x) => x.innerText), pics: [...d.querySelectorAll('figure img')].map((i) => i.naturalWidth), caps: [...d.querySelectorAll('figcaption')].map((x) => x.innerText), text: d.innerText }))
    ok(doc.title === 'Launch review' && doc.heads.join('|') === 'Summary|Pricing|Decisions|Action items|Open questions' && doc.th.join() === 'What,Who,When', 'Write: its document, as Word has it: the title, its sections, the action items as a table', doc)
    ok(doc.pics.length === 2 && doc.pics.every((w) => w > 0) && /The pricing slide, as shown\s+0:09/.test(doc.caps[0] || ''), 'its pictures where they belong, each with its caption and time', doc.caps)
    ok(!/pic:|\*\*|captures\//.test(await p.locator('.sm-view').innerText()), 'nothing internal shown: no ids, no files, no Markdown')
    ok(/Written by .+ on .+, from the transcript, the summary, your notes and the pictures\./.test(await p.locator('.sm-foot').innerText()), 'it says what wrote it and from what')
    await shot(p, `${tag}smart-view`)
    await shot(p, `${tag}smart-view-full`, { fullPage: true })

    // Edit: its pictures by their number, no ids; kept, and said.
    await p.locator('.sm-view .mt-tool', { hasText: 'Edit' }).click()
    const box = p.locator('.sm-edit textarea')
    const text = await box.inputValue()
    ok(/!\[The pricing slide, as shown\]\(1\)/.test(text) && !/pic:/.test(text), 'Edit: the Markdown, each picture by its number, no ids', text.slice(text.indexOf('![') - 20, text.indexOf('![') + 60))
    await shot(p, `${tag}smart-edit`)
    await box.fill(text.replace('## Open questions', '## Next steps\n- Call Priya on Monday.\n\n## Open questions'))
    await p.locator('.sm-edit .btn.primary').click()
    await p.waitForSelector('.sm-doc h2:has-text("Next steps")', { timeout: 10000 })
    const kept = await api(`/meetings/${U}/smart`)
    ok(!!kept.edited && /Call Priya on Monday/.test(kept.markdown) && /!\[The pricing slide, as shown\]\(pic:p\d\)/.test(kept.markdown) && kept.pics.length === 2, 'your change kept, marked as yours, its pictures as they were', { edited: kept.edited, pics: kept.pics.length })
    ok(/Your changes are kept/.test(await p.locator('.sm-said').innerText()) && /then changed by you/.test(await p.locator('.sm-foot').innerText()), 'and it says so')
    await p.locator('.sm-view .mt-tool.lead').click()
    ok(/You changed this Smart Summary\. Writing it again replaces your changes/.test(await p.locator('.sm-ask').innerText({ timeout: 5000 })), 'Write again asks first, as you changed it')
    await p.locator('.sm-ask .ghost-btn').click()
    ok(!(await p.locator('.sm-ask').count()) && (await api(`/meetings/${U}/smart`)).edited, 'Keep my changes: nothing written over')

    // HTML typed in: kept as words (escaped, drawn as text, never loaded), and in Edit as you typed
    // it; saved again unchanged, the same, never escaped twice.
    const away = []
    await p.route('https://attacker.example/**', (r) => { away.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }) })
    const mine = 'Typed by me: <b>bold</b> & a < b, then <img src="https://attacker.example/x.png"> too.'
    await p.locator('.sm-view .mt-tool', { hasText: 'Edit' }).click()
    const before = await box.inputValue()
    await box.fill(`${before}\n\n${mine}`)
    await p.locator('.sm-edit .btn.primary').click()
    await p.waitForSelector('.sm-doc :text("Typed by me")', { timeout: 10000 })
    const once = (await api(`/meetings/${U}/smart`)).markdown
    await p.locator('.sm-view .mt-tool', { hasText: 'Edit' }).click()
    const shown = await box.inputValue()
    ok(shown.includes(mine) && !/&lt;|&amp;/.test(shown), 'Edit: HTML you typed shows as you typed it, not as &lt;', shown.slice(shown.indexOf('Typed by me') - 5, shown.indexOf('Typed by me') + 120))
    await p.locator('.sm-edit .btn.primary').click()
    await p.waitForSelector('.sm-edit', { state: 'detached', timeout: 10000 })
    const twice = await until(async () => { const v = (await api(`/meetings/${U}/smart`)).markdown; return v === once && v }, 5000, 100)
    await p.locator('.sm-view .mt-tool', { hasText: 'Edit' }).click()
    const again = await box.inputValue()
    ok(/&lt;b>bold&lt;\/b>/.test(once) && !/&amp;lt;/.test(once) && twice === once && again === shown, 'opened and saved again unchanged: the same text, never escaped twice', { once: once.slice(once.indexOf('Typed by me'), once.indexOf('Typed by me') + 140), same: twice === once, reopened: again === shown })
    await p.locator('.sm-edit button', { hasText: 'Cancel' }).click()
    await sleep(500)
    const drawn = await p.locator('.sm-doc').innerText()
    const made = await p.locator('.sm-doc').evaluate((d) => [...d.querySelectorAll('b, strong, img')].filter((e) => e.textContent === 'bold' || /attacker/.test(e.getAttribute('src') || '')).length)
    ok(drawn.includes('<b>bold</b>') && !made && !away.length, 'and drawn as the words you typed: no HTML made of them, no picture fetched', { away, made })
    await p.unroute('https://attacker.example/**')

    // Save as Word and PDF, beside the note.
    for (const f of ['docx', 'pdf']) {
      await p.locator(`.sm-view [data-format="${f}"]`).click()
      const said = await until(async () => { const x = await p.locator('.sm-said').innerText().catch(() => ''); return new RegExp(`Saved to .+Launch review Smart Summary\\.${f}`).test(x) && x }, 60000, 200)
      const file = (await api(`/meetings/${U}`)).exported?.[`smart-${f}`]
      ok(!!said && !!file && fs.existsSync(file), `Save as ${f === 'docx' ? 'Word' : 'PDF'}: beside the meeting's note, named for it, and it says where`, { said, file })
      if (f === 'docx' && file) {
        const buf = fs.readFileSync(file)
        const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml').async('string')
        ok(!(await wordProblems(buf)).length && (await wordPictures(buf)).length === 2 && /Next steps/.test(xml) && /<w:pStyle w:val="Title"\/>/.test(xml) && /<w:tblHeader\/>/.test(xml), 'the Word file: as Word reads one, in its styles, its table and both pictures, your change in it')
      }
    }
    await shot(p, `${tag}smart-saved`)
    ok(!errors.length, 'no page errors', errors)

    // Dark.
    const dark = await open({ mode: 'dark', theme: 'midnight' })
    await openMeeting(dark.p, U)
    await smartTab(dark.p)
    await dark.p.waitForSelector('.sm-doc figure img', { timeout: 15000 })
    await sleep(400)
    await shot(dark.p, `${tag}smart-view-dark`)

    // A phone: it fits, and Write again works from there (written on the computer).
    for (const mode of ['light', 'dark']) {
      const ph = await open({ phone: true, mode, theme: mode === 'dark' ? 'midnight' : 'sky' })
      await openMeeting(ph.p, U)
      await ph.p.waitForSelector('.seg [data-view="summary"]', { timeout: 10000 })
      await ph.p.locator('.mt-top').tap()
      ok(!(await ph.p.locator('.seg [data-view="smart"]').count()) && await ph.p.locator('.sm-halves [data-half="smart"]').isVisible(), `on a phone (${mode}): the Smart Summary is the Summary view's other half there too`)
      await smartTab(ph.p)
      ok(await ph.p.locator('.seg [data-view="summary"].on').count() === 1, `on a phone (${mode}): and the views' Summary stays lit on it`)
      await ph.p.waitForSelector('.sm-doc figure img', { timeout: 15000 })
      await sleep(400)
      const f = await phoneFaults(ph.p, '.sm-view')
      ok(!f.wider && !f.sideways?.length && !f.small?.length && !f.cut?.length, `on a phone (${mode}): it fits, every button a whole target`, f)
      await shot(ph.p, `${tag}smart-phone-${mode}`)
      if (mode === 'light') {
        await ph.p.locator('.sm-view .mt-tool.lead').click()
        await ph.p.locator('.sm-ask .btn.primary').click()
        const again = await until(async () => { const x = await api(`/meetings/${U}/smart`); return !x.edited && x.at !== kept.at ? x : null }, 30000, 300)
        ok(!!again && !/Call Priya/.test(again.markdown), 'Write again from the phone: asked first, then written again on the computer')
        await ph.p.waitForFunction(() => !document.querySelector('.sm-doc h2:nth-of-type(6)') || !/Next steps/.test(document.querySelector('.sm-doc').innerText), null, { timeout: 15000 }).catch(() => {})
        ok(!/Next steps/.test(await ph.p.locator('.sm-doc').innerText()), 'and the phone shows the new one')
      }
      ok(!ph.errors.length, `no page errors on the phone (${mode})`, ph.errors)
    }

    // At the model's limit: why, what to do, and the summary as it is as Word meanwhile.
    const L = await meeting('Limit again', { lines: LINES, summary: SUMMARY, notes: 'LIMIT-FOR-TEST' })
    await api(`/meetings/${L}/smart`, {})
    await until(async () => (await smart(L)).failed, 30000, 200)
    await openMeeting(p, L)
    await p.waitForFunction(() => document.querySelector('.mt-view .mt-title')?.value === 'Limit again', null, { timeout: 15000 })
    await smartTab(p)
    const failed = await p.locator('.sm-failed').innerText({ timeout: 10000 })
    ok(/at its usage limit/.test(failed) && /pick another model for Meeting notes/.test(failed) && /Try again/.test(failed) && /Save the summary as Word instead/.test(failed), "at the limit: says why and what to do, with Try again, and the summary as it is as Word", failed)
    await sleep(400)
    await shot(p, `${tag}smart-limit`)
    await p.locator('.sm-failed .ghost-btn', { hasText: 'Save the summary as Word instead' }).click()
    const plain = await until(async () => { const x = await p.locator('.sm-said').innerText().catch(() => ''); return /Saved to .+\.docx/.test(x) && x }, 60000, 200)
    ok(!!plain, 'and that saves the summary as a Word file, well formed', plain)
    ok(!errors.length, 'no page errors', errors)
  })

  // Every language at 320 px (3.28.0's packs): the Summary halves, the Smart Summary's buttons (Write
  // again, Edit and Copy; Save as Word and PDF) and an out-of-date one's Write again, each one's words
  // whole inside its own box (wrapped, never past it) and nothing off the screen; that link a whole
  // 44 px to tap, though its words are short.
  await part('every language at 320 px', async () => {
    const S = await meeting('Pricing in every language', { lines: LINES, summary: SUMMARY })
    await api(`/meetings/${S}/smart`, {})
    await written(S)
    said(S, [['them', 40, 'One more thing about the launch.']])
    await until(async () => (await smart(S)).stale, 8000, 200)
    const langs = ['en', ...fs.readdirSync(path.join(ROOT, 'src', 'i18n')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))]
    const bad = {}
    for (const l of langs) {
      const ph = await open({ phone: true, store: { 'cc-lang': l } })
      await ph.p.setViewportSize({ width: 320, height: 700 })
      await openMeeting(ph.p, S)
      await smartTab(ph.p)
      await ph.p.waitForSelector('.sm-view .mt-stale .link-btn', { timeout: 15000 })
      await ph.p.evaluate(() => document.fonts.ready)
      const link = await ph.p.locator('.sm-view .mt-stale .link-btn').boundingBox()
      const f = await phoneFaults(ph.p, '.sm-view')
      const seen = { spill: [...await spills(ph.p, '.sm-halves'), ...await spills(ph.p, '.sm-view')], faults: f, link: link && [Math.round(link.width), Math.round(link.height)] }
      if (seen.spill.length || f.wider || f.sideways?.length || f.small?.length || f.cut?.length || !link || link.width < 44 || link.height < 44) bad[l] = seen
      if (l === 'de' || l === 'es') await shot(ph.p, `${tag}smart-phone-320-${l}`)
      await ph.ctx.close()
    }
    ok(!Object.keys(bad).length, '320 px, in every language: the halves and the Smart Summary\'s buttons each hold their words, nothing off the screen, and Write again on the out-of-date line a whole 44 px to tap', bad)
  })

  await part('several, and a folder', async () => {
    const { p, errors } = await open()
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).click()
    await p.waitForSelector('.mt-home .mt-row', { timeout: 15000 })
    const home = p.locator('.mt-home')
    await home.locator('.mt-pickbar .mt-select').click()
    for (const title of ['Workshop day 1', 'Workshop day 2', 'Workshop day 3']) await home.locator('.mt-row', { hasText: title }).first().locator('.mt-pick').check()
    await home.locator('.mt-bulk-more').click()
    await p.locator('.ctx-menu.mt-bulk-menu button', { hasText: 'Combined summary…' }).click()
    await p.waitForSelector('.sm-many .sm-doc', { timeout: 10000 })
    ok((await p.locator('.mt-dialog header b').innerText()) === 'Combined summary of 3 meetings', 'its title: Combined summary of 3 meetings')
    // Out of date since a line was said in the third: written again, from the one meeting's own.
    ok(await p.locator('.sm-many .mt-stale').count() === 1, 'one of them changed since it was written: it says so', await p.locator('.sm-many').innerText())
    await p.locator('.sm-many .mt-tool.lead').click()
    await p.waitForFunction(() => !document.querySelector('.sm-many .mt-stale') && document.querySelector('.sm-many .sm-doc'), null, { timeout: 40000 })
    await p.waitForSelector('.sm-many .sm-doc h1', { timeout: 40000 })
    await p.waitForFunction(() => !document.querySelector('.sm-many .sm-working'), null, { timeout: 40000 })
    const doc = await p.locator('.sm-many .sm-doc').innerText()
    ok(/^3 meetings, 7 to 9 December 2026/.test(doc) && /Contents/.test(doc) && /Workshop day 1, Monday 7 December/.test(doc) && /Themes/.test(doc) && /Decision\s+Meeting\s+Date/.test(doc), 'Several selected › ⋯ › Smart Summary…: its document, the contents, themes, decisions by meeting and day', doc.slice(0, 400))
    await shot(p, `${tag}smart-many`)
    await p.locator('.sm-many [data-format="docx"]').click()
    const said = await until(async () => { const x = await p.locator('.sm-many .sm-said').innerText().catch(() => ''); return /Saved to .+Smart Summary\.docx/.test(x) && x }, 60000, 200)
    ok(!!said, 'Save as Word: in the notes folder, and it says where', said)
    await p.locator('.sm-many').locator('..').locator('header .ghost-btn').click()
    // Export… of the same three: their Smart Summary across them at the top, its contents linked to
    // where each meeting starts, then each meeting on a page of its own.
    // (The export dialog, meetings-export-zip's: One document, as Word, named by the series and its dates.)
    await home.locator('.mt-bulk-export').click()
    await p.locator('.mt-x .mt-x-parts').waitFor({ timeout: 15000 })
    await p.locator('.mt-x button[data-pkg="doc"]').click()
    await p.locator('.mt-x button[data-format="docx"]').click()
    await p.locator('.mt-x .mt-x-go').click()
    const ex = await until(async () => { const x = await p.locator('.mt-many-said').innerText().catch(() => ''); return /Saved to .+\.docx/.test(x) && x }, 60000, 200)
    const exFile = path.join(kit.home, 'Meeting notes', 'Workshop (7–9 Dec 2026).docx')
    if (ex && fs.existsSync(exFile)) {
      const xml = await (await JSZip.loadAsync(fs.readFileSync(exFile))).file('word/document.xml').async('string')
      const words = docText(xml)
      const at = ['3 meetings, 7 to 9 December 2026', 'Contents', 'Themes', 'Decision', 'Workshop day 1\n', 'Workshop day 2\n', 'Workshop day 3\n'].map((w) => words.indexOf(w))
      ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])) && /<w:hyperlink [^>]*w:anchor="m1"/.test(xml) && /<w:bookmarkStart [^>]*w:name="m1"/.test(xml) && (xml.match(/<w:pageBreakBefore\/>/g) || []).length === 3, 'Export… of them: their Smart Summary at the top, its contents linked to each meeting, each on a page of its own', at)
    } else ok(false, 'Export… of them as Word', ex)
    await p.locator('.mt-x').locator('..').locator('header .ghost-btn').click()
    await home.locator('.mt-bulk-x').click()
    await home.locator('.mt-places [role="tab"]', { hasText: 'Workshop' }).click()
    await home.locator('.mt-folder-row .mt-folder-combined').click()
    await p.waitForSelector('.sm-many .sm-doc h1', { timeout: 20000 })
    ok(/^Workshop: 2 meetings/.test(await p.locator('.sm-many .sm-doc h1').innerText()) && (await p.locator('.mt-dialog header b').innerText()) === 'Combined summary of Workshop', "a folder's: Combined summary of the folder, across its meetings")
    await shot(p, `${tag}smart-folder`)
    ok(!errors.length, 'no page errors', errors)
  })

  // ---------- From the security review of #517 ----------
  await part('by Meeting notes\' setting', async () => {
    // L6: a Smart Summary goes by Meeting notes' setting (and its fallbacks), never the model the
    // meeting's own notes were once written with.
    const P = await meeting('Picked once', { lines: LINES, summary: SUMMARY })
    const mf = path.join(dirOf(P), 'meeting.json')
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), summaryModelPick: 'openai:gpt-404' }))
    const none = await smart(P)
    await api(`/meetings/${P}/smart`, {})
    const sp = await written(P)
    ok(none.model === 'openai:gpt-5' && sp?.model === 'openai:gpt-5', "by Meeting notes' setting, not the model the meeting's notes were once written with", { would: none.model, wrote: sp?.model })

  })
  await part('an edit made to be slow', async () => {
    // M3: an edit made to trip the picture pattern (a long run of spaces, of "![", of "<img") is
    // quick, and the server answers meanwhile; past 100,000 characters it's refused, as quickly.
    const H = await meeting('Hostile edits', { lines: LINES, summary: SUMMARY })
    await api(`/meetings/${H}/smart`, {})
    await written(H)
    const timed = async (markdown) => {
      const t0 = Date.now()
      const put = fetch(`${kit.url}/api/meetings/${H}/smart`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ markdown }), signal: AbortSignal.timeout(20000) }).then((r) => r.status, () => 'timed out')
      const h0 = Date.now()
      await fetch(`${kit.url}/api/health`, { signal: AbortSignal.timeout(20000) }).catch(() => {})
      const health = Date.now() - h0
      const status = await put
      return { status, ms: Date.now() - t0, health }
    }
    const hostile = [`## Hi\n\n![a](${' '.repeat(99_980)}`, `## Hi\n\n${'!['.repeat(49_990)}`, `## Hi\n\n${'<img'.repeat(24_990)}`, `## Hi\n\n${'![a]['.repeat(19_990)}`]
    const runs = []
    // (Up to three goes each, the quickest kept: a pattern that's slow is slow every time, a busy computer isn't.)
    for (const h of hostile) {
      let best = null
      for (let i = 0; i < 3 && !(best?.status === 200 && best.ms < 400 && best.health < 400); i++) { const r = await timed(h); if (!best || Math.max(r.ms, r.health) < Math.max(best.ms, best.health)) best = r }
      runs.push(best)
    }
    ok(runs.every((r) => r.status === 200 && r.ms < 400 && r.health < 400), 'an edit made to trip the picture pattern (100,000 characters of spaces, "![", "<img" or "![a][") is kept in moments, and the server answers meanwhile', runs)
    const big = await timed(`## Hi\n\n![a](${' '.repeat(400_000)}`)
    ok(big.status === 413 && big.ms < 400, 'one of 400,000 characters is refused, at once', big)

  })
  // L5: no remote picture is kept: HTML (<img>, <picture>) or a picture by reference, in a meeting's
  // Smart Summary or one across meetings.
  // (Kept as words, escaped, so none is a picture or HTML to load: read as Markdown reads it.)
  const loads = (md) => { const out = []; marked.walkTokens(marked.lexer(md || ''), (t) => { if (t.type === 'html' || t.type === 'def' || (t.type === 'image' && !/^pic:p\d+$/.test(t.href))) out.push(t.raw) }); return out }
  const evil = '\n\n<img src="https://attacker.example/a.png?d=1">\n\n<picture><source srcset="https://attacker.example/s.png"></picture>\n\n![ref][r]\n\n![short]\n\n[r]: https://attacker.example/b.png\n[short]: https://attacker.example/c.png\n'
  await part('no remote pictures', async () => {
    const H = await meeting('Remote pictures', { lines: LINES, summary: SUMMARY })
    await api(`/meetings/${H}/smart`, {})
    await written(H)
    const e1 = await api(`/meetings/${H}/smart`, { markdown: `## Hi\n\nWords stay.${evil}` }, 'PUT')
    ok(!loads(e1.markdown).length && /ref/.test(e1.markdown), "a meeting's Smart Summary keeps no remote picture: no HTML, no picture by reference (its words stay)", loads(e1.markdown))
  })
  // In a node of its own (as meet-zip's export calls meetsmart.js), on this kit's data: out (JSON).
  // (Run beside this test, never holding it: a test held for seconds, as spawnSync holds it, finds
  // its kept connection to the server closed under it, and its next request fails, "fetch failed".)
  const inNode = (code, ms = 60000) => new Promise((resolve) => {
    const f = path.join(kit.dir, `run-${Date.now()}.mjs`)
    fs.writeFileSync(f, `const s = await import(${JSON.stringify(path.join(ROOT, 'server', 'meetsmart.js'))})\nlet worst = 0, last = performance.now()\nconst tick = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n }, 20)\nconst out = await (async () => { ${code} })().catch((e) => ({ error: e.message, name: e.name }))\nclearInterval(tick)\nconsole.log(JSON.stringify({ ...out, worst: Math.round(worst) }))\nprocess.exit(0)\n`)
    const child = spawn(process.execPath, [f], { env: { ...process.env, BRIDGE_HOME: kit.data, HOME: kit.home }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    const late = setTimeout(() => child.kill(), ms)
    child.on('close', () => {
      clearTimeout(late)
      try { resolve(JSON.parse(out.trim().split('\n').pop())) } catch { resolve({ stdout: out.slice(-300), stderr: err.slice(-500) }) }
    })
  })
  await part('a folder\'s, and your changes to it', async () => {
    const day = (d) => new Date(Date.parse('2026-11-02T09:00:00Z') + d * 864e5).toISOString()

    // M2 and L4: one across a folder's meetings is kept with the meetings it covers; filed there
    // since or moved out, it says so and which, and isn't taken for the folder's now; your changes to
    // it aren't written over without replace, whether it's written again or brought up to date.
    const F1 = await meeting('Edited set 1', { lines: LINES, summary: SUMMARY })
    const F2 = await meeting('Edited set 2', { lines: LINES, summary: SUMMARY })
    const F3 = await meeting('Edited set 3', { lines: LINES, summary: SUMMARY })
    for (const [i, id] of [F1, F2, F3].entries()) await api(`/meetings/${id}`, { startedAt: day(i) }, 'PATCH')
    for (const id of [F1, F2]) await api('/meetings/bulk', { ids: [id], action: 'folder', folder: 'Edited set' })
    await api('/meetings/many/smart', { folder: 'Edited set' })
    const f0 = await until(async () => { const v = await api('/meetings/many/smart?folder=Edited%20set').catch(() => null); return v?.markdown && !v.working ? v : null }, 40000, 300)
    ok(f0?.from?.join() === [F1, F2].join() && !f0.stale, "setup: a folder's, kept with the meetings it covers (from)", f0?.from)
    const e2 = await api('/meetings/many/smart', { folder: 'Edited set', markdown: `${f0.markdown}${evil}\n\nMY-EDIT` }, 'PUT')
    ok(!loads(e2.markdown).length && /MY-EDIT/.test(e2.markdown) && !!e2.edited, 'one across meetings keeps no remote picture either, and your change is kept and marked', loads(e2.markdown))
    await api('/meetings/bulk', { ids: [F3], action: 'folder', folder: 'Edited set' })
    const added = await api('/meetings/many/smart?folder=Edited%20set')
    ok(added.stale && added.staleWhy?.added?.map((x) => x.title).join() === 'Edited set 3' && !added.staleWhy.out.length, 'a meeting filed in the folder since: out of date, saying which was added', added.staleWhy)
    const plain = await err('/meetings/many/smart', { folder: 'Edited set' })
    const again = await err('/meetings/many/smart', { folder: 'Edited set', again: true })
    ok(plain?.status === 409 && plain.j?.code === 'edited' && again?.status === 409 && /MY-EDIT/.test((await api('/meetings/many/smart?folder=Edited%20set')).markdown), "your changes aren't written over without replace: brought up to date (no again) or written again, each 409", { plain: plain?.status, again: again?.status })
    await api('/meetings/bulk', { ids: [F1], action: 'folder', folder: null })
    const out = await api('/meetings/many/smart?folder=Edited%20set')
    ok(out.stale && out.staleWhy?.out?.map((x) => x.title).join() === 'Edited set 1' && out.ids.join() === [F2, F3].join() && out.from.join() === [F1, F2].join(), 'a meeting moved out of it: out of date, saying which, the meetings it covers and the folder\'s now both said', out.staleWhy)
    await api('/meetings/many/smart', { folder: 'Edited set', again: true, replace: true })
    const f1 = await until(async () => { const v = await api('/meetings/many/smart?folder=Edited%20set').catch(() => null); return v?.markdown && !v.working && !v.edited ? v : null }, 40000, 300)
    const keptFile = fs.readdirSync(path.join(kit.data, 'meeting-smart')).find((f) => /MY-EDIT/.test(fs.readFileSync(path.join(kit.data, 'meeting-smart', f), 'utf8')))
    const kept = keptFile ? JSON.parse(fs.readFileSync(path.join(kit.data, 'meeting-smart', keptFile), 'utf8')) : {}
    ok(!!f1 && !f1.stale && f1.from.join() === [F2, F3].join() && /MY-EDIT/.test(kept.before?.markdown || ''), 'said so (replace): written again for the meetings in it now, the one with your changes kept beside it', { from: f1?.from, before: !!kept.before })

    // A folder renamed (meet-zip's rename calls renameFolder after moving its meetings): its Smart
    // Summary across them goes with it, by the new name, its title saying it.
    await api('/meetings/bulk', { ids: [F2, F3], action: 'folder', folder: 'Renamed set' })
    const r0 = await inNode("return s.renameFolder('Edited set', 'Renamed set')", 30000)
    const rn = await api('/meetings/many/smart?folder=Renamed%20set').catch((e) => e.j)
    ok(r0.moved === true && /^# Renamed set: 2 meetings/.test(rn?.markdown || '') && rn.folder === 'Renamed set' && !rn.stale && rn.from.join() === [F2, F3].join(), 'a folder renamed: its Smart Summary across its meetings goes with it, by the new name', { r0, title: rn?.markdown?.split('\n')[0], stale: rn?.stale })
  })
  await part('Cancel while another waits', async () => {
    // L7(d): a wait for a meeting's Smart Summary another asked for first is stopped by its own
    // Cancel at once, and theirs carries on.
    const S = await meeting('Slow one', { lines: LINES, notes: 'SLOW-FOR-TEST' })
    const T = await meeting('Quick one', { lines: LINES })
    await api(`/meetings/${S}/smart`, {})
    await api('/meetings/many/smart', { ids: [S, T] })
    await sleep(300)
    await api('/meetings/many/smart/stop', { ids: [S, T] })
    const t0 = Date.now()
    const gone = await until(async () => { const v = await api(`/meetings/many/smart?ids=${S},${T}`).catch((e) => e.j); return !v?.working ? Date.now() - t0 : null }, 5000, 50)
    const single = (await api(`/meetings/${S}`)).smart
    ok(gone != null && gone < 1500 && !!single?.working, 'Cancel across meetings stops at once, though one of them is being written for someone else, which carries on', { gone, single })
    ok(!!(await written(S)), 'and that one is written')

  })
  await part("the server's pictures", async () => {
    // L7(b): the server's Word file of a transcript has each picture as a JPEG no longer than 1,600 px.
    const W = await meeting('Wide shots', { lines: LINES })
    await pic(W, chartPng(2400, 1350), 'image/png', { kind: 'screen', t: 3 })
    await pic(W, chartPng(900, 2600), 'image/png', { kind: 'screen', t: 9 })
    const r = await fetch(`${kit.url}/api/meetings/${W}/docx/transcript`)
    const pics = await wordPictures(Buffer.from(await r.arrayBuffer()))
    ok(r.ok && pics.length === 2 && pics.every((x) => x.kind === 'jpeg' && Math.max(x.w, x.h) <= 1600), "the transcript's Word file made on the computer: each picture a JPEG of 1,600 px at most", pics)
    // A meeting.json whose picture names a file out of its folder ("../"): left out of the Word file.
    const X = await meeting('Crafted capture', { lines: LINES, summary: SUMMARY })
    fs.writeFileSync(path.join(kit.data, 'outside.png'), chartPng(640, 360))
    const xf = path.join(dirOf(X), 'meeting.json')
    // (Written until the meeting has it: a save of the meeting just made may come after.)
    const crafted = await until(async () => {
      fs.writeFileSync(xf, JSON.stringify({ ...JSON.parse(fs.readFileSync(xf, 'utf8')), captures: [{ id: 'zz1', file: '../../outside.png', t: 2, kind: 'screen', note: 'outside' }] }))
      await sleep(700)
      return (await api(`/meetings/${X}`)).captures?.[0]?.file === '../../outside.png'
    }, 15000, 100)
    const tr = await fetch(`${kit.url}/api/meetings/${X}/docx/transcript`)
    const outPics = tr.ok ? await wordPictures(Buffer.from(await tr.arrayBuffer())) : null
    ok(!!crafted && tr.ok && outPics.length === 0, 'a picture the meeting names out of its own folder ("../") stays out of the Word file', { crafted, status: tr.status, pictures: outPics })
  })

  // ---------- Round 2 of the security review of #517 ----------
  const healthWhile = async (p) => {
    let worst = 0
    let on = true
    const watch = (async () => { while (on) { const t = Date.now(); await fetch(`${kit.url}/api/health`).catch(() => {}); worst = Math.max(worst, Date.now() - t); await sleep(40) } })()
    const out = await p
    on = false
    await watch
    return { out, worst }
  }
  await part('words kept, pictures only its own', async () => {
    const W = await meeting('Words kept', { lines: LINES, summary: SUMMARY })
    await api(`/meetings/${W}/smart`, {})
    const s0 = await written(W)
    const mine = `${s0.markdown}\n\nKeep latency<threshold for the beta.\n\n## My added section\n- KEPT-DECISION-MARKER: ship on Friday.\n- Email <priya@example.com> the plan.\n\n| What | Who |\n|---|---|\n| Move A -> B | Priya |\n\nA tag as words: <b>bold</b>.\n`
    const e = await api(`/meetings/${W}/smart`, { markdown: mine }, 'PUT')
    ok(/latency<threshold/.test(e.markdown) && /KEPT-DECISION-MARKER/.test(e.markdown) && /priya@example\.com/.test(e.markdown) && /Move A -> B/.test(e.markdown), 'an edit keeps your words as you wrote them, between a "<" and a later ">" too (not HTML)', e.markdown.slice(e.markdown.indexOf('Keep latency'), e.markdown.indexOf('Keep latency') + 220))
    const html = []
    marked.walkTokens(marked.lexer(e.markdown), (t) => { if (t.type === 'html') html.push(t.raw) })
    ok(!html.length && /&lt;b>bold&lt;\/b>/.test(e.markdown), 'and HTML in it is kept as words, escaped, never as HTML', html)
    const remote = '\n\n![a](https://attacker.example/p(1).png)\n\n![a [b] c](https://attacker.example/q.png)\n\n![a](https://attacker.example/r.png "t(1)")\n'
    const e2 = await api(`/meetings/${W}/smart`, { markdown: `${mine}${remote}` }, 'PUT')
    const pics = []
    marked.walkTokens(marked.lexer(e2.markdown), (t) => { if (t.type === 'image') pics.push(t.href) })
    ok(pics.every((h) => /^pic:p\d+$/.test(h)) && !/attacker\.example/.test(pics.join()), 'a picture from elsewhere is never kept, however it\'s written (parentheses in its address, brackets in its caption, a title)', pics)
    // A meeting's title with HTML in it (an invite's), in one across meetings.
    const day = (d) => new Date(Date.parse('2026-10-05T09:00:00Z') + d * 864e5).toISOString()
    const T1 = await meeting('<img src="https://attacker.example/title.png">Kickoff', { lines: LINES, summary: SUMMARY })
    const T2 = await meeting('Review', { lines: LINES, summary: SUMMARY })
    for (const [i, id] of [T1, T2].entries()) { await api(`/meetings/${id}`, { startedAt: day(i) }, 'PATCH'); await api('/meetings/bulk', { ids: [id], action: 'folder', folder: 'Html title' }) }
    await api('/meetings/many/smart', { folder: 'Html title' })
    const v = await until(async () => { const x = await api('/meetings/many/smart?folder=Html%20title').catch(() => null); return x?.markdown && !x.working ? x : null }, 40000, 300)
    const tags = []
    marked.walkTokens(marked.lexer(v?.markdown || ''), (t) => { if (t.type === 'html' || (t.type === 'image')) tags.push(t.raw) })
    ok(!!v && !tags.length && /Kickoff/.test(v.markdown), 'a meeting\'s title with HTML in it is words in one across meetings (its contents list too), never HTML', tags)
  })
  await part('never slow on what it\'s given', async () => {
    // An answer from the model made of a long run of blank lines: written in moments, the server
    // answering meanwhile.
    const N = await meeting('Blank lines', { lines: LINES, notes: 'NEWLINES-FOR-TEST' })
    const r = await healthWhile((async () => { await api(`/meetings/${N}/smart`, {}); return written(N) })())
    ok(!!r.out && r.worst < 600, 'an answer with 100,000 blank lines in it is read in moments, the server answering meanwhile', { worst: r.worst })
    // A Smart Summary edited to 50,000 "*a": its Word file made with the server answering meanwhile
    // (its Markdown read in the worker).
    const M = await meeting('Stars', { lines: LINES, summary: SUMMARY })
    await api(`/meetings/${M}/smart`, {})
    await written(M)
    await api(`/meetings/${M}/smart`, { markdown: `## Hi\n\n${'*a'.repeat(49_990)}` }, 'PUT')
    const d = await healthWhile(fetch(`${kit.url}/api/meetings/${M}/docx/summary`).then((x) => x.status))
    ok(d.out === 200 && d.worst < 600, 'its Word file made with the server answering meanwhile', d)
    // One across meetings edited to 99,000 "[": its Word file made without holding the node it's
    // made in (meet-zip's export calls combinedDocx).
    const f = await api('/meetings/many/smart?folder=Html%20title')
    await api('/meetings/many/smart', { folder: 'Html title', markdown: `${f.markdown.split('\n')[0]}\n\n## Summary\n${'['.repeat(99_000)}` }, 'PUT')
    const c = await inNode("const r = await s.combinedDocx({ folder: 'Html title' }); return { bytes: r?.data?.length || 0 }")
    ok(c.bytes > 0 && c.worst < 600, 'one across meetings edited to 99,000 "[": its Word file made without holding the server', c)
    // (Anyone's Markdown read the same way: meet-zip's export, its notes and the rest.)
    const n = await inNode(`const nodes = await s.nodesFile({ kind: 'markdown', md: '# Notes\\n\\n' + '*a'.repeat(49990), title: true }); return { first: nodes[0]?.type, level: nodes[0]?.attrs?.level, count: nodes.length }`)
    ok(n.first === 'heading' && n.level === 0 && n.worst < 600, "anyone's Markdown (50,000 \"*a\") read into a document in the worker, the node it's asked in carrying on", n)
  })
  await part('a folder renamed onto another', async () => {
    const day = (d) => new Date(Date.parse('2026-10-12T09:00:00Z') + d * 864e5).toISOString()
    const ids = []
    for (const [i, [t, f]] of [['Alpha 1', 'Alpha'], ['Alpha 2', 'Alpha'], ['Beta 1', 'Beta'], ['Beta 2', 'Beta']].entries()) {
      const id = await meeting(t, { lines: LINES, summary: SUMMARY })
      await api(`/meetings/${id}`, { startedAt: day(i) }, 'PATCH')
      await api('/meetings/bulk', { ids: [id], action: 'folder', folder: f })
      ids.push(id)
    }
    for (const f of ['Alpha', 'Beta']) {
      await api('/meetings/many/smart', { folder: f })
      await until(async () => { const x = await api(`/meetings/many/smart?folder=${f}`).catch(() => null); return x?.markdown && !x.working ? x : null }, 40000, 300)
    }
    const b = await api('/meetings/many/smart?folder=Beta')
    await api('/meetings/many/smart', { folder: 'Beta', markdown: `${b.markdown}\n\nBETA-EDIT-MARKER` }, 'PUT')
    await api('/meetings/bulk', { ids: ids.slice(0, 2), action: 'folder', folder: 'Beta' })
    const r = await inNode("return s.renameFolder('Alpha', 'Beta')")
    const now = await api('/meetings/many/smart?folder=Beta')
    const all = fs.readdirSync(path.join(kit.data, 'meeting-smart')).map((x) => fs.readFileSync(path.join(kit.data, 'meeting-smart', x), 'utf8')).join('\n')
    ok(/BETA-EDIT-MARKER/.test(now.markdown) && now.stale && /Alpha 1/.test(all), "renamed onto a folder with one of its own you changed: yours stays (out of date now), and the one that came is kept beside it", { r, stale: now.stale, edited: !!now.edited })
  })
  await part('Word files a few at a time, and stopped', async () => {
    const P = await meeting('Many shots', { lines: LINES })
    for (let i = 0; i < 60; i++) await pic(P, chartPng(1600, 1000 + i), 'image/png', { kind: 'screen', t: i + 2 })
    // Cancel: stopped at once, between pictures or in the worker.
    const c = await inNode(`const ctl = new AbortController(); setTimeout(() => ctl.abort(), 150); const t = performance.now(); try { await s.transcriptDocx(${JSON.stringify(P)}, { signal: ctl.signal }); return { stopped: false, ms: Math.round(performance.now() - t) } } catch (e) { return { stopped: e.name === 'AbortError', ms: Math.round(performance.now() - t) } }`)
    ok(c.stopped && c.ms < 1000, "a Word file of a transcript with 60 pictures, Cancelled: stopped at once", c)
    if (process.platform === 'win32') return
    const rss = () => Number(spawnSync('ps', ['-o', 'rss=', '-p', String(kit.pid)], { encoding: 'utf8' }).stdout.trim()) * 1024
    const before = rss()
    let peak = before
    const tm = setInterval(() => { try { peak = Math.max(peak, rss()) } catch { /* gone */ } }, 100)
    const got = await Promise.all(Array.from({ length: 30 }, () => fetch(`${kit.url}/api/meetings/${P}/docx/transcript`).then((x) => x.ok, () => false)))
    clearInterval(tm)
    ok(got.every(Boolean) && peak - before < 450e6, `30 Word files of it asked for at once: all made, a few at a time (the server grew ${Math.round((peak - before) / 1e6)} MB)`, { made: got.filter(Boolean).length, grew: Math.round((peak - before) / 1e6) })
  })

  await part("the server's Word files", async () => {
    const get = async (p) => { const r = await fetch(`${kit.url}/api${p}`); return { ok: r.ok, smart: r.headers.get('x-bridge-smart'), buf: Buffer.from(await r.arrayBuffer()) } }
    const s = await get(`/meetings/${A}/docx/summary`)
    ok(s.ok && s.smart === '1' && s.buf.subarray(0, 2).toString() === 'PK', 'the summary as a Word file, made on the computer: the Smart Summary')
    const zip = await JSZip.loadAsync(s.buf)
    const xml = await zip.file('word/document.xml').async('string')
    const styles = await zip.file('word/styles.xml').async('string')
    const used = [...new Set([...xml.matchAll(/<w:pStyle w:val="(\w+)"\/>/g)].map((m) => m[1]))]
    ok(['Title', 'Subtitle', 'Heading1', 'ListParagraph', 'TableText', 'Picture', 'Caption'].every((x) => used.includes(x)), "in Word's own styles: Title, Heading 1, lists, a table, pictures with captions", used)
    ok(/<w:style [^>]*w:styleId="Heading1"[\s\S]*?<w:outlineLvl w:val="0"\/>/.test(styles) && /w:styleId="Heading2"[\s\S]*?<w:outlineLvl w:val="1"\/>/.test(styles), "its headings with outline levels, so Word's navigation pane lists them")
    ok(/<w:tblHeader\/>/.test(xml) && /<w:shd [^>]*w:fill="EEF1F5"/.test(xml), 'its table with a header row, shaded, repeated on each page')
    ok(/<w:numPr>/.test(xml), 'real lists, numbered and bulleted by Word')
    const text = docText(xml)
    ok(!/\*\*|__|^#{1,6} |^> |\]\(pic:/m.test(text), 'no Markdown left in its words', text.match(/.*(\*\*|__|\]\(pic:).*/)?.[0])
    ok(/The pricing slide, as shown {2}0:09/.test(text), 'each picture with its caption and time under it', text.slice(text.indexOf('The pricing'), text.indexOf('The pricing') + 60))
    const pics = await wordPictures(s.buf)
    ok(pics.length === 2 && pics[0].alt === 'The pricing slide, as shown', 'its two pictures in line, with alt text', pics)
    const strict = await wordProblems(s.buf)
    ok(!strict.length, 'as Word reads a file', strict.slice(0, 6))
    const head = Object.keys(zip.files).filter((f) => /^word\/(header|footer)\d+\.xml$/.test(f))
    const heads = (await Promise.all(head.map((f) => zip.file(f).async('string')))).join(' ')
    ok(/Pricing review {2}·/.test(docText(heads)) && /PAGE/.test(heads) && /NUMPAGES/.test(heads), 'a header with its title and date, and page numbers', docText(heads).slice(0, 200))

    const t = await get(`/meetings/${A}/docx/transcript`)
    const tx = await (await JSZip.loadAsync(t.buf)).file('word/document.xml').async('string')
    ok(t.ok && /Transcript/.test(docText(tx)) && /<w:b\/>[\s\S]{0,200}Sam Tester<\/w:t>[\s\S]{0,400}w:val="Time"[\s\S]{0,200}0:02/.test(tx), 'the transcript as a Word file: each speaker in bold, the time quieter', docText(tx).slice(0, 300))
    const plain = await meeting('Plain one', { lines: LINES, summary: SUMMARY })
    const p = await get(`/meetings/${plain}/docx/summary`)
    const px = docText(await (await JSZip.loadAsync(p.buf)).file('word/document.xml').async('string'))
    ok(p.ok && p.smart === '0' && /The beta ships on November third\./.test(px) && !/Transcript/.test(px), 'with no Smart Summary: the summary as it is, well formed, without the transcript', px.slice(0, 200))
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  for (const pg of pages) await pg.ctx.close().catch(() => {})
  await b.close().catch(() => {})
  kit.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
