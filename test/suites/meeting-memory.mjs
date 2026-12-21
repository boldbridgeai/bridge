// Meetings write decisions into project memory (server/projmemory.js fromMeeting, BR-297), with the
// stand-in model writing each meeting's notes (its decisions and action items from a line of the
// notes, stand-ins/model.mjs), in the browser named by BRIDGE_TEST_BROWSER.
//
// A meeting tagged Atlas (a project in meeting memory with no folder) whose summary has three
// decisions and two action items with who and when (and one without a date): five proposals to
// Atlas, each citing the minute of the transcript line that says most of it (1:05, 2:10, 1:02:05)
// with that line quoted, owners and dates taken from the bullets (an open item good until 14 days
// after), nothing kept; a decision naming you as always doing something refused (no fact about you,
// never a rule). Atlas is made once for two meetings. Two project tags propose to both; no project
// tag proposes nothing and says nothing; written again, no second copy; a dropped decision not
// proposed again; a tag taken off takes its waiting proposals; no transcript cites the meeting
// alone and says so. A tag finds its project by the memory term (and another way it's written),
// a project folder's name, and its git remote's name.
//
// In the app (light at 1440, dark on a 390 px phone): the meeting's line under the summary, "3
// decisions and 2 owners proposed to Atlas's memory · Look over", and opened at a cited minute, its
// transcript shows with that line marked.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, browser, page, shot, listening, noServiceWorker, rawFetch } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-memory')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const term = (o) => ({ id: Math.random().toString(16).slice(2, 10), heard: [], also: [], note: '', source: 'you', seen: 1, meetings: [], updatedAt: new Date().toISOString(), ...o })
const model = await startModel('meeting-memory')
const kit = await startKit('meeting-memory', {
  env: ({ data }) => {
    fs.mkdirSync(path.join(data, 'meetings'), { recursive: true })
    fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: [
      term({ term: 'Atlas', kind: 'project', also: ['Atlas app'] }), term({ term: 'Borealis', kind: 'project' }),
      term({ term: 'payments-api', kind: 'project' }), term({ term: 'Ledger', kind: 'project' }),
    ] }))
    return {}
  },
})
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([t0, text]) => JSON.stringify({ src: 'them', t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
const asPage = async (p, body, method) => {
  const c = kit.cookie
  const r = await rawFetch(`${kit.url}/api${p}`, { method: method || (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', cookie: `${c.name}=${c.value}` }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`)
  return j
}
// Its notes written (after: a summary before it), and what they proposed to memory with them.
const summarized = (id, after = '') => until(async () => { const x = await kit.api(`/meetings/${id}`); return x.status === 'done' && x.summary && !x.summarizing && x.summarizedAt > after && (x.memory === null || (x.memory && x.memory.at >= x.summarizedAt)) ? x : null }, 40000)
// A meeting recorded and ended, its notes written by the stand-in with these decisions and items.
async function meet(title, { decisions = [], items = [], lines = [], tags = [] } = {}) {
  const m = await kit.api('/meetings', { title, call: false })
  if (lines.length) said(m.id, lines); else said(m.id, [[1, 'Hello everyone.']])
  await kit.api(`/meetings/${m.id}/notes`, { text: `DECISIONS-FOR-TEST: ${JSON.stringify(decisions)}\nITEMS-FOR-TEST: ${JSON.stringify(items)}\n` }, 'PUT')
  if (tags.length) await kit.api(`/meetings/${m.id}`, { tags: { add: tags } }, 'PATCH')
  await kit.api(`/meetings/${m.id}/stop`, {})
  return summarized(m.id)
}
const projectsNow = async () => (await kit.api('/memory/projects')).projects
const waiting = async (name) => { const p = (await projectsNow()).find((x) => x.name === name); if (!p) return []; const r = await kit.api('/memory/review'); return r.scopes.find((s) => s.scope === `p.${p.id}`)?.groups.flatMap((g) => g.items) || [] }

let A = null
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', cleanup: false, nameSpeakers: false, callVoices: false, roomVoices: false, learnVoice: false, autoSave: false, folder: path.join(kit.home, 'Meeting notes') } }, 'PATCH')

  await part('a meeting tagged Atlas', async () => {
    A = await meet('Weekly sync', {
      tags: ['Atlas'],
      decisions: ['Dana: Ship the export in January (Jan 9)', 'Pricing stays at twelve dollars a seat for the beta', 'Move the design review to Thursdays', 'Tester always reviews the deploys'],
      items: ['Priya: fix the login bug (Friday)', 'Sam: write the launch post (next week)', 'Lee: look at the logs'],
      lines: [[5, 'Okay let us start with the export.'], [65, 'Let us call it, the export ships in January, Dana has got it.'], [130, 'Pricing stays at twelve dollars a seat for the whole beta.'], [200, 'Priya will fix the login bug by Friday.'], [260, 'Sam can write the launch post next week.'], [3725, 'And we move the design review to Thursdays from now on.']],
    })
    const m = A
    ok(!!m?.memory && m.memory.projects?.length === 1 && m.memory.projects[0].name === 'Atlas' && m.memory.projects[0].decisions === 3 && m.memory.projects[0].owners === 2, 'its line: 3 decisions and 2 owners proposed to Atlas (the decision about you refused, the item with no date left)', m?.memory)
    const ps = await projectsNow()
    const atlas = ps.find((x) => x.name === 'Atlas')
    ok(atlas && atlas.kept === 0 && atlas.waiting === 5 && !atlas.path, 'Atlas: a project with no folder, five waiting, nothing kept', ps)
    const items = await waiting('Atlas')
    const byTitle = (re) => items.find((x) => re.test(x.title))
    const exp = byTitle(/^Ship the export in January$/), price = byTitle(/^Pricing stays/), review = byTitle(/design review/), bug = byTitle(/login bug/), post = byTitle(/launch post/)
    ok(exp?.source === `meeting:${m.id}@1:05` && /export ships in January/.test(exp.quote || '') && exp.owner === 'Dana' && exp.due === '2027-01-09' && exp.type === 'decision', 'a decision: the minute that says most of it, that line quoted, owner and date from the bullet', exp)
    ok(price?.source === `meeting:${m.id}@2:10` && review?.source === `meeting:${m.id}@1:02:05`, 'each cites its own minute (h:mm:ss past an hour)', [price?.source, review?.source])
    const friday = (() => { const d = new Date(m.startedAt); const add = (5 - d.getDay() + 7) % 7 || 7; const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 12); return f.toISOString().slice(0, 10) })()
    ok(bug?.type === 'open' && bug.owner === 'Priya' && bug.due === friday && bug.valid_until && bug.source === `meeting:${m.id}@3:20` && post?.type === 'open', 'an owner and a date: an open item, due the next Friday, good until 14 days after', bug)
    ok(items.every((x) => x.by === 'meeting' && x.by_name === 'Weekly sync' && x.state === 'proposed' && x.type !== 'rule' && /tagged Atlas/.test(x.why || '')) && !items.some((x) => /always reviews/.test(x.title)), 'all proposed by the meeting, none a rule, none about you', items.map((x) => [x.title, x.type]))
    ok(!fs.existsSync(path.join(kit.data, 'projects', atlas.id, 'memory')), 'nothing kept without a keep')
    const two = await meet('Atlas planning', { tags: ['Atlas app'], decisions: ['Hire a second designer for Atlas'], lines: [[10, 'We will hire a second designer for Atlas.']] })
    ok(two.memory?.projects?.[0]?.id === atlas.id && (await projectsNow()).filter((x) => x.name === 'Atlas').length === 1, 'another meeting, tagged by another way Atlas is written: the same project, made once', two.memory)
  })

  await part('two tags, none, again, dropped, taken off', async () => {
    const both = await meet('Joint review', { tags: ['Atlas', 'Borealis'], decisions: ['Share one release train for Atlas and Borealis'], lines: [[30, 'We share one release train for Atlas and Borealis.']] })
    ok(both.memory?.projects?.length === 2 && (await waiting('Borealis')).length === 1 && (await waiting('Atlas')).some((x) => /release train/.test(x.title)), 'two project tags: proposed to both', both.memory)
    const none = await meet('Coffee chat', { decisions: ['Try the new coffee place'] })
    ok(none.memory == null && !(await kit.api('/memory/review')).scopes.some((s) => s.groups.some((g) => g.items.some((x) => /coffee/.test(x.title)))), 'no project tag: nothing proposed, nothing said', none.memory)
    const before = (await waiting('Atlas')).filter((x) => x.source.startsWith(`meeting:${A.id}`))
    const at = A.summarizedAt
    await kit.api(`/meetings/${A.id}/summary`, {})
    const again = await summarized(A.id, at)
    const after = (await waiting('Atlas')).filter((x) => x.source.startsWith(`meeting:${A.id}`))
    ok(again && after.length === before.length && after.length === 5, 'written again: the same five, no second copy', { before: before.length, after: after.length })
    const atlas = (await projectsNow()).find((x) => x.name === 'Atlas')
    const price = after.find((x) => /^Pricing stays/.test(x.title))
    await asPage(`/memory/review/p.${atlas.id}/${price.id}/drop`, {})
    const exp = after.find((x) => /^Ship the export/.test(x.title))
    await asPage(`/memory/review/p.${atlas.id}/${exp.id}/keep`, {})
    const at2 = (await kit.api(`/meetings/${A.id}`)).summarizedAt
    await kit.api(`/meetings/${A.id}/summary`, {})
    const third = await summarized(A.id, at2)
    const now = (await waiting('Atlas')).filter((x) => x.source.startsWith(`meeting:${A.id}`))
    ok(now.length === 3 && !now.some((x) => /^Pricing stays/.test(x.title)) && !now.some((x) => /^Ship the export/.test(x.title)) && third.memory.projects[0].same >= 1 && third.memory.projects[0].refused >= 1, 'written again after a drop and a keep: the dropped one isn\'t proposed again, the kept one isn\'t proposed twice', { now: now.map((x) => x.title), memory: third.memory })
    await kit.api(`/meetings/${A.id}`, { tags: { remove: ['Atlas'] } }, 'PATCH')
    const gone = (await waiting('Atlas')).filter((x) => x.source.startsWith(`meeting:${A.id}`))
    ok(gone.length === 0 && (await kit.api(`/memory/projects/${atlas.id}`)).notes.decision.some((x) => /^Ship the export/.test(x.title)), 'the tag taken off: its waiting proposals went with it, what was kept stays', gone.length)
    await kit.api(`/meetings/${A.id}`, { tags: { add: ['Atlas'] } }, 'PATCH')
    ok((await waiting('Atlas')).filter((x) => x.source.startsWith(`meeting:${A.id}`)).length === 3, 'and put back: proposed again')
  })

  await part('no transcript', async () => {
    const m = await kit.api('/meetings', { title: 'Hallway chat', call: false })
    await kit.api(`/meetings/${m.id}/notes`, { text: 'DECISIONS-FOR-TEST: ["Freeze the API on Monday"]\nITEMS-FOR-TEST: []\n' }, 'PUT')
    await kit.api(`/meetings/${m.id}`, { tags: { add: ['Borealis'] } }, 'PATCH')
    await kit.api(`/meetings/${m.id}/stop`, {})
    // (Nothing heard: its notes are asked for anyway.)
    await kit.api(`/meetings/${m.id}/summary`, {})
    const x = await summarized(m.id)
    const p = (await waiting('Borealis')).find((y) => /Freeze the API/.test(y.title))
    ok(x?.memory?.noTranscript === true && p?.source === `meeting:${m.id}` && !p.quote, 'no transcript: the meeting cited alone, and said', { memory: x?.memory, source: p?.source })
  })

  await part('a tag finds its project', async () => {
    const PAY = path.join(kit.home, 'code', 'payments-api'), LED = path.join(kit.home, 'code', 'books')
    for (const d of [PAY, LED]) fs.mkdirSync(path.join(d, '.git'), { recursive: true })
    fs.writeFileSync(path.join(LED, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:acme/ledger.git\n')
    await kit.api('/projects', { paths: [PAY, LED] })
    const m1 = await meet('Payments sync', { tags: ['payments-api'], decisions: ['Retry failed charges twice'] })
    const m2 = await meet('Ledger sync', { tags: ['Ledger'], decisions: ['Close the books on the 3rd'] })
    const list = JSON.parse(fs.readFileSync(path.join(kit.data, 'projects.json'), 'utf8')).projects
    const pay = list.find((x) => x.path.endsWith('payments-api')), led = list.find((x) => x.path.endsWith('books'))
    ok(pay?.id && m1.memory?.projects?.[0]?.id === pay.id, 'by a project folder\'s name: that folder\'s project, its id kept in projects.json', { pay, memory: m1.memory })
    ok(led?.id && m2.memory?.projects?.[0]?.id === led.id, 'by its git remote\'s name', { led, memory: m2.memory })
  })

  // ---------- In the app ----------
  const { b } = await browser()
  const tag = process.env.BRIDGE_TEST_BROWSER === 'webkit' ? 'webkit-' : ''
  const open = async (look) => page(b, kit.url, { ...look, before: noServiceWorker })
  const openAt = async (p, id, at) => { await p.waitForSelector('.rail, .tabbar button', { timeout: 15000 }); await listening(p, 'bridge-open-meeting'); await p.evaluate(([x, a]) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x, ...(a != null ? { at: a } : {}) } })), [id, at]); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
  await part('the meeting\'s line, light at 1440', async () => {
    const W = await meet('Design sync', { tags: ['Borealis'], decisions: ['Use the new icons', 'Ship dark mode first'], items: ['Ana: send the mockups (Friday)'], lines: [[70, 'We use the new icons everywhere.'], [140, 'Ship dark mode first, before the rest.'], [200, 'Ana sends the mockups on Friday.']] })
    const { ctx, p, errors } = await open({ mode: 'light' })
    await openAt(p, W.id)
    const line = p.locator('[data-memory-line="Borealis"]')
    await line.waitFor({ timeout: 15000 })
    const text = (await line.innerText()).replace(/\s+/g, ' ').trim()
    ok(/2 decisions and 1 owner proposed to Borealis's memory · Look over/.test(text), 'under the summary: what was proposed, and Look over', text)
    await shot(p, `${tag}meeting-memory-line-light`)
    await openAt(p, W.id, '2:20')
    const cited = p.locator('.mt-line.cited')
    await cited.waitFor({ timeout: 15000 })
    ok(/Ship dark mode first/.test(await cited.innerText()) && await cited.isVisible(), 'opened at 2:20: its transcript, that line marked and in view', await cited.innerText().catch(() => null))
    await shot(p, `${tag}meeting-memory-cited-light`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  })
  await part('dark, on a phone', async () => {
    const { ctx, p, errors } = await open({ mode: 'dark', phone: true })
    await openAt(p, A.id, 65)
    await p.locator('.mt-line.cited').waitFor({ timeout: 15000 })
    ok(/export ships in January/.test(await p.locator('.mt-line.cited').innerText()), 'on the phone too, opened at 1:05: that line marked')
    ok(await p.locator('[data-view="transcript"][aria-selected="true"]').count() === 1, 'and its Transcript tab is the one lit', await p.locator('[role=tab][aria-selected="true"]').getAttribute('data-view').catch(() => null))
    await shot(p, `${tag}meeting-memory-cited-phone-dark`)
    ok(!errors.length, 'no page errors', errors)
    await ctx.close()
  })
  await b.close()
} finally {
  kit.stop()
  model.stop?.()
}
process.exit(done().fail ? 1 : 0)
