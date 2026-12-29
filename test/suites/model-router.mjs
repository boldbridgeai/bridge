// User-Defined Default Model Flow, Smart Local/Offline Routing, and Autonomous Agent Handoff
// (shared/router.js, server/autohandoff.js, server/modeljobs.js, server/meetings.js,
// server/fileinsights.js, server/tools/index.js, server/backup.js, server/index.js,
// src/components/settings/ModelRouter.jsx, src/components/SetupAll.jsx).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { startKit, startModel, startLocalModel, checks, until, OUT, freePort, browser, page, shot } from '../lib/harness.mjs'
import { fieldValue, pickModel } from '../lib/picker.mjs'

const { ok, done } = checks('model-router')

// ---------- Part 1: Pure router & handoff selector logic (shared/router.js) ----------
const routerMod = await import('../../shared/router.js')

{
  // Normalization
  const mr = routerMod.normalizeModelRouter({
    chain: ['anthropic:claude-opus-5-5', 'anthropic:claude-opus-5-5', 'bad-id', 'openai:gpt-5', 'a:1', 'b:2', 'c:3', 'd:4', 'e:5'],
    offlineLocal: false,
    localForShort: false,
    fastModel: 'bridge:gemma-4-e4b',
  })
  ok(
    JSON.stringify(mr.chain) === '["anthropic:claude-opus-5-5","openai:gpt-5","a:1","b:2","c:3","d:4"]'
    && mr.offlineLocal === false
    && mr.localForShort === false
    && mr.fastModel === 'bridge:gemma-4-e4b',
    'normalizeModelRouter deduplicates, validates IDs, caps at 6, and preserves flags/fastModel',
    mr,
  )
  const mrDef = routerMod.normalizeModelRouter(null)
  ok(
    mrDef.chain.length === 0 && mrDef.offlineLocal === true && mrDef.localForShort === true && mrDef.fastModel === null
    && !routerMod.hasCustomModelRouter(null) && routerMod.hasCustomModelRouter(mr),
    'normalizeModelRouter defaults and hasCustomModelRouter',
    mrDef,
  )

  const hf = routerMod.normalizeHandoffFlow({
    enabled: true,
    offlineToLocal: true,
    cooldownMin: 999,
    steps: [
      { kind: 'claude', account: 'work', model: null },
      { kind: 'claude', account: 'work', model: null },
      { kind: 'claude', account: 'personal', model: null },
      { kind: 'bad kind!' },
      { kind: 'chat', model: 'bridge:gemma-4-e4b' },
    ],
  })
  ok(
    hf.enabled === true && hf.cooldownMin === 240 && hf.steps.length === 3
    && hf.steps[0].account === 'work' && hf.steps[2].kind === 'chat' && hf.steps[2].model === 'bridge:gemma-4-e4b',
    'normalizeHandoffFlow deduplicates steps, rejects invalid kinds, and clamps cooldownMin',
    hf,
  )

  // Limit and offline detection
  const orgSpend = routerMod.detectLimitOrOffline("You've hit your org's monthly spend limit")
  const fiveHr = routerMod.detectLimitOrOffline("You've hit your 5-hour limit · resets 5pm")
  const weekly = routerMod.detectLimitOrOffline("You've hit your weekly limit")
  const quota = routerMod.detectLimitOrOffline('Error 429: quota exceeded for this project')
  const extra = routerMod.detectLimitOrOffline('You are out of extra usage on this plan')
  const offlineDns = routerMod.detectLimitOrOffline('TypeError: fetch failed (ENOTFOUND api.anthropic.com)')
  const offlineConn = routerMod.detectLimitOrOffline({ code: 'unreachable', message: "Couldn't reach OpenAI" })
  const offlineMsg = routerMod.detectLimitOrOffline('Network error: could not reach server (no internet)')
  const normal = routerMod.detectLimitOrOffline('All 42 unit tests passed cleanly.')
  ok(
    orgSpend?.kind === 'limit' && /monthly spend/i.test(orgSpend?.window || '')
    && fiveHr?.kind === 'limit' && /5-hour/i.test(fiveHr?.window || '') && fiveHr?.resets === '5pm'
    && weekly?.kind === 'limit' && /weekly/i.test(weekly?.window || '')
    && quota?.kind === 'limit' && extra?.kind === 'limit',
    'detectLimitOrOffline recognizes org monthly spend, 5h, weekly, quota, and extra usage limits',
    { orgSpend, fiveHr, weekly, quota, extra },
  )
  ok(
    offlineDns?.kind === 'offline' && offlineConn?.kind === 'offline' && offlineMsg?.kind === 'offline' && normal === null,
    'detectLimitOrOffline distinguishes network/offline failures from limits and normal text',
    { offlineDns, offlineConn, offlineMsg, normal },
  )

  // nextHandoffStep ordering, account vs handoff mode, cooldowns, offline jump-to-local, exhaustion
  const flow = routerMod.normalizeHandoffFlow({
    enabled: true,
    offlineToLocal: true,
    cooldownMin: 15,
    steps: [
      { kind: 'claude', account: 'work', model: null },
      { kind: 'claude', account: 'personal', model: null },
      { kind: 'codex', account: null, model: 'gpt-5.4' },
      { kind: 'chat', account: null, model: 'bridge:gemma-4-e4b' },
    ],
  })
  const av = {
    agents: new Set(['claude', 'codex']),
    accounts: { claude: ['work', 'personal'] },
    defaultAccounts: { claude: 'work' },
    models: new Set(['openai:gpt-5', 'bridge:gemma-4-e4b']),
    localModel: 'bridge:gemma-4-e4b',
  }
  const s1 = routerMod.nextHandoffStep({ flow, current: { kind: 'claude', account: 'work', model: null }, available: av })
  ok(s1.mode === 'account' && s1.step?.kind === 'claude' && s1.step?.account === 'personal', 'nextHandoffStep picks same-agent account switch first', s1)

  const s2 = routerMod.nextHandoffStep({
    flow,
    current: { kind: 'claude', account: 'personal', model: null },
    tried: [routerMod.stepKey({ kind: 'claude', account: 'work' })],
    available: av,
  })
  ok(s2.mode === 'handoff' && s2.step?.kind === 'codex' && s2.step?.model === 'gpt-5.4', 'nextHandoffStep hands off to next agent after accounts tried', s2)

  // Cooldown skips codex and goes to chat local
  const cooled = new Map([[routerMod.stepKey({ kind: 'codex', model: 'gpt-5.4' }), Date.now() + 60_000]])
  const s3 = routerMod.nextHandoffStep({
    flow,
    current: { kind: 'claude', account: 'personal', model: null },
    tried: [routerMod.stepKey({ kind: 'claude', account: 'work' })],
    cooledDown: cooled,
    available: av,
  })
  ok(s3.mode === 'handoff' && s3.step?.kind === 'chat' && s3.step?.model === 'bridge:gemma-4-e4b', 'nextHandoffStep skips cooled-down step', s3)

  // Offline skips cloud agents/models and jumps straight to local chat step
  const sOff = routerMod.nextHandoffStep({
    flow,
    current: { kind: 'claude', account: 'work', model: null },
    available: av,
    offline: true,
  })
  ok(sOff.mode === 'handoff' && sOff.step?.kind === 'chat' && sOff.step?.model === 'bridge:gemma-4-e4b' && sOff.reason === 'offline_local', 'nextHandoffStep jumps directly to local chat model when offline', sOff)

  // Offline synthetic fallback when no explicit local step is listed in steps
  const cloudOnlyFlow = routerMod.normalizeHandoffFlow({
    enabled: true,
    offlineToLocal: true,
    steps: [{ kind: 'claude', account: 'work' }, { kind: 'codex' }],
  })
  const sOffSynth = routerMod.nextHandoffStep({
    flow: cloudOnlyFlow,
    current: { kind: 'claude', account: 'work' },
    available: av,
    offline: true,
  })
  ok(sOffSynth.step?.kind === 'chat' && sOffSynth.step?.model === 'bridge:gemma-4-e4b' && sOffSynth.reason === 'offline_local_fallback', 'offline falls back to available local model even if not explicitly listed in steps', sOffSynth)

  // Exhaustion / anti-loop guarantee
  const allTried = flow.steps.map(routerMod.stepKey)
  const sEx = routerMod.nextHandoffStep({
    flow,
    current: { kind: 'chat', model: 'bridge:gemma-4-e4b' },
    tried: allTried,
    available: av,
  })
  ok(sEx.exhausted === true && !sEx.step && sEx.why === 'exhausted', 'nextHandoffStep returns exhausted when all steps have been tried (anti-loop)', sEx)

  // Suggested steps helper
  const sug = routerMod.suggestHandoffSteps({
    agents: ['claude', 'codex'],
    accounts: [{ kind: 'claude', accounts: [{ id: 'work', signedIn: true }, { id: 'personal', signedIn: true }] }],
    localModel: 'bridge:gemma-4-e4b',
  })
  ok(
    sug.length === 4
    && sug[0].kind === 'claude' && sug[0].account === 'work'
    && sug[1].kind === 'claude' && sug[1].account === 'personal'
    && sug[2].kind === 'codex'
    && sug[3].kind === 'chat' && sug[3].model === 'bridge:gemma-4-e4b',
    'suggestHandoffSteps builds multi-account + installed agents + local model sequence',
    sug,
  )
}

// ---------- Part 2: Auto-handoff engine multi-hop + Needs You + meetings.js offline >3 cloud ----------
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-router-test-'))
  process.env.BRIDGE_HOME = tmpDir
  const { makeAutoHandoff } = await import('../../server/autohandoff.js')
  const needsYou = await import('../../server/needsyou.js')
  const meetingsMod = await import('../../server/meetings.js')

  let clock = 1_700_000_000_000
  const queued = []
  const restarts = []
  const handoffs = []
  const notes = []
  let paneSeq = 1
  const agentsState = new Map()
  const transcripts = new Map()

  const cfgObj = {
    handoffFlow: {
      enabled: true,
      offlineToLocal: true,
      cooldownMin: 15,
      steps: [
        { kind: 'claude', account: 'work', model: null },
        { kind: 'claude', account: 'personal', model: null },
        { kind: 'codex', account: null, model: null },
        { kind: 'chat', account: null, model: 'bridge:gemma-4-e4b' },
      ],
    },
  }

  agentsState.set('p1', { paneId: 'p1', kind: 'claude', accountId: 'work', model: 'opus', status: 'done', sessionId: 's1', seq: 1 })
  transcripts.set('p1', { limit: { kind: 'limit', text: "You've hit your org's monthly spend limit", at: '2026-12-06T00:00:00Z' } })

  const engine = makeAutoHandoff({
    getCfg: () => cfgObj,
    rt: { read: async () => '' },
    handoff: {
      go: async (paneId, body) => {
        handoffs.push({ paneId, body })
        const nextId = `p${++paneSeq}`
        agentsState.delete(paneId)
        agentsState.set(nextId, { paneId: nextId, kind: body.to, accountId: body.account || null, model: body.model || null, status: 'working', sessionId: `s${paneSeq}`, seq: 1 })
        return { paneId: nextId }
      },
    },
    restartAgent: async (a, opts) => {
      restarts.push({ paneId: a.paneId, opts })
      const nextId = `p${++paneSeq}`
      agentsState.delete(a.paneId)
      agentsState.set(nextId, { ...a, paneId: nextId, accountId: opts.account || a.accountId, model: opts.model || a.model, status: 'working', seq: 1 })
      return { paneId: nextId }
    },
    findAgent: async (paneId) => {
      const a = agentsState.get(paneId)
      if (!a) throw new Error(`No agent ${paneId}`)
      return a
    },
    installed: async () => [{ kind: 'claude', label: 'Claude Code' }, { kind: 'codex', label: 'Codex' }],
    adapter: (k) => ({ claude: { label: 'Claude Code' }, codex: { label: 'Codex' }, chat: { label: 'Any model' } }[k] || { label: k }),
    accounts: {
      list: () => [{
        kind: 'claude',
        accounts: [
          { id: 'work', label: 'Work', isDefault: true, signedIn: true },
          { id: 'personal', label: 'Personal', isDefault: false, signedIn: true },
        ],
      }],
    },
    chatModels: { models: async () => [{ id: 'bridge:gemma-4-e4b', label: 'Gemma 4 E4B', via: 'local' }] },
    llm: { current: async () => 'bridge:gemma-4-e4b' },
    transcript: (a) => transcripts.get(a.paneId) || {},
    preview: () => null,
    readsLog: () => true,
    queue: { add: (paneId, text) => queued.push({ paneId, text }) },
    notify: { send: async (n) => notes.push(n) },
    dataFile: (f) => path.join(tmpDir, f),
    now: () => clock,
  })

  // Hop 1: Claude work hits org monthly spend limit -> same-agent account switch to personal + auto-continue nudge
  const r1 = await engine.observe({ down: false, agents: [...agentsState.values()] })
  ok(
    r1.length === 1 && r1[0].status === 'switched' && r1[0].mode === 'account' && r1[0].paneId === 'p2'
    && restarts.length === 1 && restarts[0].opts.account === 'personal'
    && queued.length === 1 && queued[0].paneId === 'p2' && /Continue/.test(queued[0].text),
    'Hop 1: org monthly spend limit triggers same-agent account switch and queues continue prompt',
    { r1, restarts, queued },
  )

  // Hop 2: p2 (Claude personal) hits weekly limit -> cross-agent handoff to Codex
  agentsState.get('p2').status = 'done'
  transcripts.set('p2', { limit: { kind: 'limit', text: "You've hit your weekly limit", at: '2026-12-06T00:05:00Z' } })
  const r2 = await engine.observe({ down: false, agents: [...agentsState.values()] })
  ok(
    r2.length === 1 && r2[0].status === 'switched' && r2[0].mode === 'handoff' && r2[0].paneId === 'p3'
    && handoffs.length === 1 && handoffs[0].body.to === 'codex' && handoffs[0].body.close === true && handoffs[0].body.force === true,
    'Hop 2: weekly limit on second account hands off to Codex with handover',
    { r2, handoffs },
  )

  // Hop 3: p3 (Codex) hits offline network error -> jumps to local Any model (bridge:gemma-4-e4b)
  agentsState.get('p3').status = 'done'
  transcripts.set('p3', { limit: { kind: 'offline', text: 'fetch failed: ENOTFOUND api.openai.com', at: '2026-12-06T00:06:00Z' } })
  const r3 = await engine.observe({ down: false, agents: [...agentsState.values()] })
  ok(
    r3.length === 1 && r3[0].status === 'switched' && r3[0].paneId === 'p4'
    && handoffs.length === 2 && handoffs[1].body.to === 'chat' && handoffs[1].body.model === 'bridge:gemma-4-e4b',
    'Hop 3: offline failure hands off to local Any model (bridge:gemma-4-e4b)',
    { r3, handoffs },
  )

  // Hop 4: p4 (local Gemma) fails -> all steps exhausted (anti-loop!) + surfaces in Needs You + written to auto-handoffs.json
  agentsState.get('p4').status = 'done'
  transcripts.set('p4', { limit: { kind: 'limit', text: 'Context limit reached', at: '2026-12-06T00:07:00Z' } })
  const r4 = await engine.observe({ down: false, agents: [...agentsState.values()] })
  const ex = engine.exhaustedOf('p4')
  const needsItem = needsYou.itemOf(agentsState.get('p4'), { handoff: ex })
  const diskLog = JSON.parse(fs.readFileSync(path.join(tmpDir, 'auto-handoffs.json'), 'utf8'))
  ok(
    r4.length === 1 && r4[0].status === 'exhausted' && restarts.length === 1 && handoffs.length === 2
    && ex?.exhausted === true && ex.triedLabels.length >= 4
    && needsItem?.type === 'failed' && needsItem?.autoHandoff?.exhausted === true && /Auto-handoff exhausted/.test(needsItem.text)
    && diskLog.length === 4 && diskLog[0].status === 'exhausted',
    'Hop 4: anti-loop exhaustion stops cleanly, surfaces in Needs You, and persists audit log in auto-handoffs.json',
    { r4, ex, needsItem, diskLogLen: diskLog.length },
  )

  // Cooldown check: fresh pane skips cooled-down claude:work & codex, advances after cooldown expires
  agentsState.set('p9', { paneId: 'p9', kind: 'claude', accountId: 'work', status: 'done', sessionId: 's9', seq: 1 })
  const prevCool = await engine.previewNext('p9')
  ok(prevCool.exhausted === true, 'all steps in cooldown window are skipped until cooldown expires', prevCool)
  clock += 16 * 60_000
  const prevAfter = await engine.previewNext('p9')
  ok(prevAfter.next?.step?.kind === 'claude' && prevAfter.next?.step?.account === 'personal', 'steps become eligible again once cooldown expires', prevAfter)

  // A space with its own account (spaceaccounts.js) stays on it: no other account, no other agent, and
  // Needs You says why; a model on this computer is still allowed.
  {
    const flow = { enabled: true, offlineToLocal: true, cooldownMin: 0, steps: [{ kind: 'claude', account: 'personal' }, { kind: 'codex' }] }
    const went = []
    const own = { claude: { id: 'work', label: 'Work', problem: null } }
    const at = (steps) => makeAutoHandoff({
      getCfg: () => ({ handoffFlow: { ...flow, steps } }), rt: { read: async () => '' }, spaceOf: async (a) => (a.workspaceId === 'office' ? own : null),
      handoff: { go: async (paneId, body) => { went.push(body); return { paneId: `${paneId}b` } } },
      restartAgent: async (a, opts) => { went.push(opts); return { paneId: `${a.paneId}b` } },
      findAgent: async (id) => spaced.find((a) => a.paneId === id),
      installed: async () => [{ kind: 'claude', label: 'Claude Code' }, { kind: 'codex', label: 'Codex' }], adapter: (k) => ({ label: k }),
      accounts: { nameOf: (k, id) => (id === 'work' ? 'Work' : 'Personal'), list: () => [{ kind: 'claude', accounts: [{ id: 'work', label: 'Work', signedIn: true }, { id: 'personal', label: 'Personal', signedIn: true }] }] },
      chatModels: { models: async () => [{ id: 'bridge:gemma-4-e4b', label: 'Gemma', via: 'local' }] }, llm: { current: async () => 'bridge:gemma-4-e4b' },
      transcript: () => ({ limit: { kind: 'limit', text: "You've hit your weekly limit", at: '2026-12-06T01:00:00Z' } }),
      preview: () => null, readsLog: () => true, queue: { add: () => {} }, notify: { send: async () => {} }, dataFile: (f) => path.join(tmpDir, `space-${f}`), now: () => clock,
    })
    const spaced = [{ paneId: 'w1', workspaceId: 'office', kind: 'claude', accountId: 'work', status: 'done', sessionId: 'sw1', seq: 1 }, { paneId: 'w2', workspaceId: 'house', kind: 'claude', accountId: 'work', status: 'done', sessionId: 'sw2', seq: 1 }]
    const e1 = at(flow.steps)
    const r = await e1.observe({ down: false, agents: [spaced[0]] })
    const said = needsYou.itemOf(spaced[0], { handoff: e1.exhaustedOf('w1') })
    ok(r[0]?.status === 'exhausted' && !went.length && /stays on Work/.test(said?.text || ''), 'an agent in a space on Work, at its limit: moved nowhere, and Needs You says the space stays on Work', { r, went, said: said?.text })
    await e1.observe({ down: false, agents: [spaced[1]] })
    ok(went.length === 1 && went[0].account === 'personal', 'one in a space with none set moves to the next account, as before', went)
    went.length = 0
    await at([...flow.steps, { kind: 'chat', model: 'bridge:gemma-4-e4b' }]).observe({ down: false, agents: [{ ...spaced[0], paneId: 'w1', seq: 2 }] })
    ok(went.length === 1 && went[0].to === 'chat', 'with a model on this computer in the steps, that one is used', went)
  }

  // Verify meetings.js replyAny offline local failover past 4+ cloud models (fixes .slice(0, 3) bug)
  const triedModels = []
  meetingsMod.setHelpers({
    models: async () => ['anthropic:claude-opus-5-5', 'openai:gpt-5', 'gemini:gemini-2.5-pro', 'groq:llama-4', 'xai:grok-4', 'bridge:gemma-4-e4b'],
    ownOf: () => null,
    routerOf: () => ({ chain: [], offlineLocal: true, localForShort: true, fastModel: null }),
    reply: async (id) => {
      triedModels.push(id)
      if (!id.startsWith('bridge:')) throw Object.assign(new Error("Couldn't reach provider"), { code: 'unreachable' })
      return { text: '## Summary\n- Offline local fallback worked past 5 cloud models.' }
    },
    ran: () => {},
  })
  const mAns = await meetingsMod.replyAny('anthropic:claude-opus-5-5', [{ role: 'user', content: 'Summarize' }], { job: 'notes' })
  ok(
    mAns.model === 'bridge:gemma-4-e4b' && mAns.offlineLocal === true && triedModels.includes('bridge:gemma-4-e4b'),
    'meetings.js replyAny fails over to local model offline even with 5 cloud models configured ahead of it',
    { mAns, triedModels },
  )

  fs.rmSync(tmpDir, { recursive: true, force: true })
}

// ---------- Part 3: Full Server Routing, Offline Failover, Short/Tools/FileInsights, Backup & UI ----------
const anth = { busy: false, down: false, asked: 0 }
const anthSrv = http.createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    if (req.method === 'GET' && /^\/v1\/models/.test(req.url)) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: [{ type: 'model', id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5', created_at: '2026-09-21T00:00:00Z', lifecycle: 'active' }], has_more: false }))
    }
    anth.asked++
    if (anth.down) return req.socket.destroy()
    res.writeHead(anth.busy ? 429 : 200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(anth.busy
      ? { type: 'error', error: { type: 'rate_limit_error', message: 'Rate limited' } }
      : { content: [{ type: 'text', text: '## Summary\n- Answered by Anthropic stand-in.' }], usage: { input_tokens: 12, output_tokens: 8 } }))
  })
})
const anthPort = await freePort()
await new Promise((res) => anthSrv.listen(anthPort, '127.0.0.1', res))

let openaiDown = false
const model = await startModel('model-router')
// Wrap OpenAI stand-in behind a toggleable proxy so we can simulate true offline (both cloud providers unreachable)
const openaiProxy = http.createServer((req, res) => {
  if (openaiDown && req.method === 'POST') return req.socket.destroy()
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const upstream = http.request(`${model.url}${req.url}`, { method: req.method, headers: req.headers }, (upRes) => {
      res.writeHead(upRes.statusCode, upRes.headers)
      upRes.pipe(res)
    })
    upstream.on('error', () => req.socket.destroy())
    upstream.end(Buffer.concat(chunks))
  })
})
const openaiProxyPort = await freePort()
await new Promise((res) => openaiProxy.listen(openaiProxyPort, '127.0.0.1', res))

const ollama = await startLocalModel('model-router', 'ollama', [{ name: 'gemma3:4b', context: 32768, loaded: 32768, thinks: false, params: '4B' }])
const kit = await startKit('model-router', {
  env: {
    OPENAI_API_KEY: 'sk-test',
    OPENAI_BASE_URL: `http://127.0.0.1:${openaiProxyPort}/v1`,
    ANTHROPIC_API_KEY: 'sk-ant-test',
    BRIDGE_ANTHROPIC_URL: `http://127.0.0.1:${anthPort}`,
    OLLAMA_HOST: ollama.url,
    LM_STUDIO_BASE_URL: 'http://127.0.0.1:9/v1',
  },
  config: { meetings: { autoSummary: false, cleanup: false, nameSpeakers: false } },
})

async function makeMeeting(title) {
  const m = await kit.api('/meetings', { title, call: false })
  await kit.api(`/meetings/${m.id}/stop`, {})
  await until(async () => (await kit.api(`/meetings/${m.id}`)).status === 'done', 15000)
  fs.appendFileSync(path.join(kit.data, 'meetings', m.id, 'transcript.jsonl'), `${JSON.stringify({ src: 'you', t0: 1, t1: 4, text: 'We reviewed the launch checklist and approved Q3 goals.', engine: 'test' })}\n`)
  return m.id
}
const summarize = async (title) => {
  const id = await makeMeeting(title)
  await kit.api(`/meetings/${id}/summary`, {})
  return until(async () => { const m = await kit.api(`/meetings/${id}`); return !m.summarizing && (m.summary || m.summaryError) && m }, 30000)
}

let b = null
try {
  await kit.api('/setup', { name: 'RouterTester' })

  // 1) GET /api/router reports defaults, models, agents, suggestedSteps
  const rt0 = await kit.api('/router')
  ok(
    Array.isArray(rt0.models) && rt0.models.some((m) => m.id === 'anthropic:claude-opus-5-5')
    && rt0.models.some((m) => m.id === 'openai:gpt-5') && rt0.models.some((m) => m.id === 'ollama:gemma3:4b')
    && rt0.agents.some((a) => a.kind === 'chat')
    && rt0.modelRouter?.offlineLocal === true && rt0.modelRouter?.localForShort === true
    && rt0.handoffFlow?.enabled === false,
    'GET /api/router exposes models, agents, defaults, and local status',
    { models: rt0.models.map((m) => m.id), agents: rt0.agents.map((a) => a.kind), local: rt0.local },
  )

  // 2) Short Tools (Translate) automatically routes to local Ollama instead of flagship cloud!
  const sampleDir = path.join(kit.home, 'sample-docs') // (never in Bridge AI's own folder: it can't be a place)
  fs.mkdirSync(sampleDir, { recursive: true })
  fs.writeFileSync(path.join(sampleDir, 'short.md'), 'Hello team, please review the release checklist.\n')
  const place = await kit.api('/places', { path: sampleDir })
  const placeId = place.places?.[0]?.id || place.id
  const anthBeforeTool = anth.asked
  const oaiBeforeTool = model.requests().length
  const ollamaBeforeTool = ollama.sent().length
  const toolRun = await kit.api('/tools/run', { tool: 'text-translate', inputs: [{ root: `place:${placeId}`, path: 'short.md' }], opts: { to: 'es' }, wait: 15000 })
  const toolDone = toolRun.state === 'done' ? toolRun : await until(async () => { const j = await kit.api(`/tools/jobs/${toolRun.id}`); return j.state !== 'running' && j }, 20000)
  ok(
    toolDone.state === 'done' && ollama.sent().length > ollamaBeforeTool && anth.asked === anthBeforeTool && model.requests().length === oaiBeforeTool,
    'short Tools work (Translate) automatically routes to local model instead of flagship cloud',
    { state: toolDone.state, notes: toolDone.notes, ollama: ollama.sent().length - ollamaBeforeTool, anth: anth.asked - anthBeforeTool, oai: model.requests().length - oaiBeforeTool },
  )

  // 3) Disk / Folder inventory (fileinsights.js) uses local model instead of flagship cloud!
  const fiModel = await kit.api('/files/assist/model')
  const scan = await kit.api('/files/insights', { root: `place:${placeId}`, rel: '' })
  const scanDone = await until(async () => { const s = await kit.api(`/files/insights/${scan.id}`); return s.state === 'done' && s }, 15000)
  const anthBeforeFi = anth.asked
  const ollamaBeforeFi = ollama.sent().length
  const fiStart = await kit.api(`/files/insights/${scanDone.id}/ask`, {})
  const fiDone = await until(async () => { const s = await kit.api(`/files/insights/${scanDone.id}`); return s.ask?.state !== 'running' && s }, 20000)
  ok(
    fiModel.model?.id === 'ollama:gemma3:4b' && fiStart.ask?.model?.id === 'ollama:gemma3:4b'
    && ollama.sent().length > ollamaBeforeFi && anth.asked === anthBeforeFi,
    'folder inventory Ask a Model (fileinsights.js) uses local model instead of flagship cloud',
    { fiModel: fiModel.model, fiStart: fiStart.ask, fiDone: fiDone?.ask?.state, ollamaDelta: ollama.sent().length - ollamaBeforeFi, anthDelta: anth.asked - anthBeforeFi },
  )

  // 4) Default Model Flow chain + localForShort toggle
  await kit.api('/settings', {
    modelRouter: { chain: ['anthropic:claude-opus-5-5', 'openai:gpt-5'], offlineLocal: true, localForShort: false, fastModel: null },
  }, 'PATCH')
  anth.busy = true
  const oaiBeforeChain = model.requests().length
  const mChain = await summarize('Router chain fallback on 429')
  anth.busy = false
  ok(
    mChain.summaryModel === 'openai:gpt-5' && model.requests().length > oaiBeforeChain,
    'Default Model Flow falls back along chain when first model hits 429 limit',
    { model: mChain.summaryModel, note: mChain.summaryNote, error: mChain.summaryError },
  )

  // Short notes with localForShort: true routes to local Ollama even when cloud chain is set
  await kit.api('/settings', { modelRouter: { localForShort: true } }, 'PATCH')
  const ollamaBeforeShort = ollama.sent().length
  const anthBeforeShort = anth.asked
  const mShort = await summarize('Short notes routed locally')
  ok(
    mShort.summaryModel === 'ollama:gemma3:4b' && ollama.sent().length > ollamaBeforeShort && anth.asked === anthBeforeShort,
    'with modelRouter.localForShort on, short meeting notes run on local model instead of cloud chain',
    { model: mShort.summaryModel, error: mShort.summaryError },
  )

  // 5) Automatic offline failover when cloud providers are unreachable!
  await kit.api('/settings', { modelRouter: { localForShort: false, offlineLocal: true } }, 'PATCH')
  anth.down = true
  openaiDown = true
  const ollamaBeforeOff = ollama.sent().length
  const mOff = await summarize('Offline cloud fails over to local')
  anth.down = false
  openaiDown = false
  ok(
    mOff.summaryModel === 'ollama:gemma3:4b' && ollama.sent().length > ollamaBeforeOff,
    'when all cloud models in chain are unreachable (offline), job automatically fails over to local model',
    { model: mOff.summaryModel, note: mOff.summaryNote, error: mOff.summaryError },
  )

  // 6) Privacy invariant: On this computer (local) NEVER leaks to cloud when Ollama is stopped
  await kit.api('/settings', { modelJobs: { notes: 'local' } }, 'PATCH')
  ollama.stop()
  await kit.api('/local-models')
  const anthBeforePriv = anth.asked
  const oaiBeforePriv = model.requests().length
  const mPriv = await summarize('Local-only privacy check')
  ok(
    !mPriv.summaryModel && !!mPriv.summaryError && anth.asked === anthBeforePriv && model.requests().length === oaiBeforePriv,
    'privacy invariant: On this computer (local) NEVER fails over to cloud when local model is unavailable',
    { model: mPriv.summaryModel, error: mPriv.summaryError },
  )
  await kit.api('/settings', { modelJobs: { notes: null } }, 'PATCH')

  // 7) POST /api/router/test-handoff preview (limit & offline)
  await kit.api('/settings', {
    handoffFlow: {
      enabled: true,
      offlineToLocal: true,
      cooldownMin: 15,
      steps: [
        { kind: 'claude', account: null, model: null },
        { kind: 'chat', account: null, model: 'openai:gpt-5' },
      ],
    },
  }, 'PATCH')
  const testPrev = await kit.api('/router/test-handoff', { current: { kind: 'claude' }, offline: false })
  ok(testPrev.next?.step?.kind === 'chat' && testPrev.next?.step?.model === 'openai:gpt-5', 'POST /api/router/test-handoff previews next step cleanly', testPrev)

  // 8) Backup/restore preserves modelRouter & handoffFlow (server/backup.js)
  const backupMod = await import('../../server/backup.js')
  const pass = 'test-router-passphrase'
  const sealed = await kit.api('/backup/file', { passphrase: pass })
  const opened = await backupMod.unseal(sealed, pass)
  ok(
    sealed?.kind === 'bridge-ai-backup'
    && JSON.stringify(opened.settings?.modelRouter?.chain) === '["anthropic:claude-opus-5-5","openai:gpt-5"]'
    && opened.settings?.handoffFlow?.enabled === true && opened.settings?.handoffFlow?.steps?.length === 2,
    'backup and restore preserves modelRouter and handoffFlow settings',
    { modelRouter: opened.settings?.modelRouter, handoffFlow: opened.settings?.handoffFlow },
  )

  // Reset router/handoff to clean state before UI tests
  await kit.api('/settings', { modelRouter: null, handoffFlow: null }, 'PATCH')

  // ---------- Part 4: Playwright UI tests (Desktop & Phone, Chromium & WebKit) ----------
  ;({ b } = await browser())
  const which = b.browserType().name()

  const openRouter = async (p) => {
    await p.waitForSelector('.rail-nav-btn, body', { timeout: 30000 }).catch(() => {})
    await until(async () => {
      if (!(await p.locator('.modal.settings').count())) {
        await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'model-router' } })))
      }
      return (await p.locator('[data-model-router] [data-router-opt="offlineLocal"]').count()) === 1
    }, 45000, 1000)
  }

  const { ctx, p, errors } = await page(b, kit.url)
  await openRouter(p)
  ok(
    (await p.locator('.st-tabs [role="tab"][aria-selected="true"]').innerText()).trim() === 'Which Model Does What'
    && (await p.locator('[data-model-router]').isVisible())
    && (await p.locator('[data-handoff-flow]').isVisible()),
    'Default Model Flow and Autonomous Agent Handoff render inside Which Model Does What',
  )

  // Add two models to Default Model Flow chain & reorder
  const addSel = p.locator('[data-router-add-select]')
  await pickModel(p, addSel, 'anthropic:claude-opus-5-5')
  await p.locator('[data-router-add-btn]').click()
  ok(!!(await until(async () => (await p.locator('[data-router-chain] li').count()) === 1, 8000, 150)), 'added first model to Default Model Flow')

  await pickModel(p, addSel, 'openai:gpt-5')
  await p.locator('[data-router-add-btn]').click()
  ok(!!(await until(async () => (await p.locator('[data-router-chain] li').count()) === 2, 8000, 150)), 'added second model to Default Model Flow')

  await p.locator('[data-router-model="openai:gpt-5"] button[title="Move up"]').click()
  ok(!!(await until(async () => {
    const s = (await kit.api('/settings')).user.modelRouter
    return JSON.stringify(s?.chain) === '["openai:gpt-5","anthropic:claude-opus-5-5"]'
  }, 8000, 150)), 'reordering chain persists new order to settings')

  // Toggle localForShort & pick fastModel
  await pickModel(p, p.locator('[data-router-opt="fastModel"]'), 'openai:gpt-5')
  ok(!!(await until(async () => (await kit.api('/settings')).user.modelRouter?.fastModel === 'openai:gpt-5', 8000, 150)), 'selecting fastModel persists')

  // Autonomous Agent Handoff: Build default sequence + add step + cooldown
  const hfBox = p.locator('[data-handoff-flow]')
  if (await hfBox.locator('[data-handoff-preset]').count()) {
    await hfBox.locator('[data-handoff-preset]').click()
    ok(!!(await until(async () => (await kit.api('/settings')).user.handoffFlow?.enabled === true && (await hfBox.locator('[data-handoff-steps] li').count()) >= 1, 8000, 150)), 'Build default sequence populates steps and enables auto-handoff')
  } else {
    await hfBox.locator('[data-handoff-opt="enabled"]').click()
    await hfBox.locator('[data-handoff-add="kind"]').selectOption('chat')
    await pickModel(p, hfBox.locator('[data-handoff-add="model"]'), 'openai:gpt-5')
    await hfBox.locator('[data-handoff-add-btn]').click()
    ok(!!(await until(async () => (await kit.api('/settings')).user.handoffFlow?.steps?.length === 1, 8000, 150)), 'manual step add works when no preset')
  }
  await hfBox.locator('[data-handoff-opt="cooldownMin"]').selectOption('30')
  ok(!!(await until(async () => (await kit.api('/settings')).user.handoffFlow?.cooldownMin === 30, 8000, 150)), 'cooldown selection persists')
  await shot(p, `model-router-${which}-1-desktop`)

  // Reload persistence check
  await p.reload({ waitUntil: 'domcontentloaded' })
  await openRouter(p)
  ok(
    (await p.locator('[data-router-chain] li').count()) === 2
    && (await fieldValue(p.locator('[data-router-opt="fastModel"]'))) === 'openai:gpt-5'
    && (await p.locator('[data-handoff-opt="enabled"]').isChecked()) === true
    && (await p.locator('[data-handoff-opt="cooldownMin"]').inputValue()) === '30',
    'Default Model Flow and Autonomous Agent Handoff persist cleanly across page reload',
  )

  // Setup shortcut card opens model-router
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'setup' } })))
  const setupCard = p.locator('[data-setup-router]')
  await setupCard.waitFor({ timeout: 8000 })
  await setupCard.getByRole('button', { name: 'Configure' }).click()
  ok(!!(await until(async () => (await p.locator('[data-model-router]').isVisible().catch(() => false)), 8000, 150)), 'Setup shortcut card opens Default Model Flow')
  ok(!errors.length, 'no page errors on desktop', errors)
  await ctx.close()

  // Phone layout check: zero horizontal overflow and >=16px selects
  const ph = await page(b, kit.url, { phone: true })
  await openRouter(ph.p)
  const phoneCheck = await ph.p.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-model-router], [data-handoff-flow]')]
    const overflow = boxes.flatMap((box) => [...box.querySelectorAll('*')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1)
    }).map((el) => el.className || el.tagName))
    const smallSelects = boxes.flatMap((box) => [...box.querySelectorAll('select, input:not([type="checkbox"])')].filter((el) => {
      const fs = parseFloat(getComputedStyle(el).fontSize)
      return Number.isFinite(fs) && fs < 16
    }).map((el) => `${el.tagName}:${getComputedStyle(el).fontSize}`))
    return { overflow: overflow.slice(0, 5), smallSelects, scroll: document.documentElement.scrollWidth - innerWidth }
  })
  ok(!phoneCheck.overflow.length && !phoneCheck.smallSelects.length && phoneCheck.scroll <= 0, 'phone layout has no horizontal overflow and inputs/selects are >=16px', phoneCheck)
  await shot(ph.p, `model-router-${which}-2-phone`)
  ok(!ph.errors.length, 'no page errors on phone', ph.errors)
  await ph.ctx.close()
} finally {
  await b?.close()
  kit.stop()
  model.stop()
  ollama.stop()
  anthSrv.close()
  openaiProxy.close()
}

process.exit(done().fail ? 1 : 0)
