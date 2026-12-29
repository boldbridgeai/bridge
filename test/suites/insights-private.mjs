// The words Insights' findings go by (server/findread.js, findings.js, insightsyou.js): what you said to
// agents, what they asked and you answered, an error's line, a conflicting file's name; and the report made
// from your conversations when you ask for one (server/report.js), with its notes. No browser.
//   Kept on this computer only, in files of yours alone, without the keys and passwords in them.
//   Given to the model you pick, and nobody else, when you ask for a report.
//   Given to Bridge AI's own pages, never to a program with only the key.
//   Never in usage statistics, a crash report, a problem report, what Bridge AI prints, or anything it
//     sends: a stand-in for the server they go to keeps all that arrives.
//   In numbers only in the list of which rules said something and why the others didn't.
//   Turning the record of your time off, and Delete This Record, take them away for good, with what was
//     found and what you did about it, also while a look at the logs is under way; what's said after
//     that is kept, and nothing from before it, though it's still in the agents' own logs.
// On a day of its own (BRIDGE_TEST_CLOCK for another).
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, until, sleep, rawFetch, testClock, asPerson, freePort, IS_WIN, ROOT } from '../lib/harness.mjs'
import * as people from '../lib/histories.mjs'
import { reportModel, plainNote } from '../lib/reportmodel.mjs'

const { ok, done } = checks('insights-private')
const clock = testClock(process.env.BRIDGE_TEST_CLOCK || '2026-12-16 15:40')
people.from(+clock.at)
const DAY = 864e5
const got = [] // all that was sent out
const port = await freePort()
const away = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c }); req.on('end', () => { got.push(`${req.url} ${JSON.stringify(req.headers)} ${b}`); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }) }).listen(port, '127.0.0.1')

// Made-up keys, put together here so no scan of this file takes them for real ones.
const KEYS = [['sk', 'proj', 'q7Rm2Xv9Lk4Tn8Wd3Yb6'].join('-'), ['ghp', 'a8Kd72mQx0Zp4Lw9Vt1Rs6Yb3Nc5Hf'].join('_'), 'Harb0r!Quay77']
// Words found nowhere else in the kit: what's looked for afterwards.
const SAID = 'Never touch the quokka ledger without a backup'
const ASKED = 'Which wombat branch should I start from?'
const FILE = 'src/numbat/index.js'
const ERROR = 'permission denied: /srv/bilby/queue'
const WORDS = [/quokka/, /wombat/, /numbat/, /bilby/]
const model = await reportModel({ notes: (c) => ({ ...plainNote(c), goal: 'Never touch the quokka ledger', done: 'The list was looked at' }), write: (g) => ({ areas: [{ name: 'The quokka ledger', text: 'The list was looked at, and the ledger left alone.', ids: g.talks.map((x) => x.id) }], well: [], wrong: [], rules: [], tries: [], prompts: [], glance: {} }) })
// Conversations with all of them, one each of these days ago.
const talk = (home, dir, ago, k) => {
  const sid = `0b0b0b0b-0000-4000-a000-${String(k).padStart(12, '0')}`
  let t = +clock.at - ago * DAY - 3 * 3600000, n = 0
  const base = () => ({ timestamp: new Date(t += 60000).toISOString(), cwd: dir, sessionId: sid, uuid: `${sid}-${n++}`, isSidechain: false })
  const you = (content, more = {}) => ({ type: 'user', ...base(), message: { role: 'user', content }, ...more })
  const it = (content) => ({ type: 'assistant', ...base(), requestId: `r${k}-${n}`, message: { id: `m${k}-${n}`, role: 'assistant', model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 4, cache_read_input_tokens: 9000, output_tokens: 80 }, content } })
  const ran = (id, command, out, bad) => [it([{ type: 'tool_use', id, name: 'Bash', input: { command } }]), you([{ type: 'tool_result', tool_use_id: id, content: out, ...(bad ? { is_error: true } : {}) }])]
  const answer = (q, a) => { const id = `q${k}-${n}`; return [it([{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question: q, header: 'Choice', options: [{ label: a }, { label: 'other' }] }] } }]), (t += 40 * 60000, you([{ type: 'tool_result', tool_use_id: id, content: `"${q}"="${a}"` }], { toolUseResult: { questions: [{ question: q }], answers: { [q]: a } } }))] }
  const lines = [
    you('Have a look at the list, please.'), it([{ type: 'text', text: 'Done.' }]),
    you(`${SAID}.`), it([{ type: 'text', text: 'Understood.' }]),
    you(`Always use the key ${KEYS[0]} for the staging calls.`), it([{ type: 'text', text: 'Understood.' }]),
    you(`Never forget the password is ${KEYS[2]} on that box.`), it([{ type: 'text', text: 'Understood.' }]),
    ...answer(ASKED, 'main'), ...answer(`Is ${KEYS[1]} the right token?`, 'yes'), ...answer('What should it sign in with?', KEYS[1]),
    ...ran(`a${k}`, './deploy', `bash: line 1: ${ERROR}`, true), ...ran(`b${k}`, './deploy', `bash: line 1: ${ERROR}/dingo (key ${KEYS[0]})`, true),
    ...ran(`c${k}`, 'git rebase origin/main', `CONFLICT (content): Merge conflict in ${FILE}\nerror: could not apply 3f2a1bc`, true),
    it([{ type: 'text', text: 'Done with that part.' }]),
  ]
  const f = path.join(home, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'), `${sid}.jsonl`)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`)
}

let home
const kit = await startKit('insights-private', {
  window: true, config: { counts: { share: true, shown: '2026-12-01' }, crashReports: { send: true } },
  env: (k) => {
    home = k.home
    const dir = path.join(home, 'code', 'harbor')
    fs.mkdirSync(dir, { recursive: true })
    for (let i = 0; i < 8; i++) talk(home, dir, 1 + i * 2, i)
    return { ...clock.env, ...model.env, BRIDGE_COUNTS_URL: `http://127.0.0.1:${port}/v1/week`, BRIDGE_CRASHES_URL: `http://127.0.0.1:${port}/v1/crash`, BRIDGE_COUNTS_FIRST_MS: '300' }
  },
})
try {
  await kit.api('/setup', { name: 'Tester' })
  const win = asPerson(kit, { testHeader: true })
  const dir = path.join(kit.data, 'insights')
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8') } catch { return '' } }
  const FILES = ['sessions.json', 'stats.json', 'findings.json', 'acted.json', 'words.json']
  const FOUND = 'quokka|wombat|numbat|bilby'
  // What findings go by, wherever it's kept; not what a write-up is made from (each conversation's first
  // messages, kept as before and said in PRIVACY.md).
  const words = () => {
    const out = []
    const under = (x, inFound) => { if (typeof x === 'string') { if (inFound && new RegExp(FOUND).test(x)) out.push(x) } else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (k !== 'prompts') under(v, inFound || k === 'found') }
    for (const f of ['sessions.json', 'stats.json']) { const j = read(f); if (j) under(JSON.parse(j), false) }
    for (const f of ['findings.json', 'acted.json']) if (new RegExp(FOUND).test(read(f))) out.push(f)
    return out
  }
  const find = async () => {
    let last
    const x = await until(async () => { last = await win('/insights/findings').catch((e) => ({ error: e.message })); return last.list && !last.updating && last }, 60000, 300)
    if (!x) throw new Error(`nothing found in a minute: ${JSON.stringify(last).slice(0, 300)}`)
    return x
  }

  const first = await find()
  const told = first.list.find((f) => f.id === 'told')
  ok(told?.text.replace(/\.$/, '') === SAID && first.list.some((f) => f.id === 'clash' && f.file === FILE), 'what you keep telling agents and the file they run into each other in are found', first.list.map((f) => f.id))
  const kept = FILES.map(read).join('\n')
  ok(new Set(words().map((w) => new RegExp(FOUND).exec(w)?.[0]).filter(Boolean)).size === 4, 'your words, a question, an error and a file\'s name are kept, on this computer', words().slice(0, 6))
  const inFound = JSON.stringify(Object.values(JSON.parse(read('sessions.json')).files).map((x) => x.s?.found))
  ok(KEYS.every((k) => !inFound.includes(k) && !read('findings.json').includes(k)), 'without the keys and passwords in them: a sentence, a question, an answer and an error that had one')
  ok(!/password|right token|sign in with|dingo/.test(inFound), 'and a sentence, question, answer or error that had one, or was about one, is not kept at all', /.{0,60}(password|right token|sign in with).{0,60}/.exec(inFound)?.[0])
  ok(KEYS.every((k) => !kept.includes(k)), 'nor is it among the first messages a conversation is named by', KEYS.filter((k) => kept.includes(k)).length)
  if (!IS_WIN) ok(['sessions.json', 'stats.json', 'findings.json'].every((f) => !fs.existsSync(path.join(dir, f)) || (fs.statSync(path.join(dir, f)).mode & 0o077) === 0), 'in files only you can read', ['sessions.json', 'stats.json', 'findings.json'].map((f) => fs.existsSync(path.join(dir, f)) && (fs.statSync(path.join(dir, f)).mode & 0o777).toString(8)))

  // ---------- Who gets them ----------
  const key = fs.readFileSync(path.join(kit.data, 'api-token'), 'utf8').trim()
  const answers = []
  for (const [p, b] of [['/api/insights/findings'], ['/api/insights/findings/again', {}], ['/api/insights/findings/not-now', { id: told?.id, key: told?.key }], ['/api/insights/findings/rule', { id: told?.id, key: told?.key, text: 'x' }], ['/api/insights/story'], ['/api/insights/story', {}], ['/api/insights/story/plan'], ['/api/insights/story/stop', {}], ['/api/insights/story/weekly', { on: true }], ['/api/insights/story/old'], ['/api/insights/story/rule', { i: 0, text: 'x' }]]) {
    const r = await rawFetch(`${kit.url}${p}`, { method: b ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: b && JSON.stringify(b) })
    const said = await r.text()
    answers.push([r.status, WORDS.some((w) => w.test(said))])
  }
  ok(answers.every(([s, w]) => s === 403 && !w), 'a program with only the key is refused them, and may put none away or save one', answers)
  const rule = await win('/insights/findings/rule', { id: told.id, key: told.key, text: `${SAID}.` })
  ok(rule.saved && /quokka/.test(read('acted.json')), 'saved as a rule by a person: that it was is kept too', rule.saved)

  // ---------- A report ----------
  const written = async () => { await win('/insights/story', { who: 'anthropic:claude-opus-4-5-20251101' }); return until(async () => { const v = await win('/insights/story'); return v.job ? null : v }, 60000, 200) }
  ok(!model.sent.length, 'your words go to no model until you ask for a report')
  const story = await written()
  ok(story?.report?.areas[0]?.name === 'The quokka ledger' && model.sent.length === 2, 'asked for: it\'s made from them', story?.error || story?.report?.areas)
  ok(!KEYS.some((k) => model.sent.some((x) => x.text.includes(k))) && /quokka/.test(model.sent[0].text), 'by the model picked, without the keys and passwords', model.sent.map((x) => x.kind))
  ok(/quokka/.test(read('story.json')) && /quokka/.test(read('notes.json')) && (IS_WIN || ['story.json', 'notes.json'].every((f) => (fs.statSync(path.join(dir, f)).mode & 0o077) === 0)), 'it and the notes for it are kept in files only you can read')

  // ---------- What leaves ----------
  await kit.api('/counts/shown', {})
  const preview = await kit.api('/counts/preview')
  ok(preview.share === true && preview.report && !WORDS.some((w) => w.test(JSON.stringify(preview))) && !/harbor/.test(JSON.stringify(preview)), 'none of it is in the usage statistics that would go', JSON.stringify(preview).slice(0, 200))
  fs.mkdirSync(path.join(kit.data, 'logs'), { recursive: true })
  fs.writeFileSync(path.join(kit.data, 'logs', 'server.log'), kit.log()) // (as the desktop app keeps it)
  ok(kit.log().length > 0 && !WORDS.some((w) => w.test(kit.log())), 'nor in what Bridge AI prints, which a crash report has the last lines of')
  await kit.api('/crashes', { kind: 'window', reason: 'oom', exitCode: 9 })
  const crash = await kit.api('/crashes/report', { kind: 'last' })
  const page = await kit.api('/crashes/report', { kind: 'ui', where: 'Insights', message: 'TypeError: x is undefined', stack: 'TypeError: x is undefined\n    at Findings' })
  ok(crash.details && page.details && !WORDS.some((w) => w.test(JSON.stringify([crash, page]))), 'nor in a crash report, of Insights itself either')
  const problem = await kit.api('/problems/preview', { cause: 'fail.agent.start' })
  ok(problem.available === true && !WORDS.some((w) => w.test(JSON.stringify(problem))), 'nor in a problem you report', JSON.stringify(problem).slice(0, 200))
  await kit.api('/problems/send', { id: problem.id }).catch(() => {})
  await kit.api('/crashes/send', { kind: 'last' }).catch(() => {})
  await until(() => got.length > 0, 8000)
  ok(got.length > 0 && !WORDS.some((w) => got.some((x) => w.test(x))) && !KEYS.some((k) => got.some((x) => x.includes(k))), `nor in anything that was sent (${got.length} arrived)`, got.map((x) => x.slice(0, 60)))

  // Why a tab says little (scripts/insights-why.mjs): each rule and how far off it was, numbers only.
  const why = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'insights-why.mjs'), kit.data], { encoding: 'utf8' })
  ok(why.status === 0 && ['told', 'asked', 'clash', 'wall', 'overnight', 'helped', 'long', 'room', 'start', 'again', 'handed', 'promised', 'yours'].every((id) => new RegExp(`^ {2}(said|nothing) +${id}\\b`, 'm').test(why.stdout)) && /^ {2}said +clash/m.test(why.stdout) && /^ {2}nothing +start +\S/m.test(why.stdout), 'which rules said something, and why each other one didn\'t, can be listed', why.stdout + why.stderr)
  ok(/^Report written .+, from \d+ conversations$/m.test(why.stdout) && /^ {2}notes +\d+ tokens in, \d+ out, 1 requests$/m.test(why.stdout) && /^ {2}parts +areas 1, well 0/m.test(why.stdout) && /^ {2}left out +\S/m.test(why.stdout), 'and what the last report read, has and left out', why.stdout.slice(-500))
  ok(!WORDS.some((w) => w.test(why.stdout)) && !/harbor|Tester/.test(why.stdout), 'with none of your words, projects or files in the list')

  // ---------- Off, on again, deleted ----------
  const cleared = async (what) => {
    const a = words()
    ok(!a.length && !['acted.json', 'story.json', 'notes.json'].some(read), `${what}: your words, what was found, what you did about it and the report with its notes are gone from the disk`, a.slice(0, 5))
    const x = await find()
    ok(!x.list.some((f) => ['told', 'asked', 'clash', 'wall', 'helped'].includes(f.id)) && !words().length, `${what}: and not read back from the agents' logs`, [x.list.map((f) => f.id), words().slice(0, 3)])
    return x
  }
  await win('/insights/you/record', { on: false })
  const off = await cleared('the record turned off')
  ok(off.basis.words === false, 'and the page is told they are not kept')
  await win('/insights/you/record', { on: true })
  await cleared('turned on again')
  ok((await win('/insights/story')).report === null, 'and there is no report on the page')
  // (A conversation from after that: its words are kept, and only its.)
  await sleep(1100)
  const nowOnKit = clock.Date.now()
  const harbor = path.join(home, 'code', 'harbor'), sid = '0c0c0c0c-0000-4000-a000-000000000001'
  const later = path.join(home, '.claude', 'projects', harbor.replace(/[^a-zA-Z0-9]/g, '-'), `${sid}.jsonl`)
  fs.writeFileSync(later, `${[
    { type: 'user', timestamp: new Date(nowOnKit).toISOString(), cwd: harbor, sessionId: sid, uuid: 'l0', message: { role: 'user', content: 'Always tell the bilby team first.' } },
    { type: 'assistant', timestamp: new Date(nowOnKit + 1000).toISOString(), cwd: harbor, sessionId: sid, uuid: 'l1', requestId: 'rl', message: { id: 'ml', role: 'assistant', model: 'claude-sonnet-4-5-20250929', usage: { input_tokens: 4, output_tokens: 9 }, content: [{ type: 'text', text: 'Yes.' }] } },
  ].map((l) => JSON.stringify(l)).join('\n')}\n`)
  await kit.api('/insights?refresh=1').catch(() => {})
  await until(() => words().length > 0, 20000)
  ok(new Set(words()).size === 1 && /bilby team/.test(words()[0]), 'what you say after that is kept, and nothing from before', words())

  // Deleted while the logs are being read and a look is under way.
  const under = [kit.api('/insights?refresh=1').catch(() => {}), win('/insights/findings/again', {}).catch(() => {})]
  await win('/insights/you/record', undefined, 'DELETE')
  await Promise.all(under)
  await until(async () => !(await win('/insights/findings')).updating, 30000)
  await cleared('Delete This Record, while the logs are being read')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-1500))
} finally {
  kit.stop()
  away.close()
  await model.close()
}
process.exit(done().fail ? 1 : 0)
