// Antigravity CLI's Chat as clean as Claude Code's. The same conversation (a question, a thought,
// a file read, a search, a test run, an edit, the tests again, a reply in Markdown, a second
// question and a command) as each writes it to its own log: Claude Code's JSONL and Antigravity
// CLI's transcript_full.jsonl (server/otherlogs.js), then
//   in this process: Antigravity's read as Claude's is, message for message (your words, its
//     replies, its steps with names as Claude Code's read: Read, Search, Run, Edit; their hints, the
//     edit's changes), its thinking left out as Claude's is, a step written twice (as it's updated)
//     once, and the context it puts in as your words left out; its terminal, before its transcript
//     is found (server/termchat.js): its reply without its thinking and working lines, its tool
//     lines, its box or its hints;
//   with a server: both agents side by side, Antigravity's conversation found within moments of its
//     first message (looked for as its terminal prints, runtime/builtin.js fleet), so its Chat is
//     made from its terminal only that long; and each Chat drawn the same way, its steps
//     as the same rows, on a computer (1280 wide) and a phone (390), light and dark, with pictures of
//     both (test/.out/shots/agy-chat-*).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { startKit, checks, until, sleep, browser, page, shot, showView, listening, OUT } from '../lib/harness.mjs'
import { CLAUDE_LOG, AGY_LOG } from '../lib/agyfixtures.mjs'

const { ok, done } = checks('agy-chat')

// ---------- in this process ----------
{
  const base = path.join(OUT, 'kits', 'agy-chat-own')
  fs.rmSync(base, { recursive: true, force: true })
  process.env.BRIDGE_HOME = path.join(base, 'data')
  process.env.AGY_HOME = path.join(base, 'agy')
  const { OTHER } = await import('../../server/otherlogs.js')
  const { repliesFrom, screenEnd } = await import('../../server/termchat.js')
  const work = '/Users/someone/code/dates'
  const at = (i) => new Date(Date.UTC(2026, 11, 16, 9, 0, i * 5)).toISOString()
  const agyFile = path.join(base, 'transcript_full.jsonl')
  fs.mkdirSync(base, { recursive: true })
  fs.writeFileSync(agyFile, AGY_LOG(work, at).map((x) => JSON.stringify(x)).join('\n') + '\n')
  const agy = OTHER.agy.read(agyFile)
  const shape = (ms) => ms.map((m) => (m.role === 'tool' ? `tool ${m.tool}${m.hint ? ` · ${m.hint}` : ''}${m.changes ? ` (${m.changes.map((c) => `+${c.add} -${c.del}`).join(', ')})` : ''}` : `${m.role}: ${m.text.split('\n')[0]}`))
  const want = [
    'user: The date test fails. Can you fix it?',
    "assistant: I'll look at the test and the code it checks.",
    `tool Read · ${work}/src/date.js`,
    'tool Command · Run the date tests',
    `tool Edit · ${work}/src/date.js (+1 -1)`,
    'tool Command · Run the date tests again',
    "assistant: Fixed. `formatDate` used the computer's time zone, so the test failed west of UTC.",
    'user: Thanks. What does git status say?',
    'tool Command · Show changed files',
    'assistant: One file changed: `src/date.js`. Nothing else is staged.',
  ]
  ok(JSON.stringify(shape(agy)) === JSON.stringify(want), "Antigravity's transcript reads as Claude Code's log does: your words, its replies, its steps by plain names (Read, Command, Edit) with their hints and the edit's counts, its thinking, its own notices and the context it adds left out", shape(agy))
  ok(new Set(agy.map((m) => m.id)).size === agy.length, 'each message once, by its own id', agy.map((m) => m.id))
  // A reply where the model went on to write your next message itself (its issue 2406): cut there.
  const runaway = path.join(base, 'runaway', 'transcript_full.jsonl')
  fs.mkdirSync(path.dirname(runaway), { recursive: true })
  fs.writeFileSync(runaway, [{ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nPlan it\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Here is the plan. Reply "go" to start.\nUSER_REQUEST\n<USER_REQUEST>\ngo\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x.\n</ADDITIONAL_METADATA>\nmodel' },
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'ask_question', args: { questions: [{ question: 'Which database?', options: ['Postgres', 'SQLite'] }] } }, { name: 'mcp_github_list_issues', args: {} }, { name: 'update_steps', args: { steps: [{ title: 'a', status: 'done' }, { title: 'b', status: 'in_progress' }] } }, { name: 'browser_click', args: {} }] }].map((x) => JSON.stringify(x)).join('\n') + '\n')
  const ra = OTHER.agy.read(runaway)
  ok(JSON.stringify(shape(ra)) === JSON.stringify(['user: Plan it', 'assistant: Here is the plan. Reply "go" to start.', 'tool Question · Which database?', 'tool MCP · github list issues', 'tool Plan · 1 of 2 done', 'tool Browser click']),
    "a reply cut where the model wrote your next turn itself; a question, an MCP server's tool, its plan and a tool it doesn't name, each named plainly", shape(ra))

  // Its terminal, before its transcript is found: the reply as words.
  // (As its docs' pictures show it: antigravity.google/docs/cli/modes.)
  const screen = [
    '─'.repeat(60),
    '> The date test fails. Can you fix it?',
    '',
    'Thought for 4s',
    '',
    "  I'll look at the test and the code it checks.",
    '',
    '● Explored 1 file (src/date.js)',
    '● Ran 1 command (npm test -- date) (ctrl+o to expand)',
    '    1 failed',
    '● Edit(src/date.js) (ctrl+o to expand)',
    '  ⎿ Made 1 replacement',
    '',
    "  Fixed. formatDate used the computer's time zone.",
    '',
    '2/2 steps',
    'Running command... 3s',
    'esc to cancel',
    '─'.repeat(60),
    '> ',
    '─'.repeat(60),
    '? for shortcuts                         auto · Gemini 4 Neon · high',
  ].join('\n')
  const got = repliesFrom(screen, [{ id: 'a', text: 'The date test fails. Can you fix it?' }], 'agy')
  ok(got.a === "I'll look at the test and the code it checks.\n\nFixed. formatDate used the computer's time zone.", "from its terminal: its reply as words, without its thinking, its tool lines, its working line, its box or its hints", got)
  ok(!/for shortcuts|Thought for|Running command|esc to cancel|⎿|●|steps|1 failed/.test(screenEnd(screen, 'agy')) && /Fixed\./.test(screenEnd(screen, 'agy')), 'what its terminal shows last: the same, without its steps or chrome', screenEnd(screen, 'agy'))
  delete process.env.AGY_HOME
}

// ---------- with a server: both Chats ----------
const kit = await startKit('agy-chat', { env: { BRIDGE_TEST_LOG_LATE: '60000' } })
const { b, which } = await browser()
const tag = which === 'webkit' ? 'webkit-' : ''
const enc = encodeURIComponent
// Stand-ins that wait at their prompt and write nothing: each one's log is written here, as the
// conversation above. Antigravity's says it has begun a turn (OSC 7501) when ~/agy-turn is there.
const idle = (name, osc) => [
  "const fs = require('node:fs'), path = require('node:path'), os = require('node:os');",
  "if (process.argv.includes('--version')) { console.log('1.0.0'); process.exit(0) }",
  `process.stdout.write('${name} ready\\r\\n> ');`,
  osc ? "const t = setInterval(() => { if (fs.existsSync(path.join(os.homedir(), 'agy-turn'))) { clearInterval(t); process.stdout.write('\\x1b]7501;state=working\\x07'); setTimeout(() => process.stdout.write('\\x1b]7501;state=done\\x07'), 300) } }, 100);" : '',
  'setInterval(() => {}, 1000);',
].join('\n')
kit.program('claude', idle('Claude Code', false))
kit.program('agy', idle('Antigravity CLI', true))
fs.mkdirSync(path.join(kit.home, '.gemini', 'antigravity-cli'), { recursive: true })
fs.writeFileSync(path.join(kit.home, '.gemini', 'antigravity-cli', 'jetski_state.pbtxt'), 'signed_in: true\n')
try {
  await kit.api('/setup', { name: 'Tester' })
  await kit.api('/agents/catalog')
  const work = path.join(kit.home, 'code', 'dates')
  fs.mkdirSync(path.join(work, 'src'), { recursive: true })
  fs.writeFileSync(path.join(work, 'src', 'date.js'), 'export const formatDate = (d) => d.toISOString().slice(0, 10)\n')
  const t0 = Date.now() - 60000
  const at = (i) => new Date(t0 + i * 2000).toISOString()

  const cl = await kit.api('/agents/launch', { kind: 'claude', cwd: work, label: 'Claude Code', newSpace: 'Dates' })
  const ag = await kit.api('/agents/launch', { kind: 'agy', cwd: work, label: 'Antigravity CLI', newSpace: 'Dates' })
  const agentOf = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((x) => x.paneId === paneId)
  const sid = (await until(async () => (await agentOf(cl.paneId))?.sessionId, 15000, 200))
  const project = path.join(kit.home, '.claude', 'projects', work.replace(/[^a-zA-Z0-9]/g, '-'))
  fs.mkdirSync(project, { recursive: true })
  fs.writeFileSync(path.join(project, `${sid}.jsonl`), CLAUDE_LOG(work, at, sid).map((x) => JSON.stringify(x)).join('\n') + '\n')

  // Antigravity's transcript, written as its first message goes in, after the times Bridge AI
  // looks for it by itself as it starts (1 s, 3 s, 8 s): found as it prints, saying a turn began.
  await sleep(9000)
  const conv = crypto.randomUUID()
  const logs = path.join(kit.home, '.gemini', 'antigravity-cli', 'brain', conv, '.system_generated', 'logs')
  fs.mkdirSync(logs, { recursive: true })
  const t2 = Date.now() - 4000 // (its first step as it began: after it started)
  fs.writeFileSync(path.join(logs, 'transcript_full.jsonl'), AGY_LOG(work, (i) => new Date(t2 + i * 200).toISOString()).map((x) => JSON.stringify(x)).join('\n') + '\n')
  const t1 = Date.now()
  fs.writeFileSync(path.join(kit.home, 'agy-turn'), '')
  const found = await until(async () => (await agentOf(ag.paneId))?.sessionId === conv, 8000, 100)
  ok(!!found && Date.now() - t1 < 4000, `Antigravity's conversation is found within moments of its first turn (${Date.now() - t1} ms)`, await agentOf(ag.paneId))

  const chat = (paneId) => kit.api(`/agents/${enc(paneId)}/transcript`)
  const a = await until(async () => { const t = await chat(ag.paneId); return t.messages?.length >= 10 && t }, 10000, 200)
  const c = await until(async () => { const t = await chat(cl.paneId); return t.messages?.length >= 10 && t }, 10000, 200)
  const kinds = (t) => (t?.messages || []).map((m) => m.role).join(',')
  ok(!!a && !!c && kinds(a) === kinds(c) && !a.terminal, 'the same conversation reads as the same messages from both logs', { agy: kinds(a), claude: kinds(c) })

  // ---------- in the app: the two Chats, side by side ----------
  const views = [
    { name: '1280', o: { width: 1280, height: 900 } },
    { name: '390', o: { phone: true } },
  ]
  for (const v of views) {
    for (const mode of ['light', 'dark']) {
      const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky', ...v.o })
      const look = {}
      for (const [who, paneId] of [['claude', cl.paneId], ['agy', ag.paneId]]) {
        if (v.o.phone) {
          await p.waitForSelector('.tabbar button', { timeout: 20000 })
          await listening(p, 'bridge-open-agent')
          await p.evaluate((id) => { localStorage.setItem('cc-agent-views', JSON.stringify({ [id]: 'chat' })); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })) }, paneId)
        } else {
          await p.waitForSelector('.rail-nav-btn', { timeout: 20000 })
          await p.evaluate((id) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: id } })), paneId)
          await p.locator(`textarea[data-composer="${paneId}"]`).waitFor({ timeout: 20000 })
          await showView(p, paneId, 'chat')
        }
        await until(async () => (await p.locator('.chat .msg.assistant').count()) >= 3, 15000, 200)
        await sleep(400)
        look[who] = await p.evaluate(() => {
          const chat = document.querySelector('.chat')
          const rows = [...chat.querySelectorAll('.chat-col > *')].filter((e) => !e.classList.contains('find-dock'))
          return {
            rows: rows.map((e) => (e.classList.contains('tool-group') ? `tools ${e.querySelector('.tool-summary span')?.textContent}` : e.classList.contains('msg') ? `${e.classList.contains('user') ? 'user' : 'assistant'} ${e.querySelector('.msg-text')?.innerText.split('\n')[0]}` : e.className)),
            term: !!chat.querySelector('.term-reply, .chat-term-note'),
            code: chat.querySelectorAll('pre.code').length,
            bold: chat.querySelectorAll('.msg.assistant strong').length,
            lists: chat.querySelectorAll('.msg.assistant .md-list').length,
          }
        })
        await shot(p, `${tag}agy-chat-${who}-${v.name}-${mode}`)
      }
      const strip = (r) => r.map((x) => x.replace(/^tools (?:Bash|Command)\b/, 'tools Command').replace(/\b(?:Bash|Command)\b/g, 'Command').replace(/~\/code\/dates/, 'DIR').replace(/\/[^ ]*\/code\/dates/, 'DIR'))
      ok(!look.agy.term && look.agy.code === look.claude.code && look.agy.bold === look.claude.bold && look.agy.lists === look.claude.lists,
        `${v.name} ${mode}: Antigravity's replies are formatted as Claude's are (code, bold, lists), none from its terminal`, look)
      ok(JSON.stringify(strip(look.agy.rows)) === JSON.stringify(strip(look.claude.rows)), `${v.name} ${mode}: the same rows in the same order, its steps grouped as Claude's are`, { agy: look.agy.rows, claude: look.claude.rows })
      ok(!errors.length, `${v.name} ${mode}: no page errors`, errors)
      await ctx.close()
    }
  }
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-2500))
} finally {
  kit.stop()
  await b.close().catch(() => {})
}
process.exit(done().fail ? 1 : 0)
