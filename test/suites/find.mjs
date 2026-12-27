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
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, TEST } from '../lib/harness.mjs'
import { writeLog, writeArchive, daysAgo, uuid } from '../lib/findlogs.mjs'
import { parse, marks, sentence, hasAll } from '../../shared/findwords.js'
import { cleanAnswer } from '../../shared/findclean.js'
import { agyUserText } from '../../server/otherlogs.js'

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
  const LOGS = { codex: 'marmalade', gemini: 'persimmon', agy: 'tamarind', qwen: 'rambutan', copilot: 'dragonfruit', cursor: 'elderberry', grok: 'mulberry', chat: 'gooseberry' }
  const made = {}
  for (const [kind, word] of Object.entries(LOGS)) made[kind] = writeLog(kit, kind, { cwd: kind === 'chat' ? path.join(kit.data, 'chats') : h(`${kind}-work`), at: daysAgo(5), say: [['user', `Start the ${kind} job`], ['assistant', `Done: the ${word} recipe is in the second file.`]] })
  // (Antigravity CLI's logs don't say their folder: only those of agents Bridge AI has, or had.)
  ok((await find('tamarind')).results.length === 0 && (await find('tamarind')).partial.some((x) => x.code === 'agyOnly'), 'an Antigravity CLI conversation Bridge AI has no agent for isn\'t shown, as it may be a question of Bridge AI\'s own, and that\'s said')
  writeArchive(kit, [{ kind: 'agy', sessionId: made.agy.id, cwd: made.agy.cwd, label: 'Fruit', at: daysAgo(5) }])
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
  ok((await find('mulberry')).results[0].fullCwd === path.join(kit.home, 'grok-work'), 'Grok Build\'s too, from the name of the folder it keeps them in', (await find('mulberry')).results[0])
  writeLog(kit, 'grok', { cwd: h('grok-work'), at: daysAgo(4), say: [['user', 'Look into it'], ['assistant', 'The cloudberry jam.']], more: { session_kind: 'subagent' } })
  ok((await find('cloudberry')).results.length === 0, 'a conversation of one of its subagents isn\'t one of yours')
  ok((await find('elderberry')).results[0].cant === 'folder', 'and one whose log doesn\'t say its folder says it can\'t be resumed from here')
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

  // What Bridge AI asked an agent for itself, where the log doesn't name its folder: Cursor Agent's folder
  // names, an older Gemini CLI's (the path as SHA-256), Antigravity CLI's (nothing), and what a run of
  // Computer Use is told first.
  const consult = path.join(kit.data, 'consult')
  const run = path.join(kit.data, 'computer-use', 'runs', 'r1', 'work')
  fs.mkdirSync(run, { recursive: true })
  const hashed = (cwd, words) => { const id = uuid(); const d = path.join(kit.home, '.gemini', 'tmp', crypto.createHash('sha256').update(cwd).digest('hex'), 'chats'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `session-2026-01-02T03-04-${id.slice(0, 8)}.jsonl`), `${JSON.stringify({ sessionId: id })}\n${JSON.stringify({ id: 'a', type: 'user', content: words })}\n`); return id }
  for (const cwd of [consult, run]) { writeLog(kit, 'cursor', { cwd, say: secret('zebrafish') }); hashed(cwd, 'The zebrafish mail') }
  writeLog(kit, 'agy', { cwd: consult, say: [['user', 'Summarize this mail: zebrafish'], ['assistant', 'zebrafish']] })
  hashed(path.join(kit.home, 'gone'), 'You are Bridge AI\'s Computer Use. You work a person\'s computer for them through the computer tool: zebrafish')
  const old = hashed(h('old-gemini'), 'A zebrafish of yours')
  const zebra = await find('zebrafish')
  ok(zebra.results.length === 1 && zebra.results[0].sessionId === old, 'nor what Bridge AI asked Cursor Agent, Gemini CLI or Antigravity CLI for itself, or Computer Use did; an old conversation of yours is', zebra.results.map((x) => [x.kind, x.first]))
  // A bot's run in the closed ones' list: its log says whose it is, in the quick look too.
  const bot = uuid()
  writeLog(kit, 'claude', { id: bot, cwd: billing, say: [['user', "You're Scout, Tester's bot in Slack, set up in Bridge AI: you answer people in Acme for them. xerus"], ['assistant', 'xerus for Pat']] })
  writeArchive(kit, [{ kind: 'claude', sessionId: bot, cwd: billing, label: 'Answer: xerus', preview: 'xerus for Pat', workspace: 'Bots' }])
  ok(!(await find('xerus')).results.length && !(await find('xerus', '&names=1')).results.length && !(await find('', '&limit=100')).results.some((x) => x.sessionId === bot), 'a bot\'s run among the closed agents isn\'t listed either')
  if (process.platform !== 'win32') {
    const away = path.join(kit.dir, 'away')
    fs.mkdirSync(path.join(away, 'chats'), { recursive: true })
    fs.writeFileSync(path.join(away, 'chats', `${uuid()}.jsonl`), `${JSON.stringify({ uuid: 'u', type: 'user', cwd: billing, message: { parts: [{ text: 'yellowfin' }] } })}\n`)
    fs.symlinkSync(away, path.join(kit.home, '.qwen', 'projects', 'link'))
    ok(!(await find('yellowfin')).results.length, 'nor a log in a folder that\'s only linked to from an agent\'s')
  }

  // ---------- Logs of a shape nobody writes ----------
  writeLog(kit, 'claude', { cwd: billing, say: [['user', 'Go'], ['assistant', 'The vulture is here.']] })
  const odd = [
    ...[{ a: 1 }, 7, ['/x']].map((cwd) => { const f = path.join(kit.home, '.claude', 'projects', 'odd', `${uuid()}.jsonl`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'odd vulture' } })}\n`); return f }),
    writeLog(kit, 'codex', { cwd: { a: 1 }, more: { git: { branch: { a: 1 } } }, say: secret('vulture') }).file,
    writeLog(kit, 'codex', { cwd: billing, more: { id: { a: 1 } }, say: secret('vulture') }).file,
  ]
  const around = await find('vulture')
  ok(around.results.some((x) => x.fullCwd === billing) && around.results.every((x) => (x.fullCwd === null || typeof x.fullCwd === 'string') && (x.branch === null || typeof x.branch === 'string')) && (await find('')).results.length > 0, 'a folder, branch or id that isn\'t words doesn\'t stop a look, nor come out of it', around)
  for (const f of odd) fs.unlinkSync(f)
  const dash = '--dangerously-skip-permissions'
  writeLog(kit, 'claude', { id: dash, cwd: billing, say: secret('lammergeier') })
  writeLog(kit, 'codex', { cwd: billing, more: { id: '--dangerously-bypass-approvals-and-sandbox' }, say: secret('lammergeier') })
  const not = async (route, body) => (await fetch(`${kit.url}/api${route}`, { ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) })).json()
  ok(!(await find('lammergeier')).results.length && /isn't a conversation/.test((await not(`/find?id=${dash}`)).error) && /can't be resumed/.test((await not('/sessions/resume', { kind: 'claude', sessionId: dash, cwd: billing })).error), 'an id an agent\'s command line would take for an option is no conversation, and isn\'t resumed')
  // Too long to be read whole: not read, and counted.
  const huge = path.join(kit.home, '.gemini', 'tmp', 'huge', 'chats', 'session-2026-01-02T03-04-aaaaaaaa.json')
  fs.mkdirSync(path.dirname(huge), { recursive: true })
  fs.writeFileSync(huge, JSON.stringify({ sessionId: uuid(), messages: [{ id: 'a', type: 'user', content: `The lammergeier${' x'.repeat(17 * 1024 * 1024)}` }] }))
  const long = await find('lammergeier')
  ok(!long.results.length && long.partial.some((x) => x.code === 'unread' && x.n === 1), 'a Gemini CLI conversation too long to read is counted as unread', long.partial)
  fs.unlinkSync(huge)
  if (typeof zlib.zstdCompressSync === 'function') {
    // (Letters by chance hardly pack: over 32 MB on disk, under 64 MB unpacked.)
    const pack = writeLog(kit, 'codex', { cwd: billing, say: [['user', 'Go'], ['assistant', `The lammergeier. ${crypto.randomBytes(36 * 1024 * 1024).toString('base64')}`]] })
    fs.writeFileSync(`${pack.file}.zst`, zlib.zstdCompressSync(fs.readFileSync(pack.file)))
    fs.unlinkSync(pack.file)
    const of = fs.statSync(`${pack.file}.zst`).size
    const p1 = await find('lammergeier')
    ok(of > 32 * 1024 * 1024 && !p1.results.length && p1.partial.some((x) => x.code === 'unread' && x.n === 1), 'and so is a packed Codex one, without reading it', [of, p1.partial])
    fs.unlinkSync(`${pack.file}.zst`)
  }
  // One very long message: the server answers others meanwhile.
  const wide = path.join(kit.home, '.claude', 'projects', 'wide', `${uuid()}.jsonl`)
  fs.mkdirSync(path.dirname(wide), { recursive: true })
  fs.writeFileSync(wide, `${JSON.stringify({ type: 'user', cwd: billing, message: { role: 'user', content: 'Go' } })}\n${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `${'xw é'.repeat(3000000)}. The quagga and the okapi.` }] } })}\n`)
  const quagga = await find('quagga okapi')
  const t2 = Date.now()
  const xw = await find('xw')
  const took = Date.now() - t2
  ok(marked(quagga.results[0]?.why).join() === 'quagga,okapi' && xw.results.length === 1 && took < 1800, 'a message of millions of words is looked through in a moment, to its end', [took, quagga.results[0]?.why])
  fs.unlinkSync(wide)
  const t3 = Date.now()
  agyUserText('<ADDITIONAL_METADATA>'.repeat(50000))
  ok(Date.now() - t3 < 200 && agyUserText('a<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>b<USER_SETTINGS_CHANGE>y</USER_SETTINGS_CHANGE>c<ADDITIONAL_METADATA>d') === 'abc<ADDITIONAL_METADATA>d', 'what Antigravity CLI wraps a message in is taken off, however many openings it has', Date.now() - t3)

  // ---------- What another computer says is cleaned (src/finder.js, for every computer's) ----------
  const row = { kind: 'claude', sessionId: uuid(), archiveId: 'a1b2c3d4e5', name: 'Fine', last: 5, why: { where: 'said', role: 'user', text: 'a walrus', marks: [[2, 6]] } }
  ok(JSON.stringify(cleanAnswer({ results: [row] }).results[0].why.marks) === '[[2,6]]' && cleanAnswer({ results: [row] }).results[0].archiveId === 'a1b2c3d4e5', 'a computer\'s answer comes through as it is')
  const bad = cleanAnswer({ total: 'x', partial: [{ code: 'namesOnly', kinds: { a: 1 } }, { code: '<b>' }, null], results: [
    { ...row, archiveId: '../../../../api/prompts/x', paneId: '../x', oldPaneId: {}, name: { a: 1 }, branch: 'b\n\u001b[31m\u202ex', fullCwd: ['x'], last: 9e15, extra: 'x', why: { where: 'said', text: 'x'.repeat(5000), marks: [[-1, 4], [0, 1e9], 'x', ...Array.from({ length: 90 }, (_, i) => [i * 2, 1])] } },
    { ...row, sessionId: '--dangerously-skip-permissions' }, { ...row, kind: 7 }, null, 'x', ...Array.from({ length: 5000 }, () => row)] })
  const b0 = bad.results[0]
  ok(bad.results.length <= 100 && bad.results.every((x) => x.sessionId === row.sessionId) && b0.archiveId === null && b0.paneId === null && b0.oldPaneId === null && b0.name === null && b0.fullCwd === null && !('extra' in b0) && b0.last <= Date.now(), 'an id, a type or a time that isn\'t one is left out, and so are rows past 100', b0)
  ok(b0.branch === 'b  [31m x' && b0.why.text.length <= 600 && b0.why.marks.length <= 40 && b0.why.marks.every(([a, n]) => a >= 0 && a + n <= b0.why.text.length) && bad.partial.length === 1 && !bad.partial[0].kinds.length && !cleanAnswer(null).results.length && !cleanAnswer({ results: { length: 9 } }).results.length, 'texts, marks and notes are kept to their size, with no signs that aren\'t words', [b0.branch, b0.why.marks.length, bad.partial])

  // ---------- Who may ask: nobody /api/search turns away ----------
  // (Raw: the harness puts the kit's key on what it fetches.)
  const raw = (route, headers) => new Promise((resolve, reject) => { http.get(`${kit.url}${route}`, { headers }, (r) => { r.resume(); resolve(r.statusCode) }).on('error', reject) })
  for (const [how, headers] of [['no key', {}], ['a wrong key', { authorization: 'Bearer nope' }], ['another site', { origin: 'https://example.com', 'sec-fetch-site': 'cross-site' }]]) {
    const [f, s] = [await raw('/api/find?q=walrus', headers), await raw('/api/search?q=walrus', headers)]
    ok(f === s && f >= 401 && f <= 403, `${how}: turned away, as /api/search does`, [f, s])
  }

  const cache = await Promise.all(['find', 'search'].map((x) => fetch(`${kit.url}/api/${x}?q=walrus`).then((r) => r.headers.get('cache-control'))))
  ok(cache.join() === 'no-store,no-store', 'and nothing found is kept by a browser', cache)

  // ---------- A bot's conversation, once its own record is gone ----------
  // (A copy of a conversation of yours, which begins with your words: only its id says it's the bot's.)
  const desk = await start('find-desk')
  await desk.api('/setup', { name: 'Tester' })
  await desk.api('/bots', { name: 'Scout' })
  const [yours, copy] = [uuid(), uuid()]
  const said2 = [['user', 'Fix my totals'], ['assistant', 'The wolverine is done.']]
  for (const id of [yours, copy]) writeLog(desk, 'claude', { id, cwd: path.join(desk.home, 'w'), say: said2 })
  await desk.restart(() => {
    const d = path.join(desk.data, 'bots', 'b1', 'trace')
    fs.mkdirSync(d, { recursive: true })
    const base = { v: 2, bot: 'b1', q: 'q1', conv: 'C1:1', channel: 'C1', prev: null }
    fs.writeFileSync(path.join(d, '2024-01.jsonl'), [{ at: '2024-01-02T00:00:00.000Z', type: 'question', ...base, text: 'x' }, { at: '2024-01-02T00:00:01.000Z', type: 'run.started', ...base, helper: 'h1', agent: 'claude', from: yours, session: copy }, { at: '2024-01-02T00:00:02.000Z', type: 'run.finished', ...base, helper: 'h1', agent: 'claude', end: 'finished', session: copy, cwd: '/x' }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  })
  await until(async () => !fs.existsSync(path.join(desk.data, 'bots', 'b1', 'trace', '2024-01.jsonl')), 15000)
  await desk.restart()
  const left = await desk.api('/find?q=wolverine')
  ok(!fs.existsSync(path.join(desk.data, 'bots', 'b1', 'trace', '2024-01.jsonl')) && left.results.length === 1 && left.results[0].sessionId === yours, 'a bot\'s copy of your conversation stays out after its record\'s time ran out, and yours is found', left.results.map((x) => x.sessionId === copy))
  ok(fs.readFileSync(path.join(desk.data, 'front-desk', 'runs.txt'), 'utf8') === `${copy}\n`, 'by its id alone')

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
  // Two that look at everything: one at a time, so another search has a place meanwhile.
  const ended = []
  const deep = [1, 2].map((n) => slow.api('/find?q=walrusz&all=1').then(() => ended.push(n)))
  await sleep(30)
  await slow.api('/find?q=anything')
  ok(ended.length === 0, 'a search isn\'t held up by two that look at everything', ended)
  await Promise.all(deep)
  for (let i = 0; i < 4; i++) { const ctl = new AbortController(); const asked = fetch(`${slow.url}/api/find?q=walrus&all=1`, { signal: ctl.signal }).catch(() => null); await sleep(60); ctl.abort(); await asked }
  const t0 = Date.now()
  await slow.api('/find?q=anything&id=none-such-1')
  ok(Date.now() - t0 < 1500, 'looks nobody waits for any more end, and don\'t hold up the next', Date.now() - t0)
} catch (e) { ok(false, 'the test ran to its end', e.stack || e.message) } finally { for (const k of kits) await k.stop() }
done()
