// Codex and Antigravity CLI as they are now, step by step beside Claude Code (what each writes is
// from openai/codex 0.150 to 0.180 and Antigravity CLI's docs and changelog, 1.6):
//   in this process: Codex's logs. Its current models' code mode (each call an exec of JavaScript,
//   the steps it took logged beside it): each command, edit and plan as a step, once, its diffs, and
//   a patch that didn't apply counted as nothing; its older history, without those; 0.174's and
//   0.160's calls, as they were; a turn that ended in an error, said, and its limits.
import fs from 'node:fs'
import path from 'node:path'
import { checks, OUT, IS_WIN } from '../lib/harness.mjs'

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

process.exit(done().fail ? 1 : 0)
