// Finding a thread by what it was about (server/find.js, GET /api/find; shared/findwords.js), on one
// computer: every word in any order, whatever the capitals or accents, over names, spaces, folders,
// projects, branches, first messages and what was said, in the logs of every agent Bridge AI reads
// and in its own chats, open or closed. Names first, then first messages, then words said, then the
// latest; "last week" puts that week's first. What isn't yours is never found (a bot's answers, Computer
// Use, a tool's output, subagents, a link out of the folder), and nobody who can't call /api/search
// can call it. It stops in time and says so, with and without ripgrep, and a packed Codex log is read.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import zlib from 'node:zlib'
import { startKit, checks, until, sleep, TEST } from '../lib/harness.mjs'
import { writeLog, writeArchive, daysAgo, uuid } from '../lib/findlogs.mjs'
import { parse, marks, sentence, hasAll } from '../../shared/findwords.js'

const { ok, done } = checks('find')
const kits = []
const start = async (...a) => { const k = await startKit(...a); kits.push(k); return k }
const marked = (why) => (why?.marks || []).map(([a, n]) => why.text.slice(a, a + n))

try {
  // ---------- The words ----------
  const p = parse('the thread where we fixed the invoices bug last week', new Date(2026, 5, 17, 12).getTime())
  ok(p.words.join() === 'fix,invoice,bug' && new Date(p.when[0]).getDate() === 8 && new Date(p.when[1]).getDate() === 15, 'what a person remembers becomes its telling words, and when it was', p)
  ok(parse('the').words.join() === 'the' && parse('x').words.length === 0 && parse('today').words.join() === 'today', 'words that say little are looked for when they\'re all there is; one letter isn\'t')
  ok(hasAll('Übersicht der CAFÉS in Orléans', parse('orleans cafe übersicht').words), 'accents and capitals don\'t matter, nor the order')
  const orl = 'Der Café in Orléans'
  ok(marks(orl, ['cafe', 'orleans']).map(([a, n]) => orl.slice(a, a + n)).join() === 'Café,Orléans', 'and the marks sit on the words as written, accents and all')
  ok(sentence(`${'Filler words here. '.repeat(40)}Then the invoices bug was fixed.`, ['invoice', 'bug']).text === 'Then the invoices bug was fixed.', 'the sentence shown is the one with the words')

  // ---------- Every agent's conversations ----------
  const kit = await start('find')
  kit.program('claude', fs.readFileSync(path.join(TEST, 'stand-ins', 'claude.cjs'), 'utf8'))
  const h = (...x) => { const d = path.join(kit.home, ...x); fs.mkdirSync(d, { recursive: true }); return d }
  const billing = h('billing')
  const find = (q, more = '') => kit.api(`/find?q=${encodeURIComponent(q)}${more}`)
  const said = writeLog(kit, 'claude', { cwd: billing, at: daysAgo(3), branch: 'fix-totals', say: [['user', 'Look at the totals page'], ['assistant', 'The Invoices were rounded twice. I fixed the rounding bug in the export.'], ['user', 'Merci, à Orléans aussi']] })
  const LOGS = { codex: 'marmalade', gemini: 'persimmon', agy: 'tamarind', qwen: 'rambutan', copilot: 'dragonfruit', cursor: 'elderberry', chat: 'gooseberry' }
  const made = {}
  for (const [kind, word] of Object.entries(LOGS)) made[kind] = writeLog(kit, kind, { cwd: kind === 'chat' ? path.join(kit.data, 'chats') : h(`${kind}-work`), at: daysAgo(5), say: [['user', `Start the ${kind} job`], ['assistant', `Done: the ${word} recipe is in the second file.`]] })
  const r1 = await find('BUG invoice rounding')
  ok(r1.results.length === 1 && r1.results[0].sessionId === said.id && r1.results[0].state === 'closed', 'every word is found, in any order and any capitals', r1)
  ok(r1.results[0].why.where === 'said' && r1.results[0].why.role === 'assistant' && marked(r1.results[0].why).includes('rounding') && r1.results[0].branch === 'fix-totals' && r1.results[0].project === 'billing', 'with the sentence it was in, its words marked, its project and its branch', r1.results[0])
  ok((await find('orleans invoices')).results[0]?.sessionId === said.id, 'words from different messages find it, accents left off')
  ok((await find('invoices zzyzx')).results.length === 0, 'and one word that\'s nowhere finds nothing')
  for (const [kind, word] of Object.entries(LOGS)) {
    const r = (await find(`recipe ${word}`)).results
    ok(r.length === 1 && r[0].kind === kind && r[0].sessionId === made[kind].id && r[0].why.where === 'said', `${kind}: found by what was said`, r)
  }
  ok((await find('dragonfruit')).results[0].fullCwd === path.join(kit.home, 'copilot-work') && (await find('persimmon')).results[0].fullCwd === path.join(kit.home, 'gemini-work'), 'with the folder it ran in')
  ok((await find('tamarind')).results[0].cant === 'folder', 'and one whose log doesn\'t say its folder says it can\'t be resumed from here')
  // Codex packs its older logs.
  const packed = writeLog(kit, 'codex', { cwd: h('codex-old'), at: daysAgo(40), say: [['user', 'Old one'], ['assistant', 'The quince jelly has set.']] })
  if (typeof zlib.zstdCompressSync === 'function') {
    fs.writeFileSync(`${packed.file}.zst`, zlib.zstdCompressSync(fs.readFileSync(packed.file)))
    fs.unlinkSync(packed.file)
    ok((await find('quince jelly')).results[0]?.sessionId === packed.id, 'a Codex log it packed is read too')
  }

  // ---------- Names, spaces, branches, first messages: in that order ----------
  const [byName, byPlace, byFirst, bySaid] = [uuid(), uuid(), uuid(), uuid()]
  writeLog(kit, 'claude', { id: byName, cwd: billing, at: daysAgo(20), say: [['user', 'Go'], ['assistant', 'Went.']] })
  writeLog(kit, 'claude', { id: byPlace, cwd: h('walrus-site'), at: daysAgo(18), say: [['user', 'Go'], ['assistant', 'Went.']] })
  writeLog(kit, 'claude', { id: byFirst, cwd: h('other'), at: daysAgo(16), say: [['user', 'Draw me a walrus'], ['assistant', 'Drawn.']] })
  writeLog(kit, 'claude', { id: bySaid, cwd: h('other'), at: daysAgo(1), say: [['user', 'Go'], ['assistant', 'I saw a walrus.']] })
  writeArchive(kit, [
    { kind: 'claude', sessionId: byName, cwd: billing, label: 'Walrus census', workspace: 'Northwind', branch: 'census', at: daysAgo(19) },
    { kind: 'claude', sessionId: uuid(), cwd: billing, label: 'Never spoke', workspace: 'Northwind', at: daysAgo(2) },
  ])
  const w = (await find('walrus')).results
  ok(w.map((x) => x.sessionId).join() === [byName, byPlace, byFirst, bySaid].join() && w.map((x) => x.why.where).join() === 'name,place,first,said', 'a name comes before a folder, a folder before a first message, that before words said', w.map((x) => [x.why.where, x.name]))
  ok(w[0].name === 'Walrus census' && w[0].workspace === 'Northwind' && w[0].archiveId && w[0].branch === 'census', 'a closed agent keeps its name, space and branch', w[0])
  ok((await find('northwind census walrus')).results.length === 1, 'words across its name, space and branch find it')
  ok((await find('never spoke')).results[0]?.never === true, 'one closed before its first message says so')
  const quick = await find('walrus', '&names=1')
  ok(quick.results.length === 1 && quick.results[0].sessionId === byName, 'names=1 looks at names alone', quick)
  // When it was: that week's first, though another is later.
  const [lately, then] = [uuid(), uuid()]
  const lastWeek = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 4); return d.getTime() })()
  writeLog(kit, 'claude', { id: lately, cwd: h('other'), say: [['user', 'Go'], ['assistant', 'The platypus is new.']] })
  writeLog(kit, 'claude', { id: then, cwd: h('other'), at: lastWeek, say: [['user', 'Go'], ['assistant', 'The platypus is old.']] })
  ok((await find('platypus')).results[0].sessionId === lately && (await find('the platypus last week')).results[0].sessionId === then, 'the latest first; with "last week", last week\'s')

  // ---------- Open agents, and coming back to one ----------
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const agent = await kit.api('/agents/launch', { kind: 'claude', cwd: billing, label: 'Ledger cleanup', newSpace: 'Ledger', prompt: 'Tidy the pomegranate ledger' })
  const open = await until(async () => { const r = (await find('pomegranate')).results[0]; return r?.paneId ? r : null }, 40000, 500)
  ok(open?.paneId === agent.paneId && open.state === 'open', 'an open agent is found by its first message, with where it is', open)
  ok((await find('cleanup ledger', '&names=1')).results[0]?.paneId === agent.paneId, 'and by its name at once')
  // ---------- Nothing typed: the latest, open and closed ----------
  const recent = await find('')
  ok(recent.results.some((x) => x.paneId === agent.paneId) && recent.results.some((x) => x.sessionId === lately) && recent.results.some((x) => x.sessionId === byName), 'with nothing typed: the latest threads, open and closed')
  const times = recent.results.map((x) => x.last)
  ok(times.every((t, i) => !i || times[i - 1] >= t), 'the latest first', times)
  ok((await find('', '&limit=3')).results.length === 3, 'as many as asked for')

  // Taken off the list: it stays off, though its conversation is still there to be found.
  await kit.api(`/archive/${recent.results.find((x) => x.sessionId === byName).archiveId}`, undefined, 'DELETE')
  ok(!(await find('', '&limit=100')).results.some((x) => x.sessionId === byName), 'one you took off the list isn\'t among the latest any more')

  // ---------- What isn't yours to find ----------
  const secret = (word) => [['user', 'Go'], ['assistant', `The ${word} is here.`]]
  writeLog(kit, 'claude', { cwd: path.join(kit.data, 'computer-use', 'x1'), say: secret('narwhal') })
  writeLog(kit, 'codex', { cwd: path.join(kit.data, 'consult'), say: secret('narwhal') })
  writeLog(kit, 'claude', { cwd: path.join(kit.data, 'front-desk', 'answers', 'b1'), say: secret('narwhal') })
  writeLog(kit, 'claude', { cwd: billing, say: [['user', "You're Scout, Tester's bot in Slack, set up in Bridge AI: you answer people in Acme for them. The narwhal question."], ['assistant', 'The narwhal answer.']] })
  writeLog(kit, 'codex', { cwd: billing, more: { source: { subagent: 'review' } }, say: secret('narwhal') })
  writeLog(kit, 'claude', { cwd: billing, more: { isSidechain: true }, say: secret('narwhal') })
  const tools = path.join(kit.home, '.claude', 'projects', 'x-tools', `${uuid()}.jsonl`)
  fs.mkdirSync(path.dirname(tools), { recursive: true })
  fs.writeFileSync(tools, `${JSON.stringify({ type: 'user', cwd: billing, message: { role: 'user', content: [{ type: 'tool_result', content: 'SECRET=narwhal' }] } })}\n`)
  const outside = path.join(kit.dir, 'outside.jsonl')
  fs.writeFileSync(outside, `${JSON.stringify({ type: 'user', cwd: billing, message: { role: 'user', content: 'narwhal' } })}\n`)
  if (process.platform !== 'win32') fs.symlinkSync(outside, path.join(path.dirname(tools), `${uuid()}.jsonl`))
  const none = await find('narwhal')
  ok(none.results.length === 0, 'Computer Use, a bot\'s answers, what Bridge AI asked for itself, subagents, a tool\'s output and a link out of the folder are never found', none.results)
  ok(!(await find('', '&limit=100')).results.some((x) => /narwhal|Scout/.test(`${x.first}${x.name}`)), 'nor listed among the latest')

  // ---------- Who may ask: nobody /api/search turns away ----------
  // (Raw: the harness puts the kit's key on what it fetches.)
  const raw = (route, headers) => new Promise((resolve, reject) => { http.get(`${kit.url}${route}`, { headers }, (r) => { r.resume(); resolve(r.statusCode) }).on('error', reject) })
  for (const [how, headers] of [['no key', {}], ['a wrong key', { authorization: 'Bearer nope' }], ['another site', { origin: 'https://example.com', 'sec-fetch-site': 'cross-site' }]]) {
    const [f, s] = [await raw('/api/find?q=walrus', headers), await raw('/api/search?q=walrus', headers)]
    ok(f === s && f >= 401 && f <= 403, `${how}: turned away, as /api/search does`, [f, s])
  }

  // ---------- Bounded, and it says so ----------
  const slow = await start('find-slow', { env: { BRIDGE_FIND_MS: '1' } })
  for (let i = 0; i < 40; i++) writeLog(slow, 'claude', { cwd: path.join(slow.home, 'w'), at: daysAgo(i), say: [['user', 'Go'], ['assistant', 'Nothing much.']] })
  const cut = await slow.api('/find?q=walrus')
  ok(cut.partial.some((x) => x.code === 'time' && x.looked < x.of), 'out of time: it says how many it looked at, of how many', cut.partial)
  const whole = await slow.api('/find?q=walrus&all=1')
  ok(!whole.partial.length, 'all=1 looks at every one', whole.partial)

  // ---------- With ripgrep ----------
  // (A stand-in: it answers as `rg -l` does, and writes down that it was asked.)
  const rg = await start('find-rg')
  rg.program('rg', `
    const fs = require('fs'), path = require('path'); const a = process.argv.slice(2)
    fs.appendFileSync(${JSON.stringify(path.join(rg.dir, 'rg.log'))}, JSON.stringify(a) + '\\n')
    const re = new RegExp(a[a.indexOf('-e') + 1], 'iu'); let hit = false
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.jsonl') && re.test(fs.readFileSync(p, 'utf8'))) { hit = true; console.log(p) } } }
    for (const d of a.filter((x) => path.isAbsolute(x))) walk(d)
    process.exit(hit ? 0 : 1)`)
  for (let i = 0; i < 30; i++) writeLog(rg, 'claude', { cwd: path.join(rg.home, 'w'), at: daysAgo(i + 2), say: [['user', `Go ${i}`], ['assistant', 'Nothing much.']] })
  const inOrl = writeLog(rg, 'claude', { cwd: path.join(rg.home, 'w'), at: daysAgo(60), say: [['user', 'Go'], ['assistant', 'La facture d\'Orléans est corrigée (a+b).']] })
  const viaRg = await rg.api('/find?q=orleans%20facture')
  ok(viaRg.results.length === 1 && viaRg.results[0].sessionId === inOrl.id && fs.existsSync(path.join(rg.dir, 'rg.log')), 'with ripgrep: the same thread, its accents too', viaRg.results)
  const greek = writeLog(rg, 'claude', { cwd: path.join(rg.home, 'w'), at: daysAgo(61), say: [['user', 'Go'], ['assistant', 'Καλημέρα κόσμε']] })
  ok((await rg.api(`/find?q=${encodeURIComponent('καλημερα')}`)).results[0]?.sessionId === greek.id, 'accents of another script too, which ripgrep isn\'t asked about')
  const [two, day] = [uuid(), daysAgo(62)]
  writeLog(rg, 'codex', { id: two, cwd: path.join(rg.home, 'w'), at: day, say: [['user', 'Go'], ['assistant', 'The capybara.']] })
  writeLog(rg, 'codex', { id: two, cwd: path.join(rg.home, 'w'), at: day + 86400000, say: [['user', 'Go'], ['assistant', 'The hippopotamus.']] })
  ok((await rg.api('/find?q=capybara%20hippopotamus')).results[0]?.sessionId === two, 'a conversation in two logs is found by a word from each')
  ok((await rg.api(`/find?q=${encodeURIComponent('(a+b)')}`)).results.length === 1, 'and signs in what\'s typed are only signs')

  // ---------- Whoever asked goes away ----------
  const big = path.join(slow.home, '.claude', 'projects', 'big')
  fs.mkdirSync(big, { recursive: true })
  const line = `${JSON.stringify({ type: 'assistant', cwd: slow.home, message: { role: 'assistant', content: [{ type: 'text', text: 'walru '.repeat(2000) }] } })}\n`.repeat(400)
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(big, `${uuid()}.jsonl`), line)
  for (let i = 0; i < 4; i++) { const ctl = new AbortController(); const asked = fetch(`${slow.url}/api/find?q=walrus&all=1`, { signal: ctl.signal }).catch(() => null); await sleep(60); ctl.abort(); await asked }
  const t0 = Date.now()
  await slow.api('/find?q=anything&id=none-such-1')
  ok(Date.now() - t0 < 1500, 'looks nobody waits for any more end, and don\'t hold up the next', Date.now() - t0)
} catch (e) { ok(false, 'the test ran to its end', e.stack || e.message) } finally { for (const k of kits) await k.stop() }
done()
