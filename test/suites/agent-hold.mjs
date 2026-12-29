// While an agent has this computer's screen, what answers, allows, sends or approves for you waits
// for someone at it (server/index.js agentHold, remote.js widen). First every route that writes, read
// from the server's own files: one that acts for you (by its address, or by what it calls) asks the
// hold, or is in NOT_HELD below with why it needn't. A new one that does neither fails here. Then a
// cloud agent's own routes and a notification's buttons, with the hold on and off (no server).
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { parseAst } from 'vite'
import { checks, OUT, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('agent-hold')

// ---------- every route that writes ----------
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name)
  return e.isDirectory() ? (e.name === 'skills' ? [] : walk(p)) : /\.js$/.test(e.name) ? [p] : []
})
const WRITES = ['post', 'put', 'patch', 'delete', 'all']
function routesOf(file) {
  const s = fs.readFileSync(file, 'utf8'), out = []
  if (!/\.(post|put|patch|delete|all)\(/.test(s)) return out
  const look = (n) => {
    if (!n || typeof n !== 'object') return
    if (Array.isArray(n)) { n.forEach(look); return }
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && WRITES.includes(n.callee.property.name) && n.arguments.length > 1) {
      const a = n.arguments[0]
      const at = a.type === 'Literal' ? [a.value] : a.type === 'ArrayExpression' ? a.elements.map((e) => e?.value) : []
      for (const p of at) if (typeof p === 'string' && p.startsWith('/')) out.push({ id: `${n.callee.property.name} ${p}`, p, file: path.relative(ROOT, file), does: s.slice(n.arguments[1].start, n.end) })
    }
    for (const k in n) if (k !== 'type' && n[k] && typeof n[k] === 'object') look(n[k])
  }
  look(parseAst(s, { allowReturnOutsideFunction: true }))
  return out
}
const routes = walk(path.join(ROOT, 'server')).flatMap(routesOf)
ok(routes.length > 600, `(the server's routes that write are found: ${routes.length})`)

// What asks the hold, itself or first of all: each reaches agentHold or remote.widen (checked below).
const ASKS = ['agentHold', 'inputHold', 'personOf', 'subagentPerson', 'botsYours', 'botsSaid', 'botWidened', 'botsPerson', 'deviceYours', 'onlyYou', 'relayYours', 'trashPerson', 'deletePerson']
// ...and as the files that are given one of those call it: cloud.js, asks.js, botsessions.js, issues.js.
const GIVEN = ['hold', 'say', 'yours', 'yoursHere', 'pressed']
const HELD = new RegExp(`\\b(${[...ASKS, ...GIVEN].join('|')})\\(req\\b|\\? (botsYours : botsSaid|yoursHere : yours)\\)\\(req\\b|hold: \\(\\) => agentHold\\(req\\)`)
const held = (r) => HELD.test(r.does.replace(/\bpersonOf\(req, \{ look: true \}\)/g, ''))
const index = fs.readFileSync(path.join(ROOT, 'server', 'index.js'), 'utf8')
const HELPERS = [...ASKS, 'saidByYou']
const bodyOf = (name) => { const i = index.search(new RegExp(`(?:function|const) ${name}\\b`)); return i < 0 ? '' : index.slice(i, i + 1500) }
const reach = (name, seen = new Set()) => {
  if (seen.has(name)) return false
  seen.add(name)
  const b = bodyOf(name)
  return /\bremote\.widen\(\)/.test(b.slice(0, 700)) || HELPERS.some((x) => x !== name && new RegExp(`\\b${x}(\\(req| :|\\n)`).test(b) && reach(x, seen))
}
ok(ASKS.every((x) => reach(x)), 'what those routes ask first comes to the hold itself', ASKS.filter((x) => !reach(x)))
ok(/cloud\.routes\(app, \{[^\n]*hold: \(req\) => agentHold\(req\)/.test(index) && /asks\.routes\(app, \{[^\n]*hold: agentHold/.test(index), 'cloud agents and Codex\'s questions are given it')

// One that acts for you: by the end of its address, or by what it calls.
const NAMED = /\/(answer|allow|approve|confirm|consent|ai-consent|reply|send|sends|asks|prompt|queue|steer|input|keys|text|keep|pair|verify|apply|budget|push|pr|merge|shares?|questions|delegate|retry|talk|press|limit|screen|act|mcp|countdown-\w+)(\/:\w+)*$/
const CALLS = /\b(rt\.(keys|paneKeys|text)|notify\.(answer|pick)|waiting\.answer|cloud\.(approve|send|launch)|sendPrompt|sendTo|promptPane|promptSafe|tellChief|typeLine|desk\.\w*([dD]ecide|Act)|relay\.answerAsk|files\.push|pr\.create|shares\.create|aiConsent\.allow(All)?|quota\.allow|talk\.act|remote\.(answer\w*|approveCountdown)|outside\.decide|issues\.(merge|reply)|answerCheck|answerBudget|applySubagent|crashes\.send\w*|conductor\.approve|meetItems\.(approve|answer))\(/
const actsForYou = (r) => NAMED.test(r.p) || CALLS.test(r.does)

// Those that needn't ask, and why.
const MESSAGE = 'a message, which one agent may send another as you may: held while it waits on an answer, never typed into its question, whichever agent (promptsafe.js; message-held.mjs tries them all)'
const START = 'starts an agent as Start does: one with Full Access is what waits'
const YOURS = 'your own notes, meetings or files: nothing is allowed, sent out or answered'
const LESS = 'takes something back: that never waits'
const OWN = 'to your own devices only'
const PILOT = 'asks the hold itself (remote.js answer and approveOf, screenpilot.js mayUse)'
const NOT_HELD = {
  'post /api/agents/:pane/prompt': MESSAGE,
  'post /api/agents/:pane/queue': MESSAGE,
  'post /api/agents/:pane/steer': MESSAGE,
  'post /api/talk': MESSAGE,
  'post /api/ideas/:id/send': MESSAGE,
  'post /api/chief/tasks': MESSAGE,
  'post /api/home-widgets/:id/press': MESSAGE,
  'post /api/meetings/:id/chief': MESSAGE,
  'post /api/cloud/launch': START,
  'post /api/chief/delegate': 'Chief of Staff\'s own command (`bridge delegate`), not something you press',
  'post /api/chief/delegate/:task/retry': START,
  'post /api/meetings/:id/retry': YOURS,
  'post /api/meetings/:id/keep': YOURS,
  'post /api/meetings/many/keep': YOURS,
  'post /api/meetings/:id/merge': YOURS,
  'post /api/meetings/people/merge': YOURS,
  'post /api/memory/merge': YOURS,
  'post /api/memory/people/keep': YOURS,
  'post /api/backup/apply': 'from a file, what would let a bot do more stays off until you turn it on; a move asks for you itself (person)',
  'put /api/cloud/keys/:provider': 'a key you type: nothing is allowed or sent',
  'delete /api/cloud/keys/:provider': LESS,
  'delete /api/agents/:pane/queue/:id': LESS,
  'delete /api/shares/:id': LESS,
  'delete /api/mcp/:name': LESS,
  'all /mcp': 'another app\'s tools here, with its own key: what it suggests waits in Needs You (mcptools.js)',
  'delete /api/ai-consent/:id': LESS,
  'post /api/remote/live/countdown-cancel': LESS,
  'post /api/remote/countdown-cancel': LESS,
  'post /api/subagents/mcp/:action': 'an agent\'s own tools, with its own key: never as you',
  'post /api/screen-use/act': 'the tools of the agent that has the screen, with its own key: never as you',
  'post /api/agents/:pane/servers/start': 'a project\'s own dev server, as its agent may start it',
  'post /api/transfers/:id/retry': OWN,
  'post /api/passit/send': OWN,
  'post /api/calls/screen': 'macOS\'s own question, answered there',
  'post /api/remote/asks/:id': PILOT,
  'post /api/remote/countdown-approve': PILOT,
  'post /api/remote/live/countdown-approve': PILOT,
  'post /api/screen-pilot/sessions/:id/steer': PILOT,
  'post /api/screen-pilot/sessions/:id/confirm': PILOT,
  'post /api/memory/review/:scope/:id/keep': 'kept by a person only, who the app\'s window isn\'t while an agent has the screen (projmemory.js)',
  'post /api/studio/sign/phone/:id/answer': 'answered on the phone it was sent to, as the relay proves it',
  'post /api/mac/keys': 'a key picked is asked for by macAsk (personOf)',
}
const acting = routes.filter(actsForYou)
const missing = acting.filter((r) => !held(r) && !NOT_HELD[r.id])
ok(acting.length > 60, `(those that answer, allow, send or approve for you are found: ${acting.length}, ${acting.filter(held).length} held)`)
ok(!missing.length, 'each asks the hold, or is listed here with why it needn\'t', missing.map((r) => `${r.id} (${r.file})`))
const gone = Object.keys(NOT_HELD).filter((id) => !routes.some((r) => r.id === id))
ok(!gone.length, 'and none listed here is a route that isn\'t there any more', gone)
// (Those said to ask it themselves do.)
const src = (f) => fs.readFileSync(path.join(ROOT, 'server', f), 'utf8')
const remote = src('remote.js'), pilot = src('screenpilot.js')
ok(/function answer\(id, allow\) \{[\s\S]{0,260}?if \(allow\) widen\(\)/.test(remote) && /function approveOf\([\s\S]{0,900}?if \(here\) widen\(\)/.test(remote) && /if \(here\) \{ if \(change\) remote\.widen\?\.\(\); return \}/.test(pilot)
  && /function steer\([\s\S]{0,120}?mayUse\(s, req, \{ change: true \}\)/.test(pilot) && /function confirm\([\s\S]{0,120}?mayUse\(s, req, \{ change: approve === true \}\)/.test(pilot) && /if \(pk\) macAsk\(req/.test(index) && /const macAsk = \(req, what\) => \{ if \(!personOf\(req\)\)/.test(index), 'those said to ask it themselves do')
// (And a message is what that says: each of its ways in goes through the look for a question.)
const safe = src('promptsafe.js')
ok(/if \(atQuestion\(agent\)\) throw new NotAtPrompt\(WAITS\)/.test(safe) && /if \(atQuestion\(agent\)\) return /.test(bodyOf('holdFor')) && !/\brt\.prompt\(/.test(index), 'a message to one that waits on an answer is held, and nothing in the server types one in past that look')
// The check itself: a route like these with no hold is found.
const made = [{ id: 'post /api/x/:id/approve', p: '/api/x/:id/approve', does: 'wrap((req) => x.approve(req.params.id)))' }, { id: 'post /api/x/go', p: '/api/x/go', does: 'wrap((req) => cloud.approve(x, req.body.key)))' }]
ok(made.every((r) => actsForYou(r) && !held(r)) && held({ does: 'wrap((req) => { agentHold(req); return x() }))' }) && !held({ does: 'wrap((req) => ({ canOk: !!personOf(req, { look: true }) })))' }), '(a new one with no hold is told, by its address or by what it calls)')

// ---------- a cloud agent's routes, and a notification's buttons ----------
// The files themselves, with a stand-in for Claude's API and an app that only keeps the routes.
const scratch = path.join(OUT, 'kits', `agent-hold-${process.pid}`)
fs.mkdirSync(path.join(scratch, 'data'), { recursive: true })
fs.mkdirSync(path.join(scratch, 'home'), { recursive: true })
const now = new Date().toISOString(), out = []
const srv = http.createServer((req, res) => {
  let b = ''
  req.on('data', (d) => { b += d })
  req.on('end', () => {
    if (req.method === 'POST') out.push(...(JSON.parse(b || '{}').events || [{ type: `other ${req.url}` }]).map((e) => e.type))
    res.writeHead(200, { 'content-type': 'application/json' }).end(req.method === 'POST' ? '{}' : JSON.stringify(/events/.test(req.url) ? { data: [] } : { id: 's1', status: 'idle', created_at: now, updated_at: now }))
  })
})
await new Promise((go) => srv.listen(0, '127.0.0.1', go))
try {
  Object.assign(process.env, { BRIDGE_HOME: path.join(scratch, 'data'), HOME: path.join(scratch, 'home'), BRIDGE_CLOUD_BASE_CLAUDE: `http://127.0.0.1:${srv.address().port}` })
  fs.writeFileSync(path.join(scratch, 'data', 'cloud-keys.json'), JSON.stringify({ claude: 'made-up-key' }))
  const one = (id, status) => ({ provider: 'claude', id, title: id, repo: 'acme/shop', status, ...(status === 'blocked' ? { ask: 'Claude is waiting', allows: { key: 'use_1', text: 'npm ci' } } : {}), createdAt: now, seq: 1 })
  fs.writeFileSync(path.join(scratch, 'data', 'cloud-agents.json'), JSON.stringify({ agents: [one('s1', 'blocked'), one('s2', 'done')] }))
  const cloud = await import(path.join(ROOT, 'server', 'cloud.js'))
  const at = {}
  const app = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete', 'all'].map((m) => [m, (p, fn) => { at[`${m} ${p}`] = fn }]))
  let someone = false, asked = 0
  cloud.routes(app, { hold: () => { asked++; if (!someone) throw Object.assign(new Error('An agent is using this screen'), { status: 403, code: 'agentScreen' }) } })
  const call = (route, params, body = {}, method = 'POST') => new Promise((go) => {
    let status = 200
    const res = { headersSent: false, status(n) { status = n; return res }, json(j) { res.headersSent = true; go({ status, ...j }) } }
    at[route]({ params, body, query: {}, headers: {}, method }, res, () => go({ status: 'next' }))
  })
  const pane = (id) => cloud.fleetAgents().find((a) => a.paneId.includes(id))?.paneId
  const waits = pane('s1'), idle = pane('s2')
  const SEND = 'post /api/cloud/agents/:pane/send', APPROVE = 'post /api/cloud/agents/:pane/approve', REST = 'all /api/agents/:pane/*rest'
  const no = [await call(APPROVE, { pane: waits }, { key: 'use_1' }), await call(SEND, { pane: waits }, { text: 'Yes, go on' }), await call(REST, { pane: waits, rest: ['prompt'] }, { text: 'Yes, go on' }), await call(REST, { pane: waits, rest: ['steer'] }, { text: 'Yes, go on' })]
  ok(no.every((r) => r.status === 403 && r.code === 'agentScreen') && !out.length, 'an agent has the screen and nobody\'s here: a cloud agent\'s Allow, and a message to one that waits on you, are refused and nothing goes out', { no, out })
  asked = 0
  const msg = await call(SEND, { pane: idle }, { text: 'Tidy the notes' })
  ok(msg.status === 200 && !asked && out.includes('user.message'), 'a message to one that isn\'t waiting goes, as to an agent here', { msg, asked, out })
  out.length = 0
  const stop = await call('post /api/cloud/agents/:pane/stop', { pane: waits })
  ok(!asked, 'and Stop never waits', { stop, asked })
  someone = true
  const yes = await call(APPROVE, { pane: waits }, { key: 'use_1' })
  ok(asked === 1 && yes.code !== 'agentScreen', 'with someone here, its Allow is taken up', yes)

  // An MCP server added: its command would start with every later session of your agents'.
  const { mcpRoutes } = await import(path.join(ROOT, 'server', 'mcp.js'))
  someone = false
  mcpRoutes(app, { installed: () => { throw new Error('looked for agents') }, hold: () => { if (!someone) throw Object.assign(new Error('An agent is using this screen'), { status: 403, code: 'agentScreen' }) } })
  const add = await call('post /api/mcp', {}, { name: 'notes', transport: 'stdio', command: 'npx notes' })
  someone = true
  const added = await call('post /api/mcp', {}, {})
  ok(add.status === 403 && add.code === 'agentScreen' && added.status === 502, 'adding an MCP server waits for someone here too', { add, added })

  const notify = await import(path.join(ROOT, 'server', 'notify.js'))
  let did = 0
  notify.onButton('made-up-stop', () => { did++; return { ok: true } })
  const b = notify.button('made-up-stop', {}, { action: 'stop', title: 'Stop' })
  const r = await notify.answer(b.token, { hold: () => { throw new Error('held') } })
  ok(r.ok && did === 1, 'a notification\'s Stop never waits either', r)
  ok(/ctx\.hold\?\.\(\)[^\n]*\n\s*used\.set\(c\.i, c\.x\)\n[^\n]*\n\s*return \{ \.\.\.\(await pick\(/.test(src('notify.js')), 'its answer to an agent does, before the button is used up')
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
} finally {
  srv.closeAllConnections?.(); srv.close()
  fs.rmSync(scratch, { recursive: true, force: true })
}

process.exit(done().fail ? 1 : 0)
