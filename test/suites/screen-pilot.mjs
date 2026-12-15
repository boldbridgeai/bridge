// Screen Pilot & Fast @screen:
//   - shared/screenpilot.js (LineParser, norm1000/pixel mapping, risk classifier, KillSwitch, InputArbiter, frameChanged)
//   - server/screentools.js (Antigravity CLI `agy` --settings session MCP support)
//   - server/screenuse.js (`act_batch` multi-action execution, secret blocking, post-batch screenshot)
//   - server/screenpilot.js (zero-key Demo dry-run, Safe high-risk confirmation, live steering, Drive mode, Esc×2 halt, guardrails)
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { checks } from '../lib/harness.mjs'
import {
  toPixels,
  toNorm1000,
  LineParser,
  classifyAction,
  shouldGateAction,
  KillSwitch,
  InputArbiter,
  frameChanged,
} from '../../shared/screenpilot.js'

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-screen-pilot-'))
process.env.BRIDGE_HOME = tmpHome
const screenTools = await import('../../server/screentools.js')
const { makeScreenUse } = await import('../../server/screenuse.js')
const { makeScreenPilot } = await import('../../server/screenpilot.js')

const { ok, done } = checks('screen-pilot')

try {
  // ---------- 1. Coordinate conversion ----------
  const pMid = toPixels({ x: 500, y: 500, space: 'norm1000', width: 1280, height: 800 })
  ok(pMid.x === 640 && pMid.y === 400, 'norm1000 midpoint maps cleanly to screen pixels', pMid)
  const pClamp = toPixels({ x: 1500, y: -50, space: 'norm1000', width: 1000, height: 600 })
  ok(pClamp.x === 999 && pClamp.y === 0, 'norm1000 out-of-range coordinates clamp to screen bounds', pClamp)
  const nMid = toNorm1000({ x: 640, y: 400, width: 1280, height: 800 })
  ok(nMid.x === 500 && nMid.y === 500, 'pixels round-trip back to norm1000', nMid)

  // ---------- 2. Streaming LineParser ----------
  const parser = new LineParser({ width: 1000, height: 1000, defaultSpace: 'norm1000' })
  const c1 = parser.push('# comment ignored\n```\nannot')
  ok(c1.length === 0, 'incomplete streamed line buffered without emitting')
  const c2 = parser.push('ate 250 150 Search bar\nclick 250 150 -- Search bar\ndouble_click px:120 px:80\n')
  ok(c2.length === 3 && c2[0].do === 'annotate' && c2[1].do === 'click' && c2[1].label === 'Search bar' && c2[2].clicks === 2 && c2[2].x === 120, 'streaming parser handles DSL + px: overrides + labels', c2)
  const c3 = parser.push('{"do":"right_click","x":500,"y":500,"space":"norm1000","label":"Context"}\ntype "hello world" -- Input\nkey cmd+l 2\nscroll 500 500 down 4\ndone All set')
  const c4 = parser.flush()
  const all = [...c3, ...c4]
  ok(all.length === 5 && all[0].button === 'right' && all[1].text === 'hello world' && all[2].repeat === 2 && all[3].direction === 'down' && all[4].do === 'done', 'streaming parser handles JSON lines, quoted type, key repeat, scroll, and flush', all)

  // ---------- 3. Risk classifier & mode gates ----------
  ok(classifyAction({ do: 'move', x: 10, y: 10 }).risk === 'low', 'move is low risk')
  ok(classifyAction({ do: 'key', keys: 'Tab' }).risk === 'low', 'Tab key is low risk')
  ok(classifyAction({ do: 'type', text: 'quarterly roadmap' }).risk === 'medium', 'normal typing is medium risk')
  ok(classifyAction({ do: 'key', keys: 'cmd+w' }).risk === 'high', 'cmd+w is high risk')
  ok(classifyAction({ do: 'click', x: 50, y: 50, label: 'Delete workspace' }).risk === 'high', 'destructive click label is high risk')
  const fakeApiKey = ['sk', 'proj', 'abc1234567890abcdef123456'].join('-')
  const fakeGhToken = ['ghp', '1234567890abcdefghij1234567890'].join('_')
  ok(classifyAction({ do: 'type', text: fakeApiKey }).risk === 'blocked', 'API key typing is strictly blocked')
  ok(classifyAction({ do: 'type', text: fakeGhToken }).risk === 'blocked', 'GitHub token typing is strictly blocked')
  ok(classifyAction({ do: 'type', text: '4111 1111 1111 1111' }).risk === 'blocked', 'Luhn-valid card number typing is strictly blocked')
  ok(classifyAction({ do: 'type', text: 'sudo rm -rf /tmp/foo' }).risk === 'blocked', 'destructive sudo rm -rf is strictly blocked')

  const highCls = classifyAction({ do: 'key', keys: 'cmd+q' })
  const blockedCls = classifyAction({ do: 'type', text: 'password=supersecret' })
  ok(shouldGateAction('dry-run', highCls) === 'preview', 'dry-run previews high-risk action without executing')
  ok(shouldGateAction('safe', highCls) === 'confirm', 'safe mode asks for confirmation on high-risk action')
  ok(shouldGateAction('drive', highCls) === 'execute', 'drive mode executes high-risk action')
  ok(shouldGateAction('drive', blockedCls) === 'block', 'even drive mode blocks credentials/secrets')

  // ---------- 4. KillSwitch (Esc×2) & InputArbiter ----------
  const ks = new KillSwitch({ windowMs: 1000 })
  ok(ks.onEscape(1000) === false && !ks.killed, 'first Escape does not trigger kill-switch')
  ok(ks.onEscape(2500) === false && !ks.killed, 'Escape outside 1s window does not trigger kill-switch')
  ok(ks.onEscape(3100) === true && ks.killed && ks.reason === 'esc-double', 'two Escapes within 1s trigger kill-switch')

  const ks2 = new KillSwitch({ windowMs: 1000 })
  const arbiter = new InputArbiter({ moveThreshold: 3, moveWindowMs: 250, killSwitch: ks2 })
  ok(arbiter.observe({ type: 'click', agentTagged: true, now: 100 }, true) === 'ignore', 'InputArbiter ignores agent-tagged synthetic input')
  ok(arbiter.observe({ type: 'mousemove', now: 100 }, true) === 'ignore', '1st trackpad jitter ignored')
  ok(arbiter.observe({ type: 'mousemove', now: 150 }, true) === 'ignore', '2nd trackpad jitter ignored')
  ok(arbiter.observe({ type: 'mousemove', now: 200 }, true) === 'interrupt', '3rd deliberate mousemove within 250ms interrupts')
  ok(arbiter.observe({ type: 'click', now: 400 }, true) === 'interrupt', 'human click immediately interrupts')
  ok(arbiter.observe({ type: 'keydown', key: 'Escape', now: 500 }, true) === 'interrupt', '1st Escape interrupts while busy')
  ok(arbiter.observe({ type: 'keydown', key: 'Escape', now: 800 }, true) === 'killAll', '2nd Escape within 1s returns killAll')

  // ---------- 5. Change-gated frame diff ----------
  const frameA = 'A'.repeat(2000)
  const frameB = `${'A'.repeat(1800)}${'B'.repeat(200)}`
  ok(frameChanged(frameA, frameA).changed === false, 'identical frames are gated out')
  ok(frameChanged(frameA, frameB).changed === true, 'changed frames pass the frame gate')

  // ---------- 6. screentools.js Antigravity CLI (`agy`) support ----------
  ok(screenTools.canHave('agy') === true, 'agy agent can receive screen tools')
  ok(screenTools.canHave('agy', 'read') === false, 'bot runs with agy still never get screen tools')
  screenTools.configure({ key: () => 'test-secret-key-123', url: () => 'http://127.0.0.1:7420', trialOn: () => true })
  const agyPane = `test-agy-${process.pid}`
  const agyFlags = screenTools.flags({ kind: 'agy', paneId: agyPane })
  const settingsFlag = agyFlags.find((x) => x.startsWith('--settings='))
  ok(!!settingsFlag && agyFlags.length === 1, 'agy gets session-scoped --settings=<configFile> flag', agyFlags)
  const agyCfgPath = settingsFlag.slice('--settings='.length)
  const agyCfg = JSON.parse(fs.readFileSync(agyCfgPath, 'utf8'))
  ok(agyCfg?.mcpServers?.bridge_screen?.type === 'stdio' && agyCfg.mcpServers.bridge_screen.args?.[0]?.endsWith('screenmcp.js'), 'agy settings JSON registers bridge_screen stdio MCP server', agyCfg)
  ok(!agyFlags.join(' ').includes('test-secret-key-123'), 'key never appears in agy CLI flags')
  await screenTools.prune([]) // clean up temp files for test pane

  // ---------- 7. screenuse.js `act_batch` + secret blocking ----------
  const recordedSteps = []
  let shotCount = 0
  const fakeRemote = {
    agentBegin: () => 'sid-batch',
    agentEnd: () => {},
    agentNeeds: async () => null,
    agentStill: async () => { shotCount += 1; return { type: 'image/jpeg', data: Buffer.from(`shot-${shotCount}`).toString('base64'), w: 1280, h: 800, screen: { n: 1, name: 'Main' }, screens: ['Main'] } },
    agentInput: async (_sid, steps) => { recordedSteps.push(...steps); return { ok: true } },
    agentState: () => ({ live: true, locked: false, paused: false }),
  }
  const su = makeScreenUse({
    remote: fakeRemote,
    tools: { canHave: () => true, grant: () => true, drop: () => {} },
    thisName: () => 'Studio',
    findAgent: async () => ({ paneId: 'p-batch', kind: 'agy', status: 'working', screenTools: true }),
    fromWindow: () => true,
    asker: () => null,
  })
  su.begin('p-batch', { kind: 'agy', kindLabel: 'Antigravity CLI' }, { from: { here: true } }, '@screen fill form')
  const batchRes = await su.act('p-batch', {
    do: 'act_batch',
    actions: [
      { do: 'click', x: 200, y: 120 },
      { do: 'type', text: 'Bridge AI' },
      { do: 'key', keys: 'Enter' },
    ],
  }, true)
  ok(!batchRes.error && !!batchRes.image && /Done \(3 actions\)/.test(batchRes.text) && recordedSteps.length > 5, 'act_batch runs chained actions and attaches fresh post-batch screenshot', batchRes.text)

  const blockedBatch = await su.act('p-batch', {
    do: 'act_batch',
    actions: [{ do: 'type', text: ['sk', 'proj', 'secret1234567890abcdef'].join('-') }],
  }, true)
  ok(blockedBatch.error && /never types secrets/i.test(blockedBatch.text), 'act_batch refuses blocked secret typing', blockedBatch.text)

  const oversizedBatch = await su.act('p-batch', {
    do: 'act_batch',
    actions: Array.from({ length: 9 }, () => ({ do: 'wait', seconds: 0.1 })),
  }, true)
  ok(oversizedBatch.error && /between 1 and 8/.test(oversizedBatch.text), 'act_batch enforces 8-action ceiling', oversizedBatch.text)
  su.end('p-batch', 'turn')

  // ---------- 8. ScreenPilot server (Demo, Safe confirm, Live steering, Drive, Esc×2) ----------
  const pilotInputs = []
  const endedSids = []
  let frameTick = 0
  const pilotRemote = {
    agentNeeds: async () => null,
    agentBegin: ({ pane }) => `sid-${pane}`,
    agentEnd: (sid, why) => endedSids.push({ sid, why }),
    agentStill: async () => {
      frameTick += 1
      return { type: 'image/jpeg', data: Buffer.from(`frame-content-${frameTick}-${'x'.repeat(200)}`).toString('base64'), w: 1280, h: 800, screen: { n: 1, name: 'Main' }, screens: ['Main'] }
    },
    agentInput: async (_sid, steps) => { pilotInputs.push(...steps); return { ok: true } },
  }
  let turnCalls = 0
  let seenSteer = false
  const fakeChatModels = {
    models: async () => [
      { id: 'openai:gpt-6.1-terra', label: 'GPT-6.1 Terra', provider: 'OpenAI', via: 'key' },
      { id: 'ollama:text-only', label: 'Text Only', provider: 'Ollama', via: 'local' },
    ],
    canSee: async (id) => id === 'openai:gpt-6.1-terra',
    reply: async (_model, messages) => {
      turnCalls += 1
      const userTxt = messages[0]?.text || ''
      if (userTxt.includes('pick the second tab')) seenSteer = true
      if (turnCalls === 1) {
        return {
          text: [
            'annotate 200 100 Tab bar',
            'click 200 100 -- Tab bar',
            `type ${['sk', 'proj', 'supersecret1234567890'].join('-')} -- Should be blocked`,
            'key cmd+q -- Quit app',
          ].join('\n'),
        }
      }
      return { text: 'done Finished after live steering.' }
    },
  }
  const pilot = makeScreenPilot({
    remote: pilotRemote,
    chatModels: fakeChatModels,
    thisName: () => 'Studio',
    fromWindow: (req) => !!req?.isWindow,
    asker: () => null,
  })

  // 8a. models() includes demo + vision-only models
  const availModels = await pilot.models()
  ok(availModels.map((m) => m.id).join(',') === 'demo,openai:gpt-6.1-terra', 'models() returns demo + vision-capable models only', availModels)

  // 8b. Demo dry-run: zero OS input, overlays populated
  const demoDry = await pilot.start({ prompt: 'Open pull requests', mode: 'dry-run', model: 'demo' })
  await pilot.waitFor(demoDry.id)
  const demoDryEnd = pilot.get(demoDry.id)
  ok(demoDryEnd.state === 'done' && demoDryEnd.steps.length >= 4 && demoDryEnd.overlays.length >= 2 && pilotInputs.length === 0, 'demo dry-run produces plan + overlays with zero OS input', demoDryEnd)

  // 8c. Demo safe mode: pauses on high-risk cmd+w, resumes cleanly when skipped
  const demoSafe = await pilot.start({ prompt: 'Close extra tab', mode: 'safe', model: 'demo' })
  await new Promise((r) => setTimeout(r, 20))
  const demoConfirming = pilot.get(demoSafe.id)
  ok(demoConfirming.state === 'confirm' && /cmd\+w/i.test(demoConfirming.pendingConfirm?.description || ''), 'demo safe mode pauses for approval on high-risk cmd+w', demoConfirming.pendingConfirm)
  pilot.confirm(demoSafe.id, { approve: false })
  await pilot.waitFor(demoSafe.id)
  const demoSafeDone = pilot.get(demoSafe.id)
  ok(demoSafeDone.state === 'done' && demoSafeDone.steps.some((s) => s.status === 'rejected'), 'skipping high-risk step marks it rejected and finishes cleanly', demoSafeDone.steps)

  // 8d. Guardrail: non-demo start without window/relay proof is refused (403)
  let denied = false
  try { await pilot.start({ prompt: 'Click button', mode: 'safe', model: 'openai:gpt-6.1-terra' }, { isWindow: false }) } catch (e) { denied = e.status === 403 }
  ok(denied, 'live Screen Pilot refuses requests without Bridge AI window or relay proof')

  // 8e. Live Safe session: executes click, blocks secret typing, pauses on cmd+q, accepts live steer, approves, finishes
  turnCalls = 0
  seenSteer = false
  pilotInputs.length = 0
  const liveSafe = await pilot.start({ prompt: 'Clean up browser', mode: 'safe', model: 'openai:gpt-6.1-terra' }, { isWindow: true })
  await new Promise((r) => setTimeout(r, 30))
  const mid = pilot.get(liveSafe.id)
  ok(mid.state === 'confirm' && mid.steps.some((s) => s.status === 'blocked') && mid.steps.some((s) => s.status === 'executed'), 'live Safe session executes safe click, blocks API key, and pauses on cmd+q', mid)
  pilot.steer(liveSafe.id, { text: 'pick the second tab instead' })
  pilot.confirm(liveSafe.id, { approve: true })
  await pilot.waitFor(liveSafe.id)
  const liveEnd = pilot.get(liveSafe.id)
  ok(liveEnd.state === 'done' && seenSteer && pilotInputs.length > 0 && endedSids.length >= 1, 'approved high-risk step executes, live steer reaches next turn, and remote session ends cleanly', { state: liveEnd.state, seenSteer, endedSids })

  // 8f. Esc×2 stop immediately terminates session & remote grant
  turnCalls = 0
  const killSess = await pilot.start({ prompt: 'Quit app', mode: 'safe', model: 'openai:gpt-6.1-terra' }, { isWindow: true })
  await new Promise((r) => setTimeout(r, 30))
  const stopped = pilot.stop(killSess.id, { reason: 'esc-double' })
  await pilot.waitFor(killSess.id)
  ok(stopped.state === 'stopped' && stopped.stopReason === 'esc-double', 'stop with esc-double immediately halts session', stopped)

} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true })
  done()
}
