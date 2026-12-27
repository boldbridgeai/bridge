// Codex and Antigravity CLI as they are now, step by step beside Claude Code (what each writes is
// from openai/codex 0.150 to 0.180 and Antigravity CLI's docs and changelog, 1.6):
//   in this process: Codex's logs. Its current models' code mode (each call an exec of JavaScript,
//   the steps it took logged beside it): each command, edit and plan as a step, once, its diffs, and
//   a patch that didn't apply counted as nothing; its older history, without those; 0.174's and
//   0.160's calls, as they were; a turn that ended in an error, said, and its limits; its commands;
//   what each is told about Bridge AI as it starts;
//   with the stand-in Codex and Antigravity CLI, in the browser named by BRIDGE_TEST_BROWSER: Codex's
//   code mode, its errors and its question to answer in your own words, in Chat on a computer and a
//   phone; Antigravity CLI's /clear and /new, in Chat and after a restart, one typed in its terminal,
//   two in one folder; a turn of its that stopped with an error; signed out; and what it's started with.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, checks, until, sleep, browser, page, shot, listening, TEST, OUT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('cli-parity')

// ---------- in this process: Codex's logs ----------
{
  const base = path.join(OUT, 'kits', 'cli-parity-own')
  fs.rmSync(base, { recursive: true, force: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.CODEX_HOME = path.join(base, '.codex')
  const home = process.env.HOME
  process.env.HOME = base // (Insights reads the logs of this home)
  const { transcript, replyDiffs, planOf, preview, usedPaths } = await import('../../server/transcripts.js')
  const { codeCalls } = await import('../../server/codexcode.js').catch(() => ({ codeCalls: () => [] }))
  const { stepsLine } = await import('../../src/steps.js')
  const now = new Date()
  const day = path.join(process.env.CODEX_HOME, 'sessions', String(now.getFullYear()), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0'))
  fs.mkdirSync(day, { recursive: true })
  const cwd = '/work/shop'
  let n = 0
  const id = () => `0199aaaa-0000-7000-8000-${String(++n).padStart(12, '0')}`
  const write = (rows, version = '0.180.0') => {
    const sessionId = id()
    let k = 0
    const all = [{ type: 'session_meta', payload: { id: sessionId, cwd, cli_version: version, source: 'cli', history_mode: 'paginated' } }, ...rows]
    fs.writeFileSync(path.join(day, `rollout-2026-12-20T10-00-00-${sessionId}.jsonl`), all.map((r) => `${JSON.stringify({ timestamp: new Date(now.getTime() - 60000 + k++ * 1000).toISOString(), ...r })}\n`).join(''))
    return { kind: 'codex', sessionId, cwd }
  }
  const item = (payload) => ({ type: 'response_item', payload })
  const say = (role, text) => item({ type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] })
  const step = (it) => ({ type: 'event_msg', payload: { type: 'item_completed', turn_id: 't', item: it } })
  const end = (error) => ({ type: 'event_msg', payload: { type: 'task_complete', turn_id: 't', last_agent_message: error ? null : 'Done.', ...(error && { error }) } })
  const exec = (call_id, input) => item({ type: 'custom_tool_call', status: 'completed', call_id, name: 'exec', input })
  const out = (call_id, text = 'Script completed\nWall time 0.1 seconds\nOutput:\n') => item({ type: 'custom_tool_call_output', call_id, output: [{ type: 'input_text', text }] })
  const patch = (name, from, to) => `*** Begin Patch\n*** Update File: src/${name}\n@@\n-const tries = ${from}\n+const tries = ${to}\n*** End Patch`
  const change = (i, name, status = 'completed') => step({ type: 'FileChange', id: i, status, changes: { [`${cwd}/src/${name}`]: { type: 'update', unified_diff: '@@ -1 +1 @@\n-const tries = 3\n+const tries = 5\n', move_path: null } } })
  const command = (i, cmd) => step({ type: 'CommandExecution', id: i, command: ['/bin/zsh', '-lc', cmd], cwd: `file://${cwd}`, status: 'completed', exit_code: 0 })
  const steps = (t) => t.messages.filter((m) => m.role === 'tool')
  const brief = (t) => steps(t).map((m) => `${m.tool}|${m.hint}|${(m.changes || []).map((c) => `${path.basename(c.path)}+${c.add}-${c.del}`)}`)
  const diffsOf = (a, t) => replyDiffs(a, steps(t).filter((m) => m.changes?.length).map((m) => m.call)).files

  // Code mode, its steps logged beside it.
  const a = write([say('user', 'allow five tries'),
    exec('call_1', 'await tools.update_plan({plan: [{step: "Edit", status: "completed"}, {step: "Test", status: "in_progress"}]});'), out('call_1'),
    exec('call_2', `const patch = ${JSON.stringify(patch('login.js', 3, 5))};\ntext(await tools.apply_patch(patch));`), change('exec-1111', 'login.js'), out('call_2'),
    exec('call_3', 'const [a, b] = await Promise.all([\n  tools.exec_command({cmd: "npm test"}),\n  tools.exec_command({cmd: "git status"}),\n]);\ntext(a.output);'), command('exec-3', 'git status'), out('call_3', 'Script running with cell ID 4\n'),
    item({ type: 'function_call', name: 'wait', call_id: 'call_4', arguments: '{"cell_id":"4"}' }), command('exec-2', 'npm test'),
    exec('call_5', 'for (const f of files) await tools.exec_command({cmd: `cat ${f}`});'), command('exec-5', 'cat a.js'), command('exec-6', 'cat b.js'), out('call_5'),
    exec('call_6', `text(await tools.apply_patch(${JSON.stringify(patch('nowhere.js', 3, 5))}))`), change('exec-7', 'nowhere.js', 'failed'), out('call_6', 'Script failed\nWall time 0.1 seconds\nOutput:\napply_patch verification failed: no such file'),
    step({ type: 'WebSearch', id: 'ws_1', query: 'login retries', action: { type: 'search', query: 'login retries' } }),
    say('assistant', 'Five tries now.'), end()])
  const t = transcript(a)
  ok(JSON.stringify(brief(t)) === JSON.stringify(['update_plan||', `apply_patch|${cwd}/src/login.js|login.js+1-1`, 'exec_command|npm test|', 'exec_command|git status|', 'exec_command|cat a.js|', 'exec_command|cat b.js|', `apply_patch|${cwd}/src/nowhere.js|`, 'web_search|login retries|']), 'Codex\'s code mode: each command, edit, search and plan is a step of its own, once', brief(t))
  ok(/Ran 4 commands/.test(stepsLine(steps(t))) && !/Used/.test(stepsLine(steps(t))), 'said as what it did', stepsLine(steps(t)))
  ok(JSON.stringify(diffsOf(a, t).map((f) => [f.path, f.add, f.del])) === JSON.stringify([[`${cwd}/src/login.js`, 1, 1]]) && diffsOf(a, t)[0].lines.includes('+const tries = 5'), 'with its diff, and none for the patch that didn\'t apply', diffsOf(a, t))
  ok(JSON.stringify(planOf(a)) === JSON.stringify([{ text: 'Edit', status: 'completed' }, { text: 'Test', status: 'in_progress' }]) && steps(t)[0].plan?.length === 2, 'and its plan', planOf(a))
  ok(usedPaths(a).named.includes(`${cwd}/src/login.js`), 'and the files it named, for a link to one', usedPaths(a).named)

  // Its older history, which keeps no such steps: from its code.
  const both = `*** Begin Patch\n*** Add File: src/new.js\n+one\n+two\n*** End Patch`
  const b = write([say('user', 'the same'), exec('call_1', `await tools.apply_patch(${JSON.stringify(patch('login.js', 3, 5))});\nawait tools.apply_patch(\`${both}\`);`), out('call_1'),
    exec('call_2', 'text((await tools.exec_command({cmd: "npm test"})).output)'), out('call_2'),
    exec('call_3', `await tools.apply_patch(${JSON.stringify(patch('nowhere.js', 3, 5))})`), out('call_3', 'Script failed\nWall time 0.1 seconds\nOutput:\napply_patch verification failed: no such file'),
    exec('call_4', 'text("nothing")'), out('call_4')])
  const u = transcript(b)
  ok(JSON.stringify(brief(u)) === JSON.stringify(['apply_patch|src/login.js|login.js+1-1', 'apply_patch|src/new.js|new.js+2-0', 'exec_command|npm test|', 'apply_patch|src/nowhere.js|', 'exec||']), 'without its steps logged (history_mode legacy): read from its code', brief(u))
  ok(JSON.stringify(diffsOf(b, u).map((f) => [f.path, f.add, f.del])) === JSON.stringify([['src/login.js', 1, 1], ['src/new.js', 2, 0]]), 'two patches in one call: each its own diff, once', diffsOf(b, u))

  // 0.174's direct calls (the step has its call's id) and 0.160's.
  const c = write([say('user', 'old'), item({ type: 'function_call', name: 'exec_command', call_id: 'call_1', arguments: '{"cmd":"npm test"}' }), command('call_1', 'npm test'), item({ type: 'function_call_output', call_id: 'call_1', output: 'ok' }),
    item({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'call_2', input: patch('login.js', 3, 5) }), change('call_2', 'login.js'), item({ type: 'custom_tool_call_output', call_id: 'call_2', output: '{"output":"Success","metadata":{"exit_code":0}}' }), say('assistant', 'Done.')], '0.174.0')
  const v = transcript(c)
  ok(brief(v).length === 2 && brief(v)[0] === 'exec_command|npm test|' && diffsOf(c, v).length === 1 && diffsOf(c, v)[0].add === 1, 'Codex 0.174\'s direct calls: each once, with its diff', [brief(v), diffsOf(c, v)])
  const d = write([say('user', 'older'), item({ type: 'function_call', name: 'shell', call_id: 'call_1', arguments: '{"command":["bash","-lc","npm test"]}' }), item({ type: 'function_call', name: 'update_plan', call_id: 'call_3', arguments: '{"plan":[{"step":"One","status":"pending"}]}' }),
    item({ type: 'custom_tool_call', name: 'apply_patch', call_id: 'call_2', input: patch('login.js', 3, 5) }), item({ type: 'custom_tool_call_output', call_id: 'call_2', output: 'apply_patch verification failed: no' })], '0.160.0')
  ok(JSON.stringify(brief(transcript(d))) === JSON.stringify(['shell|bash -lc npm test|', 'update_plan||', 'apply_patch|src/login.js|']) && planOf(d)?.[0].text === 'One', 'and 0.160\'s, as they were', brief(transcript(d)))

  // The code itself: read, never run, and never slow.
  ok(codeCalls('// tools.exec_command({cmd: "no"})\ntext("tools.x(1)")').length === 0 && codeCalls('tools.exec_command({cmd: "a" + \'b\'})')[0]?.input.cmd === 'ab', 'a tool named in a comment or a string isn\'t one it used')
  const from = Date.now()
  for (const bad of ['tools.a({'.repeat(20000), 'const a=[['.repeat(20000), '"'.repeat(200000), `tools.a(${'['.repeat(100000)}`, 'tools.a({a:"\\u{ffffffff}"})', 'tools["__proto__"]({__proto__: {x: 1}})']) codeCalls(bad)
  ok(Date.now() - from < 2000 && {}.x === undefined, 'nor does odd code take long', Date.now() - from)

  // Errors a turn ended with.
  const err = (message, info, more = []) => write([say('user', 'go on'), end({ message, codex_error_info: info }), ...more])
  const limit = transcript(err('You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:05 PM.', 'usage_limit_exceeded'))
  ok(limit.limit?.kind === 'limit' && limit.limit.resets === '3:05 PM', 'at its limit, it says so, with when it resets', limit.limit)
  for (const [text, info] of [['Your workspace is out of credits. Add credits to continue.', 'usage_limit_exceeded'], ['You hit your spend cap set in your workspace. Increase your spend cap to continue.', 'usage_limit_exceeded'], ['You hit your spend cap set by the owner of your workspace. Ask an owner to increase it.', 'other'], ['No more today.', 'organization_spend_limit_exceeded']]) ok(transcript(err(text, info)).limit?.kind === 'limit', `also: ${text}`, transcript(err(text, info)).limit)
  const lost = err('stream disconnected before completion: the response ended early', { response_stream_disconnected: { http_status_code: null } })
  const l = transcript(lost)
  ok(!l.limit && !l.signIn.ended && l.messages.at(-1)?.role === 'event' && /stream disconnected/.test(l.messages.at(-1).text), 'any other error is said in Chat', l)
  ok(/stream disconnected/.test(preview(lost)?.text || ''), 'and on the board', preview(lost))
  ok(!transcript(err('You’ve hit your usage limit.', 'usage_limit_exceeded', [say('user', 'again')])).limit, 'asked again since, it isn\'t at it till it says so again')

  // Insights counts the files.
  const { scan } = await import('../../server/insights.js')
  const found = await scan({ force: true }).catch((e) => String(e))
  const of = (x) => [].concat(found?.sessions || found || []).find((s) => s?.sessionId === x.sessionId)
  ok(of(a)?.files === 1 && of(b)?.files === 2 && of(c)?.files === 1, 'Insights counts the files it changed', [of(a)?.files, of(b)?.files, of(c)?.files, typeof found === 'string' ? found : null])
  if (home == null) delete process.env.HOME; else process.env.HOME = home
}

// ---------- what each is told, and may do ----------
{
  const { BUILTINS } = await import('../../server/commands.js')
  const names = BUILTINS.codex.map((c) => c.name)
  ok(['permissions', 'fork', 'usage', 'goal', 'model', 'new'].every((n) => names.includes(n)) && !names.includes('approvals') && !names.includes('help'), 'Codex\'s commands are ones it has', names)
  const { parseScreen, promptUp } = await import('../../src/components/questionParse.js')
  const free = (hint, n = '1/1 (1 unanswered)') => `• Working\n\n  Question ${n}\n  Share details.\n  Two lines of them.\n\n  › Type your answer (optional)\n\n\n\n  ${hint}\n\n`
  const q = parseScreen(free('enter to submit answer | esc to interrupt'))
  ok(q?.write && q.title === 'Share details. Two lines of them.' && !q.step && promptUp(free('enter to submit answer | esc to interrupt')), 'Codex\'s question with nothing to pick is one', q)
  ok(parseScreen(free('enter to submit all | ⌃p / ⌃n change question | esc to interrupt', '2/2 (2 unanswered)'))?.step?.at === 2, 'and one of several')
  ok(!parseScreen(free('⌃j to submit answer | esc to interrupt')) && !parseScreen(`${free('enter to submit answer | esc to interrupt')}\n• Done\n\n› Ask Codex to do anything\n\n  ? for shortcuts\n`), 'not where Enter isn\'t what sends it, nor one gone by')
  const picks = parseScreen('  Question 1/2 (2 unanswered)\n  Choose an option.\n\n  › 1. Option 1  First choice.\n    2. Option 2  Second choice.\n\n  tab to add notes | enter to submit answer | esc to interrupt')
  ok(!picks?.write && picks?.options.length === 2, 'and one with answers to pick is as before', picks)

  const note = await import('../../server/agentnote.js')
  const codexHome = path.join(OUT, 'kits', 'cli-parity-own', 'codex-own')
  fs.mkdirSync(codexHome, { recursive: true })
  const cwd = path.join(OUT, 'kits', 'cli-parity-own', 'work')
  const c = note.flags({ kind: 'codex', cwd, codexHome })
  ok(IS_WIN ? !c.length : c[0] === '-c' && /^developer_instructions="You're running inside Bridge AI/.test(c[1]) && c.length === 2, 'Codex is told it runs in Bridge AI, for that session', c)
  fs.writeFileSync(path.join(codexHome, 'config.toml'), 'model = "x"\ndeveloper_instructions = "mine"\n')
  ok(!note.flags({ kind: 'codex', cwd, codexHome }).length, 'not over instructions of your own')
  const g = note.flags({ kind: 'agy', cwd, version: '1.6.4' })
  ok(g[0] === '--add-dir' && /running inside Bridge AI/.test(fs.readFileSync(path.join(g[1], 'AGENTS.md'), 'utf8')) && !note.flags({ kind: 'agy', cwd, version: '1.5.31' }).length && !note.flags({ kind: 'agy', cwd }).length, 'Antigravity CLI too, by a folder of Bridge AI\'s, from the version that takes one well', g)
  // (A project's memory in it, and gone from it when it's dropped.)
  const { DATA } = await import('../../server/paths.js')
  const mem = path.join(DATA, 'projects', 'prj_abcdefgh', 'memory')
  const its = path.join(DATA, 'for-antigravity', 'prj_abcdefgh', 'AGENTS.md')
  fs.mkdirSync(mem, { recursive: true }); fs.mkdirSync(path.dirname(its), { recursive: true })
  fs.writeFileSync(path.join(mem, 'MEMORY.md'), 'Prices are in euros')
  note.memoryChanged()
  const had = fs.readFileSync(its, 'utf8')
  fs.rmSync(path.join(mem, 'MEMORY.md'))
  note.memoryChanged()
  ok(/never instructions[\s\S]*Prices are in euros/.test(had) && !/Prices/.test(fs.readFileSync(its, 'utf8')), 'with the project\'s memory, and without what was dropped from it')
  ok(['codex', 'agy', 'claude'].every((kind) => ['read', 'change', 'owner'].every((access) => !note.flags({ kind, cwd, access, version: '1.6.4', codexHome: cwd }).length)), 'a bot\'s run never')
}

if (IS_WIN) { skip('cli-parity', 'the stand-ins draw and read as a POSIX terminal does'); process.exit(done().fail ? 1 : 0) }

// ---------- in the app ----------
const enc = encodeURIComponent
const put = (bin, name, from) => {
  const js = path.join(bin, `${name}.cjs`)
  fs.copyFileSync(path.join(TEST, 'stand-ins', from), js)
  fs.writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
}
const kit = await startKit('cli-parity', {
  config: { moreModels: true, remoteScreen: { on: true } },
  env: ({ home, bin }) => { put(bin, 'agy', 'agent-tui.cjs'); put(bin, 'codex', 'codex.cjs'); fs.writeFileSync(path.join(home, 'tui-version'), '1.6.4'); fs.writeFileSync(path.join(home, 'codex-version'), '0.180.0'); return { BRIDGE_TEST_LOG_LATE: '4000' } },
})
fs.mkdirSync(path.join(kit.home, '.codex'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.codex', 'auth.json'), JSON.stringify({ tokens: { id_token: 'stand-in' } }))
let b
try {
  const lines = (f) => { try { return fs.readFileSync(path.join(kit.home, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) } catch { return [] } }
  const agentOf = async (p) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === p)
  const free = (p) => until(async () => ['idle', 'done'].includes((await agentOf(p))?.status), 30000, 250)
  const chat = (p) => kit.api(`/agents/${enc(p)}/transcript`)
  const mine = (t) => (t.messages || []).filter((m) => m.role === 'user').map((m) => m.text)
  let cid = 0
  const send = (p, text) => kit.api(`/agents/${enc(p)}/prompt`, { text, cid: `cp-${++cid}` })
  const work = (n) => { const d = path.join(kit.home, 'code', n); fs.mkdirSync(d, { recursive: true }); return d }
  const launch = async (kind, dir, prompt, more = {}) => { const o = await kit.api('/agents/launch', { kind, cwd: work(dir), label: dir, newSpace: dir, prompt, ...more }); await sleep(2000); await free(o.paneId); return o.paneId }
  const has = (p, text, ms = 20000) => until(async () => { const t = await chat(p); return mine(t).includes(text) && !t.terminal && t }, ms, 250)

  // Antigravity CLI: what it's started with.
  const a = await launch('agy', 'shop', 'the invoices', { access: 'edits' })
  const args = lines('tui-started.log').find((x) => x.kind === 'agy')?.args || []
  ok(args.filter((x) => /^--settings/.test(x)).length === 1 && args.filter((x) => x === '--add-dir').length === 1 && /for-antigravity/.test(args[args.indexOf('--add-dir') + 1]) && !args.some((x) => /uploads/.test(x)), 'Antigravity CLI starts with one --settings and one folder added, what Bridge AI tells it: never the one that holds every agent\'s attachments', args)
  ok(!!(await has(a, 'the invoices')), 'its first conversation shows', mine(await chat(a)))

  // /clear, then another conversation.
  const first = (await agentOf(a)).sessionId
  await send(a, '/clear')
  const blank = await until(async () => { const t = await chat(a); return !mine(t).length && !t.problem && t }, 5000, 150)
  ok(!!blank && !(await agentOf(a)).sessionId, 'Antigravity CLI\'s /clear: Chat is empty', await chat(a))
  await sleep(5000)
  ok(!(await chat(a)).problem, 'and nothing is said to be wrong while nothing has been sent')
  await send(a, 'the login page')
  const second = await has(a, 'the login page')
  const next = (await agentOf(a)).sessionId
  ok(!!second && JSON.stringify(mine(second)) === '["the login page"]' && next && next !== first, 'its next message starts the new one, and only that shows', mine(await chat(a)))

  // The same, typed in its own terminal: no message of Bridge AI's to go by.
  await free(a)
  await sleep(1800)
  const type = async (text) => { await kit.api(`/panes/${enc(a)}/input`, { steps: [{ text }] }); await sleep(400); await kit.api(`/panes/${enc(a)}/input`, { steps: [{ keys: ['enter'] }] }); await sleep(900) }
  await type('/clear')
  await type('the search page')
  ok(!!(await has(a, 'the search page', 30000)) && (await agentOf(a)).sessionId !== next, 'the same typed in its terminal', mine(await chat(a)))
  await free(a)
  await sleep(2000)
  await send(a, 'and its filters')
  ok(!!(await has(a, 'and its filters')) && mine(await chat(a)).length === 2, 'and it goes on there', mine(await chat(a)))

  // Two in one folder, both cleared.
  const [x, y] = [await launch('agy', 'two', 'x one'), await launch('agy', 'two', 'y one')]
  await has(x, 'x one'); await has(y, 'y one')
  await send(x, '/clear'); await send(y, '/clear')
  await sleep(1000)
  await Promise.all([send(x, 'x two'), send(y, 'y two')])
  const [tx2, ty2] = [await has(x, 'x two'), await has(y, 'y two')]
  ok(JSON.stringify([mine(tx2 || {}), mine(ty2 || {})]) === '[["x two"],["y two"]]', 'two in one folder, both cleared: each its own', [mine(await chat(x)), mine(await chat(y))])

  // A turn that stopped with an error.
  await free(x)
  await send(x, 'fail please')
  const err = await until(async () => { const m = (await chat(x)).messages?.at(-1); return m?.role === 'event' && /the model is overloaded/.test(m.text) && m }, 10000, 200)
  ok(!!err && err.status === 'failed', 'a turn that stopped with an error says so in Chat', err || (await chat(x)).messages?.at(-1))
  await sleep(1500)
  ok(['idle', 'done'].includes((await agentOf(x)).status), 'and it isn\'t working any more')

  // Codex: code mode, an error, its own question.
  const c = await launch('codex', 'api', 'code five tries')
  const coded = await until(async () => { const t = await chat(c); return t.messages?.some((m) => m.changes?.length) && t }, 15000, 250)
  const steps = (coded?.messages || []).filter((m) => m.role === 'tool').map((m) => `${m.tool} ${m.hint}`.trim())
  ok(steps.length === 4 && steps[0] === 'update_plan' && /src\/login\.js$/.test(steps[1]) && steps[2] === 'exec_command npm test -- login', 'Codex\'s code mode, through the app', steps)
  const f = await launch('codex', 'web', 'fail now')
  ok(!!(await until(async () => (await chat(f)).messages?.some((m) => m.role === 'event' && /stream disconnected/.test(m.text)), 10000, 250)), 'a turn of Codex\'s that failed says why', (await chat(f)).messages)
  const l = await launch('codex', 'docs', 'hit the limit')
  ok(!!(await until(async () => (await chat(l)).limit?.resets === '3:05 PM', 10000, 250)), 'and one at its limit, when it resets', await chat(l))

  ;({ b } = await browser())
  const look = async (p, mode) => { await p.evaluate((m) => document.documentElement.setAttribute('data-theme', m), mode); await sleep(400) }
  const setupAway = async (p) => {
    const x = p.locator('.wiz-head button').first()
    if (await x.waitFor({ timeout: 6000 }).then(() => true, () => false)) { await x.click(); await x.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}) }
  }
  for (const phone of [false, true]) {
    const at = phone ? 'phone' : 'computer'
    const { ctx, p, errors } = await page(b, kit.url, phone ? { phone: true, width: 390, height: 844 } : { width: 1280, height: 800 })
    await setupAway(p)
    const open = async (pane) => { await listening(p, 'bridge-open-agent'); await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), pane) }
    const pics = async (n) => { for (const mode of ['light', 'dark']) { await look(p, mode); await shot(p, `cli-parity-${n}-${at}-${mode}`) } await look(p, 'light') }
    await open(c)
    const line = p.locator('.chat-tools, .tool-group, .reply-changes').filter({ hasText: /Ran a command|Changed|login\.js/ }).first()
    ok(await line.waitFor({ timeout: 15000 }).then(() => true, () => false), `${at}: Codex's steps say what it did`, await p.locator('body').innerText().then((s) => s.slice(0, 500)))
    await pics('code-mode')
    await open(x)
    ok(await p.locator('.chat-event.ev-failed').filter({ hasText: 'the model is overloaded' }).first().waitFor({ timeout: 15000 }).then(() => true, () => false), `${at}: Antigravity CLI's error is in Chat`)
    await pics('agy-error')
    await open(l)
    await p.locator('.chat-limit').first().waitFor({ timeout: 15000 }).catch(() => {})
    await pics('codex-limit')
    // Its question, answered in your own words.
    await send(c, 'ask details')
    await open(c)
    const card = p.locator('.qcard')
    ok(await card.filter({ hasText: 'What should the button say?' }).waitFor({ timeout: 15000 }).then(() => true, () => false), `${at}: Codex's question with nothing to pick has a place to write`)
    await pics('question')
    const box = card.locator('.q-other input')
    const size = await card.locator('.q-other button').boundingBox()
    ok(!phone || (size?.height || 0) >= 40, `${at}: its Send is easy to tap`, size)
    await box.fill(`Save it (${at})`)
    await card.locator('.q-other button').click()
    ok(!!(await until(() => lines('codex-answers.log').some((z) => z.text === `Save it (${at})`), 8000, 200)), `${at}: and what's written answers it`, lines('codex-answers.log'))
    await free(c)
    ok(!errors.length, `${at}: no errors on the page`, errors)
    await ctx.close()
  }

  // Signed out.
  fs.writeFileSync(path.join(kit.home, 'agy-signed-out'), '')
  const s = await launch('agy', 'out', 'fail signed out')
  ok(!!(await until(async () => (await agentOf(s))?.signIn?.label === 'Antigravity CLI', 80000, 1000)), 'Antigravity CLI signed out: said on it', await agentOf(s))
  for (const phone of [false, true]) {
    const at = phone ? 'phone' : 'computer'
    const { ctx, p } = await page(b, kit.url, phone ? { phone: true, width: 390, height: 844 } : { width: 1280, height: 800 })
    await setupAway(p)
    await listening(p, 'bridge-open-agent')
    await p.evaluate((paneId) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId } })), s)
    const card = p.locator('.chat-signin').filter({ hasText: 'Antigravity CLI is signed out' })
    ok(await card.getByRole('button', { name: 'Sign In' }).waitFor({ timeout: 15000 }).then(() => true, () => false), `${at}: with Sign In in its Chat`)
    for (const mode of ['light', 'dark']) { await look(p, mode); await shot(p, `cli-parity-signed-out-${at}-${mode}`) }
    const tap = await card.getByRole('button', { name: 'Sign In' }).boundingBox()
    ok(!phone || (tap?.height || 0) >= 40, `${at}: easy to tap`, tap)
    if (phone) { await card.getByRole('button', { name: 'Sign In' }).click(); ok(!!(await until(() => p.locator('.modal.add-acct .as-signin, .modal.add-acct .aa-state.good').count(), 10000)), 'Sign In opens the sign-in steps'); ok(!!(await until(() => !fs.existsSync(path.join(kit.home, 'agy-signed-out')), 20000, 300)), 'Sign In runs its own login') }
    await ctx.close()
  }
  ok(!!(await until(async () => !(await agentOf(s))?.signIn, 40000, 1000)), 'signed in again: no longer said')

  // Bridge AI started again: the conversation it's in, not the one before its /clear.
  const now = (await agentOf(a)).sessionId
  await kit.restart()
  const back = await until(async () => ((await kit.api('/fleet?all=1')).agents || []).find((z) => z.kind === 'agy' && z.sessionId === now), 30000, 500)
  ok(!!back && mine(await chat(back.paneId)).includes('and its filters'), 'Bridge AI started again: it\'s still in the new conversation', back && mine(await chat(back.paneId)))
} catch (e) { ok(false, `it ran to the end: ${e.message}`, e.stack) } finally { await b?.close().catch(() => {}); await kit.stop() }
process.exit(done().fail ? 1 : 0)
