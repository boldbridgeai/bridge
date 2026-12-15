// Screen Pilot and @screen's computer tool, with nothing real seen or pressed (a made-up remote.js,
// pictures and model):
//   the language (shared/screenpilot.js): one command a line, X,Y on the 0-1000 grid ("X,Y", "X Y",
//     px: for pixels), a line that isn't a command said why; OpenDive's set too (open, url, hold and
//     release, display, confirm, say, done, the drawings), #520's (click, type, key, scroll, annotate,
//     a JSON line); the risk of each (secrets, card numbers and script addresses never; closing,
//     deleting, sending high) and what each mode does with it;
//   the executor (server/screenexec.js): lines in order, each ✓ or ✗; the first that fails skips the
//     rest and lets go of what's held; someone at the computer stops the batch; a point under the
//     app's own badge refused; open and url as keys typed (Spotlight, the address bar); display picks
//     the next screenshot's screen; confirm's countdown, cancelled, stops it; drawings and words go to
//     the companion; the screenshot after a batch waits for the screen to settle where it acted (and
//     no longer than about a second), with the context header;
//   @screen's computer tool (server/screenuse.js): the same lines for an agent, a high-risk one given
//     a countdown first, a blocked one never run; act_batch as before;
//   Screen Pilot (server/screenpilot.js): only a person starts, steers, approves, resumes or reads a
//     session (the app's window here, or a paired device marked as a person's); a model's computer
//     tool call runs, its result and the next screenshot go back to it, with what the person said
//     meanwhile; a model without tools answers with lines; Dry-run plans one batch; Safe waits for
//     Approve or Skip; someone at the computer pauses it, and it goes on; Stop and Resume (told what
//     already ran); its log says timings and verbs, never the task or what was typed;
//   the companion on the computer (desktop/remote.js, Electron stood in for): a see-through window over
//     each display that every click goes through, never focused, told what to draw; it and the badge
//     left out of the screen's stream (bridgecapture --exclude at its start, "exclude" to one already
//     going); the badge's place told to the server; the Stop key only while an agent has the screen;
//     Done a moment before it goes; and bridgecapture's own test build leaving a window out of the
//     picture (macOS only);
//   Antigravity CLI gets the screen tools for its session as Claude Code and Codex do (screentools.js).
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { checks, ROOT, IS_MAC } from '../lib/harness.mjs'
import { readPng } from '../lib/bgdecks.mjs'
import { toPixels, toNorm1000, parseLine, LineParser, classifyAction, shouldGateAction, KillSwitch, InputArbiter, frameChanged, lookChange, regionAround, contextHeader, linesOf, describeCommand, COMPUTER_TOOL } from '../../shared/screenpilot.js'

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-screen-pilot-'))
process.env.BRIDGE_HOME = tmpHome
process.env.BRIDGE_PILOT_SETTLE_MS = '1000'
const screenTools = await import('../../server/screentools.js')
const { makeScreenUse } = await import('../../server/screenuse.js')
const { makeScreenPilot } = await import('../../server/screenpilot.js')
const { makeExecutor } = await import('../../server/screenexec.js')

const { ok, skip, done } = checks('screen-pilot')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 3000, every = 20) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(every) } }
const SECRET = ['sk', 'proj', 'abc1234567890abcdef123456'].join('-')

// A made-up remote.js: one 1280 x 800 screen (and a second), what's pressed kept, its looks a script.
function fakeRemote({ looks = null, paused = null } = {}) {
  const r = {
    pressed: [], shots: 0, looked: 0, companion: [], countdowns: [], ended: [], begun: [], cancel: null, pausedFor: paused, covered: null,
    agentBegin: ({ pane }) => { r.begun.push(`sid-${pane}`); return `sid-${pane}` },
    agentEnd: (sid, why) => r.ended.push({ sid, why }),
    agentNeeds: async () => null,
    agentStill: async (_sid, { screen } = {}) => { r.shots++; const two = screen === '2'; return { type: 'image/jpeg', data: Buffer.from(`shot-${r.shots}`).toString('base64'), w: two ? 1920 : 1280, h: two ? 1080 : 800, screen: { n: two ? 2 : 1, name: two ? 'LG' : 'Built-in' }, screens: ['Built-in', 'LG'] } },
    agentLook: looks ? async () => { const v = looks[Math.min(r.looked, looks.length - 1)]; r.looked++; return { look: Buffer.alloc(48 * 48, v), side: 48 } } : undefined,
    agentInput: async (_sid, steps) => {
      if (r.pausedFor != null) { const p = r.pausedFor; r.pausedFor = null; return { paused: p, partial: false } }
      r.pressed.push(...steps)
      return { done: steps.length }
    },
    agentState: () => ({ live: true, paused: 0, locked: false }),
    // (A device past the guardrails: its session's proof, or the password, as remote.js agentReady.)
    agentReady: async (_who, { hand }) => (hand === 'h1' ? { ok: true, nonce: 'n1' } : { code: 'password', why: 'Studio asks for its Remote Access Password.' }),
    agentTicket: (_who, _pane, nonce) => (nonce === 'n1' ? { pw: null, ask: false } : null),
    agentCompanion: (_sid, patch) => { r.companion.push(patch); return true },
    agentCountdown: (_sid, o) => new Promise((resolve) => { r.countdowns.push(o); r.cancel = () => resolve(false); setTimeout(() => resolve(true), Math.min(o.ms, 200)) }),
    agentCovered: (_sid, at) => (r.covered && at.x === r.covered.x && at.y === r.covered.y ? 'That point is under Bridge AI\'s own bar with Stop.' : null),
  }
  return r
}
const keysOf = (steps) => steps.filter((x) => x.t === 'key').map((x) => `${x.code}${x.down ? '↓' : '↑'}`).join(' ')

try {
  // ---------- the grid ----------
  const pMid = toPixels({ x: 500, y: 500, space: 'norm1000', width: 1280, height: 800 })
  ok(pMid.x === 640 && pMid.y === 400, 'the grid\'s middle is the picture\'s middle', pMid)
  ok(toPixels({ x: 1500, y: -50, space: 'norm1000', width: 1000, height: 600 }).x === 999, 'past the grid: kept inside the picture')
  ok(toNorm1000({ x: 640, y: 400, width: 1280, height: 800 }).x === 500, 'pixels back to the grid')

  // ---------- the language ----------
  const p = (l) => parseLine(l, { width: 1000, height: 1000 })
  ok(p('click 500,300').cmd?.gx === 500 && p('click 500, 300 right 2').cmd?.button === 'right' && p('click 500, 300 right 2').cmd?.clicks === 2 && p('click 250 150 -- Search bar').cmd?.label === 'Search bar', 'click: X,Y or X Y, a button, how many, and what it\'s for after --')
  ok(p('doubleclick 10,10').cmd?.clicks === 2 && p('rightclick 10,10').cmd?.button === 'right' && p('double_click px:120 px:80').cmd?.x === 120 && p('click').cmd?.here, 'doubleclick, rightclick, #520\'s double_click with pixels, and a click where the pointer is')
  ok(p('move +20,-10 fast').cmd?.by?.dx === 20 && p('move 100,200 deliberate').cmd?.speed === 'deliberate', 'move to a point, or by grid units from the pointer')
  ok(p('drag 10,10 900,900').cmd?.to?.gx === 900 && p('scroll 500,500 down 4').cmd?.amount === 4 && p('scroll -100,50').cmd?.here, 'drag, a scroll at a point, a scroll where the pointer is')
  ok(p('type a -- b').cmd?.text === 'a -- b' && p('type "hello world"').cmd?.text === 'hello world' && p('press cmd+l 2').cmd?.repeat === 2, 'type keeps its text whole (quotes taken off); press with repeats')
  ok(p('wait 500').cmd?.ms === 500 && p('wait 2s').cmd?.ms === 2000 && p('wait 1.5').cmd?.ms === 1500 && p('wait 99999').cmd?.ms === 10000, 'wait: milliseconds, seconds as #520 had them, at most 10 s')
  ok(p('open Google Chrome').cmd?.app === 'Google Chrome' && /letters, numbers and spaces/.test(p('open rm -rf; x').error), 'open: an app by its name, nothing else')
  ok(p('confirm 3000 500,400 Send the email').cmd?.text === 'Send the email' && p('confirm 99999 1,1 x').cmd?.ms === 10000, 'confirm: how long, where, what (at most 10 s)')
  ok(p('rect 10,10 200,200 blue id box').cmd?.color === 'blue' && p('rect 10,10 200,200 blue id box').cmd?.id === 'box' && p('circle 500,400,60 green').cmd?.r === 60 && p('label 300,300 orange : Click here').cmd?.text === 'Click here' && p('clear box').cmd?.id === 'box', 'drawings: rect, circle and label, a colour and a name, and clear')
  ok(/no command "frob"/.test(p('frob 1').error) && /off the screenshot/.test(p('click 1200,5').error) && p('# a comment') === null && p('```') === null, 'a line that isn\'t one is said why; a point off the grid too; comments and fences are nothing')
  const lp = new LineParser({ width: 1000, height: 1000 })
  const s1 = lp.push('# comment ignored\n```\nannot')
  const s2 = lp.push('ate 250 150 Search bar\nclick 250 150 -- Search bar\n{"do":"right_click","x":500,"y":500,"label":"Context"}\n')
  ok(s1.length === 0 && s2.length === 3 && s2[0].do === 'annotate' && s2[2].button === 'right' && s2[2].label === 'Context', 'lines as a model\'s words come in, a JSON line too', s2)
  ok(linesOf('click 1,1\\ntype x').length === 2 && linesOf('a\nb').length === 2, 'a tool call\'s commands as lines (a written \\n is a line break)')
  ok(COMPUTER_TOOL.name === 'computer' && /0-1000 grid/.test(COMPUTER_TOOL.description), 'the model\'s one tool: computer(commands)')
  const say = (l) => describeCommand(p(l).cmd)
  const said0 = ['click 212,88 -- Search', 'doubleclick 430,246 -- Invoice 1182', 'click 5,5', 'drag 1,1 900,900', 'move 3,3', 'scroll 5,5 down 2 -- Inbox', 'annotate 260 140 Search bar', 'confirm 3000 500,400 Send it'].map(say)
  ok(said0.join('|') === 'Click Search|Double-click Invoice 1182|Click|Drag|Move the pointer|Scroll down in Inbox|Point out Search bar|Ask before: Send it', 'a step in words for the person: what it does and to what, never where on the grid (the pin shows where)', said0)

  // ---------- risk, and the modes ----------
  const risk = (l) => classifyAction(p(l).cmd).risk
  ok(risk('move 1,1') === 'low' && risk('press tab') === 'low' && risk('type roadmap') === 'medium' && risk('press cmd+w') === 'high' && risk('click 5,5 -- Delete workspace') === 'high', 'moves and Tab low, typing medium, closing and deleting high')
  ok(risk(`type ${SECRET}`) === 'blocked' && risk('type 4111 1111 1111 1111') === 'blocked' && risk('type sudo rm -rf /tmp/x') === 'blocked' && risk('url javascript:alert(1)') === 'blocked' && risk('url file:///etc/passwd') === 'blocked' && risk('url https://example.com') === 'medium', 'never: a key, a card number, a wipe, or a script or file address in the address bar')
  const high = classifyAction(p('press cmd+q').cmd)
  ok(shouldGateAction('dry-run', high) === 'preview' && shouldGateAction('safe', high) === 'confirm' && shouldGateAction('drive', high) === 'execute' && shouldGateAction('agent', high) === 'countdown' && shouldGateAction('drive', classifyAction(p(`type ${SECRET}`).cmd)) === 'block', 'Dry-run plans; Safe asks; Drive goes; an agent\'s @screen gives a countdown; blocked never runs')

  // ---------- Esc twice, and whose input ----------
  const ks = new KillSwitch({ windowMs: 1000 })
  ok(!ks.onEscape(1000) && !ks.onEscape(2500) && ks.onEscape(3100) && ks.reason === 'esc-double', 'Esc twice within a second stops it; further apart doesn\'t')
  const arb = new InputArbiter({ killSwitch: new KillSwitch() })
  ok(arb.observe({ type: 'click', agentTagged: true, now: 100 }, true) === 'ignore' && arb.observe({ type: 'mousemove', now: 100 }, true) === 'ignore' && arb.observe({ type: 'mousemove', now: 150 }, true) === 'ignore' && arb.observe({ type: 'mousemove', now: 200 }, true) === 'interrupt' && arb.observe({ type: 'click', now: 400 }, true) === 'interrupt', 'the agent\'s own input ignored, a bump ignored, a person\'s moves and clicks interrupt')

  // ---------- looks ----------
  ok(frameChanged('A'.repeat(2000), 'A'.repeat(2000)).changed === false && frameChanged('A'.repeat(2000), `${'A'.repeat(1800)}${'B'.repeat(200)}`).changed, '#520\'s quick look: the same, or changed')
  ok(lookChange(Buffer.alloc(4, 10), Buffer.alloc(4, 10)) === 0 && lookChange(Buffer.alloc(4, 10), Buffer.alloc(4, 20)) === 10 && lookChange(Buffer.alloc(4), Buffer.alloc(5)) === null, 'how much a small grey picture changed (0-255)')
  const reg = regionAround(900, 100, 350)
  ok(Math.abs(reg.x - 0.55) < 1e-9 && reg.y === 0 && Math.abs(reg.w - 0.45) < 1e-9 && Math.abs(reg.h - 0.45) < 1e-9, 'the part around a point, inside the screen', reg)
  const hdr = contextHeader({ now: new Date('2026-12-15T21:40:00Z'), held: ['cmd'], ran: ['click 1,1'], displays: ['Built-in', 'LG'], shown: 2, pointer: { gx: 1, gy: 2 }, computer: 'Studio', os: 'macOS' })
  ok(/^Time: .*2026.* on Studio \(macOS\)$/m.test(hdr) && /Held: cmd/.test(hdr) && /Ran so far: \n {2}click 1,1/.test(hdr) && /1\. Built-in, 2\. LG \(this screenshot\)/.test(hdr) && /Pointer: 1,2/.test(hdr), 'the context header: the time, what\'s held, what ran, the displays, the pointer', hdr)

  // ---------- the executor ----------
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', thisName: () => 'Studio', os: 'mac', mode: 'drive' })
    const b = await ex.runLines(['click 500,500', 'type hello', 'press cmd+a', 'say Looking', 'rect 100,100 300,300 blue id box', 'done All set', 'click 1,1'])
    const downs = r.pressed.filter((x) => x.t === 'down')
    ok(b.results.length === 6 && b.results.slice(0, 5).every((x) => x.ok) && b.finished === 'All set' && downs[0]?.x === 640 && downs[0]?.y === 400, 'lines in order, each ✓, the click at the grid\'s middle of the screenshot (640, 400), nothing after done', b.report)
    ok(/^✓ click 500,500$/m.test(b.report) && /✓ type hello → 5 characters/.test(b.report), 'the result: ✓ and each line, with what it did', b.report)
    ok(r.companion.some((x) => x.caption === 'Looking') && r.companion.some((x) => x.ink?.add?.shape === 'rect' && x.ink.add.color === 'blue' && x.ink.add.id === 'box' && x.ink.add.pts[1][0] === 300), 'say and the drawings go to the companion, in grid units', r.companion)
    ok(ex.state.ran.join('|') === 'click 500,500|type hello|press cmd+a|say Looking|rect 100,100 300,300 blue id box', 'what ran is kept for the header, in order', ex.state.ran)
  }
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    const b = await ex.runLines(['hold shift', 'click 2000,10', 'type never'])
    ok(b.results[0].ok && /held: shift/.test(b.results[0].note) && !b.results[1].ok && /off the screenshot/.test(b.results[1].note) && b.results[2].status === 'skipped' && b.letGo, 'the first that fails skips the rest, saying so', b.report)
    ok(keysOf(r.pressed) === 'ShiftLeft↓ ShiftLeft↑' && !r.pressed.some((x) => x.t === 'text'), 'and what was held is let go of; nothing more is typed', keysOf(r.pressed))
    ok(ex.state.held.length === 0 && /Held: nothing/.test(ex.header()), 'nothing held after', ex.header())
  }
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex.runLines(['hold cmd'])
    ok(/Held: cmd/.test(ex.header()), 'held across batches until release, and the header says it', ex.header())
    await ex.runLines(['release'])
    ok(keysOf(r.pressed) === 'MetaLeft↓ MetaLeft↑' && /Held: nothing/.test(ex.header()), 'release lets go of it')
  }
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex.runLines(['open Safari'])
    const spot = r.pressed.slice(0, 4).map((x) => `${x.code}${x.down ? '↓' : '↑'}`).join(' ')
    ok(spot === 'MetaLeft↓ Space↓ Space↑ MetaLeft↑' && r.pressed.some((x) => x.t === 'text' && x.s === 'Safari') && r.pressed.at(-1)?.code === 'Enter', 'open on a Mac: Spotlight, the name, Enter (keys a person would press)', r.pressed.map((x) => x.t === 'key' ? x.code : x.t))
    r.pressed.length = 0
    await ex.runLines(['url https://example.com/a'])
    ok(keysOf(r.pressed.slice(0, 4)) === 'MetaLeft↓ KeyL↓ KeyL↑ MetaLeft↑' && r.pressed.some((x) => x.t === 'text' && x.s === 'https://example.com/a'), 'url: the address bar (cmd+L), the address, Enter')
    const lx = makeExecutor({ remote: fakeRemote(), sid: 'sid', os: 'linux', mode: 'drive' })
    ok(/isn't available on this computer/.test((await lx.runLines(['open Files'])).results[0].note), 'open where there\'s no Spotlight or Start: said, nothing pressed')
  }
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex.look({ touched: false })
    const d = await ex.runLines(['display 2', 'click 500,500'])
    const down = r.pressed.find((x) => x.t === 'down')
    ok(d.results.every((x) => x.ok) && /display 2/.test(d.results[0].note) && down?.x === 960 && down?.y === 540, 'display 2: the next screenshot is of it, and points are on it (1920 x 1080)', { d: d.report, down })
    const bad = await ex.runLines(['display 7'])
    ok(!bad.results[0].ok && /There's no display 7: 1\. Built-in, 2\. LG/.test(bad.results[0].note), 'a display there isn\'t: said, with the ones there are', bad.report)
  }
  {
    const r = fakeRemote({ paused: 1800 })
    const ex = makeExecutor({ remote: r, sid: 'sid', thisName: () => 'Studio', os: 'mac', mode: 'drive' })
    const b = await ex.runLines(['click 10,10', 'type more'])
    ok(!b.results[0].ok && /Paused: someone at Studio is using the mouse or keyboard/.test(b.results[0].note) && b.paused === 1800 && b.results[1].status === 'skipped', 'someone at the computer: the batch stops there, saying so', b.report)
  }
  {
    const r = fakeRemote()
    r.covered = { x: 640, y: 19 }
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    const b = await ex.runLines(['click 500,24'])
    ok(!b.results[0].ok && /under Bridge AI's own bar with Stop/.test(b.results[0].note) && !r.pressed.length, 'a point under the app\'s own badge: refused, nothing pressed', b.report)
  }
  {
    const r = fakeRemote()
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    const going = ex.runLines(['confirm 3000 500,400 Send the email', 'press enter'])
    await until(() => r.cancel)
    r.cancel()
    const b = await going
    ok(r.countdowns[0]?.text === 'Send the email' && r.countdowns[0].gx === 500 && !b.results[0].ok && /The person cancelled: Send the email/.test(b.results[0].note) && b.results[1].status === 'skipped' && !r.pressed.some((x) => x.code === 'Enter'), 'confirm: a countdown at the control; cancelled, the step after it never happens', b.report)
    const a = makeExecutor({ remote: fakeRemote(), sid: 'sid', os: 'mac', mode: 'agent' })
    const ar = a ? await a.runLines(['press cmd+q']) : null
    ok(ar.results[0].ok, 'an agent\'s high-risk line: a countdown first, then it goes (nobody cancelled)', ar.report)
  }
  {
    // The settle: small looks around the last action until two barely differ.
    const r = fakeRemote({ looks: [10, 60, 120, 121, 121, 121] })
    const ex = makeExecutor({ remote: r, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex.runLines(['click 900,100'])
    const t0 = Date.now()
    const shot = await ex.look({ touched: true })
    const ms = Date.now() - t0
    ok(r.looked === 5 && shot.image?.data && /Ran so far: \n {2}click 900,100/.test(shot.header) && ms < 900, 'the screenshot after a batch waits until the part it touched stops changing', { looked: r.looked, ms })
    const busy = fakeRemote({ looks: Array.from({ length: 100 }, (_, i) => (i * 40) % 250) })
    const ex2 = makeExecutor({ remote: busy, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex2.runLines(['click 10,10'])
    const t1 = Date.now()
    await ex2.look({ touched: true })
    const ms2 = Date.now() - t1
    ok(ms2 >= 900 && ms2 < 1700, 'a screen that keeps changing (a video): no longer than about a second', ms2)
    const quiet = fakeRemote({ looks: [5] })
    const ex3 = makeExecutor({ remote: quiet, sid: 'sid', os: 'mac', mode: 'drive' })
    await ex3.look({ touched: false })
    ok(quiet.looked === 0, 'nothing touched (only words or waits): no settle needed')
  }

  // ---------- @screen's computer tool, and act_batch ----------
  {
    const r = fakeRemote({ looks: [1, 1] })
    const su = makeScreenUse({ remote: r, tools: { canHave: () => true, grant: () => true, drop: () => {} }, thisName: () => 'Studio', findAgent: async () => ({ paneId: 'p1', kind: 'claude', status: 'working', screenTools: true }), fromWindow: () => true, asker: () => null })
    su.begin('p1', { kind: 'claude', kindLabel: 'Claude Code' }, { from: { here: true } }, '@screen fill the form')
    const c = await su.act('p1', { do: 'computer', commands: 'click 500,500\ntype Bridge AI\npress enter' }, true)
    ok(!c.error && c.image && /✓ click 500,500\n✓ type Bridge AI → 9 characters\n✓ press enter/.test(c.text) && /Ran so far:/.test(c.text) && /taken once the screen settled/.test(c.text), 'computer: each line ✓, a settled screenshot, and the context header', c.text)
    const blocked = await su.act('p1', { do: 'computer', commands: `type ${SECRET}` }, true)
    ok(blocked.error && /✗ type .* → blocked: Looks like an API key/.test(blocked.text) && !r.pressed.some((x) => x.t === 'text' && x.s.startsWith('sk-')), 'a secret: never typed, said why', blocked.text)
    const going = su.act('p1', { do: 'computer', commands: 'press cmd+q -- Quit the app' }, true)
    await until(() => r.cancel)
    r.cancel()
    const q = await going
    ok(r.countdowns[0]?.text === 'Press cmd+q (Quit the app)' && /✗ press cmd\+q .* → The person cancelled this step/.test(q.text) && !r.pressed.some((x) => x.code === 'KeyQ'), 'a high-risk line: a countdown the person can cancel first; cancelled, nothing pressed', q.text)
    const none = await su.act('p1', { do: 'computer', commands: '' }, true)
    ok(none.error && /one command a line/.test(none.text), 'no commands: said how')
    const batch = await su.act('p1', { do: 'act_batch', actions: [{ do: 'click', x: 200, y: 120 }, { do: 'type', text: 'x' }] }, true)
    ok(!batch.error && /Done \(2 actions\)/.test(batch.text), 'act_batch as before (pixels)', batch.text)
    const big = await su.act('p1', { do: 'act_batch', actions: Array.from({ length: 9 }, () => ({ do: 'wait', seconds: 0.1 })) }, true)
    ok(big.error && /between 1 and 8/.test(big.text), 'act_batch: 8 at most')
    su.end('p1', 'turn')
    ok((await su.act('p1', { do: 'computer', commands: 'click 1,1' }, true)).error, 'its grant over: refused')
  }

  // ---------- Antigravity CLI gets the tools as Claude Code and Codex do ----------
  ok(screenTools.canHave('agy') === true && screenTools.canHave('agy', 'read') === false, 'Antigravity CLI may have the screen tools; a bot\'s run never')
  screenTools.configure({ key: () => 'test-secret-key-123', url: () => 'http://127.0.0.1:7420', trialOn: () => true })
  const agyFlags = screenTools.flags({ kind: 'agy', paneId: `test-agy-${process.pid}` })
  const settingsFlag = agyFlags.find((x) => x.startsWith('--settings='))
  const agyCfg = settingsFlag ? JSON.parse(fs.readFileSync(settingsFlag.slice('--settings='.length), 'utf8')) : null
  ok(agyFlags.length === 1 && agyCfg?.mcpServers?.bridge_screen?.type === 'stdio' && agyCfg.mcpServers.bridge_screen.args?.[0]?.endsWith('screenmcp.js') && !agyFlags.join(' ').includes('test-secret-key-123'), 'its session\'s settings file (--settings=), never saved in its own, no key on its command line', agyFlags)
  await screenTools.prune([])

  // ---------- Screen Pilot ----------
  const said = []
  const log = (l) => said.push(l)
  const window = { isWindow: true }
  const phone = { who: { person: true } }
  const program = {}
  let replies = []
  const asked = []
  const chatModels = {
    models: async () => [{ id: 'openai:vision', label: 'Vision', provider: 'OpenAI', via: 'key' }, { id: 'ollama:text', label: 'Text Only', provider: 'Ollama', via: 'local' }, { id: 'cli:plain', label: 'Plain', provider: 'CLI', via: 'cli' }],
    canSee: async (id) => id !== 'ollama:text',
    reply: async (model, messages, o) => {
      asked.push({ model, text: messages[0]?.text || '', images: messages[0]?.images || [], tools: o.tools, noTools: o.noTools })
      if (model === 'cli:plain' && o.tools) throw new Error('This sign-in has no tools.')
      const next = replies.shift()
      return typeof next === 'function' ? next() : next || { text: 'done Nothing left.' }
    },
  }
  const remote = fakeRemote({ looks: [1, 1] })
  const pilot = makeScreenPilot({ remote, chatModels, thisName: () => 'Studio', fromWindow: (req) => !!req?.isWindow, asker: (req) => req?.who || null, log })
  const models = await pilot.models()
  ok(models.map((m) => m.id).join() === 'demo,openai:vision,cli:plain', 'models: the demo, and yours that can see pictures', models)

  for (const [who, req] of [['a program with the key', program], ['a device not marked as a person\'s', { who: { person: false } }]]) {
    let code = null
    try { await pilot.start({ prompt: 'x', model: 'demo' }, req) } catch (e) { code = e.status }
    ok(code === 403, `${who}: can't start it, not even the demo`)
  }

  // The demo: nothing pressed, whatever the mode.
  const dry = await pilot.start({ prompt: 'Open pull requests', mode: 'dry-run', model: 'demo' }, window)
  await pilot.waitFor(dry.id)
  const dryEnd = pilot.get(dry.id, window)
  ok(dryEnd.state === 'done' && dryEnd.steps.length >= 4 && dryEnd.steps.every((s) => ['planned', 'executed', 'done'].includes(s.status)) && dryEnd.overlays.length >= 2 && !remote.pressed.length, 'the demo\'s Dry-run: a plan and its pins, nothing pressed', dryEnd.steps.map((s) => s.status))
  const safe = await pilot.start({ prompt: 'Close extra tab', mode: 'safe', model: 'demo' }, window)
  const waiting = await until(() => pilot.get(safe.id, window).state === 'confirm' && pilot.get(safe.id, window))
  ok(/cmd\+w/.test(waiting?.pendingConfirm?.description || ''), 'the demo in Safe: it waits for you on cmd+w', waiting?.pendingConfirm)
  let denied = null
  try { pilot.confirm(safe.id, { approve: true }, program) } catch (e) { denied = e.status }
  ok(denied === 403 && pilot.get(safe.id, window).state === 'confirm', 'Approve from a program with the key: refused, still waiting')
  pilot.confirm(safe.id, { approve: false }, window)
  await pilot.waitFor(safe.id)
  const safeEnd = pilot.get(safe.id, window)
  ok(safeEnd.steps.some((s) => s.status === 'rejected') && safeEnd.steps.some((s) => s.status === 'skipped'), 'Skip: that step and the rest of its batch don\'t happen', safeEnd.steps.map((s) => `${s.description}:${s.status}`))

  // A model of yours, in Drive: its tool call runs; the result and the next screenshot go back.
  replies = [
    { text: '', calls: [{ id: 'c1', name: 'computer', args: { commands: 'say Opening Safari\nclick 500,500 -- Safari\ntype quarterly report' } }] },
    () => ({ text: '', calls: [{ id: 'c2', name: 'computer', args: { commands: 'press enter' } }] }),
    { text: '', calls: [{ id: 'c3', name: 'computer', args: { commands: 'done Opened the report.' } }] },
  ]
  asked.length = 0
  said.length = 0
  const live = await pilot.start({ prompt: 'Open the quarterly report', mode: 'drive', model: 'openai:vision' }, window)
  await until(() => asked.length >= 1)
  pilot.steer(live.id, { text: 'use the second window' }, window)
  let steerDenied = null
  try { pilot.steer(live.id, { text: 'type my password' }, program) } catch (e) { steerDenied = e.status }
  await pilot.waitFor(live.id)
  const liveEnd = pilot.get(live.id, window)
  ok(liveEnd.state === 'done' && liveEnd.summary === 'Opened the report.' && remote.pressed.some((x) => x.t === 'text' && x.s === 'quarterly report') && remote.pressed.some((x) => x.code === 'Enter'), 'Drive: its lines run until done', liveEnd)
  ok(liveEnd.steps.some((x) => x.description === 'Click Safari') && liveEnd.steps.every((x) => !/\d+\s*,\s*\d+/.test(x.description)) && liveEnd.overlays.every((o) => !/\d+\s*,\s*\d+/.test(o.label)), 'its steps and pins say what they\'re for, with no grid numbers', liveEnd.steps.map((x) => x.description))
  ok(asked[0].tools?.[0]?.name === 'computer' && asked[0].images[0]?.startsWith('data:image/jpeg;base64,') && /The person's task: Open the quarterly report/.test(asked[0].text) && /Time: /.test(asked[0].text) && /Displays: 1\. Built-in \(this screenshot\), 2\. LG/.test(asked[0].text), 'the model gets the task, the screenshot, the context header and its one tool', asked[0].text)
  ok(/Result of your last batch:\n✓ say Opening Safari\n✓ click 500,500 -- Safari\n✓ type quarterly report/.test(asked[1].text) && /Ran so far: \n {2}say Opening Safari\n {2}click 500,500 -- Safari/.test(asked[1].text), 'the next turn: what each line did, and what ran so far', asked[1].text)
  ok(asked.slice(1).some((a) => /The person says: use the second window — follow this from now on\./.test(a.text)) && steerDenied === 403 && !asked.some((a) => /type my password/.test(a.text)), 'steering from the person reaches it; from a program it\'s refused and never reaches it', { steerDenied })
  ok(remote.companion.some((x) => x.caption === 'Opening Safari') && remote.companion.some((x) => x.state === 'working') && remote.companion.some((x) => x.state === 'done'), 'the companion says what it\'s doing, its words, and Done', remote.companion.map((x) => x.state || x.caption))
  ok(remote.ended.some((e) => /^sid-pilot:/.test(e.sid) && e.why === 'turn'), 'its screen session ends with it', remote.ended)
  const logged = said.join('\n')
  ok(/Screen Pilot sp-\w+: started \(drive, a model of yours\) from this computer/.test(logged) && /turn 1, 3 line\(s\) \(say, click, type\)/.test(logged) && !/quarterly|report|Safari|second window/.test(logged), 'its log: timings, verbs and how it ended; never the task, what was typed or said', logged)

  // A model without tools: the same lines as its answer.
  replies = [{ text: 'click 100,100\ndone Clicked it.' }]
  asked.length = 0
  let pwDenied = null
  try { await pilot.start({ prompt: 'Click the corner', mode: 'drive', model: 'cli:plain' }, phone) } catch (e) { pwDenied = e.code }
  ok(pwDenied === 'password' && !asked.length, 'from a phone with nothing to show for it (no session of its own, no password): refused, nothing asked of the model', pwDenied)
  const plain = await pilot.start({ prompt: 'Click the corner', mode: 'drive', model: 'cli:plain', hand: 'h1' }, phone)
  await pilot.waitFor(plain.id)
  ok(pilot.get(plain.id, phone).summary === 'Clicked it.' && asked.length === 2 && asked[1].noTools && !asked[1].tools, 'a model without tools (a sign-in\'s one-shot mode): asked for lines, which run', asked.map((a) => [!!a.tools, !!a.noTools]))
  let deviceDenied = null
  try { pilot.get(plain.id, program) } catch (e) { deviceDenied = e.status }
  ok(deviceDenied === 403, 'reading a session: a person\'s only')

  // Dry-run with a model of yours: one batch planned and pinned, nothing pressed.
  remote.pressed.length = 0
  replies = [{ text: '', calls: [{ id: 'd1', name: 'computer', args: { commands: 'click 300,200 -- Compose\ntype hello' } }] }]
  const plan = await pilot.start({ prompt: 'Write hello', mode: 'dry-run', model: 'openai:vision' }, window)
  await pilot.waitFor(plan.id)
  const planEnd = pilot.get(plan.id, window)
  ok(planEnd.state === 'done' && /Nothing was pressed/.test(planEnd.summary) && planEnd.steps.every((s) => s.status === 'planned') && planEnd.overlays[0]?.norm?.x === 300 && !remote.pressed.length, 'Dry-run: its first batch planned and pinned (on the grid), nothing pressed', planEnd)

  // Someone at the computer: the batch stops there; it waits, looks again and goes on.
  remote.pausedFor = 900
  replies = [{ text: '', calls: [{ id: 'p1', name: 'computer', args: { commands: 'click 10,10\ntype a' } }] }, { text: '', calls: [{ id: 'p2', name: 'computer', args: { commands: 'done Went on after you.' } }] }]
  asked.length = 0
  const pz = await pilot.start({ prompt: 'Tidy up', mode: 'drive', model: 'openai:vision' }, window)
  await pilot.waitFor(pz.id)
  ok(pilot.get(pz.id, window).summary === 'Went on after you.' && /✗ click 10,10 → Paused: someone at Studio/.test(asked[1]?.text || ''), 'someone at the computer: that batch stops, it looks again and goes on, told why', asked[1]?.text)

  // Stop, then Resume: told what already ran.
  replies = [{ text: '', calls: [{ id: 'r1', name: 'computer', args: { commands: 'click 50,50\nwait 3000' } }] }]
  const long = await pilot.start({ prompt: 'A long job', mode: 'drive', model: 'openai:vision' }, window)
  await until(() => remote.pressed.some((x) => x.t === 'down' && x.x === Math.round(0.05 * 1279)))
  const stopped = pilot.stop(long.id, { reason: 'stopped' }, program)
  await pilot.waitFor(long.id)
  ok(stopped.state === 'stopped' && pilot.get(long.id, window).canResume, 'Stop, from anything (it only narrows): stopped, and it can be resumed')
  replies = [{ text: '', calls: [{ id: 'r2', name: 'computer', args: { commands: 'done Picked up where it left off.' } }] }]
  asked.length = 0
  let resumeDenied = null
  try { await pilot.resume(long.id, {}, program) } catch (e) { resumeDenied = e.status }
  const again = await pilot.resume(long.id, {}, window)
  await pilot.waitFor(again.id)
  ok(resumeDenied === 403 && pilot.get(again.id, window).summary === 'Picked up where it left off.' && /stopped you partway through this task/.test(asked[0]?.text || '') && /Commands that already ran:\nclick 50,50/.test(asked[0]?.text || ''), 'Resume (a person\'s): the same task, told what already ran so it isn\'t done twice', asked[0]?.text)

  // Its screen session ended at remote.js's end (Esc twice here, a card's Stop): it stops, saying by what.
  replies = [{ text: '', calls: [{ id: 'e1', name: 'computer', args: { commands: 'wait 3000' } }] }]
  const esc = await pilot.start({ prompt: 'Wait a bit', mode: 'drive', model: 'openai:vision' }, window)
  await until(() => pilot.get(esc.id, window).state === 'acting', 3000)
  pilot.onRemoteEnd({ id: remote.begun.at(-1), why: 'stopped', by: 'Esc Esc at Studio' })
  await pilot.waitFor(esc.id)
  const escEnd = pilot.get(esc.id, window)
  ok(escEnd.state === 'stopped' && escEnd.summary === 'Stopped from Esc Esc at Studio.', 'its screen session stopped (Esc twice at the computer): it stops, saying how', escEnd)
  let listenDenied = null
  try { pilot.listening(esc.id, { on: true }, program) } catch (e) { listenDenied = e.status }
  ok(listenDenied === 403, 'Listening from a program: refused')

  // ---------- the companion on the computer (desktop/remote.js) ----------
  {
    const { create, STOP_KEY } = createRequire(import.meta.url)(path.join(ROOT, 'desktop', 'remote.js'))
    let wid = 100
    const wins = []
    class Win {
      constructor(o) { this.o = o; this.id = ++wid; this.on_ = {}; this.sent = []; this.webContents = { send: (c, m) => this.sent.push([c, m]), on: (e, f) => { this.on_[`wc:${e}`] = f } }; wins.push(this) }
      loadURL(u) { this.url = u; return Promise.resolve() }
      on(e, f) { this.on_[e] = f }
      once(e, f) { this.on_[e] = f }
      isDestroyed() { return !!this.gone }
      destroy() { this.gone = true; this.on_.closed?.() }
      setAlwaysOnTop(...a) { this.top = a }
      setVisibleOnAllWorkspaces() {}
      setIgnoreMouseEvents(v) { this.through = v }
      setContentProtection(v) { this.hidden = v }
      showInactive() { this.shown = true }
      getBounds() { return this.b || { x: this.o.x, y: this.o.y, width: this.o.width, height: this.o.height } }
      setBounds(b) { this.b = b }
      getMediaSourceId() { return `window:${this.id}:0` }
    }
    const main = { id: 1, bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 25, width: 1512, height: 900 } }
    const ext = { id: 2, bounds: { x: 1512, y: -300, width: 2560, height: 1440 }, workArea: { x: 1512, y: -275, width: 2560, height: 1415 } }
    const posts = []
    const keys = { held: new Map(), register(k, fn) { this.held.set(k, fn); return true }, unregister(k) { this.held.delete(k) } }
    const spawned = []
    const helper = {
      spawn: (tool, args) => {
        const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), wrote: '', stdin: { write: (x) => { child.wrote += x } }, kill: () => {} })
        spawned.push({ tool, args, child })
        setTimeout(() => child.stderr.emit('data', '{"ready":true,"w":1512,"h":982,"codec":"jpeg"}\n'), 5)
        return child
      },
    }
    const d = create({
      BrowserWindow: Win, desktopCapturer: { getSources: async () => [] }, screen: { getAllDisplays: () => [main, ext], getPrimaryDisplay: () => main, getCursorScreenPoint: () => ({ x: 1, y: 1 }) },
      systemPreferences: { getMediaAccessStatus: () => 'granted' }, session: { fromPartition: () => ({ setPermissionRequestHandler: () => {} }) }, nativeTheme: { shouldUseDarkColors: false },
      URL_BASE: 'http://127.0.0.1:1', preload: '/preload.js', platform: 'darwin', keyFor: () => null, helper, ipc: null, globalShortcut: keys, lingerMs: 60,
      fetch: async (u, o) => { posts.push({ u, body: o?.body ? JSON.parse(o.body) : null }); return { status: 200 } },
    })
    const wc = { on: () => {}, removeListener: () => {}, isDestroyed: () => false, send: () => {} }
    const first = await d.streamStart(wc, { id: 'screen:1', w: 1512, h: 982, fps: 30, quality: 70, codec: 'jpeg' })
    ok(first.sid && !spawned[0].args.includes('--exclude'), 'a stream with nothing over the screen: nothing left out', spawned[0].args)
    const agent = { id: 'a1', name: 'Screen Pilot', state: 'working', caption: 'Opening Mail', at: { x: 200, y: 300 }, display: main.bounds, ink: [{ shape: 'label', pts: [{ x: 400, y: 400 }], color: 'blue', text: 'Here' }], countdown: null }
    d.onEvent({ t: 'companion', list: [agent] })
    const comps = d.companions()
    ok(comps.length === 2 && comps.every((w) => /\?remote=companion$/.test(w.url) && w.o.transparent && w.o.focusable === false && w.through === true && w.hidden === true && w.o.type === 'panel' && w.top?.[1] === 'screen-saver'), 'an agent at the screen: a see-through window over each display, every click going through, never focused, kept out of captures', comps.map((w) => w.o))
    ok(comps.map((w) => w.getBounds().x).sort((a, b) => a - b).join() === '0,1512', 'one on each display, its size')
    for (const w of comps) w.on_['ready-to-show']?.()
    ok(comps.every((w) => w.shown) && keys.held.has(STOP_KEY), 'shown without taking focus; the Stop key on while an agent has the screen', [...keys.held.keys()])
    const ids = comps.map((w) => w.id).sort((a, b) => a - b).join(',')
    ok(spawned[0].child.wrote.trim().split('\n').at(-1) === `exclude ${ids}`, 'the stream already going: told to leave them out ("exclude")', spawned[0].child.wrote)
    await d.streamStart(wc, { id: 'screen:2', w: 2560, h: 1440, fps: 30, quality: 70, codec: 'jpeg' })
    const a2 = spawned[1].args
    ok(a2[a2.indexOf('--exclude') + 1] === ids, 'a stream started now: left out from its start (--exclude)', a2)
    for (const w of comps) w.on_['wc:did-finish-load']?.()
    const told = comps.map((w) => w.sent.filter(([c]) => c === 'bridge:companion').at(-1)?.[1])
    ok(told.every((m) => m?.list?.[0]?.caption === 'Opening Mail' && m.list[0].ink[0].text === 'Here') && told.map((m) => m.display?.x).sort((a, b) => a - b).join() === '0,1512', 'each page told what to draw, with its own display\'s place', told)
    d.onEvent({ t: 'sessions', list: [{ id: 's1', kind: 'agent', agent: { name: 'Screen Pilot' } }], asks: [] })
    const badge = wins.find((w) => w.o.title === 'Bridge AI is being viewed')
    badge.on_['ready-to-show']?.()
    await new Promise((r) => setTimeout(r, 10))
    const at = posts.find((x) => /\/api\/remote\/badge-at$/.test(x.u))
    ok(badge.hidden === true && at?.body?.at?.width === 520 && at.body.at.y === 35, 'the badge: kept out of captures, and its place told to the server (an agent\'s click there is refused)', at)
    ok(spawned[0].child.wrote.trim().split('\n').at(-1) === `exclude ${[...comps.map((w) => w.id), badge.id].sort((a, b) => a - b).join(',')}`, 'and left out of the stream too', spawned[0].child.wrote)
    keys.held.get(STOP_KEY)()
    await new Promise((r) => setTimeout(r, 10))
    ok(posts.some((x) => /\/api\/remote\/stop-agents$/.test(x.u)), 'the Stop key: every agent\'s use of the screen ends (the server is told)')
    d.onEvent({ t: 'companion', list: [{ ...agent, state: 'done', caption: 'Saved the invoice.' }] })
    d.onEvent({ t: 'companion', list: [] })
    ok(!keys.held.has(STOP_KEY) && comps.every((w) => !w.gone) && comps[0].sent.at(-1)?.[1]?.list?.[0]?.state === 'done', 'finished: the Stop key off at once; its companion says Done a moment', comps[0].sent.at(-1)?.[1])
    await new Promise((r) => setTimeout(r, 120))
    ok(comps.every((w) => w.gone) && !d.companions().length, 'then it goes')
    ok(spawned[0].child.wrote.trim().split('\n').at(-1) === `exclude ${badge.id}`, 'and the stream leaves out only what\'s still there (the badge)', spawned[0].child.wrote)
  }

  // ---------- bridgecapture leaves a window out of the picture (its own test build) ----------
  if (!IS_MAC) skip('bridgecapture leaves a window out', 'macOS only')
  else if (spawnSync('swiftc', ['--version']).status !== 0 && !process.env.CI) skip('bridgecapture leaves a window out', 'no swiftc here (Xcode\'s command line tools)')
  else {
    const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-capture-'))
    try {
      const built = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'calltap.js'), DIR, '--only', 'bridgecapture', '--strict'], { encoding: 'utf8' })
      const bin = path.join(DIR, 'bridgecapture')
      ok(built.status === 0 && fs.existsSync(bin), 'bridgecapture builds', built.stderr)
      const shotOf = (more) => readPng(spawnSync(bin, ['shot', 'screen:1', ...more, '--test'], { maxBuffer: 64 * 1024 * 1024 }).stdout)
      const withIt = shotOf([])
      const without = shotOf(['--exclude', '77'])
      const at = [400, 300] // (the made-up companion: 100,100, 200 x 100 points on a 2x screen)
      ok(withIt.at(...at).join() === '255,0,255' && without.at(...at).join() !== '255,0,255' && without.at(1500, 1000).join() === withIt.at(1500, 1000).join(), 'a window left out (--exclude): not in the picture; the rest as it was', { with: withIt.at(...at), without: without.at(...at) })
      const said = await new Promise((resolve) => {
        const p = spawn(bin, ['stream', 'screen:1', '640', '400', '5', '50', 'jpeg', '--exclude', '12', '--test'], { stdio: ['pipe', 'ignore', 'pipe'] })
        let err = ''
        p.stderr.on('data', (x) => { err += x; if (/"ready"/.test(err) && !p.asked) { p.asked = true; p.stdin.write('exclude 77,78\n') } if (/"excluded":\[77,78\]/.test(err)) { p.kill(); resolve(err) } })
        setTimeout(() => { p.kill(); resolve(err) }, 8000)
      })
      ok(/"ready":true/.test(said) && /"excluded":\[12\]/.test(said) && /\{"excluded":\[77,78\]\}/.test(said), 'a stream: what it leaves out said as it starts, and changed while it goes ("exclude" on its stdin)', said)
    } finally { fs.rmSync(DIR, { recursive: true, force: true }) }
  }
} finally {
  fs.rmSync(tmpHome, { recursive: true, force: true })
  done()
}
