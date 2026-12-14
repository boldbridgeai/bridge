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
//   The server's Word files (summary and transcript, for a zip): Word's own structure (Title, Heading
//   1 to 3 with outline levels, real lists, a table with a header row, pictures in line with captions
//   and alt text, a transcript's speaker in bold, a header and page numbers) and no Markdown left in
//   their words; with no Smart Summary, the summary as it is.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { startKit, startModel, checks, until, browser, page, shot, listening, phoneFaults, noServiceWorker, sleep } from '../lib/harness.mjs'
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
// The Smart Summary view: a view of its own, or on a phone the Summary view's other half.
const smartTab = async (p) => {
  await p.waitForSelector('.seg [data-view="summary"]', { timeout: 10000 })
  if (await p.locator('.seg [data-view="smart"]').count()) { await p.locator('.seg [data-view="smart"]').click(); await p.waitForSelector('.seg [data-view="smart"].on', { timeout: 10000 }) }
  else { await p.locator('.sm-halves [data-half="smart"]').click(); await p.waitForSelector('.sm-halves [data-half="smart"].on', { timeout: 10000 }) }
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
    ok(/^Workshop: 2 meetings/.test(await p.locator('.sm-many .sm-doc h1').innerText()), "a folder's: its Combined summary (the folder's row), across its meetings")
    await shot(p, `${tag}smart-folder`)
    ok(!errors.length, 'no page errors', errors)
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
