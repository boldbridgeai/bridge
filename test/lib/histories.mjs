// Five people's last month with their agents, made up, for Insights' findings (suites/insights-findings.mjs
// and insights-do.mjs): the logs Claude Code and Codex would have written, which account ran what, and the
// meetings' notes, in a kit's own folders. The same every time, counted back from the day given (from).
//   heavy: one folder, one agent, two accounts, long conversations, few meetings.
//   many: six projects, three agents, a meeting a day.
//   first: a first week, one small project.
//   mostly: a day full of meetings, an agent now and then.
//   quiet: hardly anything this month, after two busy ones.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const MIN = 60000, H = 3600000
let NOW = Date.now()
export const from = (t) => { NOW = t }
const at = (ago, h, m = 0) => { const d = new Date(NOW); d.setDate(d.getDate() - ago); d.setHours(h, m, 0, 0); return +d }
const json = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(x)) }
// The same numbers every run (mulberry32).
let again = 0 // (a month of the year before: the same month, with other numbers and names of its own)
const seeded = (b) => { let a = b + again * 101; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296 } }
const BIG = 'claude-opus-4-5-20251101', MIDDLE = 'claude-sonnet-4-5-20250929'
export const keyOf = (text) => crypto.createHash('sha1').update(text.replace(/[.;,!]+$/, '').toLowerCase()).digest('hex').slice(0, 10)
const id = (rand) => { const h = () => Math.floor(rand() * 65536).toString(16).padStart(4, '0'); return `${h()}${h()}-${h()}-4${h().slice(1)}-a${h().slice(1)}-${h()}${h()}${h()}` }

// ---------- One conversation ----------
// replies one every gap ms, each reading ctx(i) tokens; does: [[after so many replies, what]]:
// away: [[from, to]] it did nothing in (its account was stopped).
//   { say, says: what the agent said before it }, { run, out, error }, { ask, answer, waits }, { packed: [before, after] }, { limit }.
function claude(home, cwd, rand, { from, replies, gap, ctx, first, model = BIG, does = [], away = [], talks = 0 }) {
  const sid = id(rand)
  const out = []
  let t = from, n = 0
  const iso = () => new Date(t).toISOString()
  const base = () => ({ timestamp: iso(), cwd, sessionId: sid, uuid: `${sid}-${n++}`, isSidechain: false })
  const usage = (tokens) => ({ input_tokens: 4, cache_creation_input_tokens: Math.round(tokens * 0.04), cache_read_input_tokens: Math.round(tokens * 0.955), output_tokens: Math.round(tokens * 0.005) })
  const reply = (content, tokens) => out.push({ type: 'assistant', ...base(), requestId: `req_${sid}${n}`, message: { id: `msg_${sid}${n}`, role: 'assistant', model, usage: usage(tokens), content } })
  const you = (text) => out.push({ type: 'user', ...base(), message: { role: 'user', content: text } })
  you(first)
  const todo = new Map()
  for (const [i, d] of does) todo.set(i, [...(todo.get(i) || []), d])
  for (let i = 0; i < replies; i++) {
    t += gap * (0.6 + rand() * 0.8)
    for (const [a, b] of away) if (t >= a && t < b) t = b + 5 * MIN
    if (t > NOW) break
    const tokens = Math.round(ctx(i))
    // (Every so many replies, a word from you.)
    if (talks && i && i % talks === 0) { t += 40000; you(['Looks good, carry on', 'Yes', 'Now the next one', 'Show me what changed'][(i / talks) % 4]) }
    for (const d of todo.get(i) || []) {
      const tool = `toolu_${sid}${n}`
      const gives = (content, more = {}) => { t += 4000; out.push({ type: 'user', ...base(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tool, content, ...(d.error ? { is_error: true } : {}) }] }, ...more }) }
      if (d.says) reply([{ type: 'text', text: d.says }], tokens)
      if (d.say) { t += 20000; you(d.say) }
      if (d.packed) out.push({ type: 'system', subtype: 'compact_boundary', ...base(), content: 'Conversation compacted', compactMetadata: { trigger: 'auto', preTokens: d.packed[0], postTokens: d.packed[1] } })
      if (d.run) { reply([{ type: 'tool_use', id: tool, name: 'Bash', input: { command: d.run } }], tokens); gives(d.out, { toolUseResult: { stdout: d.out } }) }
      if (d.ask) {
        reply([{ type: 'tool_use', id: tool, name: 'AskUserQuestion', input: { questions: [{ question: d.ask, header: 'Branch', options: [{ label: d.answer }, { label: 'develop' }] }] } }], tokens)
        t += d.waits
        gives(`User has answered your questions: "${d.ask}"="${d.answer}". You can now continue with the user's answers in mind.`, { toolUseResult: { questions: [{ question: d.ask }], answers: { [d.ask]: d.answer } } })
      }
      if (d.limit) { out.push({ type: 'assistant', ...base(), error: 'rate_limit', isApiErrorMessage: true, message: { id: `err_${sid}`, role: 'assistant', model: '<synthetic>', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: d.limit }] } }); i = replies }
    }
    if (i < replies) reply([{ type: 'text', text: 'Done with that part.' }], tokens)
  }
  { const f = path.join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sid}.jsonl`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${out.map((l) => JSON.stringify(l)).join('\n')}\n`) }
  return { sid, from, to: t }
}
function codex(home, cwd, rand, { from, replies, gap, ctx, first }) {
  const sid = id(rand)
  let t = from
  const iso = () => new Date(t).toISOString()
  const out = [{ type: 'session_meta', timestamp: iso(), payload: { id: sid, cwd } }, { type: 'turn_context', timestamp: iso(), payload: { model: 'gpt-5.2-codex' } }, { type: 'response_item', timestamp: iso(), payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: first }] } }]
  let sum = 0
  for (let i = 0; i < replies; i++) {
    t += gap * (0.6 + rand() * 0.8)
    const x = Math.round(ctx(i)); sum += x
    const u = (k) => ({ input_tokens: Math.round(k * 0.995), cached_input_tokens: Math.round(k * 0.9), output_tokens: Math.round(k * 0.005), reasoning_output_tokens: 0, total_tokens: k })
    out.push({ type: 'response_item', timestamp: iso(), payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } }, { type: 'event_msg', timestamp: iso(), payload: { type: 'token_count', info: { last_token_usage: u(x), total_token_usage: u(sum) } } })
  }
  const d = new Date(from)
  const f = path.join(home, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'), `rollout-${d.toISOString().slice(0, 19).replace(/:/g, '-')}-${sid}.jsonl`)
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, `${out.map((l) => JSON.stringify(l)).join('\n')}\n`)
  return { sid, from, to: t }
}
const commit = (sha, what = 'Tidy the list') => ({ run: `git commit -m "${what}"`, out: `[agent/work ${sha}] ${what}\n 2 files changed, 9 insertions(+)` })
const pr = (repo, k) => ({ run: 'gh pr create --fill', out: `https://github.com/example/${repo}/pull/${k}` })
const merged = (repo, k) => ({ run: `gh pr merge ${k} --squash`, out: `Merged pull request example/${repo}#${k} (Tidy the list)` })
const conflict = (...files) => ({ run: 'git rebase origin/main', out: `Auto-merging ${files[0]}\n${files.map((f) => `CONFLICT (content): Merge conflict in ${f}`).join('\n')}\nerror: could not apply 3f2a91c... Tidy the list`, error: true })
const sha = (rand) => Math.floor(rand() * 0xfffffff).toString(16).padStart(7, 'a')
const meeting = (data, mid, { title, when, minutes, people, done = [], items, work = {} }) => {
  const d = path.join(data, 'meetings', mid)
  json(path.join(d, 'meeting.json'), { id: mid, title, status: 'done', kind: 'general', startedAt: new Date(when).toISOString(), endedAt: new Date(when + minutes * MIN).toISOString(), seconds: minutes * 60, call: 'on', hasSummary: true, event: { title, start: new Date(when).toISOString(), end: new Date(when + minutes * MIN).toISOString(), attendees: people.map((name) => `${name} <${name.split(' ')[0].toLowerCase()}@example.com>`) }, work })
  fs.writeFileSync(path.join(d, 'summary.md'), `# ${title}\n\n## Summary\n\n${done.length ? done.map((x) => `- ${x}`).join('\n') : '- Went through what is open.'}\n\n## Action items\n\n${items.map((x) => `- [ ] ${x}`).join('\n')}\n`)
}

// ---------- One folder, long conversations, two accounts ----------
export const MAIN = 'claude-default', WORK = 'claude-aaaa0001'
export function heavy({ home, data }) {
  const rand = seeded(11)
  const cwd = path.join(home, 'code', 'harbor')
  fs.mkdirSync(cwd, { recursive: true })
  const runs = {}, talks = []
  const ran = (s, who, name, k, landed) => { runs[s.sid] = [[who, s.from, s.to]]; talks.push({ sid: s.sid, name, k, landed, wrong: WRONG[k]?.[1] || null, from: s.from, to: s.to }); return s }
  const day3 = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  // Main's weekly limit: reached three times, back at 9 in the morning on the same weekday each week.
  const stops = [[at(25, 14, 10), at(23, 9)], [at(17, 16, 40), at(16, 9)], [at(11, 11, 20), at(9, 9)]]
  const hit = (k) => ({ limit: `You've hit your weekly limit · resets ${day3(stops[k][1])} at 9am` })
  const stopped = (t) => stops.some(([a, b]) => t > a - 20 * MIN && t < b)
  const ASKS = ['Add search to the archive page', 'The export leaves out the last row, fix it', 'Move the settings into their own page', 'Write tests for the sync queue', 'Make the sidebar remember its width', 'Why is the first load so slow?', 'Add a dark theme to the reports', 'Fix the flaky upload test', 'Rename the old billing fields', 'Show an error when the import fails', 'Let people undo a delete', 'Add paging to the activity list']
  // Where it went wrong in their own words: more changed than was asked for, and called done when it wasn't.
  const WRONG = {
    37: ['The last row is in the export now. I also reordered the columns and moved the header into its own function.', 'I only asked for the last row. Put the rest of the export back how it was.'],
    64: ['The sidebar keeps its width now. I lined the header up with it while I was there.', 'Why did you touch the header? Only the sidebar please.'],
    104: ['Renamed everywhere, in the code and in the database.', 'That renamed the database columns too. Undo that part, only the code.'],
    55: ['The upload test is fixed.', 'It still fails for me, about one in five. Run it twenty times before you say it is fixed.'],
    91: ['The upload test passes now.', 'Failed again on the second run. You ran it once.'],
    77: ['The first load is down to 400 ms.', 'Still slow here. You measured it with everything already cached.'],
  }
  const RULE = ['Run the tests before you commit.', 'Always run the tests before you commit', 'please run the tests before you commit', 'Run the tests before you commit!']
  // The seven that went on for days: up to a window's worth, summarized, and up again.
  const long = [[29, 5, 3300], [26, 4, 3000], [21, 5, 3600], [15, 6, 3900], [12, 4, 3100], [8, 5, 3500], [2, 3, 2600]]
  long.forEach(([ago, times, replies], i) => {
    const each = replies / (times + 1)
    const from = at(ago, 9, 10 * i)
    ran(claude(home, cwd, rand, {
      from, replies, gap: i === 6 ? 62000 : 78000, first: ['Redo the whole import screen with me', 'Work through the open bugs, one by one', 'Move the server to the new storage', 'Go through the settings pages and tidy them', 'Rewrite the sync so it can resume', 'Get the release ready', 'Make the reports faster, then the exports'][i],
      ctx: (n) => { const at0 = n % each; return (n < each ? 38000 : 72000) + (at0 / each) * (860000 + 40000 * (i % 3)) },
      does: [...Array.from({ length: times }, (_, k) => [Math.ceil(each * (k + 1)), { packed: [905000 + k * 9000, 71000] }]), ...Array.from({ length: 10 }, (_, k) => [Math.round((replies / 11) * (k + 1)), commit(sha(rand))]), [200, pr('harbor', 700 + i)], ...(i === 5 ? [[900, { say: RULE[0] }]] : [])], away: i % 2 ? [] : stops, talks: 60,
    }), i % 2 ? WORK : MAIN, `long ${i}`)
  })
  // The rest: five or so a day, an hour or three each.
  let k = 0, pulls = 300
  const TOLD = new Set([3, 17, 26, 38, 49, 60, 71, 83, 90, 101, 112, 124, 133]), WALL = new Set([6, 21, 35, 47, 62, 76, 88, 99, 115, 127, 136])
  const CLASH = new Set([9, 14, 22, 33, 41, 52, 58, 66, 74, 85, 94, 103, 110, 119, 126, 131, 137]), OTHER = { 12: 'src/App.jsx', 44: 'src/App.jsx', 79: 'package.json', 96: 'src/App.jsx', 122: 'package.json', 130: 'docs/guide.md' }
  for (let ago = 29; ago >= 0; ago--) {
    const many = [0, 6].includes(new Date(at(ago, 12)).getDay()) ? 3 : 6
    for (let j = 0; j < many && k < 141; j++) {
      const from = at(ago, 8 + Math.floor(rand() * 11), Math.floor(rand() * 60))
      if (from > NOW - 40 * MIN) continue
      const main = !stopped(from) && rand() < 0.72
      if (stopped(from) && rand() < 0.62) continue // (most of what would have run then didn't)
      const does = [[60, commit(sha(rand))]]
      let landed = false
      if (rand() < 0.6) { pulls++; landed = true; does.push([90, pr('harbor', pulls)], [140, merged('harbor', pulls)]) }
      if (TOLD.has(k)) does.push([24, { say: RULE[k % 4] }])
      if (WRONG[k]) does.push([170, { says: WRONG[k][0], say: WRONG[k][1] }])
      if (WALL.has(k)) does.push([18, { run: 'timeout 60 npm test', out: '(eval):1: command not found: timeout', error: true }])
      if (CLASH.has(k)) does.push([110, conflict('server/index.js')], [128, commit(sha(rand))])
      if (OTHER[k]) does.push([112, conflict(OTHER[k])], [118, commit(sha(rand))])
      if (ago > 21 && k % 7 === 0) does.push([30, { say: 'No em dashes in anything people read.' }])
      if (ago === 13 && j === 0) does.push([30, { say: 'No em dashes in anything people read.' }])
      const stop = main ? stops.findIndex(([a]) => from < a && a - from < 2.5 * H) : -1
      const replies = 260 + Math.floor(rand() * 420)
      ran(claude(home, cwd, rand, { from, replies, gap: 17000 + rand() * 9000, first: ASKS[k % ASKS.length], model: rand() < 0.15 ? MIDDLE : BIG, ctx: (n) => 31000 + Math.min(1, n / 420) * 205000 * (0.75 + 0.5 * ((k * 7) % 10) / 10), does, away: main ? stops : [], talks: 34 }), main ? MAIN : WORK, ASKS[k % ASKS.length], k, landed)
      if (stop >= 0) ran(claude(home, cwd, rand, { from: stops[stop][0] - 14 * MIN, replies: 60, gap: 15000, first: ASKS[(k + 5) % ASKS.length], ctx: (n) => 31000 + n * 400, does: [[40, hit(stop)]] }), MAIN)
      k++
    }
  }
  stops.forEach(([a], i) => ran(claude(home, cwd, rand, { from: a - 12 * MIN, replies: 60, gap: 15000, first: 'Look at what is left on the list', ctx: (n) => 31000 + n * 400, does: [[44, hit(i)]] }), MAIN))
  json(path.join(data, 'accounts.json'), { accounts: [{ id: WORK, kind: 'claude', label: 'Work', createdAt: new Date(at(80, 9)).toISOString() }], active: { claude: MAIN }, names: { claude: 'Main' } })
  json(path.join(data, 'account-use.json'), { panes: {}, sessions: {}, runs })
  return talks
}
// What a model might write from it (insights/story.json, server/report.js), every claim from the logs above:
// the counts are the talks', the quotes what WRONG has them say. found: /insights/findings.
export function heavyReport({ found, talks, at }) {
  const cwd = found.work[0].dir, cites = {}
  const LONG = ['Redo the whole import screen with me', 'Work through the open bugs, one by one', 'Move the server to the new storage', 'Go through the settings pages and tidy them', 'Rewrite the sync so it can resume', 'Get the release ready', 'Make the reports faster, then the exports']
  const cite = (x) => { cites[x.sid] = { sid: x.sid, kind: 'claude', label: 'Claude Code', name: LONG[/^long (\d)$/.exec(x.name)?.[1]] || x.name, place: 'harbor', cwd, at: new Date(x.to).toISOString() }; return x.sid }
  const long = (i) => cite(talks.find((x) => x.name === `long ${i}`))
  const said = (k) => { const x = talks.find((y) => y.k === k); return { cite: cite(x), quote: x.wrong } }
  const area = (name, text, of, meetings = 0) => { const list = talks.filter((x) => of.some((o) => (Number.isInteger(o) ? x.name === `long ${o}` : x.name === o))); return { name, text, n: list.length, merged: list.filter((x) => x.landed).length, meetings, cites: list.slice(-4).map(cite) } }
  const f = (id) => { const x = found.list.find((y) => y.id === id); return x && `${x.id}:${x.key}` }
  const used = ['told', 'clash', 'room', 'long', 'wall', 'helped']
  const report = {
    v: 1, at: new Date(at).toISOString(), by: 'Claude Sonnet 4.5', from: '2026-11-17', to: '2026-12-16', n: { sessions: found.basis.sessions, meetings: found.basis.meetings },
    findings: Object.fromEntries(used.map((id) => [f(id), found.list.find((y) => y.id === id)]).filter(([k]) => k)),
    glance: {
      working: { to: 'well', text: 'Three big pieces of harbor got done: the new import screen, the move to the new storage, and a sync that picks up where it stopped. The rule you saved about em dashes is holding too.' },
      hindering: { to: 'wrong', text: 'Agents change more than you ask for, and call things fixed after trying them once. And three times Main reached its weekly limit and your agents got less done, while Work had room.' },
      quick: { to: 'rules', text: 'Two short rules would settle most of it: change only what was asked, and show the test passing before calling it fixed. They\'re below in your own words, ready to add.' },
      bigger: { to: 'prompts', text: 'Most of your merge conflicts are in server/index.js. In smaller files, one agent could take the imports, one the sync and one the reports, all at the same time.' },
    },
    areas: [
      area('Imports and exports', 'You rebuilt the import screen with an agent over several days, and a failed import now says what went wrong. The export has its last row back, after one agent rearranged the whole file on the way.', [0, 'Show an error when the import fails', 'The export leaves out the last row, fix it']),
      area('Archive, activity and undo', 'The archive has search, the activity list has pages, and a delete can be undone.', ['Add search to the archive page', 'Add paging to the activity list', 'Let people undo a delete']),
      area('Settings and the sidebar', 'Settings moved to a page of their own and were tidied from top to bottom. The sidebar remembers its width.', [3, 'Move the settings into their own page', 'Make the sidebar remember its width']),
      area('Sync and storage', 'The server is on the new storage. The sync was rewritten so it can resume, and its queue has tests.', [2, 4, 'Write tests for the sync queue']),
      area('Reports', 'They have a dark theme. Making them faster is still under way, in a conversation that has been summarized three times so far.', [6, 'Add a dark theme to the reports']),
      area('The release', 'One conversation got it ready. You went through the launch with Priya and Marek on December 10, and Marek took on booking the photographer.', [5], 1),
    ],
    well: [
      { title: 'You stayed with the big pieces', text: 'The import screen, the storage and the sync were each more than a day\'s work. You kept one conversation for each, and each one ended in a pull request.', cites: [long(0), long(2), long(4)] },
      { title: 'You check before you believe it', text: 'Twice an agent said the upload test was fixed. You ran it again yourself, and both times it failed.', cites: [said(55).cite, said(91).cite] },
      { title: 'Your rule about em dashes held', text: 'You\'d said it 13 times in the month before you saved it. In the three weeks since, once.', cites: [] },
    ],
    wrong: [
      { title: 'Agents change more than you asked for', text: 'Small requests come back with extras: the export\'s columns in another order, the header moved along with the sidebar, database columns renamed with the code. Each time you had it undone. Nothing tells an agent here where to stop.', examples: [said(37), said(104), said(64)], then: 'rules' },
      { title: '“Fixed” means it was tried once', finding: f('told'), text: 'The upload test was called fixed twice and still failed. The first load was measured with everything already cached. And you\'ve had to ask 14 agents to run the tests before they commit.', examples: [said(55), said(77)], then: 'rules' },
      { title: 'Your agents collide in server/index.js', finding: f('clash'), text: '17 of the 23 merge conflicts were in that one file, each with a different agent, and they spent 3.2 hours getting past them. The next file, src/App.jsx, had 3.', examples: [], then: 'prompts' },
      { title: 'Main runs out while Work has room', finding: f('room'), text: 'Main reached its weekly limit three times and was stopped for 105 hours in all. Work never hit one, but nothing moved the work there by itself.', examples: [], then: 'tries' },
    ],
    rules: [
      { text: 'Change only what was asked for. If something else should change too, say so and leave it.', why: 'Three agents did more than you asked, and you had it undone each time.', where: { name: 'harbor', dir: cwd } },
      { text: 'Run the tests before you commit.', finding: f('told'), why: 'You\'ve told 14 agents.' },
      { text: 'Before you call a flaky test fixed, run it twenty times and show the result.', why: 'It\'s what you told the agent on the upload test, after it had run it once.', where: { name: 'harbor', dir: cwd } },
    ],
    tries: [
      { title: 'Let Work take over when Main stops', finding: f('room'), why: 'Work had room all three times. With the handoff set up, the conversation goes on there by itself, with what it knew.', does: { does: 'handoff', label: 'Set Up the Handoff', icon: 'repeat' } },
      { title: 'Start fresh for the next part of a long job', finding: f('long'), why: 'Seven long conversations used 56% of your tokens, because every reply reads the whole thing again. The one on the reports is still going.', does: { does: 'agent', label: 'Carry On in a New One…', icon: 'agent-plus', cwd, ask: 'Carry on from an earlier conversation that has grown too long. It began with: "Make the reports faster, then the exports". Read the project\'s notes and recent commits to see where it got to, tell me in a few lines what is done and what is left, and wait for me to say what is next.' } },
    ],
    prompts: [
      { title: 'Split server/index.js up', finding: f('clash'), project: 'harbor', dir: cwd, text: 'Split server/index.js into smaller files, so agents working on imports, sync and reports don\'t need the same one. 17 merge conflicts in the last month were in it. Read it first and show me where you\'d cut. Then move one part at a time, keep what it does the same, and run the tests after each.' },
      { title: 'Measure the first load properly', project: 'harbor', dir: cwd, text: 'Measure harbor\'s first load with nothing cached: a new browser profile and a server that has just started, five times, and give me the middle number. Then list what takes the most time, with how long each part takes. Don\'t change anything yet.' },
      { title: 'Put the timeout error right for good', finding: f('wall'), project: 'harbor', dir: cwd, text: 'Agents here keep running "timeout 60 npm test" and get "command not found: timeout". Find a way to give the tests a time limit that works on this computer, and write it down where every agent in this project reads it. Show me before you save it.' },
    ],
    meets: found.list.filter((x) => x.tab === 'meetings').map((x) => ({ finding: `${x.id}:${x.key}` })),
    cites,
  }
  report.meets.forEach((m) => { report.findings[m.finding] = found.list.find((x) => `${x.id}:${x.key}` === m.finding) })
  return report
}
// A rule saved from an earlier finding, some days ago: kept in the project's memory through the app (ask:
// asPerson's), and how often it had been said by then.
export async function savedRule(ask, data, { folder, text, ago, marks }) {
  await ask('/projects', { path: folder })
  const { project } = await ask('/memory/projects/at', { paths: [folder] })
  const { note } = await ask(`/memory/projects/${project.id}/notes`, { type: 'rule', title: text })
  json(path.join(data, 'insights', 'acted.json'), { v: 1, list: [{ id: 'told', key: 'earlier', text, rule: text, at: new Date(at(ago, 18)).toISOString(), n: marks.length, marks: marks.map((d, i) => at(d, 11 + (i % 5))), where: { name: path.basename(folder) }, notes: [{ memory: project.id, note: note.id }] }] })
}
export const heavyRule = (ask, { home, data }) => savedRule(ask, data, { folder: path.join(home, 'code', 'harbor'), text: 'No em dashes in anything people read.', ago: 21, marks: [48, 47, 44, 42, 40, 37, 35] })
export function heavyMeetings({ data }) {
  meeting(data, 'h1', { title: '1:1 with Priya', when: at(19, 15), minutes: 34, people: ['Tester', 'Priya Nair'], items: ['Tester: Send Priya the pricing draft', 'Priya Nair: Ask the two beta customers for a quote'] })
  meeting(data, 'h2', { title: 'Launch check-in', when: at(6, 10), minutes: 41, people: ['Tester', 'Priya Nair', 'Marek Zielinski'], items: ['Marek Zielinski: Book the photographer'] })
}

// ---------- Six projects, a meeting a day ----------
export function many({ home, data }) {
  const rand = seeded(29)
  const P = { 'billing-api': [15, 61000], 'web-store': [19, 18500], 'mobile-app': [13, 19000], 'data-pipeline': [10, 17000], infra: [8, 16500], 'docs-site': [7, 15000] }
  const dir = (p) => { const d = path.join(home, 'work', p); fs.mkdirSync(d, { recursive: true }); return d }
  const ASKS = { 'billing-api': ['Fix the rounding in refunds', 'Add VAT to the invoice lines', 'Retry failed webhooks'], 'web-store': ['The cart loses items on reload', 'Speed up the product page', 'Add gift cards to checkout'], 'mobile-app': ['Push notifications open the wrong screen', 'Add face unlock'], 'data-pipeline': ['The nightly load skips late rows', 'Backfill October'], infra: ['Rotate the staging certificates', 'Move the workers to the new nodes'], 'docs-site': ['Write the webhook guide', 'Fix the broken anchors'] }
  const nights = new Set([20, 12, 5]) // (left running after the last message, three times)
  const asks = [[27, 14, 38], [24, 10, 12], [22, 15, 95], [19, 11, 26], [16, 16, 71], [13, 9, 8], [10, 14, 54], [6, 11, 33], [2, 10, 47]]
  let pulls = 40, k = 0
  const bag = Object.entries(P).flatMap(([p, [n]]) => Array(n).fill(p)).sort(() => rand() - 0.5)
  for (let ago = 29; ago >= 0 && bag.length; ago--) {
    if ([0, 6].includes(new Date(at(ago, 12)).getDay())) continue
    for (let j = 0; j < 4 && bag.length; j++) {
      const p = bag.pop()
      const from = at(ago, [9, 11, 14, 16][j], Math.floor(rand() * 40))
      if (from > NOW - 40 * MIN) continue
      const start = P[p][1]
      const replies = 130 + Math.floor(rand() * 160)
      const spec = { from, replies, gap: 19000 + rand() * 7000, first: ASKS[p][k % ASKS[p].length], ctx: (n) => start + Math.min(1, n / 300) * 62000 }
      if (p !== 'billing-api' && rand() < 0.3) codex(home, dir(p), rand, spec)
      else {
        const does = [[50, commit(sha(rand))]]
        if (rand() < 0.65) { pulls++; does.push([80, pr(p, pulls)], [110, merged(p, pulls)]) }
        if (p === 'web-store' && ago < 28 && ago % 3) does.push([30, { say: 'Never push straight to main' }])
        claude(home, dir(p), rand, { ...spec, model: rand() < 0.5 ? BIG : MIDDLE, does, talks: 26 })
      }
      k++
    }
    if (nights.has(ago)) claude(home, dir('data-pipeline'), rand, { from: at(ago, 18, 20), replies: 700 + 90 * (ago % 4), gap: 40000, first: ['Backfill the whole of October and check the totals', 'Move every job to the new scheduler', 'Port the reports to the new schema'][ago % 3], ctx: (n) => 17000 + Math.min(1, n / 500) * 120000, does: [[120, commit(sha(rand))], [600, commit(sha(rand))], [640, pr('data-pipeline', ++pulls)]] })
  }
  asks.forEach(([ago, h, waits], i) => { const p = ['web-store', 'billing-api', 'mobile-app'][i % 3]; claude(home, dir(p), rand, { from: at(ago, h, 5), replies: 120, gap: 20000, model: MIDDLE, first: ASKS[p][i % ASKS[p].length], ctx: (n) => P[p][1] + n * 350, does: [[6, { ask: i % 4 === 3 ? 'Which branch should I start from?' : 'Which branch should I start this from?', answer: i === 5 ? 'develop' : 'main', waits: waits * MIN }], [70, commit(sha(rand))]] }) })
  // Cursor, which keeps no log these read: Bridge AI's own record of it.
  json(path.join(data, 'activity.json'), { runs: Array.from({ length: 12 }, (_, i) => { const start = at(28 - i * 2, 13, 10); const working = (35 + (i * 17) % 60) * MIN; return { v: 2, id: `cu${i}`, pane: 'gone', kind: 'cursor', cwd: dir('web-store'), start, last: start + working, working, needs: 6 * MIN, asks: 1, sent: 3, prompts: ['Tidy the styles'], status: 'done', days: { [new Date(start).toLocaleDateString('en-CA')]: working } } }) })
}
export function manyMeetings({ data }) {
  let n = 0
  const work = (list) => Object.fromEntries(list.map(([text, w]) => [keyOf(text), { text, ...w }]))
  const agent = (when) => ({ agent: { paneId: `gone-${n}`, kind: 'claude', label: 'Claude Code', at: new Date(when + 40 * MIN).toISOString() } })
  const done = (when, days) => ({ done: new Date(when + days * 24 * H).toISOString() })
  // The standup, each weekday; the payments sync, each week; a customer call now and then.
  const HANDED = [['Add a retry to the webhook sender', 0.2], ['Write the migration for late rows', 0.9], ['Fix the anchor links in the guide', 0.1], ['Clean up the staging nodes', 1.2], ['Add a test for partial refunds', 0.4], ['Update the error codes page', 2.1], ['Shorten the nightly load', null]]
  const KEPT = [['Review the rate card', 3], ['Reply to the auditors', null], ['Pick a date for the offsite', null], ['Write up the pricing options', 6], ['Decide on the second region', null], ['Read the contract from legal', null], ['Set the goals for January', null], ['Sort out the phone plan', 8]]
  let handed = 0, kept = 0
  for (let ago = 29; ago >= 1; ago--) {
    const dow = new Date(at(ago, 12)).getDay()
    if (dow === 0 || dow === 6) continue
    const when = at(ago, 9, 30)
    const items = [], w = []
    if (ago > 5 && handed < HANDED.length && ago % 3 !== 1) { const [text, d] = HANDED[handed++]; items.push(`Tester: ${text}`); w.push([`Tester: ${text}`, { ...agent(when), ...(d == null ? {} : done(when, d)) }]) }
    if (ago > 5 && kept < KEPT.length && ago % 3 !== 0) { const [text, d] = KEPT[kept++]; items.push(`Tester: ${text}`); if (d != null) w.push([`Tester: ${text}`, done(when, d)]) }
    meeting(data, `s${++n}`, { title: 'Daily standup', when, minutes: 14 + (ago % 5), people: ['Tester', 'Dan Okafor', 'Lea Brandt', 'Sam Ito'], items, work: work(w) })
  }
  const vendor = new Date(at(26, 12)).getDay()
  const said = ['Fix the invoice export', 'Fix the invoice export for March invoices', 'Fix the invoice export', 'Fix the invoice export before the audit']
  const thursday = (weeks) => { const d = new Date(at(1, 12)); d.setDate(d.getDate() - ((d.getDay() + 3) % 7) - 7 * weeks); return Math.round((at(0, 12) - +d) / (24 * H)) }
  ;[3, 2, 1, 0].map(thursday).forEach((ago, i) => meeting(data, `p${i}`, { title: 'Payments sync', when: at(ago, 14), minutes: 44 + 3 * i, people: ['Tester', 'Dan Okafor', 'Lea Brandt'], done: ['Refunds are back to normal.'], items: [`Lea Brandt: ${said[i]}`] }))
  meeting(data, 'c1', { title: 'Hosting costs', when: at([0, 6].includes(vendor) ? 24 : 26, 11), minutes: 28, people: ['Tester', 'Dan Okafor'], done: ['The bill went up by a third.'], items: ['Dan Okafor: Get a second quote from another hosting company'] })
  ;[20, 12, 4].forEach((ago, i) => meeting(data, `q${i}`, { title: ['Call with Fernhill', 'Brightwater onboarding', 'Call with Fernhill'][i], when: at(ago, 16), minutes: 38, people: ['Tester', 'Anna Fern'], items: [] }))
}
// (Saved two weeks and a bit ago, and still said since.)
export const manyRule = (ask, { home, data }) => savedRule(ask, data, { folder: path.join(home, 'work', 'web-store'), text: 'Never push straight to main', ago: 16, marks: [41, 38, 36, 34, 32, 31] })

// A year of it: the eleven months before too, each much like this one.
export function year({ home, data }) {
  const now = NOW
  for (again = 11; again >= 1; again--) { NOW = now - again * 30 * 24 * H; many({ home, data }) }
  NOW = now
  many({ home, data })
}

// ---------- A first week ----------
export function first({ home }) {
  const rand = seeded(5)
  const cwd = path.join(home, 'code', 'recipe-box')
  fs.mkdirSync(cwd, { recursive: true })
  const ASKS = ['Set up a small app to keep recipes in', 'Add a page for one recipe', 'Let me search by ingredient', 'The photo is squashed on my phone', 'Add a shopping list', 'Make the list printable']
  ;[[5, 10, 0], [4, 19, 1], [3, 20, 2], [2, 9, 3], [1, 18, 4], [0, 10, 5]].forEach(([ago, h, k]) => claude(home, cwd, rand, { from: at(ago, h, 12), replies: 70 + 25 * (k % 3), gap: 21000, model: MIDDLE, first: ASKS[k], ctx: (n) => 16000 + n * 420, does: [[40, commit(sha(rand))], ...(k % 2 ? [[20, { say: 'Keep it simple, and always show me before you delete anything' }]] : [])], talks: 14 }))
}
export function firstMeetings({ data }) {
  meeting(data, 'f1', { title: 'Catch-up with Ada', when: at(2, 14), minutes: 26, people: ['Tester', 'Ada Moreau'], items: ['Tester: Send Ada the link when it works'] })
}

// ---------- A day full of meetings ----------
export function mostly({ home }) {
  const rand = seeded(8)
  const cwd = path.join(home, 'work', 'handbook')
  fs.mkdirSync(cwd, { recursive: true })
  ;[[26, 'Turn these notes into a page'], [19, 'Shorten the page on time off'], [11, 'Make a table of the open roles'], [4, 'Check the links in the handbook']].forEach(([ago, first]) => claude(home, cwd, rand, { from: at(ago, 17, 5), replies: 45, gap: 20000, model: MIDDLE, first, ctx: (n) => 15000 + n * 300 }))
}
export function mostlyMeetings({ data }) {
  const days = []
  for (let ago = 29; ago >= 1; ago--) { const dow = new Date(at(ago, 12)).getDay(); if (dow > 0 && dow < 6) days.push([ago, dow]) }
  let n = 0
  const put = (o) => meeting(data, `m${++n}`, o)
  const LEAD = ['Jonas Weber: Bring the numbers for November', 'Tester: Write up the support hours', 'Tester: Write up the support hours for the new team', 'Tester: Write up the support hours', 'Tester: Write up the support hours']
  let lead = 0, one = 0, call = 0
  for (const [ago, dow] of days) {
    if (dow === 1) put({ title: 'Leadership', when: at(ago, 10), minutes: 62, people: ['Tester', 'Jonas Weber', 'Mira Sandhu', 'Ola Berg'], done: ['Went through the week.'], items: [LEAD[lead++ % 5]] })
    if (dow === 2 || dow === 4) put({ title: dow === 2 ? '1:1 with Jonas' : '1:1 with Mira', when: at(ago, 11), minutes: 31, people: ['Tester', dow === 2 ? 'Jonas Weber' : 'Mira Sandhu'], done: ['Talked about the hiring plan.'], items: one++ === 0 ? ['Jonas Weber: Share the churn numbers for the big accounts'] : [] })
    if (dow === 3 || dow === 5) put({ title: ['Interview: Support lead', 'Call with Fernhill', 'Interview: Designer', 'Call with Brightwater'][call++ % 4], when: at(ago, 15), minutes: 47, people: ['Tester', ['Kim Aalto', 'Anna Fern', 'Theo Lund', 'Bea Water'][(call - 1) % 4]], items: [] })
    if (dow !== 5) put({ title: 'Support standup', when: at(ago, 9, 15), minutes: 16, people: ['Tester', 'Mira Sandhu', 'Ola Berg'], items: [] })
  }
}

// ---------- A quiet month after busy ones ----------
// The two before are in weeks.json, as Bridge AI kept them then (keepWeeks: the test runs it at those
// days); their logs are gone from Claude Code's folder by now but for the last of them.
export function quiet({ home }) {
  const rand = seeded(17)
  const dir = (p) => { const d = path.join(home, 'work', p); fs.mkdirSync(d, { recursive: true }); return d }
  const ASKS = ['Finish the booking form', 'Send the confirmation as an email', 'Fix the calendar on small screens', 'Add a page for groups']
  let k = 0, pulls = 10
  for (let ago = 88; ago > 33; ago--) {
    if ([0, 6].includes(new Date(at(ago, 12)).getDay())) continue
    for (const h of [9, 13, 16]) { if (rand() < 0.25) continue; const p = k % 3 ? 'booking' : 'site'; claude(home, dir(p), rand, { from: at(ago, h, Math.floor(rand() * 50)), replies: 160 + Math.floor(rand() * 140), gap: 21000, first: ASKS[k++ % 4], ctx: (n) => 17000 + n * 350, does: [[60, commit(sha(rand))], ...(rand() < 0.5 ? [[90, pr(p, ++pulls)], [120, merged(p, pulls)]] : [])], talks: 24 }) }
  }
  ;[[24, 11], [9, 15]].forEach(([ago, h], i) => claude(home, dir('site'), rand, { from: at(ago, h), replies: 60, gap: 20000, model: MIDDLE, first: ['Change the opening hours', 'Put the winter photo on the front page'][i], ctx: (n) => 16000 + n * 300, does: [[40, commit(sha(rand))]] }))
}
