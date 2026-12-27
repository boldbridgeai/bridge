// A meeting's tags (server/meetings.js Tags, meetmemory.js scope), in the browser named by
// BRIDGE_TEST_BROWSER: who a meeting is with and what it's about, so another customer isn't brought
// into it from a word that sounds like theirs, and it draws on earlier meetings with the same ones.
//
// First meeting memory with tags, in this process: no tags, everything as before; with a customer's
// tag, another organization's mishearing isn't written as it (a person's still is), the model isn't
// told about the other from a word that sounds like it, nor for your note on it alone, unless it's
// said by name, and the tagged one comes first, its note with it; an address's organization, by its
// domain; the speech engine's names, the tags first.
//
// Then a server with two customers in memory, Northwind Traders and Altura, Altura misheard as "all
// tour a" and with a note of yours, and a meeting with each before. A meeting whose invite has
// someone from northwind.com is tagged Northwind Traders (not your own company by your own address
// or a colleague's, nor anything by a gmail one); one called "Altura QBR" is tagged Altura by its name; one in the same calendar series as a
// tagged one gets its tags. In the Northwind meeting: "all tour a" stays as heard (in a meeting with
// no tags it's written Altura), a person's name is still put right; AI Assist's look gets Northwind's
// earlier meeting and nothing of Altura; a question about what was agreed is answered from
// Northwind's meeting, not from Altura's (which a meeting with no tags still answers from); one that
// names Altura gets Altura's meeting. Its summary is given Northwind's earlier meeting, and adds the
// organizations and projects it found that were said more than once, never your own company; a question about it is given
// the earlier meeting too. Tags yours: added (first, memory's spelling and kind), taken off (and not
// added again by the invite), put back; too long or empty refused. Every tag offered, the most used
// first. Its saved note names its organizations and projects.
//
// In the app, light at 1440 and dark on a 390 px phone: the meeting's tags at the top of its page, Add
// a tag offering what's known, a tag added, one taken off; a tag opening the list with only the
// meetings with it, picked in the list's tags, and picked again for every meeting; one with none has
// no row of them, and ⋯'s Add a tag… adds one. On the phone, with when it was and who was there:
// nothing wider than the screen, every target whole.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, startModel, checks, until, browser, page, shot, phoneFaults, noServiceWorker, OUT, listening } from '../lib/harness.mjs'

const { ok, done } = checks('meeting-tags')
const DAY = 864e5

// ---------- Meeting memory with tags, in this process ----------
{
  const home = path.join(OUT, 'kits', `meeting-tags-unit-${process.pid}`)
  fs.rmSync(home, { recursive: true, force: true })
  process.env.BRIDGE_HOME = home
  const m = await import('../../server/meetmemory.js')
  m.add({ term: 'Northwind Traders', kind: 'org', heard: ['north wind'], note: 'customer, piloting Atlas' })
  m.add({ term: 'Altura', kind: 'org', heard: ['all tour a'], note: 'our other big customer, renewing in March' })
  m.add({ term: 'Priya Shah', kind: 'person', heard: ['pre ya shah'] })
  m.add({ term: 'Atlas', kind: 'project' })
  const line = 'pre ya shah says we should all tour a the north wind depot'
  ok(m.scope([]) === null && m.fix(line) === 'Priya Shah says we should Altura the Northwind Traders depot', 'no tags: every mishearing put right, as before', m.fix(line))
  const nw = m.scope(['Northwind Traders'])
  ok(m.fix(line, nw) === 'Priya Shah says we should all tour a the Northwind Traders depot', 'tagged Northwind Traders: Altura\'s mishearing stays as heard, a person\'s and its own are put right', m.fix(line, nw))
  ok(m.fix(line, m.scope(['northwind traders'])) === m.fix(line, nw), '(a tag in another case is the same tag)')
  const about = m.about('we should all tour a the depot', 40, { tags: ['Northwind Traders'] })
  ok(/^- Northwind Traders: customer, piloting Atlas/m.test(about) && !/Altura/.test(about), 'the model is told about the tagged one, with its note, and not Altura from a word that sounds like it, nor for your note on it', about)
  const named = m.about('Altura called about the depot', 40, { tags: ['Northwind Traders'] })
  ok(named.indexOf('Northwind Traders') >= 0 && named.indexOf('Northwind Traders') < named.indexOf('Altura'), 'Altura said by name: told, after the tagged one', named)
  ok(!/Altura/.test(m.about('we should all tour a the depot')), 'no tags: an organization only misheard isn\'t brought up either')
  ok(m.orgOfDomain('northwind.com') === 'Northwind Traders' && m.orgOfDomain('mail.northwind.co.uk') === 'Northwind Traders' && m.orgOfDomain('altura.io') === 'Altura' && m.orgOfDomain('example.com') === null, 'an address\'s organization, by its domain')
  ok(m.hint(60, ['Altura']).startsWith('Altura, ') && m.hint(60, ['Altura']).split(', ').filter((x) => x === 'Altura').length === 1, 'the speech engine\'s names: the tags first, once', m.hint(60, ['Altura']))
}

// ---------- A server with two customers in memory ----------
const term = (o) => ({ id: Math.random().toString(16).slice(2, 10), heard: [], also: [], note: '', source: 'learned', seen: 1, meetings: [], updatedAt: new Date().toISOString(), ...o })
const model = await startModel('meeting-tags')
const kit = await startKit('meeting-tags', {
  window: true, // (a meeting is deleted from the app's own window: server/index.js deletePerson)
  env: ({ data }) => {
    fs.mkdirSync(path.join(data, 'meetings'), { recursive: true })
    fs.writeFileSync(path.join(data, 'meetings', 'memory.json'), JSON.stringify({ terms: [
      term({ term: 'Northwind Traders', kind: 'org', heard: ['north wind'], note: 'customer, piloting Atlas', source: 'you' }),
      term({ term: 'Altura', kind: 'org', heard: ['all tour a'], note: 'our other big customer, renewing in March', source: 'you' }),
      term({ term: 'Priya Shah', kind: 'person', heard: ['pre ya shah'] }),
      term({ term: 'Atlas', kind: 'project' }),
      term({ term: 'Beacon', kind: 'project' }),
      term({ term: 'Bold Labs', kind: 'org', note: 'my company' }),
    ] }))
    return {}
  },
})
const dirOf = (id) => path.join(kit.data, 'meetings', id)
const said = (id, rows) => fs.appendFileSync(path.join(dirOf(id), 'transcript.jsonl'), rows.map(([src, t0, text]) => JSON.stringify({ src, t0, t1: t0 + 3, text, engine: 'test' })).join('\n') + '\n')
const meetingJson = (id) => JSON.parse(fs.readFileSync(path.join(dirOf(id), 'meeting.json'), 'utf8'))
const backdate = (id, days) => fs.writeFileSync(path.join(dirOf(id), 'meeting.json'), JSON.stringify({ ...meetingJson(id), startedAt: new Date(Date.now() - days * DAY).toISOString() }))
const names = (m) => (m.tags || []).map((x) => x.name)
// A made-up address (put together, so the repo's privacy check doesn't take it for someone's).
const addr = (who, domain) => [who, domain].join('@')
// What a model was asked, without About You (made from all of memory, so it names every organization
// you deal with most): the rest is what the meeting brought in.
const besides = (x) => String(x || '').replace(/About me, from my memory in Bridge AI:\n[\s\S]*?(?=\n\n(?:Names and terms|This meeting is with)|$)/, '')
const err = (p, body, method) => kit.api(p, body, method).then(() => null, (e) => e.message)
const event = (title, guests, more = {}) => ({ title, start: new Date().toISOString(), end: new Date(Date.now() + 18e5).toISOString(), attendees: guests.filter((g) => !g.you).map((g) => g.name), guests, ...more })
const me = { name: 'Tester', email: addr('tester', 'bold.example'), you: true }
let b = null
const pages = []

try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await kit.api('/settings', { meetings: { engine: 'openai', model: 'openai:gpt-5', autoSummary: false, cleanup: false, nameSpeakers: false, answers: true, folder: path.join(kit.home, 'Meeting notes') } }, 'PATCH')

  // A meeting with each customer before, each with what was agreed.
  const P1 = await kit.api('/meetings', { title: 'Kickoff', call: false })
  await kit.api(`/meetings/${P1.id}/stop`, {})
  await kit.api(`/meetings/${P1.id}`, { tags: { add: ['Northwind Traders'] } }, 'PATCH')
  fs.writeFileSync(path.join(dirOf(P1.id), 'summary.md'), '## Summary\n- Pilot of Atlas in two depots.\n\n## Decisions\n- Northwind Traders agreed a 15% discount on the Atlas pilot package.\n')
  backdate(P1.id, 9)
  const P2 = await kit.api('/meetings', { title: 'Renewal', call: false })
  await kit.api(`/meetings/${P2.id}/stop`, {})
  await kit.api(`/meetings/${P2.id}`, { tags: { add: ['altura'] } }, 'PATCH')
  fs.writeFileSync(path.join(dirOf(P2.id), 'summary.md'), '## Summary\n- Renewal terms.\n\n## Decisions\n- Altura agreed a 30% discount on the tour package.\n')
  backdate(P2.id, 5)
  ok(JSON.stringify(meetingJson(P2.id).tags) === JSON.stringify([{ name: 'Altura', kind: 'org', by: 'you' }]), 'a tag you add: memory\'s spelling and kind, yours', meetingJson(P2.id).tags)

  // ---------- Tags learned from the invite, the name and the series ----------
  const C = await kit.api('/meetings', { title: 'Weekly sync', call: false, event: event('Weekly sync', [me, { name: 'Dana Lee', email: addr('dana', 'northwind.com') }, { name: 'Sam Roe', email: addr('sam', 'gmail.com') }, { name: 'Lee Park', email: addr('lee', 'bold.example') }], { uid: 'series-1|x' }) })
  ok(JSON.stringify(C.tags) === JSON.stringify([{ name: 'Northwind Traders', kind: 'org', by: 'invite' }]), 'the invite has someone from northwind.com: tagged Northwind Traders (not by your own address, nor a gmail one)', C.tags)
  const Q = await kit.api('/meetings', { title: 'Altura QBR', call: false })
  ok(JSON.stringify(names(Q)) === '["Altura"]' && Q.tags[0].by === 'title', 'one called "Altura QBR": tagged Altura, by its name', Q.tags)
  await kit.api(`/meetings/${Q.id}/stop`, {})
  const plain = await kit.api('/meetings', { title: 'Team lunch', call: false, event: event('Team lunch', [me, { name: 'Lee Park', email: addr('lee', 'bold.example') }]) })
  ok(!(plain.tags || []).length, 'one with only your own people: no tags', plain.tags)
  await kit.api(`/meetings/${plain.id}/stop`, {})

  // ---------- In the Northwind meeting ----------
  said(C.id, [['them', 2, 'We should all tour a the depot next week.'], ['them', 8, 'pre ya shah will send the plan.']])
  let got = await kit.api(`/meetings/${C.id}`)
  const lines = (x) => (x.transcript || []).map((l) => l.text)
  ok(lines(got)[0] === 'We should all tour a the depot next week.' && lines(got)[1] === 'Priya Shah will send the plan.', 'its transcript: "all tour a" stays as heard, a person\'s name is put right', lines(got))
  const U = await kit.api('/meetings', { title: 'Catch-up', call: false })
  said(U.id, [['them', 2, 'We should all tour a the depot next week.']])
  ok(lines(await kit.api(`/meetings/${U.id}`))[0] === 'We should Altura the depot next week.', '(in a meeting with no tags, it\'s written Altura, as before)')
  // (A meeting with no tags answers from the meeting with the most of the question's words: Altura's.)
  await kit.api(`/meetings/${U.id}/assist`, { on: true })
  said(U.id, [['you', 14, 'What discount did we agree on the package last time?']])
  await kit.api(`/meetings/${U.id}/assist`, {})
  const untagged = (await kit.api(`/meetings/${U.id}`)).assistItems.find((x) => x.kind === 'answer' && /discount/.test(x.q))
  ok(!!untagged && untagged.sources[0]?.id === P2.id, '(a meeting with no tags answers from the meeting with the most of its words, Altura\'s)', untagged)
  await kit.api(`/meetings/${U.id}/stop`, {})
  await kit.app(`/meetings/${U.id}`, null, 'DELETE')

  // AI Assist: a look, then a question about what was agreed.
  await kit.api(`/meetings/${C.id}/assist`, { on: true })
  let n = model.asked(/This meeting is going on now/).length
  await kit.api(`/meetings/${C.id}/assist`, {})
  let look = model.asked(/This meeting is going on now/).slice(n)[0] || ''
  ok(/Earlier meetings with Northwind Traders[^\n]*\n\n### "Kickoff", [^\n]*\(Northwind Traders\)\n[\s\S]*15% discount on the Atlas pilot/.test(look), 'AI Assist\'s look gets Northwind\'s earlier meeting', look.slice(0, 1500))
  ok(!/Altura|30% discount/.test(besides(look)) && /This meeting is with or about Northwind Traders\. Another organization/.test(look), 'and nothing of Altura (not its meeting, its note or its name), saying the meeting is with Northwind Traders and nothing else in the background is', besides(look).match(/.{0,80}(Altura|30% discount).{0,80}/)?.[0] || look.slice(0, 1200))
  said(C.id, [['you', 14, 'What discount did we agree on the package last time?']])
  n = model.asked(/This meeting is going on now/).length
  await kit.api(`/meetings/${C.id}/assist`, {})
  look = model.asked(/This meeting is going on now/).slice(n)[0] || ''
  let answers = (await kit.api(`/meetings/${C.id}`)).assistItems.filter((x) => x.kind === 'answer')
  const agreed = answers.find((x) => /discount/.test(x.q))
  ok(!!agreed && /15%/.test(agreed.text) && agreed.sources[0]?.id === P1.id && !/Altura|30%/.test(besides(look)), 'a question about what was agreed: answered from Northwind\'s meeting, Altura\'s never given', { answer: agreed, past: look.match(/past meetings these may be about[\s\S]{0,400}/)?.[0] })
  await kit.api(`/meetings/${C.id}/assist`, { on: false })

  // A question about it, and its summary.
  n = model.asked().length
  await kit.api(`/meetings/${C.id}/ask`, { question: 'What is next?' })
  const asked = model.asked().slice(n).join('\n')
  ok(/Earlier meetings with Northwind Traders[\s\S]*15% discount/.test(asked) && !/Altura|30%/.test(besides(asked)), 'a question about it is given Northwind\'s earlier meeting, nothing of Altura', asked.slice(0, 1200))
  await kit.api(`/meetings/${C.id}/stop`, {})
  said(C.id, [['them', 30, 'Northwind Traders wants Beacon next. Beacon goes to all depots.'], ['you', 36, 'Northwind Traders can start in May. Bold Labs will staff it, Bold Labs has the people.']])
  await kit.api(`/meetings/${C.id}/notes`, { text: `- next steps\n- TERMS-FOR-TEST: ${JSON.stringify({ organizations: ['Northwind Traders', 'Bold Labs'], projects: ['Beacon', 'Atlas'] })}` }, 'PUT')
  n = model.asked(/Write meeting notes in Markdown/).length
  await kit.api(`/meetings/${C.id}/summary`, {})
  const sum = await until(() => model.asked(/Write meeting notes in Markdown/).slice(n)[0], 20000)
  ok(/Earlier meetings with Northwind Traders[\s\S]*15% discount/.test(sum || '') && !/Altura|30%/.test(besides(sum)), 'its summary is given Northwind\'s earlier meeting, nothing of Altura (not its meeting, nor your note on it)', (sum || '').slice(0, 1500))
  got = await until(async () => { const x = await kit.api(`/meetings/${C.id}`); return x.hasSummary !== false && x.summary && x.tags?.length > 1 ? x : null }, 20000)
  ok(JSON.stringify(names(got || {})) === '["Northwind Traders","Beacon"]' && got.tags[1].by === 'summary' && got.tags[1].kind === 'project', 'the summary adds what it found that was said more than once (Beacon), not Atlas (in your notes alone), nor your own company (your address on the invite is its)', got?.tags)

  // ---------- Yours ----------
  got = await kit.api(`/meetings/${C.id}`, { tags: { add: ['atlas'], remove: ['Beacon'] } }, 'PATCH')
  ok(JSON.stringify(got.tags) === JSON.stringify([{ name: 'Atlas', kind: 'project', by: 'you' }, { name: 'Northwind Traders', kind: 'org', by: 'invite' }]) && JSON.stringify(got.tagsOff) === '["Beacon"]', 'one added: first, as memory spells it; one taken off: kept as taken off', { tags: got.tags, off: got.tagsOff })
  await kit.api(`/meetings/${C.id}`, { tags: { remove: ['Northwind Traders'] } }, 'PATCH')
  got = await kit.api(`/meetings/${C.id}/event`, { event: event('Weekly sync', [me, { name: 'Dana Lee', email: addr('dana', 'northwind.com') }], { uid: 'series-1|x' }) })
  ok(JSON.stringify(names(got)) === '["Atlas"]', 'one you took off isn\'t added again by the invite', got.tags)
  got = await kit.api(`/meetings/${C.id}`, { tags: { add: ['Northwind Traders'] } }, 'PATCH')
  ok(JSON.stringify(names(got)) === '["Atlas","Northwind Traders"]' && got.tags[1].by === 'you' && !got.tagsOff.includes('Northwind Traders'), 'put back by you', got.tags)
  ok(/A name for the tag/.test(await err(`/meetings/${C.id}`, { tags: { add: [' '] } }, 'PATCH')), 'an empty one refused')
  const many = Array.from({ length: 12 }, (_, i) => `Tag ${i + 1}`)
  ok(/12 tags at most/.test(await err(`/meetings/${C.id}`, { tags: { add: many } }, 'PATCH')), 'more than 12 refused')
  const offered = (await kit.api('/meetings/tags')).tags
  ok(JSON.stringify(offered.slice(0, 3).map((x) => [x.name, x.meetings])) === '[["Altura",2],["Northwind Traders",2],["Atlas",1]]' && offered.some((o) => o.name === 'Beacon' && o.meetings === 0), 'every tag offered, the most used first, with memory\'s organizations and projects', offered.slice(0, 6))

  // The same series: the one before's tags.
  const D = await kit.api('/meetings', { title: 'Weekly sync', call: false, event: event('Weekly sync', [me], { uid: 'series-1|y' }) })
  ok(JSON.stringify(names(D)) === '["Atlas","Northwind Traders"]' && D.tags.every((x) => x.by === 'series'), 'the next in the same calendar series: the tags of the one before', D.tags)
  // There, a question that names Altura: Altura's meeting is given.
  await kit.api(`/meetings/${D.id}/assist`, { on: true })
  said(D.id, [['you', 4, 'What discount did Altura agree on the tour package?']])
  n = model.asked(/This meeting is going on now/).length
  await kit.api(`/meetings/${D.id}/assist`, {})
  look = model.asked(/This meeting is going on now/).slice(n)[0] || ''
  ok(/past meetings these may be about[^\n]*:\n[\s\S]*"Renewal"[\s\S]*30% discount/.test(look), 'a question that names Altura gets Altura\'s meeting', look.match(/past meetings these may be about[\s\S]{0,500}/)?.[0])
  await kit.api(`/meetings/${D.id}/assist`, { on: false })
  await kit.api(`/meetings/${D.id}/stop`, {})

  // Its saved note.
  const saved = await kit.api(`/meetings/${C.id}/save`, {})
  const note = fs.readFileSync(saved.file, 'utf8')
  ok(/^projects: \["\[\[Atlas\]\]"\]$/m.test(note) && /^organizations: \["\[\[Northwind Traders\]\]"\]$/m.test(note), 'its saved note names its projects and its organizations', note.slice(0, 600))

  // ---------- In the app ----------
  ;({ b } = await browser())
  const tag = process.env.BRIDGE_TEST_BROWSER === 'webkit' ? 'webkit-' : ''
  const open = async (look) => { const pg = await page(b, kit.url, { ...look, before: noServiceWorker }); pages.push(pg); return pg }
  const openMeeting = async (p, id) => { await p.waitForSelector('.rail, .tabbar button', { timeout: 15000 }); await listening(p, 'bridge-open-meeting'); await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await p.waitForSelector('.mt-view .mt-title', { timeout: 15000 }) }
  {
    const { p, errors } = await open({ mode: 'light' })
    await openMeeting(p, Q.id)
    const chips = () => p.locator('.mt-view .mt-tag .mt-tag-name').allInnerTexts().then((a) => a.map((x) => x.trim()))
    ok(JSON.stringify(await chips()) === '["Altura"]', 'the meeting\'s tags under its name', await chips())
    await p.locator('.mt-tag-add').click()
    const offered = () => p.locator('datalist option').evaluateAll((os) => os.map((o) => o.value))
    await until(async () => (await offered()).length > 0, 6000)
    const offer = await offered()
    ok(offer.includes('Northwind Traders') && offer.includes('Beacon') && !offer.includes('Altura'), 'Add a tag offers what\'s known, not what it has', offer)
    await p.locator('.mt-tag-in').fill('Beacon')
    await p.locator('.mt-tag-in').press('Enter')
    ok(!!(await until(async () => JSON.stringify(await chips()) === '["Beacon","Altura"]', 6000)), 'added: yours first', await chips())
    await shot(p, `${tag}meeting-tags`)
    await p.locator('.mt-tag', { hasText: 'Beacon' }).hover()
    await p.locator('.mt-tag', { hasText: 'Beacon' }).locator('.mt-tag-x').click()
    ok(!!(await until(async () => JSON.stringify(await chips()) === '["Altura"]', 6000)) && meetingJson(Q.id).tagsOff.includes('Beacon'), 'one taken off with its ×', await chips())
    await p.locator('.mt-tag-name', { hasText: 'Altura' }).click()
    await p.waitForSelector('.mt-tagbar', { timeout: 10000 })
    const rows = () => p.locator('.mt-row-open b').allInnerTexts()
    ok(!!(await until(async () => JSON.stringify((await rows()).sort()) === '["Altura QBR","Renewal"]', 6000)) && (await p.locator('.mt-tagbar button[aria-pressed="true"]').innerText()).startsWith('Altura'), 'the tag opens the list with only the meetings with it, the tag picked', await rows())
    await shot(p, `${tag}meeting-tags-list`)
    await p.locator('.mt-tagbar button[aria-pressed="true"]').click()
    ok(!!(await until(async () => (await rows()).length >= 6, 6000)), 'picked again: every meeting', await rows())
    await p.locator('.mt-tagbar button', { hasText: 'Northwind Traders' }).click()
    ok(!!(await until(async () => JSON.stringify((await rows()).sort()) === '["Kickoff","Weekly sync","Weekly sync"]', 6000)), 'another picked in the list\'s tags', await rows())
    // One with none: no row of tags; ⋯'s Add a tag… opens one.
    await openMeeting(p, plain.id)
    ok(!(await p.locator('.mt-tagrow').count()), 'a meeting with no tags: no row of them')
    await p.locator('.mt-view button[aria-label="More actions"]').click()
    await p.locator('.menu-item', { hasText: 'Add a tag…' }).click()
    await p.locator('.mt-tagrow .mt-tag-in').fill('Northwind Traders')
    await p.locator('.mt-tag-in').press('Enter')
    ok(!!(await until(async () => JSON.stringify(await chips()) === '["Northwind Traders"]', 6000)) && meetingJson(plain.id).tags[0]?.by === 'you', '⋯ Add a tag… adds one', await chips())
    await p.locator('.mt-tag', { hasText: 'Northwind Traders' }).hover()
    await p.locator('.mt-tag', { hasText: 'Northwind Traders' }).locator('.mt-tag-x').click()
    ok(!!(await until(async () => !(await p.locator('.mt-tagrow').count()), 6000)), 'and taken off again, the row goes')
    ok(errors.length === 0, 'no page errors', errors)
  }
  {
    const { p, errors } = await open({ mode: 'dark', theme: 'midnight', phone: true })
    await openMeeting(p, C.id)
    await p.locator('.mt-top').tap()
    await p.waitForSelector('.mt-meta .mt-tag', { timeout: 10000 })
    let f = await phoneFaults(p, '.mt-view')
    ok(!f.wider && !f.past?.length && !f.small?.length && !f.covered?.length && !f.zooms?.length, 'a phone: its tags fit, each a whole target', f)
    await shot(p, `${tag}meeting-tags-phone`)
    await p.locator('.mt-meta .mt-tag-add').click()
    f = await phoneFaults(p, '.mt-view')
    ok(!f.small?.length && !f.zooms?.length, 'adding one on a phone: a whole field that doesn\'t zoom', f)
    await p.locator('.mt-tag-in').press('Escape')
    await p.locator('.mt-meta .mt-tag-name', { hasText: 'Atlas' }).click()
    await p.waitForSelector('.mt-tagbar', { timeout: 10000 })
    f = await phoneFaults(p, '.mt-view')
    ok(!f.wider && !f.past?.length && !f.small?.length && !f.covered?.length, 'and the list with its tags', f)
    await shot(p, `${tag}meeting-tags-list-phone`)
    ok(errors.length === 0, 'no page errors', errors)
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  for (const pg of pages) await pg.ctx.close().catch(() => {})
  await b?.close().catch(() => {})
  kit.stop()
  model.stop()
}
process.exit(done().fail ? 1 : 0)
